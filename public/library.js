import { $, esc, taxName, chip, icon, options, cite, link, span, modal, api, toast } from './ui.js'

const row = (label, text) => text ? `<div><dt>${esc(label)}</dt><dd>${text}</dd></div>` : ''
const toOptions = dict => Object.fromEntries(Object.entries(dict).map(([key,[label]])=>[key,label]))
const toText = (t,meta) => (t.countries||[]).map(k=>(meta.countries[k.replace('?','')]||k)+(k.endsWith('?')?'?':'')).join('、')

const imageKinds = {photo:'照片',specimen:'标本照',illustration:'插图',map:'分布图'}
const imageKind = image=>imageKinds[image.kind] || '图片'
const localImage = path=>typeof path==='string' && /^\/(?:species\/[a-z0-9-]+\.(?:jpg|png|webp)|image[45]\.png)$/.test(path)
const speciesImages = taxon=>Array.isArray(taxon.images) ? taxon.images.filter(image=>localImage(image?.src)) : []
const imageLabel = image=>[image.tentative && '文献暂名 '+image.tentative,imageKind(image),image.caption].filter(Boolean).join(' · ')

function thumbnail(image) {
  if (!image) return `<span class="species-thumb" role="img" aria-label="暂无图片">${icon('Image')}</span>`
  const src = localImage(image.thumb) ? image.thumb : image.src
  const fallback = src===image.src ? '' : `data-fallback="${esc(image.src)}"`
  return `<span class="species-thumb" data-kind="${esc(image.kind)}" title="${esc(imageLabel(image))}">
    <img loading="lazy" decoding="async" src="${esc(src)}" ${fallback} alt=""></span>`
}

function speciesEntry(taxon) {
  const [image] = speciesImages(taxon)
  const notes = []
  if (image && ['map','illustration'].includes(image.kind)) notes.push(imageKind(image))
  if (image?.tentative) notes.push('文献暂名待核')
  if (image?.panel) notes.push(esc(image.panel))
  return `<span class="species-entry">${thumbnail(image)}<span>${taxName(taxon)}
    ${notes.length?`<small class="species-note">${notes.join(' · ')}</small>`:''}</span></span>`
}

function imageError({target}) {
  if (target.tagName!=='IMG') return
  if (target.dataset.fallback) {
    target.src=target.dataset.fallback
    delete target.dataset.fallback
    return
  }
  const thumb = target.closest('.species-thumb')
  if (thumb) {
    thumb.outerHTML=thumbnail()
    return
  }
  const frame = target.closest('.species-lightbox, .species-gallery > figure')
  if (!frame) return
  for (const button of frame.querySelectorAll('.species-open, .species-zoom, .species-pan button')) {
    if (button===document.activeElement) {
      const fallback=frame.querySelector('.species-back, [data-step="1"]') || $('#addEvidence')
      fallback.focus({preventScroll:true})
    }
    button.disabled=true
  }
  target.outerHTML=`<span role="status">${icon('Image')} 图片暂不可用</span>`
}

function imageCredits(image) {
  const credits = [
    image.credit && esc(image.credit),
    image.source && link('图源',image.source),
    (image.license || image.licenseUrl) && link(image.license?'许可 '+image.license:'许可说明',image.licenseUrl),
    image.plate && link(image.plate.title,image.plate.url),
  ].filter(Boolean)
  return `${image.caption?`<div>${esc(image.caption)}</div>`:''}
    ${credits.length?`<div class="species-credit">${credits.map(text=>`<span>${text}</span>`).join('')}</div>`:''}`
}

function galleryMarkup(images,name) {
  const multiple = images.length>1
  const arrows = multiple ? `<div class="species-arrows">
    <button type="button" data-step="-1" aria-label="上一张">${icon('ChevronRight')}</button>
    <span class="species-count"></span>
    <button type="button" data-step="1" aria-label="下一张">${icon('ChevronRight')}</button></div>` : ''
  const strip = images.map((image,i)=>`
    <button type="button" aria-label="第 ${i+1} 张，${esc(imageLabel(image))}">
      ${thumbnail(image)}${esc(image.view || imageKind(image))}
    </button>`).join('')
  return `
    <figure>
      <button class="species-open" type="button" aria-haspopup="dialog">
        <span class="species-bar"><span class="species-label"></span><span class="species-expand">${icon('Expand')}放大</span></span>
        <span class="species-picture"></span>
      </button>
      ${multiple?`<div class="species-bar">
        <div class="species-strip" role="group" aria-label="选择图片，可用左右方向键切换">${strip}</div>${arrows}
      </div>`:''}
      <figcaption class="species-description" aria-live="polite"></figcaption>
    </figure>
    <dialog class="species-lightbox" aria-label="${esc(name)} 图库">
      <div class="species-bar">
        <button type="button" class="species-back">${icon('ArrowLeft')}返回档案</button>
        <button type="button" class="species-zoom"></button>${arrows}
      </div>
      <figure>
        <div class="species-pan"><button type="button" class="species-picture"></button></div>
        <figcaption aria-live="polite"><div class="species-label"></div><div class="species-description"></div></figcaption>
      </figure>
    </dialog>`
}

