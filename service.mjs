import { propose, imageNotes, pendingResult } from './public/proposals.js'
import { fields, traits, scopes, toothFields, countries, origins } from './knowledge/evidence.mjs'
import { loadKnowledge } from './knowledge/store.mjs'
import { identify, genera } from './agent.mjs'
import { observe, visionStatus } from './vision.mjs'

export const metadata={fields,traits,scopes,toothFields,countries,origins,genera,vision:visionStatus}
export function searchTaxa(query='',limit=80){
  if (typeof query!=='string'||query.length>150||!Number.isInteger(limit)||limit<1||limit>80) throw new RangeError('请检查检索词或返回数量。')
  const q=query.trim().toLowerCase()
  const {taxa,references}=loadKnowledge()
  const matches=taxa.filter(item=>[item.name,item.cn,item.genusCn,item.commonName,...item.aliases||[],
    ...item.countries?.flatMap(c=>[c,countries[c.replace('?','')]])||[],...item.places.map(p=>p.region)]
    .some(s=>s?.toLowerCase().includes(q)))
  matches.sort((a,b)=>Number(b.name.toLowerCase()===q||b.cn===q)-Number(a.name.toLowerCase()===q||a.cn===q))
  const records=matches.slice(0,limit)
  const keys=new Set(['sheet','mdd'])
  for(const r of records) {
    for (const entry of [...Object.values(r.measures),...Object.values(r.traits),...r.places,...r.notes,r.teeth]) {
      if (entry?.source) keys.add(entry.source)
    }
    for (const key of Object.values(r.teeth?.overrides||{})) keys.add(key)
    if (r.teeth?.derivedTotal) keys.add(r.teeth.derivedTotal)
  }
  return {total:matches.length,records,sources:Object.fromEntries(Array.from(keys,k=>[k,references[k]]))}
}

export async function assess(data) {
  if (!data || typeof data!=='object'||Array.isArray(data)) throw new RangeError('请提供标本信息。')
  const {images=[],...input}=data
  if (!Array.isArray(images)||images.length>4) throw new RangeError('每次最多可分析 4 张照片。')
  const observations=[]
  for (const photo of images) {
    if (!photo || typeof photo!=='object') throw new RangeError('请检查照片格式。')
    observations.push(await observe(photo.data,photo))
  }
  if (!observations.length) return identify(input)
  const {auto,disagreements}=propose(input,observations)
  const hasInfo=input.genus || input.location || input.latitude!==undefined || Object.keys(input.measures||{}).length ||
    Object.keys({...traits,...toothFields,visibleLower:1,visibleUpper:1}).some(k=>input[k])
  const result=hasInfo || Object.keys(auto).length ? identify({...input,...auto}) : pendingResult()
  return imageNotes(result,observations,auto,disagreements,metadata)
}
