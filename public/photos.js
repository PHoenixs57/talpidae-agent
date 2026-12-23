import { $, api, esc, icon, options, toast, modal, close } from './ui.js'
import { annotate } from './annotate.js'

const views = { '':'自动判断视角', upper:'头骨腹面', lower:'下颌侧面', skull:'其他头骨视角', animal:'外形照片' }
const noImage = '请使用 8 MB 以内的 JPG、PNG 或 WebP 图像。'
const title = {visibleUpper:'单侧可见上颌牙冠',visibleLower:'单侧可见下颌牙冠',genus:'属名'}

export function checkPhotoFile(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || !file.size || file.size > 8388608) throw Error(noImage)
}

export function readImage(file) {
  checkPhotoFile(file)
  return new Promise((resolve,reject)=>{
    const reader = new FileReader()
    reader.onerror = () => reject(Error('无法打开照片，请换一张再试。'))
    reader.onload = () => resolve(reader.result)
    reader.readAsDataURL(file)
  })
}

export function photoEditor(meta, apply, changed) {
  let list = []
  const drop = $('#drop')
  const target = $('#photos')
  const picker = $('#picker')
  let session = ''
  const canAnalyze = ()=>meta.vision.mode !== 'manual'

  function hint(observation) {
    if (!observation) return ''
    const {view,source,note,suggestions,reviewed} = observation
    const cues = Object.entries(suggestions).map(([key,value]) => {
      const choice = meta.traits[key]
      return choice ? choice[1][value] : title[key]+' '+value
    })
    return `<div class="observation"><b>${esc(view)}</b> · ${esc(source)}
      <p>${esc(note)}</p>${cues.length ? `<p>${esc(cues.join('，'))}</p>
        <div class="actions"><button type="button" class="text-button" data-photo="review">${icon('PencilLine')}核对与修正</button>
        ${reviewed ? '<span class="quiet">已处理，按表单鉴定</span>' : '<button type="button" class="subtle" data-photo="skip">忽略建议</button>'}</div>` : ''}</div>`
  }
  function paint() {
    const location = meta.vision.mode==='gpt'?'OpenAI':meta.vision.destination
    $('#imageStatus').textContent = (list.length ? list.length+'/4 张 · ' : '')+location+' · '+meta.vision.label
    drop.hidden = list.length >= 4
    target.innerHTML = list.map((photo,index) => `
      <div class="photo" data-index="${index}">
        <div class="row">
          <button type="button" class="thumb" data-photo="edit" aria-label="查看大图"><img src="${photo.data}" alt="标本预览"></button>
          <div class="photo-main"><strong>${esc(photo.name)}</strong>
            <select aria-label="照片视角" ${photo.loading ? 'disabled' : ''}>${options(views,photo.view)}</select></div>
          <button type="button" class="icon-button" data-photo="remove" aria-label="移除照片">${icon('X')}</button>
        </div>
        <div class="actions">
          ${canAnalyze()||photo.example ? `<button type="button" data-photo="analyze" class="text-button" ${photo.loading?'disabled':''}>${photo.loading ? '<span class="spinner"></span>正在读图…' : icon('ScanEye')+(photo.observation?'重新读图':'读图')}</button>`:''}
          <button type="button" class="text-button" data-photo="edit">${icon('Crosshair')}图上标注</button>
          ${canAnalyze() && !photo.observation && !photo.loading ? `<label class="check minor"><input type="checkbox" data-manual ${photo.manualOnly?'checked':''}>跳过自动读图</label>` : ''}
          ${photo.marks ? '<small>已暂存标注</small>':''}
        </div>
        ${hint(photo.observation)}
      </div>`).join('')
  }
  function review(photo) {
    const {suggestions} = photo.observation
    modal('核对图像建议',`<p class="minor">修改后写入表单，留空的建议会被忽略。可见牙冠数按下限处理，完整齿数需单独确认。</p>
      <form class="stack" id="reviewForm">${Object.entries(suggestions).map(([key,value])=>{
        const choice=meta.traits[key]
        const values=key==='genus'?meta.genera:choice?.[1]
        return `<label>${esc(title[key]||choice[0])}${values ?
          `<select name="${key}">${options({'':'忽略本项',...values},value)}</select>` :
          `<input type="number" min="1" max="12" name="${key}" value="${value}">`}</label>`
      }).join('')}<button class="primary">写入已核对的特征</button></form>`)
    $('#reviewForm').onsubmit = event => {
      event.preventDefault()
      const data = Object.fromEntries([...new FormData(event.target)].filter(([,v])=>v!==''))
      if (apply(data) === false) return
      photo.observation.reviewed = true
      changed()
      paint()
      close()
    }
  }
  async function analyze(photo, forceModel=false) {
    if (!photo.loading) {
      if (session && !window.confirm('将原图「'+photo.name+'」发送给 OpenAI 的 '+meta.vision.label+' 读图？\n本次按 API 用量计费。')) {
        throw Error('已取消发送。可勾选“跳过自动读图”后继续鉴定。')
      }
      if (meta.vision.mode==='configured' && !photo.authorized) {
        if (!window.confirm('本次读图会将该照片发送至 '+meta.vision.destination+'，是否继续？')) throw Error('已取消读图，可使用图上标注。')
        photo.authorized=true
      }
      photo.manualOnly=false
      const input = {data:photo.data,view:photo.view,forceModel}
      const request = session ? api('gpt/observe',{...input,session}) : api('observe',input)
      photo.loading = request.then(res => {
        photo.observation = res
        return res
      }).finally(()=>{ delete photo.loading; paint() })
      paint()
    }
    return photo.loading
  }
  async function add(files) {
    const current = list
    for (const file of files) {
      if (current!==list) break
      if (list.length>=4) return toast('同一标本最多可添加 4 张照片。')
      try {
        const data = await readImage(file)
        if (current!==list || list.length>=4) break
        list.push({name:file.name||'粘贴的照片',view:'',data})
        paint()
        changed()
      } catch (error) { toast(error.message) }
    }
  }
  drop.onclick = () => picker.click()
  picker.onchange = () => { add([...picker.files]); picker.value='' }
  drop.ondragover = event => { event.preventDefault(); drop.classList.add('drag') }
  drop.ondragleave = () => drop.classList.remove('drag')
  drop.ondrop = event => { event.preventDefault(); drop.classList.remove('drag'); add([...event.dataTransfer.files]) }
  document.addEventListener('paste',event=>{
    if ($('#identify').hidden || $('#modal').open || !event.clipboardData?.files.length) return
    event.preventDefault()
    add([...event.clipboardData.files])
  })
  target.onchange = event => {
    const photo = list[event.target.closest('.photo').dataset.index]
    if (event.target.hasAttribute('data-manual')) {
      photo.manualOnly = event.target.checked
      changed()
      return
    }
    photo.view=event.target.value
    delete photo.observation
    paint()
    changed()
  }
  target.onclick = async event => {
    const button = event.target.closest('[data-photo]')
    if (!button) return
    const index = Number(button.closest('.photo').dataset.index)
    const photo = list[index]
    const action = button.dataset.photo
    if (action==='review') return review(photo)
    if (action==='edit') {
      await annotate(photo,meta,(data,append)=>{
        if (apply(data,append)===false) return false
        if (!photo.observation) photo.manualOnly = true
        paint()
      })
      paint()
      return
    }
    if (action==='analyze') {
      changed()
      try { await analyze(photo,Boolean(photo.observation?.reference && canAnalyze())) }
      catch (error) { toast(error.message) }
    } else if (action==='remove') {
      list.splice(index,1)
      if (photo.marks || photo.observation?.reviewed) toast('已移除照片，写入表单的数据可以手动清除。')
    } else if (action==='skip') photo.observation.reviewed=true
    paint()
    changed()
  }
  return {
    get reading() { return list.some(photo=>photo.loading) },
    selectVision(vision,id) {
      session=id
      meta.vision=vision
      for (const photo of list) {
        delete photo.authorized
        delete photo.observation
      }
      if (list.length) changed()
      paint()
    },
    clear() { list = []; paint() },
    get count() { return list.length },
    get waiting() { return list.some(photo=>!photo.observation && !photo.manualOnly) },
    async example() {
      const current = list
      for (const [file,view,name] of [['image4.png','upper','汇报图 4 · 头骨腹面'],['image5.png','lower','汇报图 5 · 下颌侧面']]) {
        const response = await fetch('/'+file)
        const data = await readImage(await response.blob())
        if (current!==list) return
        const photo = {name,view,data,example:true}
        list.push(photo)
        photo.observation = await api('observe',{data,view})
        photo.observation.reviewed = true
      }
      paint()
    },
    async inspect() {
      const current = list
      const results = []
      for (const photo of current) {
        if (current!==list) break
        const observation = photo.manualOnly && !photo.observation
          ? {view:views[photo.view]||'手动标注',source:'手动记录',suggestions:{},note:'按表单中的已核对数据比对。',reviewed:true}
          : photo.observation || await analyze(photo)
        results.push({...observation, name:photo.name, marks:photo.marks})
      }
      return structuredClone(results)
    },
  }
}