function mountGallery(images,name) {
  const gallery = $('#modalContent .species-gallery')
  gallery.addEventListener('error',imageError,true)
  gallery.innerHTML=galleryMarkup(images,name)
  const preview = gallery.querySelector('figure')
  const open = gallery.querySelector('.species-open')
  const viewer = gallery.querySelector('dialog')
  const pan = viewer.querySelector('.species-pan')
  const zoom = pan.querySelector('button')
  const zoomToggle = viewer.querySelector('.species-zoom')
  const choices = gallery.querySelectorAll('.species-strip button')
  let index = 0

  function setZoom(enlarged) {
    const label=enlarged?'适应屏幕':'放大两倍'
    zoom.setAttribute('aria-pressed',String(enlarged))
    zoom.setAttribute('aria-label',label)
    zoomToggle.innerHTML=enlarged?icon('ZoomOut')+'适屏':icon('ZoomIn')+'2×'
    zoomToggle.setAttribute('aria-label',label)
    pan.scrollLeft=(pan.scrollWidth-pan.clientWidth)/2
    pan.scrollTop=(pan.scrollHeight-pan.clientHeight)/2
  }
  function show(next) {
    index=(next+images.length)%images.length
    const image=images[index]
    const frame=viewer.open ? viewer : preview
    const labels=[]
    if (image.tentative) labels.push(`文献暂名 <i>${esc(image.tentative)}</i>`)
    else if (viewer.open) labels.push(`<i>${esc(name)}</i>`)
    if (image.view) labels.push(esc(image.view))
    if (image.panel) labels.push(`<span class="species-panel">${esc(image.panel)}</span>`)
    frame.querySelector('.species-label').innerHTML=chip(imageKind(image),image.tentative?'warm':'')+labels.join(' · ')
    frame.querySelector('.species-description').innerHTML=imageCredits(image)
    const picture=frame.querySelector('.species-picture')
    picture.closest('button').disabled=false
    picture.innerHTML=`<img src="${esc(image.src)}" alt="${esc(image.caption || imageKind(image))}">`
    if (choices.length) frame.querySelector('.species-count').textContent=`${index+1} / ${images.length}`
    if (viewer.open) {
      zoomToggle.disabled=false
      return setZoom(false)
    }
    if (!choices.length) return
    choices.forEach((button,i)=>{
      button.setAttribute('aria-pressed',String(i===index))
      button.tabIndex=i===index ? 0 : -1
    })
    const selected=choices[index]
    const strip=selected.parentElement
    strip.scrollLeft=selected.offsetLeft-(strip.clientWidth-selected.offsetWidth)/2
  }
  choices.forEach((button,i)=>button.onclick=()=>show(i))
  for (const button of gallery.querySelectorAll('[data-step]')) {
    button.onclick=()=>show(index+Number(button.dataset.step))
  }
  gallery.onkeydown=event=>{
    if (!choices.length || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.target===zoom && zoom.ariaPressed==='true') return
    if (event.key!=='ArrowLeft' && event.key!=='ArrowRight') return
    event.preventDefault()
    show(index+(event.key==='ArrowRight'?1:-1))
    if (event.target.closest('.species-strip')) choices[index].focus({preventScroll:true})
  }
  open.onclick=()=>{
    viewer.showModal()
    show(index)
  }
  zoomToggle.onclick=zoom.onclick=()=>setZoom(zoom.ariaPressed!=='true')
  viewer.querySelector('.species-back').onclick=()=>viewer.close()
  viewer.onclose=()=>{
    show(index)
    open.focus({preventScroll:true})
  }
  show(0)
  open.focus({preventScroll:true})
}

