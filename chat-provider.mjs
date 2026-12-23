import https from 'node:https'
import { BlockList, isIPv4 } from 'node:net'
import { apiAgent, checkEffortError } from './gpt.mjs'
import { checkEffort } from './public/reasoning.js'
import { ModelStreamError, readModelStream } from './chat-stream.mjs'
import { gptStatus, loadKey, saveKey, removeKey } from './gpt-credentials.mjs'

const official = 'https://api.openai.com/v1'
const protocols = {chat:'/chat/completions', responses:'/responses'}
const modelId = /^[\w./:@+-]{1,150}$/

// URL normalizes short, hexadecimal and integer IPv4 spellings before this check.
const nonPublic = new BlockList()
for (const [address,prefix] of [
  ['0.0.0.0',8], ['10.0.0.0',8], ['100.64.0.0',10], ['127.0.0.0',8],
  ['169.254.0.0',16], ['172.16.0.0',12], ['192.0.0.0',24], ['192.0.2.0',24],
  ['192.88.99.0',24], ['192.168.0.0',16], ['198.18.0.0',15],
  ['198.51.100.0',24], ['203.0.113.0',24], ['224.0.0.0',3],
]) nonPublic.addSubnet(address,prefix)

export function chatStatus(client) {
  const {session,model,baseURL,protocol,reasoningEffort,canSave,persisted} = gptStatus(client)
  const preset=process.env.TALPIDAE_CHAT_BASE_URL
  const defaultBaseURL=preset ? parseBase(preset) : official
  return {session,model,baseURL:baseURL || defaultBaseURL,defaultBaseURL,protocol:protocol || 'chat',reasoningEffort,canSave,persisted}
}

function parseBase(value) {
  const invalid = new RangeError('请填写平台提供的 HTTPS Base URL，例如 https://api.openai.com/v1。')
  if (typeof value!=='string' || value.length>512) throw invalid
  let url
  try { url = new URL(value.trim()) } catch { throw invalid }
  if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash || /sk-[a-z0-9_-]{12,}/i.test(url.href) ||
      !url.hostname.includes('.') || /\.(localhost|local|internal)\.?$/.test(url.hostname)) throw invalid
  if (isIPv4(url.hostname) && nonPublic.check(url.hostname)) throw new RangeError('请使用服务商的公网 IPv4 地址或域名。')
  const path = url.pathname.replace(/\/+$/,'').replace(/\/(chat\/completions|responses)$/,'')
  return url.origin+(path || '/v1')
}

function serviceError(status,code) {
  let message = '请求格式不匹配，请核对协议和模型是否支持工具调用。'
  if (status===401) message = '密钥验证失败，请使用该服务地址对应的 API Key。'
  else if (status===403) message = '访问被拒绝，请检查项目权限及服务地区。'
  else if (code==='model_not_found') message = '项目无权使用该模型或模型 ID 有误，请按签发平台的模型列表填写。'
  else if (status===404) message = '未找到接口，请核对 Base URL、协议和模型 ID。'
  else if (code==='insufficient_quota' || status===402) message = 'API 可用额度不足，请查看平台账单。'
  else if (status===429) message = '请求受到限流，请稍后重试。'
  else if (status>=500) message = '模型服务暂时不可用，请稍后重试。'
  else if (status>=300 && status<400) message = '接口返回了重定向，请填写平台的最终接口地址。'
  return new RangeError('HTTP '+status+' · '+message)
}

function rejectsStreaming(status,payload,raw) {
  if (![400,422,501].includes(status) && !(status===200 && payload?.error)) return false
  const error=payload?.error ?? payload
  if (error?.param==='stream') return true
  const detail=(payload ? JSON.stringify(error) : raw).replaceAll('_',' ')
  return /\bstream(?:ing)?\b|流式/i.test(detail) &&
    /unsupported|not (?:support|allowed|implemented|available)|doesn't support|unknown|unrecognized|unexpected|disabled|must be false|extra forbidden|不支持|禁用/i.test(detail)
}

