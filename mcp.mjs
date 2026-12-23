import { createInterface } from 'node:readline'
import { assess, metadata, searchTaxa } from './service.mjs'
import { observe } from './vision.mjs'

const image={
  type:'object',required:['data'],additionalProperties:false,
  properties:{
    data:{type:'string',description:'一张 PNG、JPEG 或 WebP 的 data URL，最大 8 MB'},
    view:{enum:['upper','lower','skull','animal'],description:'头骨腹面、下颌侧面、其余头骨、动物外形'},
    forceModel:{type:'boolean',description:'忽略汇报参考图匹配，重新调用模型'},
  },
}
const number={type:'number'}
const measures={}
for (const [key,[title,base,code]] of Object.entries(metadata.fields)) {
  const value={oneOf:[number,{type:'array',items:number,minItems:1,maxItems:12}]}
  measures[key]={description:title+'（'+code+'），默认单位 '+base,
    oneOf:[...value.oneOf,{type:'object',required:['value'],properties:{value,unit:{enum:base==='mm'?['mm','cm']:[base]}}}]}
}
const properties={
  genus:{enum:Object.keys(metadata.genera),description:'已知属名，未知时省略'},
  scope:{enum:Object.keys(metadata.scopes),description:'report 原表和汇报补充，sheet 原表，all 扩展至 MDD'},
  location:{type:'string',description:'采集地点，可用中文、英文'},
  latitude:{type:'number',minimum:-90,maximum:90},longitude:{type:'number',minimum:-180,maximum:180},
  specimen:{type:'string'},measures:{type:'object',properties:measures,additionalProperties:false},
  photoFields:{type:'array',items:{enum:Object.keys(measures)},description:'来自图像估计的测量字段名'},
  images:{type:'array',items:image,maxItems:4},
  visibleUpper:{type:'integer',description:'已核对的上颌单侧可见牙冠数下限'},
  visibleLower:{type:'integer',description:'已核对的下颌单侧可见牙冠数下限'},
}
for (const [name,[title,max]] of Object.entries(metadata.toothFields)) properties[name]={type:'integer',description:title,minimum:1,maximum:max}
for (const [name,[title,values]] of Object.entries(metadata.traits)) properties[name]={enum:Object.keys(values),description:title+' '+JSON.stringify(values)}
const tools=[
  {name:'search_talpidae',description:'检索鼹科物种档案、原名录行号、齿式、测量参考与出处。',inputSchema:{type:'object',properties:{query:{type:'string'},limit:{type:'integer',minimum:1,maximum:80}},additionalProperties:false}},
  {name:'observe_talpidae',description:'从照片提取待复核的可见特征，完整齿数须经确认。',inputSchema:image},
  {name:'identify_talpidae',description:'按地点、尺寸、照片和齿式推理，返回暂定候选、支持与冲突、来源及补证建议。',inputSchema:{type:'object',properties,additionalProperties:false}},
]
const serverInfo={name:'talpidae',version:'1.0.0'}
const capabilities={tools:{listChanged:false}}
async function call(name,args){
  if (name==='search_talpidae') return searchTaxa(args.query,args.limit??8)
  if (name==='observe_talpidae') return observe(args.data,args)
  if (name==='identify_talpidae') {
    const result=await assess(args)
    const candidates=result.candidates.slice(0,Math.max(result.ties,6))
    const ids=new Set(['sheet','report','mdd','revision','liu','geo'])
    for (const key of result.dentalKey?.sources || []) ids.add(key)
    for (const key of result.dentalOptions?.sources || []) ids.add(key)
    for (const row of result.comparison?.rows||[]) for (const key of row.sources) ids.add(key)
    for (const c of candidates) for (const ev of [...c.evidence,...c.notes]) ids.add(ev.source)
    return {
      ...result, candidates,
      additionalCandidates:result.candidates.slice(candidates.length).map(t=>t.name),
      unresolved:result.unresolved.map(t=>t.name),
      others:result.others.map(t=>t.name),
      sources:Object.fromEntries(Object.entries(result.sources).filter(([k])=>ids.has(k)))
    }
  }
  throw new RangeError('未知工具。')
}

const send=data=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...data})+'\n')
for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
  let request
  try { request=JSON.parse(line) } catch { send({id:null,error:{code:-32700,message:'JSON 格式错误'}}); continue }
  if (request?.jsonrpc!=='2.0'||typeof request.method!=='string') {
    send({id:null,error:{code:-32600,message:'无效请求'}})
    continue
  }
  const {id,method,params={}}=request
  if (id===undefined) continue
  if (method==='initialize') {
    const protocols=['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
    const protocolVersion=protocols.includes(params?.protocolVersion)?params.protocolVersion:protocols[0]
    send({id,result:{protocolVersion,serverInfo,capabilities}})
  } else if (method==='server/discover') {
    send({id,result:{supportedVersions:['2026-07-28'],serverInfo,capabilities}})
  } else if (method==='ping') send({id,result:{}})
  else if (method==='tools/list') send({id,result:{tools}})
  else if (method==='tools/call') {
    try {
      const value=await call(params.name,params.arguments??{})
      send({id,result:{content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value}})
    } catch (err) {
      send({id,result:{isError:true,content:[{type:'text',text:err instanceof RangeError?err.message:'请核对输入和本地配置。'}]}})
    }
  } else send({id,error:{code:-32601,message:'未知方法'}})
}
