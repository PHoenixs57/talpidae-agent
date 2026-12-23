import { catalog, fields, traits, toothFields, scopes } from './knowledge/evidence.mjs'
import { loadKnowledge } from './knowledge/store.mjs'
import { resolvePlace, geographicEvidence } from './geography.mjs'

const visible = {visibleUpper:['可见上颌牙冠',12],visibleLower:['可见下颌牙冠',12]}
const counts = {...toothFields,...visible}
export const genera = Object.fromEntries(catalog.map(t=>[t.genus,t.genusCn]))
const own = (obj,key) => Object.hasOwn(obj,key)
const invalid = message => {throw new RangeError(message)}
const record = value=>value!==null && typeof value==='object' && !Array.isArray(value)
const rounded = n=>Math.round(n*100)/100
const same = (a,b)=>Math.abs(a-b)<0.00001
const label = t=>t.cn&&!t.provisional?t.cn:t.name
export const range = (min,max)=>same(min,max)?String(rounded(min)):rounded(min)+'–'+rounded(max)

function validateNumber(value,min,max,field) {
  if (typeof value!=='number'||!Number.isFinite(value)||value<min||value>max) invalid('请核对'+field+'的数值。')
  return value
}
function measurement(key,raw) {
  if (!own(fields,key)) invalid('未识别的测量指标 '+key)
  const [title,base]=fields[key]
  const unit=record(raw)?raw.unit??base:base
  const value=record(raw)?raw.value:raw
  const list=Array.isArray(value)?value:[value]
  if (!list.length||list.length>12) invalid('请提供 1 至 12 个'+title+'测量值。')
  if (unit!==base&&!(base==='mm'&&unit==='cm')) invalid(title+'的单位有误。')
  const values=list.map(n=>validateNumber(n,key==='elevation'?-500:0.001,key==='elevation'?9000:100000,title)*(unit==='cm'?10:1))
  const min=Math.min(...values), max=Math.max(...values)
  return {min,max,mean:rounded(values.reduce((a,b)=>a+b,0)/values.length),unit:base,values:values.map(rounded)}
}
export function normalize(input) {
  if (!record(input)) invalid('请提供标本信息。')
  const allowed=['genus','scope','location','latitude','longitude','measures','photoFields','specimen',...Object.keys(counts),...Object.keys(traits)]
  for (const key of Object.keys(input)) if (!allowed.includes(key)) invalid('未识别的输入字段 '+key)
  const {scope='report',genus='',location='',measures={},specimen='',photoFields=[]}=input
  if (typeof scope!=='string'||!own(scopes,scope)) invalid('请选择检索范围。')
  if (typeof genus!=='string'||(genus&&!own(genera,genus))) invalid('未知属名。')
  if (typeof location!=='string'||location.length>160||typeof specimen!=='string'||specimen.length>100) invalid('请检查地点及标本编号。')
  if (!record(measures)||!Array.isArray(photoFields)||photoFields.some(k=>typeof k!=='string'||!own(measures,k))) invalid('请检查测量项目。')
  const obs={scope,genus,location:location.trim(),specimen:specimen.trim(),measures:{},photoFields}
  if (input.latitude!==undefined||input.longitude!==undefined) {
    obs.latitude=validateNumber(input.latitude,-90,90,'纬度')
    obs.longitude=validateNumber(input.longitude,-180,180,'经度')
  }
  for (const [key,raw] of Object.entries(measures)) obs.measures[key]=measurement(key,raw)
  for (const [key,[title,max]] of Object.entries(counts)) {
    if (input[key]===undefined) continue
    if (!Number.isInteger(input[key])) invalid(title+'必须为整数。')
    obs[key]=validateNumber(input[key],1,max,title)
  }
  for (const [key,[title,values]] of Object.entries(traits)) {
    if (input[key]===undefined) continue
    if (typeof input[key]!=='string'||!own(values,input[key])) invalid(title+'取值有误。')
    obs[key]=input[key]
  }
  if (obs.total && (obs.total%2 || (obs.upper && obs.lower && (obs.upper+obs.lower)*2!==obs.total))) invalid('完整齿式的上下颌单侧齿数之和乘二应等于全口齿数。请核对缺齿或受损牙列。')
  if (obs.incisors && obs.tiny && ((obs.tiny==='minute'&&obs.incisors<2)||(obs.tiny==='absent'&&obs.incisors!==1))) invalid('第二下门齿的描述与下门齿数量冲突。')
  if (obs.visibleUpper>obs.upper || obs.visibleLower>obs.lower) invalid('可见冠数超过了对应颌的完整牙数。')
  if ((obs.incisors||0)+(obs.lowerPremolars||0)>obs.lower || obs.upperPremolars>obs.upper) invalid('分项齿数超过了单侧总数。')
  return obs
}

