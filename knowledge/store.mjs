import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { catalog, fields, toothFields, traits, sources } from './evidence.mjs'

const dir = process.env.TALPIDAE_DATA_DIR || fileURLToPath(new URL('../local/',import.meta.url))
const file = join(dir,'expert.json')
const keySet = new Set(['place',...Object.keys(fields),...Object.keys(traits),...Object.keys(toothFields)])
const records = () => existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : []

function cleanText(value,max) {
  if (typeof value!=='string'||!value.trim()||value.length>max) throw new RangeError('请填写有效的记录内容和可追溯的来源。')
  return value.trim()
}
function number(value,field) {
  if (typeof value!=='number'||!Number.isFinite(value)) throw new RangeError('请填写有效的参考值。')
  if (field==='elevation') {
    if (value < -500 || value > 9000) throw new RangeError('海拔参考范围应为 −500 至 9000 m。')
  } else if (value<=0||value>100000) throw new RangeError('参考值须为正数且不超过 100000。')
  return value
}
function check(input) {
  const {name,field}=input
  if (!catalog.some(t=>t.name===name)||!keySet.has(field)) throw new RangeError('请选择已有的物种和指标。')
  const entry={name,field,source:cleanText(input.source,250),note:input.note?cleanText(input.note,400):''}
  if (field==='place') {
    entry.value=cleanText(input.value,40)
  } else if (fields[field]) {
    entry.min=number(input.min,field)
    entry.max=number(input.max??input.min,field)
    if (entry.min>entry.max) throw new RangeError('下限应小于等于上限。')
  } else if (toothFields[field]) {
    entry.value=number(input.value)
    if (!Number.isInteger(entry.value)||entry.value>toothFields[field][1]) throw new RangeError('牙数超出可录入的范围。')
    if (field==='total' && entry.value%2) throw new RangeError('按左右对称的完整牙列录入全口齿数，数值应为偶数。')
  } else {
    if (typeof input.value!=='string'||!Object.hasOwn(traits[field][1],input.value)) throw new RangeError('形态特征值无效。')
    entry.value=input.value
  }
  return entry
}

// The loopback server is the single writer. Synchronous replacement avoids partial reads by MCP clients.
export function updateExpert(input) {
  const list=records()
  if (input.remove) {
    const index=list.findIndex(x=>x.id===input.remove)
    if (index<0) throw new RangeError('已找不到这条记录，请刷新知识库。')
    list.splice(index,1)
  } else {
    const entry=check(input)
    const last=list.findLast(r=>r.name===entry.name && r.field===entry.field && (r.field!=='place'||r.value===entry.value))
    if (last && Object.entries(entry).every(([key,value])=>last[key]===value)) return loadKnowledge()
    list.push({id:randomUUID(),created:new Date().toISOString(),...entry})
  }
  mkdirSync(dir,{recursive:true})
  const temp=join(dir,randomUUID()+'.tmp')
  writeFileSync(temp,JSON.stringify(list,null,2),{encoding:'utf8',flag:'wx'})
  renameSync(temp,file)
  return loadKnowledge()
}

// Rebuild a calculated total from both active jaw records after all edits.
// A new count for one jaw cannot upgrade the evidence for the other jaw.
function reconcileTeeth(item, references) {
  const teeth = item.teeth
  const edits = teeth?.overrides
  if (!edits) return
  const {upper,lower,incisors} = teeth.counts
  if (edits.incisors && incisors===1 && item.traits.tiny?.value==='minute') {
    delete item.traits.tiny
  }
  if (edits.total || !(edits.upper || edits.lower) || !upper || !lower) return
  const id = 'derived-total-' + item.name.replaceAll(' ','-')
  const upperRef = references[edits.upper || teeth.source][0]
  const lowerRef = references[edits.lower || teeth.source][0]
  const total = (upper + lower) * 2
  references[id] = ['全口齿数推算 · 上颌据' + upperRef + '，下颌据' + lowerRef, '',
    '按单侧上下颌之和乘二计算，（' + upper + ' + ' + lower + '）× 2 = ' + total + '。']
  teeth.counts.total = total
  teeth.derivedTotal = id
}

export function loadKnowledge() {
  const entries=records()
  const taxa=structuredClone(catalog)
  const references={...sources}
  for (const entry of entries) {
    const {name,field,value,min,max,id}=entry
    const item=taxa.find(t=>t.name===name)
    if (!item) continue
    const source='expert-'+id
    references[source]=[entry.source,'',entry.note||'本地专家补录']
    if (field==='place') item.places.unshift({region:value,source})
    else if (fields[field]) item.measures[field]={min,max,source,note:entry.note}
    else if (toothFields[field]) {
      item.teeth??={counts:{},source}
      item.teeth.counts[field]=value
      item.teeth.overrides??={}
      item.teeth.overrides[field]=source
      item.teeth.formula='含专家补录，按单项比对'
    } else item.traits[field]={value,source}
  }
  for (const item of taxa) reconcileTeeth(item, references)
  return {taxa, references, entries}
}
