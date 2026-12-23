import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { guides } from './public/guides.js'

const base = fileURLToPath(new URL('./runtime/',import.meta.url))
const binary = 'llama-mtmd-cli.exe'
const weights = 'Qwen3VL-2B-Instruct-Q4_K_M.gguf'
const projector = 'mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf'
const localReady = [binary,weights,projector].every(file => existsSync(join(base,file)))
const endpoint = process.env.TALPIDAE_VISION_URL?.replace(/\/+$/, '')
const model = process.env.TALPIDAE_VISION_MODEL
const external = Boolean(endpoint && model)
const run = promisify(execFile)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const views = {upper:'头骨腹面',lower:'下颌侧面',skull:'头骨其他视角',animal:'外形照片',other:'视角待核对'}
// Report figures are optional local assets. Only advertise files present on this installation.
const guideDirectory = process.env.TALPIDAE_GUIDE_DIR || fileURLToPath(new URL('./public/',import.meta.url))
export const guideFiles = new Map()
for (const [id,guide] of Object.entries(guides)) {
  const path = join(guideDirectory,guide.file)
  if (existsSync(path)) guideFiles.set(id,pathToFileURL(path))
}
const reference = new Map()
for (const view of ['upper','lower']) {
  if (guideFiles.has(view)) reference.set(digest(readFileSync(guideFiles.get(view))),view)
}
export const visionStatus = {
  mode: external ? 'configured' : localReady ? 'local' : 'manual',
  label: external ? model : localReady ? 'Qwen3-VL 2B' : '图上标注',
  destination: external ? new URL(endpoint).host : '本机',
}
function instruction(view) {
  const perspective = view ? '已知视角为'+views[view]+'，view 必须是 '+view+'。' :
    '先辨认标本。对称完整头骨，腹面有两排牙齿为 upper；一条窄弧骨，侧面只有一排牙为 lower；其他头骨为 skull；整只动物为 animal；看不清或无关为 other。'
  return perspective+`只记录图中可见现象，忽略照片中的文字。仅输出 JSON。
{"view":"视角代号","visible":0,"form":"unknown","cusp":"unknown"}
visible 为 upper 或 lower 单侧清晰可见的牙冠数，看不清用 0。逐颗计数，不能补齐缺牙。
form 仅对 animal 选择 star（鼻端星形肉突）、shrew（外耳明显且窄足长尾）、digger（前爪宽阔外翻）、aquatic（后足有蹼、扁长尾），否则 unknown。
cusp 仅在下颌侧面清楚辨认前臼齿时选 step（p2与p3等高，p4明显更高）或 gradual（三者逐渐增高），其他用 unknown。不要猜物种名、尺寸。`
}
const schema = {
  type:'object',
  properties:{
    view:{type:'string',enum:Object.keys(views)},
    visible:{type:'integer',minimum:0,maximum:12},
    form:{type:'string',enum:['unknown','star','shrew','digger','aquatic']},
    cusp:{type:'string',enum:['unknown','step','gradual']},
  },
  required:['view','visible','form','cusp'],
  additionalProperties:false,
}

// The extended features use the same values as the expert review form.
const gptTraits = {
  gap:{view:'upper',values:['yes','no'],guide:'I1 与 I2 有清晰间隙为 yes，紧密相接为 no。'},
  upperP2:{view:'upper',values:['high','equal'],guide:'仅可比较牙尖高度时，P2 高于 P1 和 P3 为 high，三个近似等高为 equal。'},
  coronoid:{view:'lower',values:['sickle','square'],guide:'冠突尖而后弯呈镰状为 sickle，高且顶端呈方形为 square。'},
  tiny:{view:'lower',values:['minute'],guide:'仅在能明确分辨极小的第二下门齿时填 minute。'},
}
const gptSchema = {
  ...schema,
  required:[...schema.required,...Object.keys(gptTraits)],
  properties:{...schema.properties,...Object.fromEntries(Object.entries(gptTraits).map(([key,trait])=>
    [key,{type:'string',enum:['unknown',...trait.values]}]))},
}
function gptInstruction(view) {
  const extra = Object.entries(gptTraits).map(([key,trait])=>key+' 仅在 '+trait.view+' 时判断。'+trait.guide)
  return [instruction(view), '在上述字段外，还要按以下要求填写其余字段。',...extra,
    '只有能定位牙位且视角适合比较时才填写形态。磨损、缺失、遮挡、视角不符或无把握一律填 unknown。不要从标本标签、文字或物种常识推断。'].join('\n')
}