function measureEvidence(item,obs) {
  const evidence=[]
  for (const [key,m] of Object.entries(obs.measures)) {
    const ref=item.measures[key]
    if (!ref) continue
    const [name,unit]=fields[key]
    const distance=Math.max(0,ref.min-m.max,m.min-ref.max)
    const delta=distance/Math.max((ref.min+ref.max)/2,1)
    const point=ref.min===ref.max
    const photo=obs.photoFields.includes(key)
    const text=range(m.min,m.max)+' '+unit+(m.values.length>1?'，均值 '+m.mean+' '+unit:'')
    const sample=(ref.n?'（n = '+ref.n+'）':'')+(ref.note?'，'+ref.note:'')
    const difference = (m.min>ref.max?'高于':'低于') + (point?'参考值':m.min>ref.max?'参考上限':'参考下限')
    const within=m.min>=ref.min&&m.max<=ref.max
    const wide=(m.max-m.min)/Math.max(0.1,m.mean)>0.2
    let score,kind,comparison
    if (delta===0) {
      score=within?3:2
      kind='support'
      comparison=point?'包含参考点值':within?'落在已报道区间内':'与已报道区间有重叠'
    } else if (delta<=0.05) {
      score=2.5*(1-delta/0.075)
      kind='support'
      comparison=difference+' '+rounded(distance)+' '+unit
    } else {
      score=delta<=0.1?-0.6:delta<=0.2?-1.5:-3
      kind='conflict'
      comparison=difference+' '+rounded(distance)+' '+unit
    }
    if (distance>0 && m.min!==m.max) {
      const meanDistance = Math.max(ref.min-m.mean,m.mean-ref.max)
      comparison=(m.min>ref.max?'最小值':'最大值')+comparison+'，均值'+difference+' '+rounded(meanDistance)+' '+unit
    }
    if (wide || key==='elevation') score*=0.45
    if (point) score*=0.8
    if (photo) score*=0.75
    evidence.push({group:'尺度',field:key,title:name,source:ref.source,score,kind,
      detail:(photo?'图上估计 ':'观测 ')+text+'，'+comparison+'。参考'+(point?'值 ':'范围 ')+range(ref.min,ref.max)+' '+unit+sample+'。',
      comparison:{...m,reference:ref}})
  }
  return evidence
}

function dentalEvidence(item,obs) {
  const t=item.teeth
  if (!t) return []
  const evidence=[]
  const inferred=obs.tiny==='absent'?1:undefined
  for (const [key,[title]] of Object.entries(toothFields)) {
    const value=obs[key]??(key==='incisors'?inferred:undefined)
    const target=t.counts[key]
    if (!value||!target) continue
    if (key==='total'&&obs.upper&&obs.lower) continue
    const score=key==='incisors'?3.6:key==='total'?3:2.5
    const agrees=target===value
    const calculated=key==='total' && t.derivedTotal
    const source=t.overrides?.[key] || calculated || t.source
    const confirmed=t.overrides?.[key] || (calculated && t.overrides.upper && t.overrides.lower)
    const genusLevel=t.genusLevel && !confirmed
    const weight=genusLevel?0.35:t.limited && !confirmed?0.8:1
    const basis=genusLevel?'属级典型':t.limited && !confirmed?'典型':'参考'
    const method=calculated?'按上下颌单侧齿数之和乘二推算。':''
    evidence.push({group:'齿式',title,field:key,kind:agrees?'support':'conflict',
      score:(agrees?score:-score*1.8)*weight,
      source,
      detail:'观测 '+value+' 枚，'+basis+'齿式为 '+target+' 枚。'+method+(genusLevel?'物种级记录待核实。':'')})
  }
  for (const [key,side] of [['visibleUpper','upper'],['visibleLower','lower']]) {
    if (!obs[key]||obs[side]||!t.counts[side]) continue
    const n=t.counts[side],tooMany=obs[key]>n
    evidence.push({group:'图像',title:visible[key][0],field:key,source:t.overrides?.[side]||t.source,
      kind:tooMany?'conflict':'uncertain',score:tooMany?-2:0,
      detail:'可见至少 '+obs[key]+' 枚，参考单侧共 '+n+' 枚。'+(tooMany?'请核对视角及重复计数。':'可见数仅为下限，需确认完整牙列。')})
  }
  return evidence
}

