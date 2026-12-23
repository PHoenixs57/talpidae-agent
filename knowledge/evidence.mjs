import { readFileSync } from 'node:fs'

const json = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
export const catalog = json('catalog.json')
export const countries = json('countries.json')
export const sources = {
  sheet: ['鼹科物种名录', '', '属种对照，保留原表的学名、中文名和暂定标签。'],
  report: ['鼹科鉴定流程', '', '鼩鼹属齿式决策树与四川长吻鼹属比对流程。'],
  mdd: ['Mammal Diversity Database v2.5', 'https://doi.org/10.5281/zenodo.21654811', 'MDD 2026，CC BY 4.0。摘取鼹科的学名、国家和地区、模式产地及标本信息，翻译部分地名。问号表示记录存疑。'],
  geo: ['Natural Earth · 1:50m', 'https://www.naturalearthdata.com/downloads/50m-cultural-vectors/', '行政区边界简化至小数点后四位，用于离线坐标匹配。边界与海岸附近需核对地名。'],
  pan: ['Jones et al. 2009 · PanTHERIA', 'https://www.esapubs.org/Archive/ecol/E090/184/', 'MSW05 版。成年头体长与体重的汇总点值，按 MDD 的旧名关系匹配，仅用于缺少区间的指标。'],
  book: ['Handbook of the Mammals of the World 8 · 2018', 'https://doi.org/10.5281/zenodo.6678191', 'Talpidae 分类条目的体尺与分布。性别分列时取合并最小至最大值，历史分类范围可能变化。'],
  liu: ['刘等 2013 · 鼩鼹亚科一新种', 'https://www.mammal.cn/CN/abstract/abstract2915.shtml', '摘要及齿式比较。安德森鼩鼹和等齿鼩鼹均可有极小的第二下门齿。'],
  hu: ['Hu et al. 2021 · 鼩鼹属检索表', 'https://doi.org/10.24272/j.issn.2095-8137.2020.266', 'Morphological comparison、检索表及图 1F。'],
  ren: ['Ren et al. 2023 · 表 2、图 6', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10724864/#T2', '10 种鼩鼹的外形与颅骨量值。PL 为 profile length，保留原测量口径。'],
  jiang: ['Jiang et al. 2025 · 伏牛山鼩鼹', 'https://doi.org/10.1002/ece3.70928', '鉴别特征与图 6。头体长、尾长、PL 使用样本均值。'],
  kawada: ['Kawada et al. 2009 · 图 2、图 7', 'https://www.kahaku.go.jp/albums/abm.php?d=4650&f=abm00000822.pdf&n=BNMNS_A350202.pdf', '齿式与下颌前臼齿高度分型。部分越南种群后续已拆分，分型只作形态线索。'],
  zem: ['Zemlemerova et al. 2016 · 分类讨论', 'https://doi.org/10.31610/trudyzin/2016.320.2.193', 'E. longirostris lineage 段。USNM 255370 与四川两件 KIZ 标本的 GLS 和产地讨论。'],
  nguyen: ['ZooKeys 1255 · 2025 · 表 4', 'https://doi.org/10.3897/zookeys.1255.161942', '越南 6 种长吻鼹的颅骨和下颌测量，指标定义见附录。'],
  song: ['Song et al. 2025 · 表 1、图 4', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12159532/#T1', '长尾鼹属的外形、齿式、颅骨测量与已报道的海拔范围。'],
  mogera: ['Abramov et al. 2026 · 分类记述', 'https://doi.org/10.15298/rusjtheriol.25.1.03', '缺齿鼹属第 6 至 10 种的地区与体尺。华南缺齿鼹的数值覆盖华南及越南样本。'],
  talpa: ['Anatolian moles · Talpa streetorum', 'https://doi.org/10.1093/zoolinnean/zlad049', '伊朗模式系列。文章使用 T. streetorum，与项目名录的 T. streeti 关联。'],
  jackson: ['Jackson 1915 · 加州标本', 'https://www.biodiversitylibrary.org/search?searchTerm=A%20review%20of%20the%20American%20moles', 'A review of the American moles，S. latimanus occultus 条目，Compton 的 13 件年轻雄性成体。'],
  broad: ['Mammalian Species 666 · p. 3', 'https://doi.org/10.2307/0.666.1', '宽足鼹加州 Mendocino 地区样本的颅长。'],
  nose: ['Catania · 星鼻感受器', 'https://pubmed.ncbi.nlm.nih.gov/10555270/', '星鼻鼹的吻端围绕着 22 个可动的肉质突起。'],
  japan: ['日本山鼹类 · 牙数变异', 'https://www.kahaku.go.jp/research/publication/zoology/download/37_1/BNMNS_A370106.pdf', '白尾鼹和短面鼹的典型齿式，缺齿、增生和融合现象。'],
  north: ['UTEP · 北美兽类齿式表', 'https://www.utep.edu/leb/keys/dentform.htm', '按上、下颌单侧记录。美洲鼩鼹的门齿同源性解释有差异，仅用总齿数。'],
  revision: ['Uropsilus 分类修订 · 2026', 'https://doi.org/10.1016/j.ympev.2026.108652', '扩展名录还收录了近年描述的鼩鼹类群，早期检索表的适用范围有限。']
}

export const fields = {
  skull: ['头骨最大长', 'mm', 'GLS'],
  jaw: ['下颌骨长', 'mm', 'ML'],
  body: ['头体长', 'mm', 'HBL'],
  tail: ['尾长', 'mm', 'TL'],
  weight: ['体重', 'g', 'W'],
  hind: ['后足长', 'mm', 'HF'],
  profile: ['颅全长', 'mm', 'PL'],
  condylo: ['髁基长', 'mm', 'CBL'],
  brain: ['脑颅最大宽', 'mm', 'GNB'],
  upperRow: ['上齿列长', 'mm', 'UTL'],
  lowerRow: ['下齿列长', 'mm', 'LBTR'],
  lowerExclI1: ['下齿列长（除 i1）', 'mm', 'LTR'],
  idGol: ['下齿槽点至下颌角外点', 'mm', 'Id–Gol'],
  p4m3: ['上 P4 至 M3 长', 'mm', 'P4–M3'],
  ear: ['耳长', 'mm', 'EL'],
  interorbital: ['眶间最小宽', 'mm', 'LBO'],
  elevation: ['海拔', 'm', '海拔'],
}
export const toothFields = {
  upper: ['上颌单侧齿数', 12],
  lower: ['下颌单侧齿数', 12],
  incisors: ['单侧下门齿', 3],
  upperPremolars: ['单侧上前臼齿', 5],
  lowerPremolars: ['单侧下前臼齿', 5],
  total: ['全口齿数', 48],
}
export const traits = {
  tiny: ['第二下门齿', {minute: '第二下门齿极小', absent: '确认只有一枚下门齿'}],
  cusp: ['下前臼齿尖高度', {step: 'p2 ≈ p3，p4 突然增高', gradual: 'p2、p3、p4 逐渐增高'}],
  form: ['外形特征', {star: '吻端有放射状肉质突起', shrew: '耳廓明显、前足窄、尾细长', digger: '前掌宽大外翻、外耳隐蔽', aquatic: '吻长扁、后足有蹼、长尾侧扁'}],
  gap: ['上门齿间隙', {yes: 'I1 与 I2 之间有明显间隙', no: 'I1 与 I2 紧密相接'}],
  upperP2: ['上前臼齿尖高度', {high: 'P2 高于 P1 和 P3', equal: 'P1、P2、P3 近似等高'}],
  coronoid: ['下颌冠突形态', {sickle: '顶端尖，向后弯成镰状', square: '冠突高，顶端呈方形'}],
}
export const scopes = {
  report: '原始名录与汇报补充',
  sheet: '仅原始名录',
  all: '扩展至 MDD 鼹科',
}
export const origins = {sheet:'原始名录', report:'汇报补充', mdd:'MDD 扩展'}

const byName = new Map(catalog.map(item => [item.name, item]))
for (const item of catalog) {
  item.measures = {}
  item.traits = {}
  item.places = []
  item.notes = []
}

function addMeasures(name, source, data, note = '') {
  for (const [field, [min,max,n]] of Object.entries(data)) {
    if (!fields[field] || !sources[source] || !(min > 0 && min <= max)) throw Error(name + ' ' + field)
    byName.get(name).measures[field] = {min,max,n,source,note}
  }
}
function addPlaces(name, source, regions) {
  const item = byName.get(name)
  for (const region of regions.split(' ')) item.places.push({region, source})
}
function addTrait(name, field, value, source) {
  byName.get(name).traits[field] = {value, source}
}
function note(name, text, source) {
  byName.get(name).notes.push({text,source})
}

const handbook = json('handbook.json')
for (const [name, {record,...data}] of Object.entries(handbook)) {
  const key = 'h'+record
  sources[key] = ['HMW 8 · '+name,'https://doi.org/10.5281/zenodo.'+record,'2018 年鼹科手册物种条目。取可读的测量值、分布与典型齿式，体尺合并雌雄区间。']
  addMeasures(name,key,data)
}
for (const [name, data] of Object.entries(json('ren2023.json'))) addMeasures(name,'ren',data)
for (const [name, data] of Object.entries(json('scaptonyx.json'))) addMeasures(name,'song',data)
for (const item of catalog) {
  if (!item.pantheria) continue
  const {taxon,...data} = item.pantheria
  for (const [field,value] of Object.entries(data)) {
    if (!item.measures[field]) addMeasures(item.name,'pan',{[field]:[value,value]},'成年汇总值 · '+taxon)
  }
}

addMeasures('Euroscaptor grandis','zem',{skull:[37,37,1]},'模式标本 USNM 255370')
addMeasures('Euroscaptor longirostris','zem',{skull:[30.7,33.4,2]},'四川标本 KIZ 0905172、0905290')
note('Euroscaptor grandis','汇报称宽齿鼹。37 mm 来自一件购得的模式标本，论文指出采集地及分类地位有待核实，应并查长吻鼹。','zem')
note('Euroscaptor longirostris','四川两件样本分别为 30.7 和 33.4 mm，样本量有限。早期越南长吻鼹记录涉及后续拆分的物种。','zem')
for (const [species, n, skull, jaw, upperRow] of [
  ['darwini',5,[30.51,31.01],[18.93,19.37],[11.51,12.02]],
  ['subanura',21,[29.49,31.69],[18.33,20.28],[11.19,12.72]],
  ['ngoclinhensis',4,[31.83,33.03],[19.91,21.01],[12.17,12.44]],
  ['parvidens',13,[33.53,34.76],[20.61,22.02],[12.51,13.24]],
  ['kuznetsovi',11,[31.75,34.72],[20.31,22.03],[12.55,13.61]],
  ['orlovi',3,[32.87,33.91],[21.04,21.46],[12.85,13.21]],
]) {
  addMeasures('Euroscaptor '+species,'nguyen',{skull:[...skull,n],jaw:[...jaw,n],upperRow:[...upperRow,n]},'越南样本')
}

for (const [species,body,tail] of [
  ['insularis',[112,134],[6.5,11.5]],['kanoana',[113,133.5],[8.5,13.5]],
  ['hainana',[120,134],[9,12]],['robusta',[142,196],[16,33]],['latouchei',[87,127],[12,20]]
]) addMeasures('Mogera '+species,'mogera',{body,tail})
addMeasures('Uropsilus funiushanensis','jiang',{body:[73.1,73.1],tail:[59.4,59.4],profile:[20.74,20.74]},'样本均值')
addMeasures('Talpa streeti','talpa',{condylo:[31.55,32.96,5],upperRow:[14.08,14.44,5]},'模式系列，文中为 T. streetorum')
addMeasures('Scapanus occultus','jackson',{skull:[30.7,32.8,13],hind:[17.5,19.5,13]},'加州 Compton 年轻雄性，后足取自干皮')
addMeasures('Scapanus latimanus','broad',{skull:[35.5,37.4,18]},'加州 Mendocino 样本')
addMeasures('Scaptonyx wangi','song',{elevation:[2600,4000]})
addMeasures('Scaptonyx affinis','song',{elevation:[1300,4200]})
addMeasures('Scaptonyx fusicauda','song',{elevation:[1700,3400]})

// Each tooth row records unilateral counts in the order I, C, P, M.
function teeth(name, upper, lower, source, limited = false) {
  const sum = row => row.reduce((a,b) => a+b,0)
  const counts = { upper:sum(upper), lower:sum(lower), incisors:lower[0],
    upperPremolars:upper[2], lowerPremolars:lower[2], total:2*(sum(upper)+sum(lower)) }
  const formula = ['I','C','P','M'].map((label,i) => label+upper[i]+'/'+lower[i]).join(' ')
  byName.get(name).teeth = {counts,formula,source,limited}
}
const full = [3,1,4,3]
const short = [2,1,3,3]
const reduced = [3,1,3,3]
const common = [2,1,4,3]
// A formula inferred from the genus is explicitly weaker than a species account.
const genusFormula = new Set([
  'Euroscaptor kuznetsovi','Euroscaptor orlovi','Euroscaptor longirostris',
  'Euroscaptor parvidens','Mogera hainana','Scapanus occultus',
])
for (const {name,genus,provisional,origin} of catalog) {
  if (genus==='Talpa' && handbook[name]) {
    teeth(name,full,full,'h'+handbook[name].record,true)
  }
  if (provisional || origin === 'mdd') continue
  if (genus === 'Uropsilus') {
    if (name.endsWith('andersoni')) teeth(name,common,short,'hu')
    else if (name.endsWith('aequodonenia')) teeth(name,short,short,'liu')
    else if (name.endsWith('soricipes')) teeth(name,short,[1,1,3,3],'hu')
    else {
      const source = name.endsWith('funiushanensis') || name.endsWith('fansipanensis') ? 'jiang' : 'ren'
      teeth(name,common,[1,1,4,3],source)
    }
    addTrait(name,'form','shrew','liu')
    if (byName.get(name).teeth.counts.incisors === 2) addTrait(name,'tiny','minute','liu')
    continue
  }
  if (genus==='Scaptonyx') teeth(name,full,common,'song',true)
  if (genusFormula.has(name)) {
    const source = genus==='Scapanus'?'north':genus==='Mogera'?'h6671990':'kawada'
    teeth(name,full,genus==='Mogera'?common:full,source,true)
    byName.get(name).teeth.genusLevel = true
  } else if (['Euroscaptor','Oreoscaptor','Mogera','Scapanus','Condylura','Parascalops'].includes(genus)) {
    teeth(name,full,genus==='Mogera'?common:full,'h'+handbook[name].record,true)
  }
  if (['Euroscaptor','Mogera','Talpa','Oreoscaptor','Scalopus','Scapanus','Parascalops','Parascaptor','Scaptochirus'].includes(genus)) addTrait(name,'form','digger','book')
}
teeth('Scaptochirus moschatus',reduced,reduced,'h6672010')
teeth('Parascaptor leucura',reduced,full,'h6672008')
teeth('Scapanulus oweni',short,short,'h6780146')
teeth('Urotrichus talpoides',reduced,[2,1,2,3],'h6671946')
teeth('Scalopus aquaticus',reduced,[2,0,3,3],'h6671944')
teeth('Galemys pyrenaicus',full,full,'h6671954')
teeth('Desmana moschata',full,full,'h6671952')
teeth('Mogera uchidai',reduced,short,'h6780162',true)
for (const [name,upper,lower,source] of [
  ['Neurotrichus gibbsii',9,9,'h6671948'],
  ['Dymecodon pilirostris',10,9,'h6780150']
]) {
  byName.get(name).teeth={counts:{upper,lower,total:(upper+lower)*2},formula:'单侧上 '+upper+'、下 '+lower,source,limited:true}
  note(name,'不同研究对前部牙齿的类别划分有差异，此处只比较上下颌齿数。',source)
}
note('Desmana moschata','俄罗斯麝鼹上颌切齿及前臼齿的划分尚有不同意见。','h6671952')
delete byName.get('Desmana moschata').teeth.counts.upperPremolars
for (const s of ['grandis','klossi','malayanus','micrurus']) addTrait('Euroscaptor '+s,'cusp','step','kawada')
for (const s of ['longirostris','parvidens']) addTrait('Euroscaptor '+s,'cusp','gradual','kawada')
addTrait('Condylura cristata','form','star','nose')
addTrait('Galemys pyrenaicus','form','aquatic','h6671954')
addTrait('Desmana moschata','form','aquatic','h6671952')
addTrait('Uropsilus funiushanensis','gap','no','jiang')
addTrait('Uropsilus huanggangensis','gap','yes','ren')
addTrait('Uropsilus huanggangensis','coronoid','sickle','ren')
for (const s of ['gracilis','dabieshanensis']) addTrait('Uropsilus '+s,'coronoid','square','ren')
for (const s of ['gracilis','dabieshanensis']) addTrait('Uropsilus '+s,'gap','yes','jiang')
addTrait('Scaptonyx wangi','upperP2','high','song')
addTrait('Scaptonyx affinis','upperP2','equal','song')
addTrait('Scaptonyx fusicauda','upperP2','equal','song')

// A recorded locality only supplies positive evidence. Unsampled areas stay open.
for (const [name,source,regions] of [
  ['Euroscaptor grandis','h6780164','四川 云南'],
  ['Euroscaptor longirostris','zem','四川 宝兴 峨眉山'],
  ['Euroscaptor longirostris','h6671998','甘肃 陕西 重庆 贵州 湖北 湖南 广西 江西 福建'],
  ['Euroscaptor orlovi','zem','云南 景东 老街省'],
  ['Euroscaptor kuznetsovi','h6780166','云南 江西 永福省 高平省'],
  ['Euroscaptor micrurus','h6671996','云南'],
  ['Euroscaptor malayanus','mdd','金马仑高原'],
  ['Mogera etigo','h6780160','新潟 越后平原'],
  ['Mogera imaizumii','h6671986','本州 四国 京都'],
  ['Mogera wogura','h6671984','本州 四国 九州 对马'],
  ['Mogera tokudae','h6671988','佐渡'],
  ['Mogera insularis','mogera','台湾西部'],
  ['Mogera kanoana','mogera','南投 玉山 阿里山 花莲 屏东 垦丁'],
  ['Mogera hainana','mogera','海南 五指山'],
  ['Mogera latouchei','mogera','福建 挂墩'],
  ['Mogera robusta','h6671982','内蒙古 黑龙江 吉林 辽宁'],
  ['Parascaptor leucura','h6672008','四川 云南'],
  ['Scaptochirus moschatus','h6672010','内蒙古 黑龙江 甘肃 宁夏 陕西 山西 河北 北京 辽宁 河南 山东 江苏'],
  ['Scapanulus oweni','h6780146','青海 甘肃 陕西 四川 重庆 湖北'],
  ['Scaptonyx affinis','song','云南 德钦 白马雪山 怒山 云岭 秦岭'],
  ['Scaptonyx wangi','song','云南 高黎贡山 贡山 独龙江'],
  ['Scaptonyx fusicauda','song','四川 岷山 王朗'],
  ['Uropsilus andersoni','h6671926','四川 峨眉山'],
  ['Uropsilus aequodonenia','liu','四川 普格 美姑 泸定 九龙县 螺髻山'],
  ['Uropsilus gracilis','h6671928','陕西 四川 重庆 云南'],
  ['Uropsilus soricipes','h6671930','甘肃 陕西 四川 云南'],
  ['Uropsilus investigator','h6780142','云南'],
  ['Uropsilus nivatus','h6833080','云南 丽江 大理 玉龙雪山 苍山 老君山 贡山'],
  ['Uropsilus atronates','h6780144','云南 耿马 永德 无量山'],
  ['Uropsilus huanggangensis','ren','江西 武夷山 黄岗山'],
  ['Uropsilus dabieshanensis','hu','安徽 大别山 佛子岭'],
  ['Uropsilus funiushanensis','jiang','河南 伏牛山 灵宝'],
  ['Uropsilus fansipanensis','mdd','番西邦山 老街省'],
  ['Uropsilus soricipes','mdd','宝兴'],
  ['Uropsilus gracilis','mdd','南川 金佛山'],
  ['Uropsilus maximus','mdd','四川 宝兴 夹金山'],
  ['Uropsilus ningshanensis','mdd','陕西 宁陕'],
  ['Uropsilus parvoniger','mdd','云南 泸水 片马'],
  ['Uropsilus leptocranium','mdd','云南 宾川'],
  ['Uropsilus cinereonates','mdd','四川 松潘 川主寺'],
  ['Uropsilus wulingshanensis','mdd','贵州 梵净山'],
  ['Alpiscaptulus medogensis','mdd','西藏 墨脱'],
  ['Euroscaptor grandis','mdd','峨眉山'],
]) {
  if (!sources[source]) sources[source]=['HMW 8 · '+name,'https://doi.org/10.5281/zenodo.'+source.slice(1),'2018 年手册，分布记述。']
  addPlaces(name,source,regions)
}