async function request(endpoint,agent,key,body,signal,onText) {
  let response
  let payload
  let raw = ''
  try {
    response = await new Promise((resolve,reject)=>{
      const req = https.request(endpoint,{
        agent,method:body===undefined?'GET':'POST',signal,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
      },resolve)
      req.on('error',reject)
      req.end(JSON.stringify(body))
    })
    if (onText && response.statusCode===200) {
      payload=await readModelStream(response,onText)
    } else {
      response.setEncoding('utf8')
      for await (const chunk of response) {
        raw+=chunk
        if (raw.length>2000000) throw Error('response too large')
      }
      try { payload=JSON.parse(raw) } catch { payload=null }
    }
  } catch (error) {
    if (signal?.aborted) throw new RangeError('对话已停止或超时。')
    if (error instanceof ModelStreamError) throw new RangeError('模型流式回复出错或未完成，请重试或核对 API 协议。')
    if (error.code==='ERR_TLS_CERT_ALTNAME_INVALID') throw new RangeError('HTTPS 证书与地址不匹配，请改用服务商证书覆盖的域名或 IP。')
    if (error.code==='CERT_HAS_EXPIRED') throw new RangeError('服务端 HTTPS 证书已过期，请联系服务商更新证书。')
    throw new RangeError('无法连接模型服务，请检查 Base URL、网络和系统代理。')
  }
  // A service error may contain the request header. Only display locally written messages.
  if (body?.reasoning_effort || body?.reasoning) checkEffortError(response.statusCode,payload,raw)
  if (onText && rejectsStreaming(response.statusCode,payload,raw)) return null
  if (response.statusCode!==200 || payload?.error) throw serviceError(response.statusCode,payload?.error?.code)
  if (!payload) throw new RangeError('接口未返回 JSON，请检查服务地址是否为 API 地址。')
  return payload
}

// Both protocols feed the same read-only tool loop. Provider state lasts only for this turn.
export async function modelThread(config,key,signal) {
  const responses = config.protocol==='responses'
  const endpoint = config.baseURL+protocols[config.protocol]
  const agent = await apiAgent(endpoint)
  const messages = []
  const mask = value=>String(value || '').replaceAll(key,'[密钥已隐藏]')
  let streamSupported=true

  function toolCall(id,fn) {
    if (typeof id!=='string' || !id || typeof fn?.name!=='string' || !fn.name || id.includes(key) || fn.name.includes(key)) {
      throw new RangeError('模型返回的工具调用不完整，请重试。')
    }
    // The same object is also sent back in the next request's assistant history.
    fn.arguments=mask(fn.arguments)
    return {id,name:fn.name,args:fn.arguments}
  }

  function add(role,text,images=[]) {
    let content=text
    if (images.length) {
      content=[{type:responses?'input_text':'text',text}]
      for (const image of images) {
        content.push(responses ? {type:'input_image',image_url:image} : {type:'image_url',image_url:{url:image}})
      }
    }
    messages.push({role,content})
  }
  async function ask(tools,onText) {
    const body = {model:config.model}
    if (responses) {
      body.input=messages
      body.store=false
      if (config.reasoningEffort) body.reasoning={effort:config.reasoningEffort}
      if (config.baseURL===official) body.include=['reasoning.encrypted_content']
      if (tools) body.tools=tools.map(tool=>({type:'function',...tool,strict:false}))
    } else {
      body.messages=messages
      if (config.reasoningEffort) body.reasoning_effort=config.reasoningEffort
      if (tools) body.tools=tools.map(tool=>({type:'function',function:tool}))
    }
    let reply,published
    if (streamSupported && onText) {
      reply=await request(endpoint,agent,key,{...body,stream:true},signal,text=>{
        published ??= ''
        if (published.length>=5000) return
        // Hold the longest possible key prefix, including one crossing the display limit.
        const clean=mask(text).trimStart()
        let end=Math.min(clean.length,5000)
        for (let i=Math.max(published.length,clean.length-key.length+1);i<end;i++) {
          if (key.startsWith(clean.slice(i))) { end=i; break }
        }
        if (end>published.length) {
          onText(clean.slice(published.length,end))
          published=clean.slice(0,end)
        }
      })
      if (!reply) streamSupported=false
    }
    if (!reply) reply=await request(endpoint,agent,key,body,signal)
    let text,calls,history
    if (responses && Array.isArray(reply.output) && (!reply.status || reply.status==='completed')) {
      const parts = reply.output.filter(item=>item.type==='message').flatMap(item=>item.content||[]).filter(part=>part.type==='output_text')
      for (const part of parts) part.text=mask(part.text)
      text = parts.map(part=>part.text).join('\n')
      calls = reply.output.filter(item=>item.type==='function_call').map(call=>toolCall(call.call_id,call))
      history=reply.output
    } else if (!responses && reply.choices?.[0]?.message) {
      const {message,finish_reason}=reply.choices[0]
      if (finish_reason && !['stop','tool_calls'].includes(finish_reason)) throw new RangeError('模型回复未完成，请重试。')
      text = typeof message.content==='string' ? mask(message.content) : ''
      calls = (message.tool_calls||[]).map(call=>toolCall(call.id,call.function))
      history=[{role:'assistant',content:text||null,tool_calls:message.tool_calls}]
    }
    if (!calls || (!calls.length && !text.trim())) {
      throw new RangeError('未收到完整的模型回复，请核对 API 协议和模型 ID。')
    }
    if (calls.length) {
      const ids=new Set(calls.map(call=>call.id))
      if (ids.size!==calls.length) throw new RangeError('模型返回了重复的工具调用编号，请重试。')
      messages.push(...history)
    }
    const answer=text.trim().slice(0,5000)
    // A successful end resolves an ordinary suffix that happened to match the key prefix.
    if (published!==undefined && answer.length>published.length && answer.startsWith(published)) onText(answer.slice(published.length))
    return {text:answer,calls}
  }
  function reply(id,result) {
    const output = JSON.stringify(result)
    messages.push(responses?{type:'function_call_output',call_id:id,output}:{role:'tool',tool_call_id:id,content:output})
  }
  return {add,ask,reply}
}

