import { $, $$, icon, toast, modal, close, api, renderHelp, renderSources } from './ui.js'
import { sampleForm } from './sample.js'
import { photoEditor } from './photos.js'
import { visionSettings } from './gpt.js'
import { chatPanel } from './chat.js'
import { guides } from './guides.js'
import { propose, pendingResult, imageNotes } from './proposals.js'
import { renderResults } from './results.js'
import { library } from './library.js'
import { historyPanel } from './history.js'

const examples={
  sichuan:{
    input:{specimen:'示例 · 四川标本',genus:'Euroscaptor',location:'四川省',
      measures:{skull:{value:[3.72,3.74,3.76],unit:'cm'}},photoFields:['skull']},
    note:'演示数据取三次长轴估测值的均值作为头骨最大长，鉴定时需核实测量端点。',
  },
  teeth:{
    input:{specimen:'示例 · 齿式推演',genus:'Uropsilus',visibleUpper:9,visibleLower:8,upper:10,lower:9,incisors:2},
    note:'示例假设上颌可见 9 枚、下颌可见 8 枚牙冠。完整齿数 10/9 和下门齿 2 枚为待核实的假设。',
  },
}

function error(message) {
  $('#errors').textContent=message
  $('#errors').hidden=!message
}
async function start() {
  for (const item of $$('[data-icon]')) item.innerHTML=icon(item.dataset.icon)
  const [meta,knowledge]=await Promise.all([api('status'),api('knowledge')])
  $('#coverage').textContent='原始名录 52 条 · 汇报补充 6 种 · 知识库共 '+knowledge.taxa.length+' 条'
  $('#close').onclick=close
  $('#modal').onclose=()=>{
    $('#modalContent').onclick=null
    $('#modalContent').replaceChildren()
    document.body.append($('#toast'))
  }
  $('#help').onclick=()=>renderHelp(meta)
  $('#sources').onclick=()=>renderSources(knowledge)
  for (const link of $$('[data-guide]')) {
    link.hidden=!meta.guides.includes(link.dataset.guide)
    const {title,caption,file}=guides[link.dataset.guide]
    link.onclick=()=>modal(title, '<img class="guide" alt="'+title+'" src="/'+file+'"><p class="hint">'+caption+'</p>',true)
  }
  let record=null
  let revision=0
  let busy=false
  const run=$('#run')
  const resultEl=$('#result')
  const visibleOnly=$('#visibleOnly')
  function button() {
    run.disabled=busy
    visibleOnly.disabled=busy
    run.innerHTML=busy ? '<span class="spinner"></span>正在比对…' : icon('ScanSearch')+(record?'重新鉴定':'开始鉴定')
  }
  function changed() {
    revision++
    error('')
    if (record) {
      record=null
      $('#resultTools').hidden=true
      resultEl.innerHTML='<div class="callout">信息已更新，请点击“开始鉴定”查看新的候选排序。</div>'
      button()
    }
  }
  const sample=sampleForm(meta,changed)
  // Chat uses the server's local reader independently of the form's selected provider.
  const chatMeta={...meta}
  const photos=photoEditor(meta,sample.apply,changed)
  const showGPT = await visionSettings(meta,photos,()=>busy)
  const profile=library(meta,knowledge,changed)
  function reset() {
    changed()
    visibleOnly.hidden=true
    $('#toast').hidden=true
    photos.clear()
    sample.reset()
    resultEl.hidden=$('#resultTools').hidden=true
    $('#welcome').hidden=false
    button()
  }
  function present(item) {
    record=item
    renderResults(record.result,sample.focus,profile)
    button()
    if (window.innerWidth<=800) $('#resultPanel').scrollIntoView({block:'start'})
    else if (window.scrollY>$('#resultPanel').offsetTop) window.scrollTo(0,0)
  }
  function restore(item) {
    if (!item) return
    reset()
    location.hash='identify'
    sample.load(item.input,item.note)
    present(item)
    toast('已打开历史快照。重新鉴定将采用当前知识库，图像建议需要重新核对。')
  }
  const history=historyPanel(()=>record,restore)
  const chat=chatPanel(chatMeta,profile,sample.read,input=>{
    if (busy || photos.reading) return toast('请等本轮鉴定完成。')
    if (!confirm('用当前对话线索填写鉴定表单？表单里原有的内容和照片会被替换。')) return
    reset()
    sample.load(input,'从对话提取，请核对地点、单位和牙位。')
    location.hash='identify'
    runCase()
  })
  function route() {
    const target = location.hash.slice(1)
    const requestedModel = Object.hasOwn(meta.gpt.models,target) ? target : ''
    const openGPT = target==='gpt' || Boolean(requestedModel)
    const openChatSettings = target==='chat-settings'
    if (openGPT) window.history.replaceState(null,'','#identify')
    if (openChatSettings) window.history.replaceState(null,'','#chat')
    const page=['history','library','chat','chat-history'].includes(location.hash.slice(1))?location.hash.slice(1):'identify'
    const activePage=page==='chat-history'?'chat':page
    for (const item of $$('.page')) item.hidden=item.id!==page
    for (const item of $$('[data-page]')) {
      item.classList.toggle('active',item.dataset.page===activePage)
      if (item.dataset.page===activePage) item.setAttribute('aria-current','page')
      else item.removeAttribute('aria-current')
    }
    if (page==='history') history()
    if ($('#modal').open && !openGPT && !openChatSettings) close()
    if (page==='chat') chat.open(openChatSettings)
    if (page==='chat-history') chat.showHistory()
    window.scrollTo(0,0)
    if (openGPT) showGPT(requestedModel)
  }
  window.addEventListener('hashchange',route)
  route()
  async function runCase(example) {
    if (busy) return
    if (example) {
      reset()
      sample.load(examples[example].input,examples[example].note)
    }
    const at=revision
    busy=true
    button()
    error('')
    try {
      const input=sample.read()
      if (example==='teeth' && meta.guides.includes('upper') && meta.guides.includes('lower')) await photos.example()
      if (at!==revision) return
      const waiting=photos.waiting
      if (waiting) run.innerHTML='<span class="spinner"></span>正在读图，请稍候…'
      const observations=await photos.inspect()
      if (at!==revision) return
      const {auto,disagreements}=propose(input,observations)
      const payload={...input,...auto}
      const hasClue=Object.keys(payload).some(key=>!['specimen','scope','photoFields'].includes(key))
      if (!hasClue && !photos.count) throw Error('请至少提供一个地点、一项尺度、一个形态特征、已知属或照片。')
      const result=hasClue ? await api('identify',payload) : pendingResult()
      if (at!==revision) return
      if (observations.length) imageNotes(result,observations,auto,disagreements,meta)
      if (sample.note) result.notes.unshift(sample.note)
      visibleOnly.hidden=sample.note!==examples.teeth.note || input.genus!=='Uropsilus' ||
        !input.visibleUpper || !input.visibleLower || input.upper!==10 || input.lower!==9 || input.incisors!==2
      present({id:crypto.randomUUID(),created:new Date().toISOString(),input,result,note:sample.note})
    } catch (e) {
      if (at===revision) error(e.message)
    } finally {
      busy=false
      button()
      if (at!==revision) toast('输入已更新，请重新开始鉴定。')
    }
  }
  $('#sample').onsubmit=event=>{event.preventDefault();runCase()}
  visibleOnly.onclick=()=>{
    for (const key of ['upper','lower','incisors']) {
      const field=$('#sample').elements.namedItem(key)
      field.value=''
      field.dispatchEvent(new Event('input',{bubbles:true}))
    }
    visibleOnly.hidden=true
    runCase()
  }
  $('#sample').addEventListener('input',()=>{visibleOnly.hidden=true})
  for (const link of $$('[data-example]')) link.onclick=()=>runCase(link.dataset.example)
  $('#reset').onclick=()=>{reset();window.scrollTo(0,0)}
  button()
}
start().catch(e=>{
  console.error(e)
  $('#status').textContent='连接异常'
  $('#status').classList.add('offline')
  error('启动失败，请检查本地服务并刷新页面。'+e.message)
})