function traitEvidence(item,obs) {
  const results=[]
  for (const [key,[title,choices]] of Object.entries(traits)) {
    if (!obs[key]||obs[key]==='absent') continue
    let target=item.traits[key]
    if (key==='tiny' && item.teeth?.counts.incisors===1 && !target) {
      target={value:'absent',source:item.teeth.overrides?.incisors || item.teeth.source}
    }
    if (!target) continue
    const agrees=obs[key]===target.value
    let score= key==='form' ? (target.value==='star'?7:2.6) : key==='cusp'?3.5:2
    if (key==='tiny'&&obs.incisors) score*=0.2
    results.push({group:'形态',field:key,title,source:target.source,kind:agrees?'support':'conflict',
      score:agrees?score:-score,detail:agrees?'符合记录的“'+choices[target.value]+'”。':'观察为“'+choices[obs[key]]+'”，参考为“'+choices[target.value]+'”。'})
  }
  return results
}

function compare(item,obs,place) {
  const evidence=[]
  const geo=geographicEvidence(item,place)
  if (geo) evidence.push({group:'地理',field:'location',title:'采集地',...geo})
  evidence.push(...measureEvidence(item,obs),...dentalEvidence(item,obs),...traitEvidence(item,obs))
  const sums={}
  for (const row of evidence) {
    row.score=rounded(row.score)
    sums[row.group]=(sums[row.group]||0)+row.score
  }
  // Bound correlated evidence so repeated measurements do not dominate independent characters.
  const score=rounded(Object.values(sums).reduce((sum,val)=>sum+Math.max(-8,Math.min(8,val)),0))
  const supports=evidence.filter(e=>e.kind==='support')
  const conflicts=evidence.filter(e=>e.kind==='conflict')
  const groups=[...new Set(supports.map(e=>e.group))]
  const missing=[]
  for (const key of Object.keys(obs.measures)) if (!item.measures[key]) missing.push(fields[key][0])
  for (const [key,[name]] of Object.entries(toothFields)) if (obs[key]&&!item.teeth?.counts[key]) missing.push(name)
  for (const [key,[name]] of Object.entries(traits)) if (obs[key]&&!evidence.some(e=>e.field===key)&&!(key==='tiny'&&obs.tiny==='absent')) missing.push(name)
  if ((obs.location||obs.latitude!==undefined)&&!geo) missing.push('分布')
  return {name:item.name,cn:item.cn,genus:item.genus,origin:item.origin,sheetRow:item.sheetRow,mdd:item.mdd,
    provisional:!!item.provisional,formula:item.teeth?.formula,notes:item.notes,score,evidence,missing,groups,
    supports:supports.length,conflicts:conflicts.length}
}

