import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import https from 'node:https'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pictures } from './fixtures.mjs'
import { propose } from '../public/proposals.js'

const dir = mkdtempSync(join(tmpdir(),'talpidae-gpt-test-'))
process.env.TALPIDAE_DATA_DIR = dir
delete process.env.TALPIDAE_OPENAI_API_KEY
process.env.HTTPS_PROXY = 'http://127.0.0.1:1'
const { observe } = await import('../vision.mjs')
const { connectGPT, gptReader } = await import('../gpt.mjs')
const { gptStatus, removeKey } = await import('../gpt-credentials.mjs')
const key = 'sk-mock-test-only'
const model = 'gpt-5.4-mini'
const client = 'example-browser'
const photo = pictures[1]
test.after(()=>rmSync(dir,{recursive:true,force:true}))

function mockOpenAI(t,reply) {
  const calls = []
  t.mock.method(https,'request',(url,options,callback)=>{
    const request = new EventEmitter()
    request.end = body=>{
      calls.push({url,options,body:JSON.parse(body)})
      const response = Readable.from([JSON.stringify(reply.body)])
      response.statusCode = reply.status
      callback(response)
    }
    return request
  })
  return calls
}

test('直接保存不发出模型请求，密钥不出现在状态或文件明文中，切换和删除使旧连接失效',async t=>{
  const calls = mockOpenAI(t,{})
  const saved = await connectGPT(client,{key,model,reasoningEffort:'xhigh'})
  assert.equal(calls.length,0)
  assert.equal(saved.model,model)
  assert.equal(saved.reasoningEffort,'xhigh')
  assert.equal(JSON.stringify(saved).includes(key),false)
  if (process.platform==='win32') {
    const files = readdirSync(dir)
    assert.equal(files.length,1)
    assert.equal(readFileSync(join(dir,files[0]),'utf8').includes(key),false)
    const fresh = await import('../gpt-credentials.mjs?reload')
    assert.equal(await fresh.loadKey(client,saved.session),key)
    assert.equal(fresh.gptStatus(client).reasoningEffort,'xhigh')
  }
  assert.throws(()=>gptReader('other-browser',saved.session),RangeError)
  const updated = await connectGPT(client,{model:'gpt-5.4',session:saved.session,persist:false})
  assert.equal(gptReader(client,updated.session).label,'GPT-5.4')
  assert.throws(()=>gptReader(client,saved.session),RangeError)
  assert.throws(()=>removeKey(client,saved.session),RangeError)
  removeKey(client,updated.session)
  assert.throws(()=>gptReader(client,updated.session),RangeError)
  assert.equal(readdirSync(dir).length,0)
})

test('GPT 按视角提取形态，参考图可独立读图，单侧牙冠由人核对',async t=>{
  const observed = {view:'lower',visible:8,form:'star',gap:'yes',upperP2:'high',cusp:'step',tiny:'minute',coronoid:'square'}
  const reply = {status:200,body:{status:'completed',output:[{type:'reasoning'},
    {type:'message',content:[{type:'output_text',text:JSON.stringify(observed)}]}]}}
  const calls = mockOpenAI(t,reply)
  const saved = await connectGPT(client,{model,key,persist:false,reasoningEffort:'low'})
  const reader = gptReader(client,saved.session)
  const result = await observe(photo,{view:'lower'},reader)
  assert.equal(result.source,'GPT-5.4 mini · 思考强度 低')
  assert.deepEqual(result.suggestions,{visibleLower:8,cusp:'step',tiny:'minute',coronoid:'square'})
  assert.deepEqual(propose({incisors:1},[result]).auto,{cusp:'step',coronoid:'square'})
  const {url,options,body} = calls[0]
  assert.equal(url,'https://api.openai.com/v1/responses')
  assert.equal(options.headers.Authorization,'Bearer '+key)
  assert.equal(body.model,model)
  assert.deepEqual(body.reasoning,{effort:'low'})
  assert.equal(body.store,false)
  assert.equal(body.text.format.strict,true)
  assert.equal(body.input[0].content[1].image_url,photo)
  assert.equal(body.input[0].content[1].type,'input_image')
  assert.equal((await observe(photo,{view:'lower',session:saved.session})).source,'汇报参考图匹配')
  assert.equal(calls.length,1)
  reply.body.status='incomplete'
  await assert.rejects(observe(photo,{},reader),/完整的观察结果/)
  reply.status=401
  reply.body={error:{message:key}}
  await assert.rejects(connectGPT(client,{model,session:saved.session,test:true}),error=>error.message.includes('API Key') && !error.message.includes(key))
  assert.equal(gptStatus(client).session,saved.session)
  assert.ok(!('reasoning' in calls.at(-1).body))
  assert.notEqual(calls.at(-1).body.input[0].content[1].image_url,photo)
  removeKey(client,saved.session)
})
