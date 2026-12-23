import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import https from 'node:https'
import { pictures } from './fixtures.mjs'

const directory=mkdtempSync(join(tmpdir(),'talpidae-chat-'))
process.env.TALPIDAE_DATA_DIR=directory
process.env.HTTPS_PROXY='http://127.0.0.1:1'
const { chatTurn,photoClues }=await import('../chat.mjs')
const { configureChat,chatStatus,listChatModels }=await import('../chat-provider.mjs')
test.after(()=>rmSync(directory,{recursive:true,force:true}))

test('本地对话累积地点、属和尺度，单位纠正时保留其他线索',async ()=>{
  const first=await chatTurn('local',{message:'四川采集'})
  const second=await chatTurn('local',{message:'已知长吻鼹属',facts:first.facts})
  assert.equal(second.facts.genus,'Euroscaptor')
  assert.equal(second.result.ties,2)
  const third=await chatTurn('local',{message:'GLS 37.4 mm',facts:second.facts})
  assert.equal(third.result.candidates[0].name,'Euroscaptor grandis')
  assert.match(third.answer,/参考值/)
  assert.ok(third.result.sources.zem)
  const amended=await chatTurn('local',{message:'头骨最大长改为 3.12 cm',facts:third.facts})
  assert.equal(amended.facts.location,'四川')
  assert.equal(amended.result.candidates[0].name,'Euroscaptor longirostris')
  const lookup=await chatTurn('local',{message:'比较一下大长吻鼹和长吻鼹',facts:amended.facts})
  assert.equal(lookup.matches.length,2)
  assert.deepEqual(lookup.facts,amended.facts)
  assert.deepEqual((await chatTurn('local',{message:'你好'})).facts,{})
})

test('图上估测被实测值取代时仅更新相应测量，参考图按需调取',async ()=>{
  const facts={genus:'Euroscaptor',location:'四川',measures:{skull:33,jaw:22},photoFields:['skull','jaw']}
  const updated=await chatTurn('local',{facts,message:'头骨最大长实测 37.4 mm'})
  assert.deepEqual(updated.facts.photoFields,['jaw'])
  assert.equal(updated.facts.measures.skull.value,37.4)
  assert.equal(updated.figures.length,0)
  const guide=await chatTurn('local',{facts:updated.facts,message:'请给出参考图'})
  assert.equal(guide.figures[0].guide,'cusp')
})

test('可见牙冠保留下限，增补完整齿数后重新排序，冲突不覆盖已知线索',async ()=>{
  const partial=await chatTurn('local',{message:'鼩鼹属，单侧可见上颌 9 枚、下颌 8 枚牙冠'})
  assert.deepEqual(partial.facts,{genus:'Uropsilus',visibleUpper:9,visibleLower:8})
  const full=await chatTurn('local',{facts:partial.facts,message:'确认完整单侧上颌10枚，下颌9枚，下门齿两枚'})
  assert.equal(full.result.candidates[0].name,'Uropsilus andersoni')
  await assert.rejects(chatTurn('local',{facts:full.facts,message:'确认完整上颌8枚'}),/可见冠数/)
  assert.equal(full.facts.upper,10)
})

function simulate(t,respond) {
  const calls=[]
  t.mock.method(https,'request',(url,options,callback)=>{
    const request=new EventEmitter()
    request.end=encoded=>{
      const body=encoded===undefined?undefined:JSON.parse(encoded)
      calls.push({url,body,method:options.method})
      const {status=200,payload}=respond(body,calls.length)
      const response=Readable.from([Buffer.from(JSON.stringify(payload))])
      response.statusCode=status
      callback(response)
    }
    return request
  })
  return calls
}

const config={model:'custom-vision',key:'placeholder-long-key',baseURL:'https://model.example.com/api/v1',protocol:'chat',persist:false}