function questions(obs,ranked,place) {
  const next=[]
  const add=(field,text)=>next.push({field,text})
  const conflict=ranked[0]?.evidence.find(item=>item.kind==='conflict')
  if (conflict) add(conflict.field,'优先复核'+conflict.title+'。它与'+label(ranked[0])+'的记录有冲突。')
  const leaders=ranked.filter(r=>r.score===ranked[0]?.score)
  const focus=obs.genus||(leaders.length&&leaders.every(r=>r.genus===leaders[0].genus)?leaders[0].genus:null)
  if (obs.visibleUpper&&!obs.upper) {
    add('upper',focus==='Uropsilus' && obs.visibleUpper===9
      ? '上颌单侧已见 9 枚。放大前臼齿区，检查小齿和牙槽，确认完整牙列有 9 枚还是 10 枚。'
      : '请确认上颌同侧完整齿数，检查缺失、小齿和牙槽。')
  }
  if (obs.visibleLower&&!obs.lower) {
    add('lower',focus==='Uropsilus' && obs.visibleLower===8
      ? '下颌单侧已见 8 枚。检查门齿和前臼齿区，核对是否还有一枚被遮挡的牙或空牙槽。'
      : '放大下颌前端，确认是否有被遮挡的小牙或空牙槽。')
  }
  if (focus==='Uropsilus'||obs.tiny==='minute') {
    if (!obs.upper&&!obs.visibleUpper) add('upper','上颌单侧是 9 枚还是 10 枚？这能区分等齿鼩鼹和安德森鼩鼹。')
    if (!obs.incisors&&!obs.tiny) add('incisors','下颌单侧有 1 枚还是 2 枚门齿？注意 i2 可能极小。')
    if (!obs.lower&&!obs.visibleLower) add('lower','请确认下颌单侧完整牙列为 8 枚还是 9 枚。')
  }
  if (focus==='Euroscaptor') {
    if (!obs.cusp) add('cusp','观察下颌侧面。p2、p3 等高后 p4 陡增，还是从 p2 到 p4 逐渐升高？')
    if (!obs.measures.skull) add('skull','按第一枚上门齿前缘至枕部最后端，补测头骨最大长（GLS）。')
  }
  if (!place.country && conflict?.field!=='location') add('location','补充采集地点，优先填写省区、山系或经纬度。')
  if (!obs.genus && !obs.form) add('form','若有整体彩照，核对吻端、前掌、耳廓和尾部外形。')
  const discriminators=[]
  const shortlist=leaders.length>1 ? leaders : ranked.slice(0,Math.max(2,Math.min(8,ranked.filter(r=>r.score>=ranked[0]?.score-3).length)))
  for (const [key,[title]] of Object.entries({...toothFields,...traits,...fields})) {
    if (obs[key]||obs.measures[key]||next.some(q=>q.field===key)) continue
    if (key==='total' && obs.upper && obs.lower) continue
    if ((key==='incisors' && obs.tiny==='absent') || (key==='tiny' && obs.incisors===1)) continue
    const known=shortlist.map(r=>r.item.teeth?.counts[key]??r.item.traits[key]?.value??r.item.measures[key]?.min).filter(n=>n!==undefined)
    const different=new Set(known).size
    if (different>1) discriminators.push({field:key,text:'优先补充'+title+'，前列候选在这项记录上存在差异。',value:different*known.length})
  }
  discriminators.sort((a,b)=>b.value-a.value)
  next.push(...discriminators.map(({field,text})=>({field,text})))
  if (!next.length) add('genus','请复核属级归属及标本完整度，必要时对照模式材料或分子数据。')
  return next.slice(0,3)
}

// Follow the report's key with the same evidence used for ranking. Unknown
// tooth counts stay unassessed. Visible crowns alone cannot choose a branch.
function uropsilusKey(obs, evaluated) {
  if (obs.genus !== 'Uropsilus') return
  const steps = []
  const sources = new Set(['report'])
  const fields = []
  function check(title, keys) {
    fields.push(...keys)
    const matches = []
    const missing = []
    for (const species of evaluated) {
      const evidence = species.evidence.filter(ev => fields.includes(ev.field))
      for (const row of evidence) sources.add(row.source)
      if (evidence.some(ev => ev.kind === 'conflict')) continue
      if (evidence.length < fields.length) missing.push(species.name)
      else matches.push(species)
    }
    let detail = matches.length + ' 种吻合'
    if (matches.length && matches.length <= 2) detail += '（' + matches.map(label).join('、') + '）'
    if (missing.length) detail += '，另有 ' + missing.length + ' 种缺资料'
    steps.push({title, detail, matches:matches.map(t => t.name), missing})
  }
  if (obs.upper && obs.lower) {
    check('单侧上 ' + obs.upper + '、下 ' + obs.lower + ' 枚', ['upper','lower'])
  } else {
    for (const field of ['upper','lower','total']) {
      if (obs[field]) check(toothFields[field][0] + ' ' + obs[field] + ' 枚', [field])
    }
  }
  const incisors = obs.incisors ?? (obs.tiny === 'absent' ? 1 : undefined)
  if (incisors) check('单侧下门齿 ' + incisors + ' 枚', ['incisors'])
  if (obs.tiny === 'minute') check('第二下门齿极小', ['tiny'])
  if (steps.length) return {title:'鼩鼹属齿式逐步核对', steps, sources:[...sources]}
}

