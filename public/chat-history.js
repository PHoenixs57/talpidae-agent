import { $, close, esc, icon, modal, toast } from './ui.js'

const storeName='conversations'
const activeKey='talpidae-active-chat'
const dateFormat=new Intl.DateTimeFormat('zh-CN',{
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false,
})

export function activeChatId() {
  try { return sessionStorage.getItem(activeKey) } catch { return null }
}

export function rememberChat(id) {
  try {
    if (id) sessionStorage.setItem(activeKey,id)
    else sessionStorage.removeItem(activeKey)
  } catch { /* The record can still be opened from the archive. */ }
}

function openDatabase() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('talpidae-chats',1)
    request.onupgradeneeded=()=>request.result.createObjectStore(storeName,{keyPath:'id'})
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}

// Version zero is reserved for new chats. Older stored chats may have no version.
function storedVersion(record) {
  return record ? record.version || 1 : 0
}

// Check the version and write within the same transaction, including across browser tabs.
async function access(action,id,change) {
  const db=await openDatabase()
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction(storeName,change?'readwrite':'readonly')
      const store=tx.objectStore(storeName)
      const listing=action==='list'
      const request=listing?store.openCursor():store.get(id)
      let value=listing?[]:undefined
      tx.onabort=()=>reject(tx.error || Error('保存失败'))
      tx.oncomplete=()=>resolve(value)
      request.onsuccess=()=>{
        try {
          if (listing) {
            // Keep only searchable text and counts, releasing each chat's Blob handles as we go.
            const cursor=request.result
            if (!cursor) return
            value.push(summary(cursor.value))
            cursor.continue()
            return
          }
          value=change ? change(request.result,store) : request.result
        } catch (error) {
          tx.abort()
          reject(error)
        }
      }
    })
  } finally { db.close() }
}

export async function loadChat(id) {
  const record=await access('get',id)
  if (!record) return
  record.version=storedVersion(record)
  record.facts??={}
  record.turns??=[]
  for (const turn of record.turns) {
    turn.answer??=''
    turn.steps??=[]
    turn.matches??=[]
    turn.previews??=[]
    // The gallery iterates preview slots and falls back to the corresponding original.
    while (turn.previews.length<turn.originals?.length) turn.previews.push(null)
    turn.count??=turn.previews.length
  }
  return record
}

export function saveChat(record) {
  return access('save',record.id,(current,store)=>{
    const version=record.version??0
    const saved={...record,updated:Date.now(),version:version+1}
    if (storedVersion(current)!==version) {
      saved.id=crypto.randomUUID()
      saved.title+='（副本）'
      saved.version=1
      store.add(saved)
    } else store.put(saved)
    return saved
  }).catch(error=>{
    if (error.name==='QuotaExceededError') toast('浏览器存储空间不足。请释放空间后返回当前对话，点击“重试保存”。')
    throw error
  })
}

export async function photoPreview(file) {
  const bitmap=await createImageBitmap(file)
  try {
    const scale=Math.min(1,640/Math.max(bitmap.width,bitmap.height))
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(bitmap.width*scale))
    canvas.height=Math.max(1,Math.round(bitmap.height*scale))
    const context=canvas.getContext('2d')
    context.fillStyle='#fff'
    context.fillRect(0,0,canvas.width,canvas.height)
    context.drawImage(bitmap,0,0,canvas.width,canvas.height)
    return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.84))
  } finally { bitmap.close() }
}