async function credentials(client,input) {
  const {session=''}=input
  const previous = chatStatus(client)
  if (session!==previous.session) throw new RangeError('配置已更新，请刷新页面。')
  const baseURL = parseBase(input.baseURL)
  let key = typeof input.key==='string' ? input.key.trim() : ''
  // A saved credential is bound to its original API. Never route it to a replacement URL.
  if (!key && session && baseURL===previous.baseURL) key = await loadKey(client,session)
  if (!key || !/^[\x21-\x7e]{8,1024}$/.test(key)) throw new RangeError('请填写该服务的 API Key。更换服务地址后需重新填写。')
  if (baseURL.includes(key) || input.model?.includes?.(key)) throw new RangeError('密钥只能填在 API Key 输入框。')
  return {baseURL,key}
}

export async function listChatModels(client,input) {
  const {baseURL,key}=await credentials(client,input)
  const endpoint=baseURL+'/models'
  const payload=await request(endpoint,await apiAgent(endpoint),key,undefined,AbortSignal.timeout(20000))
  const ids=Array.isArray(payload.data) ? payload.data.map(row=>row?.id) : []
  const models=ids.filter(id=>typeof id==='string' && modelId.test(id) && !/^sk-/i.test(id) && !id.includes(key))
  if (!models.length) throw new RangeError('平台未返回可选模型，请按服务商的说明手动填写模型 ID。')
  return {models:[...new Set(models)].sort()}
}

export async function configureChat(client,input) {
  const {session='',test=false,persist=true,model,protocol} = input
  if (input.disconnect===true) {
    removeKey(client,session)
    return chatStatus(client)
  }
  if (typeof model!=='string' || !modelId.test(model) || /^sk-/i.test(model)) throw new RangeError('请按接口平台列出的名称填写模型 ID。')
  if (typeof protocol!=='string' || !Object.hasOwn(protocols,protocol) || typeof test!=='boolean' || typeof persist!=='boolean') throw new RangeError('请检查接口设置。')
  const {baseURL,key}=await credentials(client,input)
  const config = {model,baseURL,protocol,reasoningEffort:input.reasoningEffort}
  checkEffort(config)
  if (test) {
    const thread = await modelThread(config,key,AbortSignal.timeout(45000))
    thread.add('user','请调用 ping 工具一次，用于确认工具调用可用。')
    const result = await thread.ask([{name:'ping',description:'测试工具调用',parameters:{type:'object',properties:{},additionalProperties:false}}])
    if (!result.calls.some(call=>call.name==='ping')) throw new RangeError('文字接口已连接，模型未调用测试工具。请选用支持 Function Calling 的模型。')
  }
  await saveKey(client,session,model,key,persist,config)
  return chatStatus(client)
}

export async function openChat(client,session,signal) {
  const settings=chatStatus(client)
  if (!session || session!==settings.session || !settings.model) throw new RangeError('对话密钥已失效，请刷新后重新配置。')
  const key=await loadKey(client,session)
  return modelThread(settings,key,signal)
}