// Enumerate compatible complete rows without treating any of them as observed.
// Only dental findings constrain this view. Locality and size still rank separately.
function incompleteDentition(obs, evaluated) {
  if (obs.genus !== 'Uropsilus') return
  if (obs.upper && obs.lower) return
  const visibleOnly = (obs.visibleUpper && !obs.upper) || (obs.visibleLower && !obs.lower)
  const hasDentalInput = obs.tiny || Object.keys(toothFields).some(key => obs[key])
  if (hasDentalInput && !visibleOnly) return
  const groups = new Map()
  const sources = new Set(['report'])
  const missing = []
  for (const candidate of evaluated) {
    const observations = candidate.evidence.filter(e => e.group==='齿式' || e.group==='图像' || e.field==='tiny')
    if (observations.some(e => e.kind==='conflict')) continue
    const teeth = candidate.item.teeth
    const {upper, lower, incisors} = teeth?.counts || {}
    if (!upper || !lower || !incisors) {
      missing.push(candidate.name)
      continue
    }
    for (const key of ['upper','lower','incisors']) sources.add(teeth.overrides?.[key] || teeth.source)
    for (const row of observations) sources.add(row.source)
    const description = '上 '+upper+'、下 '+lower+' 枚，单侧下门齿 '+incisors+' 枚'
    if (!groups.has(description)) groups.set(description,{upper,lower,incisors,description,species:[]})
    groups.get(description).species.push({name:candidate.name, label:label(candidate)})
  }
  const options = [...groups.values()].sort((a,b) => a.upper-b.upper || a.lower-b.lower || b.incisors-a.incisors)
  if (!options.length) return
  const title = visibleOnly ? '待核对的完整齿式' : '鼩鼹属齿式检索表'
  const instruction = visibleOnly
    ? '按单侧可见牙冠下限和已确认的牙位列出可能组合。请逐项核对完整牙列。'
    : '表中列出当前名录的参考齿数。请先核对同侧上下颌牙列，再查看下门齿。'
  const note = instruction + (missing.length ? '另有 '+missing.length+' 种缺少可比齿式。' : '')
  return {title, note, options, missing, sources:[...sources]}
}

// Contrast the two Sichuan taxa from the report using the active references,
// including local expert updates. This comparison never changes the ranking.
function sichuanComparison(obs,place,evaluated) {
  if (place.area!=='四川' || obs.genus!=='Euroscaptor') return
  const pair=['Euroscaptor grandis','Euroscaptor longirostris'].map(name=>evaluated.find(t=>t.name===name))
  if (!pair.every(Boolean)) return
  const rows=pair.map(candidate=>{
    const {measures,traits:characters}=candidate.item
    const {min,max,n,source}=measures.skull
    const {value,source:traitSource}=characters.cusp
    return {
      name:candidate.name, cn:candidate.cn,
      skull:range(min,max)+' mm'+(n?'（n = '+n+'）':''),
      cusp:traits.cusp[1][value],
      sources:[source,traitSource],
    }
  })
  let conclusion='两种在四川都有记录。可用头骨最大长与下前臼齿高度进一步区分。'
  const supported=field=>pair.filter(t=>t.evidence.some(e=>e.field===field && e.kind==='support'))
  const skull=supported('skull')
  const cusp=supported('cusp')
  if (skull.length===1 && cusp.length===1 && skull[0]!==cusp[0]) {
    conclusion='颅长支持'+label(skull[0])+'，下前臼齿形态支持'+label(cusp[0])+'。请复核比例尺、测量端点和牙尖磨损。'
  } else if (skull.length===1 && !obs.cusp) {
    conclusion='颅长更接近'+label(skull[0])+'。请核对 p2 至 p4 的牙尖高度变化。'
  } else if (skull.length===1 && skull[0]===cusp[0]) {
    conclusion='颅长与牙尖高度均支持'+label(skull[0])+'。还需对照更多当地标本。'
  } else if (cusp.length===1) {
    conclusion='下前臼齿形态支持'+label(cusp[0])+'，请结合头骨最大长复核。'
  }
  return {title:'四川两种长吻鼹对照',rows,conclusion}
}

