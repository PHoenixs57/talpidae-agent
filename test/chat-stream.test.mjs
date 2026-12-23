import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import https from 'node:https'
import { readModelStream } from '../chat-stream.mjs'

process.env.HTTPS_PROXY='http://127.0.0.1:1'
process.env.TALPIDAE_OPENAI_API_KEY=''
const { modelThread }=await import('../chat-provider.mjs')
const key='mock-mock-secret'
const event=value=>'data: '+JSON.stringify(value)+'\r\n\r\n'
const chat=(delta,finish_reason)=>event({choices:[{delta,finish_reason}]})
const json=content=>JSON.stringify({choices:[{message:{content}}]})

async function gateway(t,protocol,replies) {
  const requests=[]
  t.mock.method(https,'request',(_url,_options,receive)=>{
    const request=new EventEmitter()
    request.end=body=>{
      const [statusCode,raw]=replies[requests.length]
      requests.push(JSON.parse(body))
      const response=Readable.from([Buffer.from(raw)])
      receive(Object.assign(response,{statusCode,headers:{'content-type':'application/json'}}))
    }
    return request
  })
  const thread=await modelThread({protocol,model:'mock',baseURL:'https://example.invalid/v1'},key)
  return {thread,requests}
}

test('Chat 逐字节拆分中文、CRLF，按索引还原交错工具，不展示推理和参数',async ()=>{
  const raw=': ping\r\n\r\n'+chat({reasoning_content:'内部',content:'鼹'})+chat({content:'鼠',tool_calls:[
    {index:1,id:'b',function:{name:'crop',arguments:'{"x":'}},
    {index:0,id:'a',function:{name:'look',arguments:'{'}}
  ]})+chat({tool_calls:[{index:0,function:{name:'up',arguments:'}'}},{index:1,function:{arguments:'1}'}}]},'tool_calls')+'data: [DONE]'
  const seen=[]
  const result=await readModelStream(Array.from(Buffer.from(raw),b=>Buffer.of(b)),text=>seen.push(text))
  assert.deepEqual(seen,['鼹','鼹鼠'])
  assert.deepEqual(result.choices[0].message.tool_calls,[
    {type:'function',id:'a',function:{name:'lookup',arguments:'{}'}},
    {type:'function',id:'b',function:{name:'crop',arguments:'{"x":1}'}}
  ])
})

test('Responses 结束帧省略输出时保留两项调用并按 call_id 回传，完整快照不重复',async t=>{
  const added=(index,id)=>event({type:'response.output_item.added',output_index:index,
    item:{type:'function_call',id,call_id:'call_'+id,name:'lookup',arguments:''}})
  const args=(item_id,delta)=>event({type:'response.function_call_arguments.delta',item_id,delta})
  const calls=added(1,'b')+added(0,'a')+args('a','{"q":"mock-')+args('b','{"x":2}')+args('a','mock-secret"}')+
    event({type:'response.function_call_arguments.done',output_index:1,arguments:'{"x":2}'})+
    event({type:'response.completed',response:{status:'completed',output:[]}})
  const output=[{type:'message',content:[{type:'output_text',text:'完成'}]}]
  const answer='event: response.output_text.delta\ndata: {"delta":\ndata: "完"}\n\n'+
    event({type:'response.output_text.delta',delta:'成'})+event({type:'response.completed',response:{output}})
  const {thread,requests}=await gateway(t,'responses',[[200,calls],[200,answer]])
  const seen=[]
  const ask=()=>thread.ask([],text=>seen.push(text))
  const turn=await ask()
  assert.deepEqual(turn.calls,[{id:'call_a',name:'lookup',args:'{"q":"[密钥已隐藏]"}'},{id:'call_b',name:'lookup',args:'{"x":2}'}])
  for (const call of turn.calls) thread.reply(call.id,{ok:true})
  assert.deepEqual(await ask(),{text:'完成',calls:[]})
  assert.deepEqual(seen,['完','成'])
  assert.ok(!JSON.stringify(requests[1]).includes(key))
  assert.deepEqual(requests[1].input.map(item=>item.call_id),['call_a','call_b','call_a','call_b'])
})

test('流式密钥跨多片遮蔽，正常结尾的相似前缀完整输出',async t=>{
  const raw=['图一 mock-','mock-','sec','ret '+key,' mock'].map(content=>chat({content})).join('')+chat({},'stop')
  const {thread}=await gateway(t,'chat',[[200,raw]])
  const seen=[]
  const result=await thread.ask(null,delta=>seen.push(delta))
  assert.equal(result.text,'图一 [密钥已隐藏] [密钥已隐藏] mock')
  assert.equal(seen.join(''),result.text)
  assert.equal(seen[0],'图一 ')
})

test('网关忽略 stream 直接返回 JSON，明确拒绝流式仅回退一次',async t=>{
  const {thread,requests}=await gateway(t,'chat',[
    [200,json('甲')],[422,'streaming is not supported'],[200,json('乙')],[200,json('丙')]
  ])
  for (const text of ['甲','乙','丙']) assert.equal((await thread.ask(null,()=>{})).text,text)
  assert.deepEqual(requests.map(body=>body.stream),[true,true,undefined,undefined])
})

test('流中错误、截断和普通 upstream 报错均不重试或回显上游内容',async t=>{
  const replies=[
    [200,chat({content:'部分'})+'event: error\n'+event({message:key})],
    [200,event({type:'response.incomplete',response:{error:{message:key}}})],
    [200,chat({content:'部分'})],[200,chat({content:'部分'},'length')],[200,'data: {'+key],
    [400,JSON.stringify({error:{message:'unsupported upstream '+key}})]
  ]
  const {thread,requests}=await gateway(t,'chat',replies)
  for (const [status] of replies) {
    await assert.rejects(thread.ask(null,()=>{}),error=>error instanceof RangeError &&
      !error.message.includes(key) && error.message.includes(status===400?'HTTP 400':'流式'))
  }
  assert.equal(requests.length,replies.length)
})