function summary(record) {
  const {id,facts,result}=record
  const turns=record.turns || []
  const latest=turns.at(-1)
  const lastLine=(latest?.answer || latest?.message || '').replace(/[*#`>]/g,'').replace(/\s+/g,' ').trim().slice(0,160)
  let photoCount=0
  let imageBytes=0
  const lines=[]
  for (const turn of turns) {
    photoCount+=turn.count??Math.max(turn.originals?.length||0,turn.previews?.length||0)
    for (const file of [...turn.originals||[],...turn.previews||[]]) imageBytes+=file?.size || 0
    lines.push(turn.message,turn.answer)
    for (const figure of turn.figures||[]) {
      imageBytes+=figure.blob?.size || 0
      lines.push(figure.label,figure.caption)
      for (const point of figure.marks||[]) lines.push(point.label)
    }
    for (const candidate of turn.result?.candidates||[]) lines.push(candidate.cn,candidate.name)
    for (const match of turn.matches||[]) lines.push([match.cn,match.name].filter(Boolean).join(' '))
  }
  for (const item of result?.candidates||[]) lines.push(['候选物种',item.cn,item.name].filter(Boolean).join(' · '))
  lines.push(facts?.location,facts?.genus,result?.summary)
  return {id,title:record.title || '未命名对话',updated:new Date(record.updated).getTime() || 0,version:storedVersion(record),
    lastLine,photoCount,imageBytes,rounds:turns.length,location:facts?.location,
    lines:lines.filter(Boolean).map(line=>String(line).replace(/\s+/g,' '))}
}

function excerpt(item,query) {
  if (!query || item.title.toLowerCase().includes(query)) return esc(item.lastLine)
  for (const line of item.lines) {
    const index=line.toLowerCase().indexOf(query)
    if (index<0) continue
    const start=Math.max(0,index-9)
    const end=index+query.length
    const before=(start?'…':'')+line.slice(start,index)
    return esc(before)+'<mark>'+esc(line.slice(index,end))+'</mark>'+esc(line.slice(end,end+120))
  }
  return null
}

export function chatArchive({active,busy,hasDraft,open,rename,remove,startNew}) {
  const list=$('#chatList')
  const search=$('#chatSearch')
  const count=$('#chatTotal')
  let rows=[]
  let generation=0

  function paint() {
    const query=search.value.trim().replace(/\s+/g,' ').toLowerCase()
    const matches=rows.map(item=>({item,line:excerpt(item,query)})).filter(match=>match.line!==null)
    count.textContent=matches.length+' 段对话'
    if (!rows.length) {
      list.innerHTML=`<div class="empty">${icon('History')}<h3>暂无聊天记录</h3><p>收到第一条回复后，对话会自动保存在这里。</p><a href="#chat">去对话鉴定</a></div>`
      return
    }
    if (!matches.length) {
      list.innerHTML=`<div class="empty">${icon('Search')}<h3>没有匹配的对话</h3><p>试试其他地点、物种名或标本编号。</p></div>`
      return
    }
    const current=active()
    list.innerHTML=matches.map(({item,line})=>{
      const location=item.title.includes(item.location)?'':item.location
      const info=[location,item.rounds+' 轮对话',item.photoCount?item.photoCount+' 张照片':''].filter(Boolean)
      const bytes=item.imageBytes
      if (bytes) info.push('图片约 '+(bytes<1048576?Math.ceil(bytes/1024)+' KB':(bytes/1048576).toFixed(1)+' MB'))
      return `<div class="archive-row" data-conversation="${esc(item.id)}">
        <button class="archive-open" type="button" data-action="open">
          <span class="archive-mark">${icon(item.photoCount?'Images':'NotebookPen')}</span>
          <span class="archive-copy">
            <span class="archive-title"><strong>${esc(item.title)}</strong>${item.id===current?'<span class="chip">当前对话</span>':''}</span>
            <span class="archive-line">${line}</span>
            <small>${esc(info.join(' · '))}</small>
          </span>
          <time>${item.updated?esc(dateFormat.format(item.updated)):''}</time>
        </button>
        <div class="archive-actions">
          <button type="button" class="icon-button" data-action="rename" aria-label="重命名对话" title="重命名">${icon('PencilLine')}</button>
          <button type="button" class="icon-button" data-action="delete" aria-label="删除对话" title="删除">${icon('Trash2')}</button>
        </div>
      </div>`
    }).join('')
  }

  async function show() {
    const at=++generation
    try {
      const saved=await access('list')
      if (at!==generation) return
      rows=saved.sort((a,b)=>b.updated-a.updated)
      search.disabled=false
      paint()
    } catch {
      if (at!==generation) return
      rows=[]
      search.disabled=true
      count.textContent=''
      list.innerHTML='<div class="empty">聊天记录读取失败，请检查浏览器的站点存储权限。</div>'
    }
  }

  function edit(item,deleting) {
    const title=esc(item.title)
    const draftWarning=item.id===active() && hasDraft()?'当前对话尚未保存的内容也会一并清除。':''
    modal(deleting?'删除聊天记录':'重命名对话',`<form class="stack" id="editChat">
      ${deleting?`<p>确定删除“${title}”吗？这段对话、原图及分析图将从本机浏览器中移除。${draftWarning}</p>`:
        `<label>对话名称<input id="archiveTitle" value="${title}" maxlength="80" required autofocus autocomplete="off"></label>`}
      <div class="archive-edit-actions"><button type="button" class="secondary" id="cancelEdit">取消</button>
        <button class="${deleting?'danger':'primary'}">${deleting?'确认删除':'保存名称'}</button></div>
    </form>`)
    const form=$('#editChat')
    $('#archiveTitle')?.select()
    $('#cancelEdit').onclick=close
    form.onsubmit=async event=>{
      event.preventDefault()
      if (busy()) return toast('当前对话正在处理，请稍候。')
      const name=$('#archiveTitle')?.value.trim()
      if (!deleting && !name) return toast('请填写对话名称。')
      const submit=form.querySelector('button:last-child')
      if (submit.disabled) return
      submit.disabled=true
      try {
        const saved=await access('edit',item.id,(current,store)=>{
          if (storedVersion(current)!==item.version) throw new RangeError('对话已在其他页面更新，请重新选择。')
          if (deleting) store.delete(item.id)
          else {
            current.title=name
            current.version=item.version+1
            store.put(current)
          }
          return current
        })
        if (deleting) remove(item.id)
        else rename(saved)
        if (form.isConnected) close()
        await show()
      } catch (error) {
        submit.disabled=false
        if (error instanceof RangeError) {
          if (form.isConnected) close()
          await show()
          toast(error.message)
        } else toast('未能更新聊天记录，请检查本机存储后重试。')
      }
    }
  }
  search.oninput=paint
  list.onclick=event=>{
    const action=event.target.closest('[data-action]')
    if (!action) return
    if (busy()) return toast('当前对话正在处理，请稍候。')
    const id=action.closest('[data-conversation]').dataset.conversation
    const item=rows.find(row=>row.id===id)
    if (!item) return
    if (action.dataset.action==='open') return open(item)
    edit(item,action.dataset.action==='delete')
  }
  $('#archiveNewChat').onclick=startNew
  return show
}
