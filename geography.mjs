import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { countries } from './knowledge/evidence.mjs'

const maps = JSON.parse(gunzipSync(readFileSync(new URL('./knowledge/regions.json.gz',import.meta.url))))
const regions = maps.map(([country,area,zh,code,polygons])=>{
  const bounds = polygons.map(([outer])=>{
    const xs=outer.map(p=>p[0]), ys=outer.map(p=>p[1])
    return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]
  })
  return {country,area,zh,code,polygons,bounds}
})
const placenames={
  四川:{峨眉山:'emei|omei|峨眉|峨嵋',宝兴:'baoxing|moupin|mouping|muping|穆坪',普格:'puge',螺髻山:'luoji',美姑:'meigu',泸定:'luding',九龙县:'jiulong county',岷山:'minshan',王朗:'wanglang',夹金山:'jiajin',松潘:'songpan',川主寺:'chuanzhusi',成都:'chengdu',乐山:'leshan|kiating',雅安:'yaan'},
  云南:{高黎贡山:'gaoligong|高黎贡',独龙江:'dulongjiang',德钦:'deqin',贡山:'gongshan',丽江:'lijiang',玉龙雪山:'yulong',苍山:'diancang',老君山:'laojun',大理:'dali',白马雪山:'baima',宾川:'binchuan',泸水:'lushui',片马:'pianma',景东:'jingdong',昆明:'kunming',永德:'yongde',耿马:'gengma',无量山:'wuliang',怒江:'nujiang',怒山:'nushan',云岭:'yunling'},
  安徽:{佛子岭:'foziling',大别山:'dabie',合肥:'hefei'},
  江西:{黄岗山:'huanggang|黄冈山',武夷山:'wuyi'},
  重庆:{南川:'nanchuan',金佛山:'jinfo'},
  河南:{伏牛山:'funiu',灵宝:'lingbao'},
  贵州:{梵净山:'fanjing'},
  陕西:{宁陕:'ningshan',秦岭:'qinling'},
  海南:{五指山:'wuchi|wuzhi',海口:'haikou',三亚:'sanya'},
  福建:{挂墩:'kuatun|guadun',福州:'fuzhou'},
  西藏:{墨脱:'medog|motuo'},
  台湾:{台湾西部:'western taiwan',玉山:'yushan',南投:'nantou',屏东:'pingtung',花莲:'hualien|花蓮',阿里山:'alishan',垦丁:'kenting'},
  日本:{佐渡:'sado',新潟:'niigata',越后平原:'echigo',本州:'honshu',京都:'kyoto',四国:'shikoku',九州:'kyushu',对马:'tsushima',东京:'tokyo'},
  越南:{番西邦山:'fansipan|番西邦',老街省:'lao cai|lào cai',高平省:'cao bang|cao bằng',永福省:'vinh phuc|vĩnh phúc'},
  马来西亚:{金马仑高原:'cameron highlands'},
}
const alias={
  'United States':['usa','u.s.a.','united states of america','美国本土'],
  'United Kingdom':['uk','britain','england','英格兰','苏格兰'],
  'Czech Republic':['czechia'], China:['prc','中國','中国大陆'],Taiwan:['臺灣','台灣','中国台湾'],
  Myanmar:['burma'], Turkey:['türkiye'], 'Bosnia and Herzegovina':['波斯尼亚和黑塞哥维那'],
}
const match=(text,value)=>{
  if (!value) return false
  if (/[\u3400-\u9fff]/u.test(value)) return text.includes(value)
  const cleaned=value.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  return new RegExp('(?:^|[^a-z])'+cleaned+'(?:$|[^a-z])','i').test(text)
}
function inside([lon,lat],ring){
  let result=false
  for (let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [x,y]=ring[i], [x0,y0]=ring[j]
    if ((y>lat)!==(y0>lat) && lon < (x0-x)*(lat-y)/(y0-y)+x) result=!result
  }
  return result
}
function locate(lat,lon){
  const point=[lon,lat]
  for (const region of regions.toReversed()) {
    if (region.polygons.some(([outer,...holes],index)=>{
      const [west,south,east,north]=region.bounds[index]
      if (lon<west||lon>east||lat<south||lat>north) return false
      return inside(point,outer)&&!holes.some(hole=>inside(point,hole))
    })) return region
  }
}
export function resolvePlace(text='',latitude,longitude) {
  let country,area,code
  const notes=[],sites=[]
  const province = regions.find(r => r.area && r.country==='China' && (match(text,r.zh)||match(text,r.area)))
  const other = regions.find(r => r.area && r.country!=='China' && (match(text,r.area)||match(text,r.zh)) && r.area!=='Georgia')
  const state=province||other
  if (state) ({country,zh:area,code}=state)
  const matches=Object.entries(countries).filter(([en,cn])=>[en,cn,...alias[en]||[]].some(t=>match(text,t)))
  if (text.includes('内蒙古')) matches.splice(0,matches.length,['China','中国'])
  if (matches.some(([en])=>en==='Taiwan')) country='Taiwan'
  else if (!country && matches.length) country=matches[0][0]
  if (match(text,'xizang')) {country='China';area='西藏'}
  for (const [parent,places] of Object.entries(placenames)) {
    const parentCountry=Object.keys(countries).find(key=>countries[key]===parent)
    for (const [name,aliases] of Object.entries(places)) {
      // 老街、永福、高平、九龙 are also used outside the recorded localities.
      const hasContext=parentCountry ? country===parentCountry : area===parent
      const shortName=hasContext && /[省县]$/.test(name) && text.trim().endsWith(name.slice(0,-1))
      if (!shortName && !match(text,name) && !aliases.split('|').some(a=>match(text,a))) continue
      if (country && country!==(parentCountry||'China') && !(country==='China' && parentCountry==='Taiwan')) continue
      if (!parentCountry && area && area!==parent) continue
      sites.push(name)
      if (parentCountry) country=parentCountry
      else {country='China';area=parent}
    }
  }
  if (country==='United States' && !code) {
    const postal=regions.find(r=>r.country===country && r.code && text.split(/[\s,\/，]+/).includes(r.code))
    if (postal) { area=postal.zh||postal.area; code=postal.code }
  }
  if (latitude!==undefined) {
    const geo=locate(latitude,longitude)
    if (!geo) notes.push('坐标在离线行政区覆盖之外，请核对采集地点。')
    else if ((country && country!==geo.country)||(area && geo.zh && area!==geo.zh)) {
      notes.push('坐标指向'+countries[geo.country]+geo.zh+'，与文字地点有差异。暂按文字地点检索，请核对。')
    } else {
      country=geo.country
      area=geo.zh||area
      code=geo.code||code
    }
  }
  if (text && !country) notes.push('采集地未匹配到已收录区域，请补国家、省区名或经纬度。')
  const specific=sites.filter(site=>!sites.some(longer=>longer!==site && longer.includes(site)))
  const label=[countries[country],area,...specific].filter(Boolean).join(' · ')
  return {text,country,area,code,sites:specific,label,notes}
}