test('不同角度的可见牙冠取同颌下限，冲突形态留待核实，保留手工线索',()=>{
  const observations=[
    {suggestions:{visibleUpper:7,genus:'Uropsilus',form:'shrew'}},
    {suggestions:{visibleUpper:9,form:'digger'}},
    {suggestions:{visibleLower:8,cusp:'step'}},
  ]
  const combined=photoClues({cusp:'gradual'},observations)
  assert.deepEqual(combined.auto,{visibleUpper:9,visibleLower:8})
  assert.match(combined.notes.join(''),/外形特征/)
  assert.match(combined.notes.join(''),/下限/)
  assert.equal(photoClues({upper:8},observations).auto.visibleUpper,undefined)
})

test('补充属名后回查自动牙冠读数，人工复核值仍可用于比对',async ()=>{
  const facts={visibleLower:10}
  const message='已知是鼩鼹属'
  const automatic=await chatTurn('local',{facts,message,suggested:['visibleLower']})
  assert.equal(automatic.facts.visibleLower,undefined)
  assert.match(automatic.warnings[0],/10 枚.*9 枚/)
  assert.equal(automatic.result.dentalOptions.options.length,4)
  assert.equal((await chatTurn('local',{facts,message})).facts.visibleLower,10)
  const revised=await chatTurn('local',{facts,suggested:['visibleLower'],message:'确认完整下颌9枚'})
  assert.equal(revised.facts.lower,9)
  assert.equal(revised.facts.visibleLower,undefined)
  assert.deepEqual(revised.suggested,[])
})

test('整组图片校验通过后才请求模型，超限或错误图片不发送',async t=>{
  const calls=simulate(t,()=>({}))
  const client='chat:invalid-photo'
  const {session}=await configureChat(client,config)
  const input={session,mode:'api',message:'请查看'}
  await assert.rejects(chatTurn(client,{...input,images:[pictures[0],'invalid']}),/图 2/)
  await assert.rejects(chatTurn(client,{...input,images:Array(5).fill(pictures[0])}),/最多可选 4 张/)
  await assert.rejects(chatTurn(client,{...input,images:pictures,image:pictures[0]}),/同一组/)
  assert.equal(calls.length,0)
})
test('公网 IP 支持模型列表及工具调用，获取列表不改变原配置，保留内网地址限制',async t=>{
  const client='chat:public-ip'
  const calls=simulate(t,body=>{
    if (!body) return {payload:{data:[{id:'vision-b'},{id:'vision-a'},{id:'vision-a'},{id:config.key}]}}
    return {payload:{choices:[{message:{tool_calls:[{id:'one',function:{name:'ping',arguments:'{}'}}]}}]}}
  })
  const baseURL='https://1.1.1.1/v1'
  const input={...config,baseURL:baseURL+'/',model:'vision-a',test:true}
  assert.deepEqual(await listChatModels(client,input),{models:['vision-a','vision-b']})
  assert.equal(chatStatus(client).session,'')
  assert.deepEqual(calls[0],{method:'GET',url:baseURL+'/models',body:undefined})
  const saved=await configureChat(client,input)
  assert.equal(saved.baseURL,baseURL)
  assert.equal(calls[1].method,'POST')
  assert.equal(calls[1].url,baseURL+'/chat/completions')
  assert.equal(calls[1].body.model,'vision-a')
  assert.equal(saved.reasoningEffort,'')
  assert.ok(!('reasoning_effort' in calls[1].body) && !('reasoning' in calls[1].body))
  const reuse={...input,session:saved.session,key:''}
  await listChatModels(client,reuse)
  await assert.rejects(listChatModels(client,{...reuse,baseURL:'https://1.1.1.2/v1'}),/重新填写/)
  for (const host of ['127.1','0x7f000001','169.254.169.254','192.168.0.1','172.20.1.1','10.0.0.2','[::1]','224.0.0.1']) {
    await assert.rejects(listChatModels(client,{...input,session:saved.session,baseURL:'https://'+host+'/v1'}),RangeError)
  }
  assert.equal(calls.length,3)
})