export function library(meta,knowledge,changed) {
  const names = {...toOptions(meta.fields), ...toOptions(meta.toothFields), ...toOptions(meta.traits), place:'采集地点'}
  const genera = Object.fromEntries(Object.entries(meta.genera).map(([key,cn])=>[key,cn?cn+' · '+key:key]))
  $('#library').innerHTML = `
    <div class="titlebar"><div><h1>物种知识库</h1><p id="filterCount"></p></div></div>
    <div class="panel">
      <div class="library-controls">
        <div class="searchbox">${icon('Search')}<input type="search" id="search" aria-label="检索物种" placeholder="中文名、学名、别名或分布地"></div>
        <select id="group" aria-label="属名筛选">${options({'':'全部属',...genera})}</select>
        <select id="origin" aria-label="来源筛选">${options({'':'全部来源',...meta.origins,expert:'有专家补录'})}</select>
      </div>
      <div class="list-row species-row head"><span>物种</span><span>属名</span><span>可用资料</span><span>收录来源</span><span></span></div>
      <div id="taxa"></div>
    </div>`
  function list() {
    const word=$('#search').value.trim().toLowerCase()
    const group=$('#group').value
    const origin=$('#origin').value
    const updated = new Set(knowledge.entries.map(e=>e.name))
    const records=knowledge.taxa.filter(t=>{
      if (group && t.genus!==group) return false
      if (origin==='expert' ? !updated.has(t.name) : origin && t.origin!==origin) return false
      return [t.cn,t.commonName,t.name,t.genusCn,t.aliases,...t.countries||[],toText(t,meta),...t.places.map(p=>p.region)]
        .join(' ').toLowerCase().includes(word)
    })
    $('#filterCount').textContent = '显示 '+records.length+' / '+knowledge.taxa.length+' 条记录 · '+knowledge.entries.length+' 条本地补录'
    $('#taxa').innerHTML = records.map(t=>{
      const fields=[]
      if (t.countries?.length || t.places.length) fields.push('分布')
      if (Object.keys(t.measures).length) fields.push('尺度')
      if (t.teeth) fields.push('齿式')
      if (Object.keys(t.traits).length) fields.push('形态')
      return `<button class="list-row species-row" data-species="${esc(t.name)}">
        ${speciesEntry(t)}<span>${esc(t.genusCn)}<em class="latin">${esc(t.genus)}</em></span>
        <span class="minor">${fields.join(' · ')||'待补证'}${updated.has(t.name)?' · 已补录':''}</span>
        ${chip(meta.origins[t.origin],t.origin==='sheet'?'':'gray')}${icon('ChevronRight')}</button>`
    }).join('') || '<div class="empty">请调整关键词或筛选范围。</div>'
  }
  $('#search').oninput=$('#group').onchange=$('#origin').onchange=list
  $('#taxa').addEventListener('error',imageError,true)
  $('#taxa').onclick = event=>{
    const target=event.target.closest('[data-species]')
    if (target) profile(target.dataset.species)
  }
  async function update(body,name) {
    const dialogContent=$('#modalContent').firstElementChild
    const latest = await api('expert',body)
    Object.assign(knowledge,latest)
    list()
    changed()
    if ($('#modal').open && $('#modalContent').firstElementChild===dialogContent) profile(name)
    toast('知识库已更新，重新鉴定即可使用当前资料。')
  }
  function profile(name) {
    const taxon = knowledge.taxa.find(t=>t.name===name)
    if (!taxon) return toast('当前知识库中查不到此条目。')
    const {aliases,origin,sheetRow,typeLocality,typeSpecimen,authority,teeth,measures,places,notes,traits} = taxon
    const images = speciesImages(taxon)
    const ref = key=>cite(key,knowledge.references)
    const entries = knowledge.entries.filter(e=>e.name===name).reverse()
    const records=entries.map(e=>{
      const v = meta.fields[e.field] ? span(e.min,e.max)+' '+meta.fields[e.field][1] : meta.traits[e.field]?.[1][e.value] || e.value
      return `<div class="readout"><div class="between"><b>${esc(names[e.field])} · ${esc(v)}</b><button class="subtle" data-remove="${esc(e.id)}">移除</button></div>
        <p>${esc(e.source)} · ${esc(e.created.slice(0,10))}</p>${e.note?`<p>${esc(e.note)}</p>`:''}</div>`
    }).join('')
    const counts = Object.entries(teeth?.counts||{}).map(([k,v])=>{
      const refId=teeth.overrides?.[k]||(k==='total'&&teeth.derivedTotal)
      return row(names[k], v+' 枚 '+(refId?ref(refId):''))
    }).join('')
    const metrics = Object.entries(measures).map(([key,v])=>{
      const [title,unit,code]=meta.fields[key]
      return row(title,`<b>${span(v.min,v.max)} ${unit}</b> · ${code} ${v.n?'（n = '+v.n+'）':''} ${esc(v.note)}<div>${ref(v.source)}</div>`)
    }).join('')
    const characters=Object.entries(traits).map(([key,v])=>row(names[key],esc(meta.traits[key][1][v.value])+' '+ref(v.source))).join('')
    const levels=Map.groupBy(places,p=>p.source)
    const regions=[...levels].map(([key,sites])=>row('地点记录',esc(sites.map(p=>p.region).join('、'))+' '+ref(key))).join('')
    modal('物种档案',`
      <div class="between">${taxName(taxon)}${chip(meta.origins[origin])}</div>
      ${images.length?'<div class="species-gallery"></div>':''}
      <div class="actions"><button id="addEvidence" class="primary">${icon('Plus')}补录证据</button>
        ${taxon.mdd?link('MDD '+taxon.mdd,'https://www.mammaldiversity.org/taxon/'+taxon.mdd+'/'):''}
        ${taxon.originalLink?link('原始描述',taxon.originalLink):''}</div>
      <dl class="meta">
        ${row('原始名录',sheetRow?'属种对照 · 第 '+sheetRow+' 行':'')}
        ${row('检索别名',esc(aliases?.join('、')))}${row('英文名',esc(taxon.commonName))}${row('命名人',esc(authority))}
        ${row('分布地',taxon.countries?esc(toText(taxon,meta))+' '+ref('mdd'):'')}${regions}
        ${row('模式产地',esc(typeLocality))}${row('模式标本',esc(typeSpecimen))}
      </dl>
      ${notes.map(n=>`<p class="callout caution">${esc(n.text)} ${ref(n.source)}</p>`).join('')}
      ${taxon.provisional?'<p class="callout caution">名录中的暂定标签，需查原始标本及鉴定记录。</p>':''}
      ${counts||characters?`<h3>齿式与形态</h3><dl class="meta">
        ${teeth?row(teeth.genusLevel?'属级典型齿式':teeth.limited?'典型齿式':'齿式记录',esc(teeth.formula)+' '+ref(teeth.source)):''}
        ${teeth?.genusLevel?row('适用范围','物种级齿式待核实。属级记录仅作辅助比对，已补录的牙位采用专家记录。'):''}
        ${counts}${characters}</dl>`:''}
      ${metrics?`<h3>测量记录</h3><dl class="meta">${metrics}</dl>`:''}
      ${entries.length?`<h3>本地专家补录</h3>${records}`:''}`)
    if (images.length) mountGallery(images,name)
    $('#addEvidence').onclick = ()=>editor(name)
    $('#modalContent').onclick = async event=>{
      const button = event.target.closest('[data-remove]')
      if (!button || !confirm('移除此条本地证据并恢复之前的记录？')) return
      button.disabled=true
      try { await update({remove:button.dataset.remove},name) }
      catch (e) { button.disabled=false; toast(e.message) }
    }
  }
  function editor(name) {
    modal('补录证据',`<h3 class="latin">${esc(name)}</h3>
      <p class="minor">写入本机知识库。地点记录累加，同一指标取最近补录值，移除后恢复上一次的记录。</p>
      <form class="stack" id="expertForm">
        <label>证据类型<select name="field">${options(names)}</select></label>
        <div id="expertValues"></div>
        <label>来源<input required maxlength="250" name="source" placeholder="文献、表号或馆藏标本编号"></label>
        <label>备注<textarea rows="2" maxlength="400" name="note" placeholder="样本量、测量端点、年龄或地域限制"></textarea></label>
        <div class="row"><button class="primary">${icon('Save')}保存证据</button><button class="secondary" type="button" id="back">返回档案</button></div>
      </form>`)
    const form=$('#expertForm')
    function values() {
      const key=form.elements.field.value
      const metric=meta.fields[key]
      let html
      if (metric) {
        html=`<div class="grid2">
          <label>参考下限 · ${metric[1]}<input type="number" step="any" required name="min"></label>
          <label>参考上限 · ${metric[1]}<input type="number" step="any" name="max" placeholder="单点值可留空"></label></div>`
      } else if (meta.traits[key]) {
        html=`<label>形态描述<select name="value">${options(meta.traits[key][1])}</select></label>`
      } else if (meta.toothFields[key]) {
        html=`<label>牙数<input type="number" required min="1" max="${meta.toothFields[key][1]}" name="value"></label>`
      } else html='<label>地点名称<input required maxlength="40" name="value" placeholder="如 宝兴县，请一次填写一个地点"></label>'
      $('#expertValues').innerHTML=html
    }
    form.elements.field.onchange=values
    values()
    $('#back').onclick=()=>profile(name)
    form.onsubmit=async event=>{
      event.preventDefault()
      const data={name,...Object.fromEntries(new FormData(form).entries())}
      if (meta.fields[data.field]) {
        data.min=Number(data.min)
        data.max=data.max===''?data.min:Number(data.max)
      } else if (meta.toothFields[data.field]) data.value=Number(data.value)
      event.submitter.disabled=true
      try { await update(data,name) }
      catch (e) { event.submitter.disabled=false; toast(e.message) }
    }
  }
  list()
  return profile
}