export function geographicEvidence(item, place) {
  const {country,area,sites,code,text}=place
  const custom = item.places.find(p=>p.source.startsWith('expert-')&&match(text,p.region))
  const site=custom||item.places.find(p=>sites.includes(p.region))
  const region=site||item.places.find(p=>p.region===area)
  if (region) {
    const type=region.source==='mdd'
    return {score:site?4:2.8,kind:'support',source:region.source,detail:region.region+(type?'与模式产地相符，仍需核对实际分布。':'有该种的分布或采集记录。')}
  }
  if (!country || !item.countries) return
  const name=countries[country]
  if (country==='United States' && code && item.states?.includes(code)) {
    return {score:2.8,kind:'support',source:'mdd',detail:(area||code)+'有分布记录。'}
  }
  if (item.countries.includes(country)) {
    return {score:area||sites.length?0.65:1.7,kind:'support',source:'mdd',
      detail:name+'有分布记录。'+(area||sites.length?'目前只匹配到国家或地区层级。':'')}
  }
  if (item.countries.includes(country+'?')) return {score:0.25,kind:'uncertain',source:'mdd',detail:name+'的记录在数据库中带有问号，需核对。'}
  return {score:-2.5,kind:'conflict',source:'mdd',detail:'MDD 暂未收录该种在'+name+'的分布。'}
}