test('密钥绑定服务地址，测试失败保留原配置，密钥及上游错误不回显',async t=>{
  const calls=simulate(t,()=>({status:401,payload:{error:{message:config.key}}}))
  const client='chat:changes'
  const saved=await configureChat(client,config)
  assert.equal(calls.length,0)
  const update={...config,key:'',session:saved.session,test:true}
  await assert.rejects(configureChat(client,{...update,baseURL:'https://other.example.org/v1'}),/重新填写/)
  await assert.rejects(configureChat(client,{...update,baseURL:'http://example.org/v1'}),/HTTPS/)
  assert.equal(calls.length,0)
  await assert.rejects(configureChat(client,update),e=>e.message.includes('401') && !e.message.includes(config.key))
  assert.deepEqual(chatStatus(client),saved)
  assert.ok(!JSON.stringify(saved).includes(config.key))
  await assert.rejects(chatTurn('another',{mode:'api',session:saved.session,message:'四川'}),/失效/)
  assert.equal(calls.length,1)
})

test('调整思考强度时沿用密钥，拒绝无效值，测试失败保留当前档位',async t=>{
  const client='chat:effort'
  const calls=simulate(t,()=>({status:400,payload:{error:{param:'reasoning_effort',message:config.key}}}))
  const saved=await configureChat(client,{...config,reasoningEffort:'medium'})
  const update={...config,session:saved.session,key:'',test:true}
  for (const reasoningEffort of [null,[],true,5,'extreme','toString']) {
    await assert.rejects(configureChat(client,{...update,reasoningEffort}),/思考强度/)
  }
  assert.equal(calls.length,0)
  await assert.rejects(configureChat(client,{...update,reasoningEffort:'max'}),
    error=>error.message.includes('模型默认') && !error.message.includes(config.key))
  assert.equal(calls[0].body.reasoning_effort,'max')
  assert.equal(chatStatus(client).reasoningEffort,'medium')
  const reset=await configureChat(client,{...update,test:false,reasoningEffort:''})
  assert.equal(reset.reasoningEffort,'')
})

