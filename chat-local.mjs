import { resolvePlace } from './geography.mjs'
import { metadata } from './service.mjs'

const genusPairs = Object.entries(metadata.genera).sort((a,b)=>b[1].length-a[1].length)
const names = {
  skull:'颅骨最大长|头骨长|颅长',jaw:'下颌长',body:'体长',weight:'重量',
  hind:'后脚长',upperRow:'上牙列长',lowerRow:'下牙列长',
}
const units = {厘米:'cm',毫米:'mm',克:'g',米:'m'}
const numbers = {'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10,'十一':11,'十二':12}

function measurements(text) {
  const measures={}
  for (const [key,[title,base,code]] of Object.entries(metadata.fields)) {
    const patterns=[title,names[key],code.length>=2?code:''].filter(Boolean).join('|')
    const match=text.match(new RegExp('(?:'+patterns+')[为约是改实测得有更正大=:\\s]{0,12}(-?\\d+(?:\\.\\d+)?)\\s*(厘米|毫米|克|米|mm|cm|g|m)(?![a-z])','i'))
    if (!match) continue
    const unit=units[match[2]] || match[2].toLowerCase()
    if (unit===base || base==='mm' && unit==='cm') measures[key]={value:Number(match[1]),unit}
  }
  return measures
}

function teeth(text,patch) {
  const count='(\\d{1,2}|十一|十二|[一二两三四五六七八九十])'
  for (const [name,complete,visible] of [['上','upper','visibleUpper'],['下','lower','visibleLower']]) {
    const match=text.match(new RegExp('(?:单侧|一侧)?'+name+'(?:颌|牙列|排牙|齿列|齿)(?!骨)(?:的|单侧|一侧|完整|可见|看见|数到|仅|只|有|确认|为|是|牙冠|牙齿|牙|齿|共|\\s|:|：){0,10}'+count+'\\s*(?:枚|颗|个|\\b)'))
    if (!match) continue
    const full=/(确认|完整|齿式)/.test(text) && !/(缺|不确定|可见|看见|数到|牙冠|遮挡)/.test(text)
    patch[full?complete:visible]=numbers[match[1]] || Number(match[1])
  }
  const inc=text.match(new RegExp('下门齿(?:单侧|有|为|共|是|\\s)*'+count+'\\s*[枚颗个]'))
  if (inc && !/可见|疑似|不确定/.test(text)) patch.incisors=numbers[inc[1]] || Number(inc[1])
  if (/(第二下门齿|i2)(很小|极小|特别小)/i.test(text)) patch.tiny='minute'
  if (/p4.{0,6}(陡增|突然增高|明显更高|骤然升高)/i.test(text) && /等高|一样高/.test(text)) patch.cusp='step'
  if (/(p2|前臼齿).{0,16}(逐渐|依次|逐级)(增高|升高)/i.test(text)) patch.cusp='gradual'
  if (/冠突.{0,8}镰/.test(text)) patch.coronoid='sickle'
  if (/冠突.{0,8}方形/.test(text)) patch.coronoid='square'
}

export function extractLocal(message,taxa) {
  const text=message.normalize('NFKC').trim()
  const queries=[]
  const genus=genusPairs.find(([latin,cn])=>text.includes(cn) || new RegExp('\\b'+latin+'\\b','i').test(text))
  let remaining=text.toLowerCase()
  for (const [,cn] of genusPairs) remaining=remaining.replaceAll(cn,' ')
  // A shorter name can be both a suffix of another species and a separate comparison target.
  const names=taxa.flatMap(t=>[t.name,t.cn,...t.aliases||[]].filter(Boolean).map(name=>[name.toLowerCase(),t.name]))
  names.sort(([a],[b])=>b.length-a.length)
  for (const [term,latin] of names) {
    if (!remaining.includes(term)) continue
    if (!queries.includes(latin)) queries.push(latin)
    remaining=remaining.replaceAll(term,' ')
  }
  const patch={}
  const place=resolvePlace(text)
  const lookup=/查查|查询|查一下|检索|分布|区别|差异|有哪些|介绍|比较|资料|多少|对比/.test(text)
  const isSpecimen=/采集|标本|鉴定|已知|候选|实测|测得|毫米|厘米|\d\s*(mm|cm)/i.test(text)
  if (!isSpecimen && (lookup || queries.length)) {
    if (genus && !queries.length) queries.push(genus[0])
    if (!queries.length) {
      const term=place.sites[0]||place.area||text.replace(/(请|帮我|查查|查询|查一下|检索|介绍|分布|资料|[。？?])/g,'').trim()
      if (term) queries.push(term.slice(0,150))
    }
    return {patch,queries:queries.slice(0,4),region:genus && place.area}
  }
  if (genus) {
    const clause=text.split(/[,，。;；？?]/).find(part=>part.includes(genus[1]) || part.toLowerCase().includes(genus[0].toLowerCase()))
    if (!/可能|疑似|不确定|不是|像是|是不是/.test(clause)) patch.genus=genus[0]
  }
  if (place.country && !/地点不确定|不在|不是在/.test(text)) {
    patch.location=[place.area || metadata.countries[place.country],...place.sites].filter(Boolean).join(' ')
  }
  const measures=measurements(text)
  if (Object.keys(measures).length) patch.measures=measures
  teeth(text,patch)
  if (/(吻|鼻).{0,5}(星形|放射状)/.test(text)) patch.form='star'
  if (/前(掌|爪|足).{0,8}(外翻|宽大)/.test(text)) patch.form='digger'
  if (/完整名录|扩展名录|全部物种/.test(text)) patch.scope='all'
  return {patch,queries:queries.slice(0,4)}
}