function verifyScale(obs,pool) {
  for (const [key,m] of Object.entries(obs.measures)) {
    if (m.unit!=='mm') continue
    const refs=pool.map(t=>t.measures[key]).filter(Boolean)
    if (!refs.length) continue
    const low=Math.min(...refs.map(r=>r.min))
    const high=Math.max(...refs.map(r=>r.max))
    const excessive=m.min>high*3
    const tiny=m.max<low/3
    if ((tiny||excessive)&&refs.some(r=>{
      const converted=m.mean*(tiny?10:0.1)
      return converted>=r.min*0.8 && converted<=r.max*1.2
    })) return key
  }
}

export function identify(input, {knowledge=loadKnowledge()}={}) {
  const obs=normalize(input)
  const place=resolvePlace(obs.location,obs.latitude,obs.longitude)
  const hasInfo=obs.genus||obs.location||obs.latitude!==undefined||Object.keys(obs.measures).length||
    Object.keys({...counts,...traits}).some(k=>obs[k])
  if (!hasInfo) invalid('请至少提供一个地点、一项尺度、一个形态特征或已知属。')
  const pool=knowledge.taxa.filter(t=>(obs.scope==='all'||t.origin==='sheet'||(obs.scope==='report'&&t.origin==='report'))&&(!obs.genus||obs.genus===t.genus))
  if (!pool.length) invalid('该属仅收录于扩展名录，请切换检索范围。')
  const evaluated=pool.map(item=>({...compare(item,obs,place),item}))
  evaluated.sort((a,b)=>b.score-a.score||a.conflicts-b.conflicts||a.name.localeCompare(b.name))
  const noEvidence=evaluated.filter(r=>!r.evidence.length)
  const pending=evaluated.filter(r=>r.evidence.length && r.evidence.every(e=>e.kind==='uncertain'))
  const unitCheck=verifyScale(obs,pool)
  const ranked=unitCheck?[]:evaluated.filter(r=>r.supports>0 && r.score>0)
  const compatible=evaluated.filter(r=>!r.conflicts && !r.provisional)
  const show=unitCheck?[]:ranked.length?ranked:compatible
  const lead=ranked[0]
  const ties=lead?ranked.filter(r=>r.score===lead.score):[]
  const notes=[...place.notes]
  if (obs.visibleLower||obs.visibleUpper) notes.push('照片中的可见冠数只提供下限。牙位有遮挡时请保留完整齿数为空。')
  if (obs.tiny==='minute'||(obs.incisors===2 && obs.genus==='Uropsilus')) notes.push('等齿鼩鼹和安德森鼩鼹均可见极小的第二下门齿，需结合上颌单侧齿数判断。')
  if (obs.scope==='sheet'&&(!obs.genus||obs.genus==='Uropsilus')&&((obs.upper===9&&obs.lower===9)||obs.tiny==='minute'||obs.total===36)) {
    notes.push('等齿鼩鼹（Uropsilus aequodonenia）在原始名录外，可切换至汇报补充范围核对。')
  }
  if ((obs.genus==='Uropsilus'||lead?.genus==='Uropsilus')) notes.push('鼩鼹属检索表仅覆盖已有齿式记录的种，近年修订类群仍需核查。')
  if (obs.photoFields.length) notes.push('照片估测值按较低权重使用。比例尺需与测量部位共面，图像边框尺寸须核对解剖端点。')
  if (Object.values(obs.measures).some(m=>(m.max-m.min)/Math.max(m.mean,0.1)>0.2)) notes.push('同一指标的多次测量差异较大，请核对单位、标本和测量端点。')
  if (evaluated.some(r=>r.conflicts) && !lead) notes.push('现有证据不足以支持首选，请检查候选的冲突项和资料缺口。')
  if (lead?.provisional) notes.push('优先记录为暂定标签，只能作为待查材料。')
  const uncertain=!lead || lead.score<=0 || lead.conflicts>0 || lead.provisional
  const grade=unitCheck?'核对单位':!lead?'证据不足':uncertain?'存在冲突':ties.length>1?'并列待查':lead.groups.length<2?'单类证据':'多项支持'
  let summary
  if (unitCheck) summary=fields[unitCheck][0]+'换算为 '+obs.measures[unitCheck].mean+' mm，与当前范围内的参考量值相差约一个数量级。请先检查厘米与毫米。'
  else if (!lead) summary=compatible.length?'当前有 '+compatible.length+' 条记录可继续核对，尚缺少能区分物种的正向证据。':'现有信息与可比记录均有冲突，请核对单位或牙位。'
  else if (ties.length>1) summary=ties.length+' 个候选同分，'+(uncertain?'前列记录有冲突，请先复核观测。':'当前线索无法区分它们。')
  else if (uncertain) {
    const conflict=lead.evidence.filter(e=>e.kind==='conflict').map(e=>e.title).join('、')
    summary=label(lead)+'有部分吻合的记录，请复核'+(conflict||'暂定标签')+'后再判断。'
  }
  else {
    const second=ranked[1]
    const runnerUp=second && second.score!==ranked[2]?.score
    summary=lead.groups.join('、')+'支持优先核对'+label(lead)+'。'+(runnerUp?'一并比较'+label(second)+'。':'仍需复核标本。')
  }
  const suggestions=unitCheck?[{field:unitCheck,text:'请核对'+fields[unitCheck][0]+'。切换单位会保留实际长度，请按当前单位重新输入。'}]:questions(obs,show,place)
  const refs=new Set(['sheet','report'])
  const dentalKey = uropsilusKey(obs, evaluated)
  const dentalOptions = incompleteDentition(obs, evaluated)
  for (const key of dentalOptions?.sources || []) refs.add(key)
  const comparison=unitCheck?undefined:sichuanComparison(obs,place,evaluated)
  for (const row of comparison?.rows||[]) for (const key of row.sources) refs.add(key)
  if (place.country) refs.add('mdd')
  if (obs.latitude!==undefined) refs.add('geo')
  if (obs.genus==='Uropsilus'||lead?.genus==='Uropsilus') refs.add('revision')
  if (obs.tiny==='minute'||obs.incisors===2) refs.add('liu')
  for (const candidate of evaluated) {
    for (const ev of [...candidate.evidence,...candidate.notes]) refs.add(ev.source)
  }
  const trace=[
    {title:'检索范围',detail:scopes[obs.scope]+' · '+(obs.genus||'全部属')+'，计 '+pool.length+' 条。'},
    {title:'地点匹配',detail:place.label||'无可用地点。'},
    {title:'尺度核对',detail:Object.entries(obs.measures).map(([k,v])=>fields[k][0]+' '+range(v.min,v.max)+' '+v.unit).join('、')||'无测量值。'},
    {title:'形态与齿式',detail:[...Object.entries(counts).filter(([k])=>obs[k]).map(([k,[name]])=>name+' '+obs[k]),...Object.entries(traits).filter(([k])=>obs[k]).map(([k,[,v]])=>v[obs[k]])].join('、')||'无可比形态。'},
    {title:'综合比对',detail:ranked.length+' 条进入候选，'+noEvidence.length+' 条缺少可比资料。'+
      (pending.length ? '另有 '+pending.length+' 条仅有待核实的线索。' : '')},
  ]
  const clean=({item,...candidate})=>candidate
  return {
    observation:obs,place,grade,summary,notes,trace,suggestions,comparison,dentalKey,dentalOptions,status:'暂定鉴定 · 待专家复核',
    examined:pool.length,ties:ties.length,positive:ranked.length,
    candidates:ranked.map(clean),
    unresolved:ranked.length?[]:show.map(clean),
    others:evaluated.filter(x=>!show.includes(x)).map(clean),
    sources:Object.fromEntries(Array.from(refs,k=>[k,knowledge.references[k]])),
  }
}
