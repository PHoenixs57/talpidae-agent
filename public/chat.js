import { $, api, cite, esc, icon, options, toast } from './ui.js'
import { showChatSettings } from './chat-settings.js'
import { modelLabel } from './reasoning.js'
import { checkPhotoFile, readImage } from './photos.js'
import { activeChatId, chatArchive, loadChat, photoPreview, rememberChat, saveChat } from './chat-history.js'
import { renderMarkdown, replyContent, requestTurn, stepLine, taxonButton } from './chat-output.js'
import { photoPanels } from './chat-photos.js'
import { annotate } from './annotate.js'

const toothLabels={visibleUpper:'单侧可见上颌牙冠',visibleLower:'单侧可见下颌牙冠'}

function photoCaption(count) {
  return count?'同一标本 · '+count+' 张照片':''
}

function questionContent({message,count}) {
  const caption=count?icon('Images')+' '+photoCaption(count)+(message?'\n':''):''
  return `<div class="chat-question">${caption}${esc(message)}</div>`
}

function describe(facts,meta) {
  const clues=[]
  if (facts.location) clues.push(['location','采集地点',facts.location])
  if (facts.latitude!=null) clues.push(['coordinates','经纬度',facts.latitude+'，'+facts.longitude])
  if (facts.genus) clues.push(['genus','属名',meta.genera[facts.genus]])
  if (facts.scope && facts.scope!=='report') clues.push(['scope','检索范围',meta.scopes[facts.scope]])
  for (const [key,m] of Object.entries(facts.measures||{})) {
    const [label,unit]=meta.fields[key]
    const value=[m.value??m].flat().join(' / ')+' '+(m.unit || unit)
    clues.push([key,label,value+(facts.photoFields?.includes(key)?'（估测）':'')])
  }
  for (const [key,value] of Object.entries(facts)) {
    const name=toothLabels[key] || meta.toothFields[key]?.[0]
    if (name) clues.push([key,name,value+' 枚'])
    const trait=meta.traits[key]
    if (trait) clues.push([key,trait[0],trait[1][value]])
  }
  return clues
}

function evidence(result) {
  if (!result) return '<h3>候选与依据</h3><p class="minor">比对后可查看支持、冲突和文献出处。</p>'
  const rows=result.candidates.slice(0,4).map(item=>`<article>
    ${taxonButton(item)}
    <details><summary>${icon('BookOpen')}查看依据${icon('ChevronDown')}</summary>
    ${item.evidence.map(e=>`<p class="minor"><b>${e.kind==='conflict'?'冲突 · ':''}${esc(e.title)}</b>　${esc(e.detail)} ${cite(e.source,result.sources)}</p>`).join('')}
    ${item.notes.map(n=>`<p class="minor">${esc(n.text)} ${cite(n.source,result.sources)}</p>`).join('')}
    </details></article>`).join('')
  return `<div class="between"><h3>候选与依据</h3><span class="chip">${esc(result.grade)}</span></div>
    <p class="minor">${esc(result.summary)}</p>${rows}
    ${result.positive>4?`<small>显示前 4 条，共 ${result.positive} 个候选。可在表单中查看全部。</small>`:''}`
}

