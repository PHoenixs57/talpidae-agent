export class ModelStreamError extends Error {}

function ordered(items) {
  return [...items.keys()].sort((a,b)=>a-b).map(index=>items.get(index))
}

function parse(data) {
  try { return JSON.parse(data) }
  catch { throw new ModelStreamError('invalid stream data') }
}

const errors=['response.failed','response.incomplete','error']
function readEvent(event) {
  const lines=event.trimStart().split(/\r\n|[\r\n]/)
  const name=lines.find(line=>line.startsWith('event:'))?.slice(6).trim()
  const data=lines.filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n').trim()
  if (errors.includes(name)) throw new ModelStreamError('stream error')
  if (!data || data==='[DONE]') return
  const item=parse(data)
  if (!item || item.error || item.response?.error || errors.includes(item.type)) throw new ModelStreamError('stream error')
  item.type ??= name
  return item
}

// Some gateways omit output in response.completed. Keep each item's deltas
// separately and replace them with the authoritative snapshot when supplied.
function collectOutput(output,indices,event) {
  const id=event.item_id ?? event.item?.id
  const index=Number(event.output_index ?? indices.get(id) ?? (id ? output.size : 0))
  if (id) indices.set(id,index)
  const current=output.get(index)
  switch (event.type) {
    case 'response.output_item.added':
    case 'response.output_item.done':
      output.set(index,{...current,...event.item})
      break
    case 'response.function_call_arguments.delta':
    case 'response.function_call_arguments.done': {
      const call=current || {type:'function_call',id,call_id:event.call_id,name:event.name}
      call.arguments=event.arguments ?? (call.arguments || '')+(event.delta || '')
      output.set(index,call)
      break
    }
    case 'response.output_text.delta':
    case 'response.output_text.done': {
      const message=current || {type:'message',id,role:'assistant',content:[]}
      const part=event.content_index ?? 0
      const text=event.text ?? (message.content[part]?.text || '')+(event.delta || '')
      message.content[part]={type:'output_text',text}
      output.set(index,message)
      break
    }
  }
}

// Both protocols report cumulative assistant text, never reasoning or tool arguments.
export async function readModelStream(response,onText) {
  const calls=new Map()
  const output=new Map()
  const indices=new Map()
  let answer=''
  let completed
  let finished=false
  function consume(event) {
    const item=readEvent(event)
    if (!item) return
    if (item.type==='response.completed') {
      completed=item.response || {}
      if (completed.status && completed.status!=='completed') throw new ModelStreamError('incomplete response')
      return
    }
    const choice=item.choices?.[0]
    if (choice?.index>0) return
    if (item.type?.startsWith('response.')) collectOutput(output,indices,item)
    const text=item.type==='response.output_text.delta' ? item.delta : choice?.delta?.content
    if (typeof text==='string' && text) {
      answer+=text
      onText?.(answer)
    }
    if (!choice) return
    for (const [position,delta] of (choice.delta?.tool_calls||[]).entries()) {
      const index=Number(delta.index ?? position)
      const call=calls.get(index) || {type:'function',id:'',function:{name:'',arguments:''}}
      if (delta.id) call.id=delta.id
      call.function.name+=delta.function?.name || ''
      call.function.arguments+=delta.function?.arguments || ''
      calls.set(index,call)
    }
    if (choice.finish_reason) {
      if (!['stop','tool_calls'].includes(choice.finish_reason)) throw new ModelStreamError('incomplete response')
      finished=true
    }
  }

  const decoder=new TextDecoder()
  let pending=''
  let size=0
  let json
  for await (const chunk of response) {
    size+=chunk.length
    pending+=typeof chunk==='string' ? chunk : decoder.decode(chunk,{stream:true})
    // Gateways may ignore stream:true or mislabel the response Content-Type.
    if (json===undefined && pending.trimStart()) json=pending.trimStart().startsWith('{')
    if (size>(json?2000000:8000000)) throw new ModelStreamError('response too large')
    if (json) continue
    const events=pending.split(/\r?\n\r?\n|\r\r/)
    pending=events.pop()
    for (const event of events) consume(event)
  }
  pending+=decoder.decode()
  if (json) return parse(pending.trimStart())
  if (pending.trim()) consume(pending)
  if (completed) {
    if (!completed.output?.length) completed.output=ordered(output)
    return completed
  }
  if (!finished) throw new ModelStreamError('incomplete response')
  const message={role:'assistant',content:answer}
  if (calls.size) message.tool_calls=ordered(calls)
  return {choices:[{message}]}
}