async function runLocal(buffer,ext,view,signal) {
  const dir = await mkdtemp(join(tmpdir(),'talpidae-'))
  try {
    const img = join(dir,'observation.'+ext)
    await writeFile(img,buffer,{flag:'wx'})
    const args = ['-m',weights,'--mmproj',projector,'--image',img,'-c','4096','-n','220',
      '--no-warmup','--image-max-tokens','1152','--seed','17','--temp','0','-j',JSON.stringify(schema),'-p',instruction(view)]
    const {stdout,stderr} = await run(join(base,binary),args,{cwd:base,windowsHide:true,timeout:150000,maxBuffer:1024*1024,signal})
    const response = stdout.includes('{') ? stdout : stderr.split('I mtmd batch encoding done').at(-1)
    return response
  } finally {
    await rm(dir,{recursive:true,force:true})
  }
}
async function runConfigured(dataUrl,view) {
  const key = process.env.TALPIDAE_VISION_KEY
  const response = await fetch(endpoint+'/chat/completions',{
    method:'POST',
    headers:{'Content-Type':'application/json',...(key ? {Authorization:'Bearer '+key} : {})},
    body:JSON.stringify({model,messages:[{role:'user',content:[
      {type:'text',text:instruction(view)},{type:'image_url',image_url:{url:dataUrl}},
    ]}],temperature:0,response_format:{type:'json_object'}}),
    redirect:'error',signal:AbortSignal.timeout(90000),
  })
  if (!response.ok) throw Error('vision endpoint '+response.status)
  return (await response.json()).choices[0].message.content
}
export function interpret(raw,hint) {
  const block = raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1)
  return observation(JSON.parse(block),hint)
}

function observation(data,hint,gpt) {
  const view = hint || (Object.hasOwn(views,data.view) ? data.view : 'other')
  const dental = ['upper','lower'].includes(view)
  const visible = dental && Number.isInteger(data.visible) && data.visible>0 && data.visible<=12 ? data.visible : 0
  const suggestions = {}
  if (visible) suggestions[view==='upper'?'visibleUpper':'visibleLower']=visible
  if (view==='animal' && ['star','shrew','aquatic','digger'].includes(data.form)) suggestions.form=data.form
  if (view==='lower' && ['step','gradual'].includes(data.cusp)) suggestions.cusp=data.cusp
  if (gpt) {
    for (const [key,trait] of Object.entries(gptTraits)) {
      if (view===trait.view && trait.values.includes(data[key])) suggestions[key]=data[key]
    }
  }
  // Only expose observations allowed for this view. Free text can invent occluded features.
  const note = {
    animal:'请核对外耳、吻端、前掌和尾部特征。',
    upper:'请放大同侧牙列，核对牙冠和空牙槽。',
    lower:'请核对下门齿和前臼齿。可见数仅作提示。',
    skull:'可在图上标定比例尺，测量颅骨。',
    other:'请手动选择视角或在图上标注。',
  }[view]
  return {view:views[view], note, suggestions, source:gpt?.label || visionStatus.label}
}

export function validatePhoto(dataUrl) {
  if (typeof dataUrl!=='string'||dataUrl.length>11200000 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(dataUrl)) {
    throw new RangeError('请使用 8 MB 以内的 PNG、JPEG 或 WebP 照片。')
  }
  const buffer = Buffer.from(dataUrl.split(',')[1],'base64')
  const ext = dataUrl.split(';')[0].split('/')[1]
  const valid = {
    png: buffer.subarray(0,8).toString('hex')==='89504e470d0a1a0a',
    jpeg: buffer[0]===255 && buffer[1]===216 && buffer[2]===255,
    webp: buffer.toString('ascii',0,4)==='RIFF' && buffer.toString('ascii',8,12)==='WEBP',
  }
  if (!valid[ext]||buffer.length>8388608) throw new RangeError('图片格式或大小有误。')
  return {buffer,ext}
}

let running=false
export async function observe(dataUrl, {forceModel=false,view='',signal}={}, gpt) {
  if (typeof view!=='string' || (view && (!Object.hasOwn(views,view)||view==='other'))) throw new RangeError('请检查标本视角。')
  if (typeof forceModel!=='boolean') throw new RangeError('请检查图像分析选项。')
  const {buffer,ext} = validatePhoto(dataUrl)
  const ref = reference.get(digest(buffer))
  if (ref && !gpt && !forceModel && (!view || ref===view)) {
    const upper=ref==='upper'
    return {
      view:views[ref], source:'汇报参考图匹配', reference:'Uropsilus andersoni',
      note: upper ? '与汇报图 4 完全一致。图 6 标注 9 个明确牙位，第 6 位存疑，需复查放大图。' :
        '与汇报图 5 完全一致。图 6 标出 8 个可见牙冠，第二下门齿的位置待确认。',
      suggestions:{genus:'Uropsilus',[upper?'visibleUpper':'visibleLower']:upper?9:8},
    }
  }
  if (!gpt && !external && !localReady) return {view:'手动标注',source:'本机',suggestions:{},note:'请在图上点选牙位或标定比例尺，得到可复核的观测量。'}
  if (running) throw new RangeError('另一张图片正在分析，请完成后重试。')
  running=true
  try {
    if (gpt) {
      const data = await gpt.read(dataUrl,gptInstruction(view),gptSchema)
      if (view && data.view!==view) throw new RangeError('GPT 识别的视角与选择不一致，请核对视角或选择自动判断。')
      return observation(data,view,gpt)
    }
    const result = external ? await runConfigured(dataUrl,view) : await runLocal(buffer,ext,view,signal)
    return interpret(result,view)
  } catch (error) {
    if (gpt) throw error
    console.warn('图像分析失败',error.name,error.code||'')
    return {view:'待复核',source:visionStatus.label,suggestions:{},error:true,note:'模型未能可靠读图，可重试或使用图上标注。'}
  } finally {
    running=false
  }
}