for (const protocol of ['chat','responses']) {
  test(protocol+' 将裁剪和参考图按调用顺序回传，模型复看后才比对标本',async t=>{
    const messages=[]
    const requests=simulate(t,(body,index)=>{
      const batch=index===1?[
        {name:'crop_image',arguments:JSON.stringify({image:1,region:{x:590,y:435,w:240,h:125},label:'牙列'})},
        {name:'retrieve_reference_image',arguments:JSON.stringify({guide:'teeth'})},
      ]:[{name:'identify_talpidae',arguments:JSON.stringify({visibleUpper:9,upper:10})}]
      const text='**请核对** 牙位。'
      if (protocol==='responses') {
        const output=index===3?[{type:'message',content:[{type:'output_text',text}]}]:
          batch.map((fn,i)=>({type:'function_call',call_id:'call'+index+i,...fn}))
        return {payload:{status:'completed',output}}
      }
      const message=index===3?{content:text}:{tool_calls:batch.map((fn,i)=>({id:'call'+index+i,type:'function',function:fn}))}
      return {payload:{choices:[{message}]}}
    })
    const client='chat:review-'+protocol
    const {session}=await configureChat(client,{...config,protocol,reasoningEffort:'high'})
    assert.equal(chatStatus(client).reasoningEffort,'high')
    const result=await chatTurn(client,{session,mode:'api',message:'已知是鼩鼹属',images:pictures.slice(0,1)},new AbortController().signal,event=>messages.push(event))
    for (const {body} of requests) {
      assert.equal(body.reasoning_effort,protocol==='chat'?'high':undefined)
      assert.deepEqual(body.reasoning,protocol==='responses'?{effort:'high'}:undefined)
    }
    const second=requests[1].body.messages||requests[1].body.input
    const [crop,guide,feedback]=second.slice(-3)
    assert.equal(JSON.parse(crop.content||crop.output).kind,'crop')
    assert.equal(JSON.parse(guide.content||guide.output).guide,'teeth')
    assert.equal(feedback.role,'user')
    assert.equal(feedback.content.length,3)
    const image=part=>protocol==='chat'?part.image_url.url:part.image_url
    assert.equal(image(feedback.content[1]),result.figures[0].data)
    assert.match(image(feedback.content[2]),/^data:image\/jpeg;base64,/)
    assert.equal(result.facts.upper,undefined)
    assert.deepEqual(result.suggested,['visibleUpper'])
    assert.equal(result.result.dentalOptions.options.length,4)
    assert.deepEqual(messages.filter(m=>m.type==='figure').map(m=>m.figure.kind),['crop','reference'])
    assert.match(result.answer,/\*\*请核对\*\*/)
  })
  test(protocol+' 将多张照片按序放入同一条消息，结合已知标本和本轮文字比对',async t=>{
    const calls=simulate(t,(_,index)=>{
      const tool={name:'identify_talpidae',arguments:JSON.stringify({visibleUpper:9,visibleLower:8,upper:10,lower:9,genus:'Talpa'})}
      const text='请核对图 1 和图 2 的牙位。'
      if (protocol==='responses') {
        const output=index===1?[{type:'function_call',call_id:'joint',...tool}]:[{type:'message',content:[{type:'output_text',text}]}]
        return {payload:{status:'completed',output}}
      }
      const message=index===1?{tool_calls:[{type:'function',id:'joint',function:tool}]}:{content:text}
      return {payload:{choices:[{message}]}}
    })
    const client='chat:multiple-'+protocol
    const {session}=await configureChat(client,{...config,protocol})
    const turn=await chatTurn(client,{session,mode:'api',message:'采集于四川',facts:{genus:'Uropsilus'},images:pictures})
    assert.deepEqual(turn.facts,{genus:'Uropsilus',location:'四川',visibleUpper:9,visibleLower:8})
    assert.equal(turn.steps.filter(step=>step.name==='比对标本').length,1)
    assert.equal(calls.length,2)
    for (const {body} of calls) {
      const users=(body.messages||body.input).filter(item=>item.role==='user')
      assert.equal(users.length,1)
      const [prompt,...parts]=users[0].content
      assert.match(prompt.text,/Uropsilus/)
      assert.match(prompt.text,/采集于四川/)
      assert.deepEqual(parts.map(item=>protocol==='chat'?item.image_url.url:item.image_url),pictures)
    }
  })

  test(protocol+' 对话回传真实档案和比对结果，图像工具无法直接填入完整牙数',async t=>{
    const calls=simulate(t,(_,index)=>{
      const query=index===1?{query:'大长吻鼹'}:{location:'四川',upper:11,genus:'Euroscaptor',measures:{skull:{value:37.4,unit:'mm'}}}
      const tool={name:index===1?'search_talpidae':'identify_talpidae',arguments:JSON.stringify(query)}
      const id='turn'+index
      const text='请核对大长吻鼹。'
      if (protocol==='responses') {
        const output=index<3?[{type:'function_call',call_id:id,...tool}]:[{type:'message',content:[{type:'output_text',text}]}]
        return {payload:{status:'completed',output}}
      }
      const message=index<3?{tool_calls:[{type:'function',id,function:tool}]}:{content:text}
      return {payload:{choices:[{message}]}}
    })
    const client='chat:'+protocol
    const {session}=await configureChat(client,{...config,protocol})
    const image=pictures[0]
    const turn=await chatTurn(client,{message:'四川长吻鼹属，GLS 37.4 mm',session,image,mode:'api'})
    assert.equal(turn.facts.upper,undefined)
    assert.equal(turn.result.candidates[0].name,'Euroscaptor grandis')
    assert.equal(turn.matches[0].name,'Euroscaptor grandis')
    assert.equal(calls.length,3)
    assert.equal(calls[0].url,config.baseURL+(protocol==='chat'?'/chat/completions':'/responses'))
    const messages=calls[2].body.messages || calls[2].body.input
    const results=messages.filter(m=>m.role==='tool'||m.type==='function_call_output')
    assert.equal(results.length,2)
    assert.equal(JSON.parse(results[1].content||results[1].output).candidates[0].cn,'大长吻鼹')
    assert.match(turn.answer,/大长吻鼹/)
  })
}