export function chatPanel(meta,profile,readForm,loadForm) {
  const log=$('#chatMessages')
  const composer=$('#chatComposer')
  const input=$('#chatText')
  const mode=$('#chatMode')
  const picker=$('#chatImage')
  const preview=$('#chatPreview')
  const error=$('#chatError')
  const config=$('#chatConfig')
  let conversation=null
  let saving=false
  let loading=false
  let unsaved=false
  let facts={}
  let suggested=[]
  let result=null
  let settings=null
  let pending=null
  const photos=[]
  const maxPhotos=meta.chatPhotoLimit || 4
  const photoTools=$('#chatPhotoTools')
  const busy=()=>Boolean(pending || loading || saving)
  function attach(blob,name) {
    if (photoTools.hidden) return toast('请先切换到支持照片的模型。')
    const count=photos.length
    addPhotos([new File([blob],name+'.'+blob.type.split('/')[1],{type:blob.type})])
    if (photos.length===count) return false
    toast('已加入待发送照片。')
    return true
  }
  const controls={busy,review,save:persist,attach}
  let panels=photoPanels(controls)
  const archive=chatArchive({
    active:()=>conversation?.id || activeChatId(),
    busy,
    hasDraft:()=>Boolean(unsaved || input.value.trim() || photos.length),
    open:async item=>{
      if (item.id===conversation?.id && (item.version===conversation.version || unsaved)) {
        location.hash='chat'
        return
      }
      if (!canLeave()) return
      if (await restore(item.id)) location.hash='chat'
      else archive()
    },
    rename:saved=>{
      if (conversation?.id!==saved.id || conversation.version!==saved.version-1) return
      conversation.title=saved.title
      conversation.version=saved.version
      showSaveState()
    },
    remove:id=>{
      if (id===conversation?.id) clearAll()
      else if (id===activeChatId()) rememberChat(null)
    },
    startNew,
  })
  $('#chatHistory').onclick=()=>{ location.hash='chat-history' }
  $('#retryChatSave').onclick=persist

  function showSaveState() {
    const title=$('#chatTitle')
    title.textContent=conversation?.title || '鼹鉴助手'
    title.title=title.textContent
    const status=$('#chatSaveState')
    status.hidden=!conversation
    status.textContent=saving?'正在保存…':unsaved?'尚未保存':'已保存 · '+(conversation?.turns.length || 0)+' 轮对话'
    $('#chatSaveError').hidden=!unsaved || saving
  }

  async function persist() {
    if (!conversation || saving) return
    saving=true
    lock(true)
    showSaveState()
    try {
      const id=conversation.id
      conversation=await saveChat({...conversation,facts,result,suggested})
      if (id!==conversation.id) toast('对话已在其他页面更改，本轮已另存为副本。')
      rememberChat(conversation.id)
      unsaved=false
      if (!$('#chat-history').hidden) archive()
    } catch { unsaved=true }
    finally {
      saving=false
      showSaveState()
      lock(Boolean(pending))
    }
  }

  function canLeave() {
    if (busy()) {
      toast('当前对话正在处理，请稍候。')
      return false
    }
    if (unsaved) return confirm('当前对话保存失败。放弃未保存的更改并切换？')
    if (input.value.trim() || photos.length) return confirm('切换后会清除尚未发送的文字和照片，继续吗？')
    return true
  }

  function display(row,turn,images=panels) {
    const reply=replyContent(turn)
    row.innerHTML=questionContent(turn)
    images.showSent(row,turn)
    row.append(reply)
    images.showFigures(reply.querySelector('.chat-figures'),turn)
  }

  function showReply(row) {
    const reply=row?.querySelector('.chat-reply')
    if (!reply || reply.offsetHeight<=log.clientHeight-34) {
      log.scrollTop=log.scrollHeight
      return
    }
    log.scrollTop+=reply.getBoundingClientRect().top-log.getBoundingClientRect().top-14
  }

  function liveReply(row,originals) {
    const live=row.querySelector('.chat-markdown')
    const progress=row.querySelector('[role=status]')
    const gallery=row.querySelector('.chat-figures')
    const transient=photoPanels({busy})
    const draft={originals,previews:[],figures:[]}
    let text=''
    let frame
    function update(event) {
      const atEnd=log.scrollHeight-log.scrollTop-log.clientHeight<72
      if (event.type==='progress') {
        text=''
        progress.textContent=event.message
      } else if (event.type==='step') {
        row.querySelector('.live-steps').insertAdjacentHTML('beforeend',stepLine(event.step))
      } else if (event.type==='figure') {
        draft.figures.push(event.figure)
        transient.showFigures(gallery,draft,draft.figures.length-1)
      } else if (event.type==='text') {
        progress.textContent='正在撰写回复…'
        text+=event.delta
      }
      if (!frame) frame=requestAnimationFrame(()=>{
        frame=null
        live.replaceChildren(renderMarkdown(text))
        if (atEnd && live.isConnected) log.scrollTop=log.scrollHeight
      })
    }
    function clear() {
      cancelAnimationFrame(frame)
      transient.clear()
    }
    return {update,clear}
  }

  async function review(turn,figure,src) {
    const name='第 '+(conversation.turns.indexOf(turn)+1)+' 轮 · 图 '+figure.image
    const photo={data:src,name,seed:figure,view:figure.jaw || turn.views?.[figure.image-1],marks:structuredClone(figure.measurement)}
    await annotate(photo,meta,async (values,append)=>{
      if (busy() || !conversation?.turns.includes(turn)) return false
      const marks=structuredClone(photo.marks)
      const next=structuredClone(facts)
      let description
      if (marks.mode==='length') {
        const field=marks.metric
        const value=values[field]
        next.measures??={}
        const previous=next.measures[field]
        const list=append && previous?[previous.value??previous].flat().map(v=>previous.unit==='cm'?v*10:v):[]
        next.measures[field]={value:list.length?[...list,value]:value,unit:'mm'}
        next.photoFields=[...new Set([...next.photoFields||[],field])]
        description=meta.fields[field][0]+'估测 '+value+' mm'
      } else {
        Object.assign(next,values)
        const jaw=marks.mode==='upper'?'上颌':'下颌'
        description='单侧'+jaw+(values[marks.mode]?'完整':'可见')+marks[marks.mode].length+' 枚'
      }
      const message='人工复核 '+name+'，'+description+'。'
      pending=new AbortController()
      lock(true)
      try {
        const remaining=suggested.filter(key=>!Object.hasOwn(values,key))
        const updated=await api('chat/turn',{facts:next,message,mode:'review',suggested:remaining},pending.signal)
        const points=marks[marks.mode].map(p=>({x:p.x*1000/marks.width,y:p.y*1000/marks.height}))
        const measured=marks.mode==='length'
        const correction={id:(turn.figures?.length||0)+1,kind:'annotation',manual:true,image:figure.image,
          label:description,marks:points,jaw:measured?undefined:marks.mode,measurement:measured?marks:undefined}
        const item={...updated,message,label:'人工复核 · 本机规则',previews:[],count:0}
        delete item.facts
        const row=document.createElement('div')
        row.className='chat-turn'
        display(row,item)
        const index=conversation.turns.indexOf(turn)
        const panel=log.querySelectorAll('.chat-turn')[index].querySelector('.chat-figures')
        turn.figures??=[]
        turn.figures.push(correction)
        panels.showFigures(panel,turn,turn.figures.length-1)
        facts=updated.facts
        suggested=updated.suggested
        result=updated.result
        conversation.contextStart=conversation.turns.length
        conversation.turns.push(item)
        log.append(row)
        showReply(row)
        await persist()
        return true
      } catch (e) {
        toast(e.message)
        return false
      } finally {
        pending=null
        lock(false)
      }
    },true)
  }

  async function restore(id) {
    loading=true
    lock(true)
    const restored=photoPanels(controls)
    try {
      const saved=await loadChat(id)
      if (!saved) {
        if (id===activeChatId()) rememberChat(null)
        toast('这段对话已被删除。')
        return false
      }
      const fragment=document.createDocumentFragment()
      for (const turn of saved.turns) {
        const row=document.createElement('div')
        row.className='chat-turn'
        display(row,turn,restored)
        fragment.append(row)
      }
      clearAll()
      panels=restored
      conversation=saved
      facts=saved.facts
      suggested=saved.suggested || []
      result=saved.result
      $('#chatWelcome').hidden=true
      log.append(fragment)
      rememberChat(id)
      showSaveState()
      return true
    } catch {
      restored.clear()
      toast('读取聊天记录失败，请检查浏览器的站点存储权限。')
      return false
    } finally {
      loading=false
      lock(false)
    }
  }

  function showError(message='') {
    error.hidden=!message
    error.textContent=message
  }
  function note() {
    const clues=describe(facts,meta)
    $('#clueCount').textContent=clues.length+' 项线索'
    $('#clues').innerHTML=clues.length?clues.map(([key,name,value])=>`
      <div class="clue"><div><small>${esc(name)}</small><b>${esc(value)}${suggested.includes(key)?' <span class="chip warm">图像待复核</span>':''}</b></div>
        <button type="button" data-remove-clue="${esc(key)}" class="icon-button" aria-label="移除${esc(name)}" ${busy()?'disabled':''}>${icon('X')}</button></div>`).join(''):
      '<p class="minor">发送描述后，在这里核对地点、尺度和形态。</p>'
    $('#useClues').hidden=!clues.length
    $('#chatEvidence').innerHTML=evidence(result)
  }
  function updateMode() {
    const external=mode.value==='api'
    $('#chatPrivacy').textContent=external ? '对话、线索、所选照片和工具生成的图片会发送至 '+new URL(settings.baseURL).host+'，多轮调用按平台规则计费。' : '本机读图与比对 · 原图和分析结果保存在当前浏览器'
    photoTools.hidden=!external && meta.vision.mode!=='local'
    showError()
  }
  function configure(next) {
    settings=next
    const choices={local:'本机规则'}
    if (settings.session) choices.api=modelLabel(settings.model,settings.reasoningEffort)
    mode.innerHTML=options(choices,settings.session?'api':'local')
    config.disabled=false
    updateMode()
  }
  mode.onchange=updateMode
  config.disabled=true
  config.onclick=()=>showChatSettings(settings,configure)
  function lock(busy) {
    for (const el of [config,mode,input,$('#newChat'),$('#chatHistory'),$('#importClues'),$('#useClues'),$('#chatAttach'),$('#chatSend'),$('#retryChatSave')]) el.disabled=busy
    $('#chatSend').hidden=Boolean(pending)
    $('#chatStop').hidden=!pending
    note()
  }
  function paintPhotos() {
    preview.hidden=!photos.length
    preview.innerHTML=photos.map(({src,file},index)=>`<div class="chat-photo" title="${esc(file.name)}">
      <img src="${src}" alt="标本图 ${index+1}"><span>图 ${index+1}</span>
      <button type="button" data-remove-photo="${index}" aria-label="移除图 ${index+1}">${icon('X')}</button>
    </div>`).join('')
    $('#chatPhotoCount').textContent=photos.length ? '已选 '+photos.length+' / '+maxPhotos+' 张' : '可多选或 Ctrl+V 粘贴，最多 '+maxPhotos+' 张'
  }
  function clearPhotos() {
    for (const photo of photos) URL.revokeObjectURL(photo.src)
    photos.length=0
    paintPhotos()
  }
  function clearAll() {
    conversation=null
    rememberChat(null)
    panels.clear()
    unsaved=false
    showSaveState()
    facts={}
    suggested=[]
    result=null
    log.querySelectorAll('.chat-turn').forEach(item=>item.remove())
    $('#chatWelcome').hidden=false
    input.value=''
    clearPhotos()
    showError()
    note()
    input.focus()
  }
  function startNew() {
    if (!canLeave()) return
    clearAll()
    location.hash='chat'
  }
  $('#newChat').onclick=startNew
  $('#importClues').onclick=()=>{
    try {
      const data=readForm()
      delete data.specimen
      if (!describe(data,meta).length) return toast('请先在标本鉴定页填写线索。')
      if (!canLeave()) return
      clearAll()
      facts=data
      input.value='请根据已知线索比对候选物种。'
      note()
    } catch (e) { showError(e.message) }
  }
  $('#useClues').onclick=()=>loadForm(structuredClone(facts))
  $('#chat').addEventListener('click',e=>{
    const taxon=e.target.closest('[data-profile],[data-taxon]')
    if (taxon) return profile(taxon.dataset.profile || taxon.dataset.taxon)
    const remove=e.target.closest('[data-remove-clue]')
    if (!remove || busy()) return
    const key=remove.dataset.removeClue
    if (key==='coordinates') {
      delete facts.longitude
      delete facts.latitude
    } else if (facts.measures && Object.hasOwn(facts.measures,key)) {
      delete facts.measures[key]
      if (facts.photoFields) facts.photoFields=facts.photoFields.filter(field=>field!==key)
    } else delete facts[key]
    suggested=suggested.filter(item=>item!==key)
    result=null
    if (conversation) {
      // Keep the transcript visible without putting a removed clue back in the model context.
      conversation.contextStart=conversation.turns.length
      persist()
    }
    note()
    if (!input.value) input.value='请用剩余线索重新比对。'
    input.focus()
  })
  $('#chatWelcome').onclick=event=>{
    const example=event.target.closest('button')
    if (!example) return
    input.value=example.querySelector('span').textContent
    input.focus()
  }

  function addPhotos(files) {
    if (busy() || photoTools.hidden) return
    const issues=new Set()
    for (const file of files) {
      if (photos.length>=maxPhotos) {
        issues.add('每轮最多 '+maxPhotos+' 张，多出的照片未添加。')
        break
      }
      try {
        checkPhotoFile(file)
        photos.push({file,src:URL.createObjectURL(file)})
      } catch (e) { issues.add(e.message) }
    }
    paintPhotos()
    showError([...issues].join(' '))
    input.focus({preventScroll:true})
  }
  $('#chatAttach').onclick=()=>picker.click()
  picker.onchange=()=>{
    addPhotos(picker.files)
    picker.value=''
  }
  document.addEventListener('paste',event=>{
    if ($('#chat').hidden || $('#modal').open || busy() || photoTools.hidden) return
    const clipboard=event.clipboardData
    if (!clipboard) return
    const files=clipboard.files?.length ? clipboard.files : Array.from(clipboard.items||[])
      .filter(item=>item.kind==='file').map(item=>item.getAsFile()).filter(Boolean)
    if (!files.length) return
    event.preventDefault()
    addPhotos(files)
  })
  preview.onclick=event=>{
    const button=event.target.closest('[data-remove-photo]')
    if (!button || pending) return
    const [removed]=photos.splice(Number(button.dataset.removePhoto),1)
    URL.revokeObjectURL(removed.src)
    paintPhotos()
    showError()
  }
  paintPhotos()
  $('#chatStop').onclick=()=>pending?.abort()
  input.onkeydown=event=>{
    if (event.key==='Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      composer.requestSubmit()
    }
  }
  composer.onsubmit=async event=>{
    event.preventDefault()
    if (busy()) return
    const message=input.value.trim()
    if (!message && !photos.length) return input.focus()
    if (photos.length && photoTools.hidden) return showError('请切换到支持图片的对话模型，或移除所选照片。')
    if (/\bsk-[\w-]{12,}/i.test(message)) return showError('请将密钥填入 API 设置。')
    const external=mode.value==='api'
    const count=photos.length
    const label=external?modelLabel(settings.model,settings.reasoningEffort):'本机规则'
    const row=document.createElement('div')
    row.className='chat-turn'
    row.innerHTML=`${questionContent({message,count})}
      <div class="chat-reply"><div class="chat-wait"><span class="spinner"></span><span role="status">${count?'正在综合分析 '+count+' 张照片…':'正在核对知识库…'}</span></div>
        <div class="live-steps"></div><div class="chat-figures live-figures"></div><div class="chat-markdown"></div></div>`
    log.append(row)
    $('#chatWelcome').hidden=true
    log.scrollTop=log.scrollHeight
    input.value=''
    preview.hidden=true
    showError()
    pending=new AbortController()
    lock(true)
    let live
    try {
      // Keep the exact files sent to the model even if the originals move during a long turn.
      const originals=await Promise.all(photos.map(async ({file})=>{
        try { return new Blob([await file.arrayBuffer()],{type:file.type}) }
        catch { throw Error('无法打开照片，请重新选择。') }
      }))
      live=liveReply(row,originals)
      const images=await Promise.all(originals.map(readImage))
      const history=external && conversation ? conversation.turns.slice(conversation.contextStart).slice(-6).map(turn=>({
        question:turn.message || photoCaption(turn.count),answer:turn.answer.slice(0,5000),
      })):[]
      const query={facts,suggested,message,images,history,mode:mode.value,session:external?settings.session:''}
      const turn=await requestTurn(query,pending.signal,live.update)
      const previews=[]
      for (const file of originals) previews.push(await photoPreview(file).catch(()=>null))
      pending.signal.throwIfAborted()
      const item={...turn,message,count,originals,previews,label}
      delete item.facts
      display(row,item)
      if (previews.some(blob=>!blob)) toast('部分照片无法生成预览，仍可回看本轮问答。')
      facts=turn.facts
      suggested=turn.suggested || []
      if (turn.result) result=turn.result
      if (!conversation) {
        const name=[facts.location,meta.genera[facts.genus]].filter(Boolean).join(' · ')
        const title=(name || message || photoCaption(count)).replace(/\s+/g,' ').slice(0,48)
        conversation={id:crypto.randomUUID(),title,version:0,contextStart:0,turns:[]}
      }
      conversation.turns.push(item)
      clearPhotos()
      showReply(row)
      await persist()
    } catch (e) {
      row.remove()
      $('#chatWelcome').hidden=Boolean(log.querySelector('.chat-turn'))
      input.value=message
      preview.hidden=!photos.length
      showError(pending.signal.aborted?'已停止本轮对话。':e.message)
    } finally {
      live?.clear()
      pending=null
      lock(false)
      if (window.innerWidth>800 && !$('#chat').hidden) input.focus({preventScroll:true})
    }
  }
  note()
  async function open(openSettings=false) {
    try {
      if (!settings) {
        configure(await api('chat/status',{}))
        const id=activeChatId()
        if (id && !conversation && !pending && !loading) await restore(id)
      }
      showReply(log.querySelector('.chat-turn:last-child'))
      if (openSettings && !pending && !$('#chat').hidden) showChatSettings(settings,configure)
    }
    catch (e) { showError(e.message) }
  }
  return {open,showHistory:archive}
}
