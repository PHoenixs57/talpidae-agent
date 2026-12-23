import { $, esc, icon, modal, close, toast } from './ui.js'
import { guides } from './guides.js'
import { measurementPoints, overlay, toothPoints, validRegion } from './overlay.js'

function caption(figure) {
  if (figure.kind==='comparison') return '图 '+(figure.images||[]).join('、')+' · 按顺序并排，比例各异'
  if (figure.kind==='reference') return guides[figure.guide]?.caption || figure.caption || '参考图暂不可用。'
  if (figure.manual) return '图 '+figure.image+(figure.kind==='crop'?' · 人工选区':' · 人工复核')
  if (figure.kind==='annotation') return '图 '+figure.image+' · 模型标注，待复核'
  return '图 '+figure.image+' · '+(figure.automatic?'本机选区':'模型选区')+(figure.enhanced?' · 对比度与锐度增强':'')
}

function turnImages(turn) {
  const count=Math.max(turn.originals?.length||0,turn.previews?.length||0)
  return Array.from({length:count},(_,i)=>turn.originals?.[i] || turn.previews?.[i])
}

function reviewFigure(turn,source) {
  if (source.kind==='annotation') return source
  return turn.figures?.findLast(figure=>figure.image===source.image && figure.kind==='annotation' &&
    (toothPoints(figure).length || measurementPoints(figure).length)) || source
}

function photoButton(src,title,open) {
  const button=document.createElement('button')
  button.type='button'
  button.className='analysis-photo'
  button.innerHTML=`<img src="${esc(src)}" alt="${esc(title)}"><span>${icon('Expand')}${esc(title)}</span>`
  button.onclick=open
  return button
}

function addOverlay(img,figure) {
  function draw() {
    if (!img.naturalWidth) return
    const layer=document.createElement('img')
    layer.className='analysis-layer'
    layer.alt=''
    layer.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(overlay(figure,img.naturalWidth,img.naturalHeight))
    img.after(layer)
  }
  if (img.complete) draw()
  else img.addEventListener('load',draw,{once:true})
}

function editRegion(src,figure,apply) {
  modal('调整选区',`<div class="region-editor"><img src="${esc(src)}" alt="选择标本图的局部区域"><span></span></div>
    <p class="hint" id="regionHint">依次点击两个对角，或直接拖框。</p>
    <div class="between"><label class="check"><input id="regionEnhance" type="checkbox" ${figure.enhanced?'checked':''}>增强对比度</label>
    <button type="button" class="primary" id="regionApply">保存局部图</button></div>`,true)
  const editor=$('.region-editor')
  const outline=editor.querySelector('span')
  const img=editor.querySelector('img')
  const submit=$('#regionApply')
  const hint=$('#regionHint')
  let region=validRegion(figure.region)?figure.region:null
  let corner=null
  let drag=null
  let saving=false
  function draw() {
    outline.hidden=!region
    submit.disabled=saving || !!drag || !img.naturalWidth || !region || region.w<8 || region.h<8
    if (region) Object.assign(outline.style,{
      left:region.x/10+'%',top:region.y/10+'%',width:region.w/10+'%',height:region.h/10+'%',
    })
  }
  function position(event) {
    const rect=img.getBoundingClientRect()
    const bound=n=>Math.min(1000,Math.max(0,Math.round(n*1000)))
    return {x:bound((event.clientX-rect.left)/rect.width),y:bound((event.clientY-rect.top)/rect.height)}
  }
  function move(event) {
    const {x,y}=position(event)
    const {start}=drag
    region={x:Math.min(x,start.x),y:Math.min(y,start.y),w:Math.abs(x-start.x),h:Math.abs(y-start.y)}
  }
  editor.onpointerdown=event=>{
    if (saving || drag || !event.isPrimary || event.button!==0 || !img.naturalWidth) return
    event.preventDefault()
    editor.setPointerCapture(event.pointerId)
    drag={id:event.pointerId,start:corner || position(event),previous:region}
    move(event)
    draw()
  }
  editor.onpointermove=event=>{
    if (drag?.id!==event.pointerId) return
    move(event)
    draw()
  }
  editor.onpointerup=event=>{
    if (drag?.id!==event.pointerId) return
    move(event)
    const {start}=drag
    drag=null
    draw()
    corner=submit.disabled?start:null
    hint.textContent=corner?'再点击选区的另一角。':'可重新框选，原图保留在对话中。'
  }
  editor.onpointercancel=editor.onlostpointercapture=event=>{
    if (drag?.id!==event.pointerId) return
    region=drag.previous
    drag=null
    draw()
  }
  img.onload=draw
  img.onerror=()=>{ hint.textContent='图片加载失败，请重新打开照片。' }
  draw()
  submit.onclick=async()=>{
    if (submit.disabled) return
    saving=true
    $('#regionEnhance').disabled=true
    draw()
    const enhanced=$('#regionEnhance').checked
    const selected={...region}
    const blob=await cropImage(img,selected,enhanced).catch(()=>null)
    if (!submit.isConnected || !$('#modal').open) return
    if (!blob) {
      saving=false
      $('#regionEnhance').disabled=false
      draw()
      return toast('局部图生成失败，请重新选择。')
    }
    close()
    apply({image:figure.image,kind:'crop',label:enhanced?'人工选区 · 对比度增强':'人工选区',manual:true,region:selected,enhanced,blob})
  }
}

async function cropImage(img,region,enhanced) {
  const left=Math.floor(region.x*img.naturalWidth/1000)
  const top=Math.floor(region.y*img.naturalHeight/1000)
  const w=Math.ceil((region.x+region.w)*img.naturalWidth/1000)-left
  const h=Math.ceil((region.y+region.h)*img.naturalHeight/1000)-top
  const factor=Math.min(4,1600/Math.max(w,h))
  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(w*factor))
  canvas.height=Math.max(1,Math.round(h*factor))
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#fff'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  if (enhanced) ctx.filter='contrast(125%)'
  ctx.drawImage(img,left,top,w,h,0,0,canvas.width,canvas.height)
  return new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.95))
}

export function photoPanels({busy,review,save,attach}) {
  const urls=new Map()
  function url(blob) {
    if (!urls.has(blob)) urls.set(blob,URL.createObjectURL(blob))
    return urls.get(blob)
  }
  function clear() {
    for (const src of urls.values()) URL.revokeObjectURL(src)
    urls.clear()
  }
  function showOriginal(turn,i,file) {
    const title='图 '+(i+1)
    const old=!turn.originals?.[i]
    const actions=review && attach?`<div class="actions"><button type="button" class="secondary" id="reuseOriginal">${icon('ImagePlus')}${old?'用预览追问':'用原图追问'}</button>
      <button type="button" class="primary" id="reviewOriginal">${icon('Crosshair')}标注并复核</button></div>`:''
    modal(title+(old?' · 历史预览':' · 标本原图'),`<img class="chat-enlarged" src="${esc(url(file))}" alt="${title}">${actions}`,true)
    if (!actions) return
    $('#reuseOriginal').onclick=()=>{
      if (busy()) return toast('请等待当前回复完成。')
      if (attach(file,title)) close()
    }
    $('#reviewOriginal').onclick=()=>{
      if (busy()) return toast('请等待当前回复完成。')
      review(turn,reviewFigure(turn,{image:i+1}),url(file))
    }
  }
  function showSent(row,turn) {
    const strip=document.createElement('div')
    strip.className='chat-sent-photos'
    turnImages(turn).forEach((file,i)=>{
      if (!file) return
      const thumb=turn.previews?.[i] || file
      strip.append(photoButton(url(thumb),'图 '+(i+1),()=>showOriginal(turn,i,file)))
    })
    if (strip.childElementCount) row.querySelector('.chat-question').append(strip)
  }
  function showFigures(panel,turn,selected=0) {
    const figures=turn.figures||[]
    if (!figures.length) return
    const shortcut=panel.closest('.chat-reply')?.querySelector('[data-scroll=".chat-figures"]')
    if (shortcut?.lastChild) shortcut.lastChild.textContent='图片 · '+figures.length
    if (!figures[selected]) selected=0
    const figure=figures[selected]
    const files=turnImages(turn)
    const file=files[figure.image-1]
    const src=file?url(file):''
    const options=figures.map((item,i)=>`<option value="${i}" ${i===selected?'selected':''}>${item.kind==='reference'?'参考图':'分析图'} ${esc(item.id??i+1)} · ${esc(item.label)}</option>`).join('')
    panel.innerHTML=`<div class="analysis-head"><select aria-label="切换分析图">${options}</select>
      <div class="row"><button type="button" class="icon-button" data-shift="-1" aria-label="上一张分析图" ${selected===0?'disabled':''}>${icon('ArrowLeft')}</button>
      <small>${selected+1} / ${figures.length}</small>
      <button type="button" class="icon-button" data-shift="1" aria-label="下一张分析图" ${selected===figures.length-1?'disabled':''}>${icon('ArrowRight')}</button></div></div>
      <div class="analysis-images"></div><div class="analysis-caption"><small>${esc(caption(figure))}</small></div>`
    const change=i=>showFigures(panel,turn,i)
    panel.querySelector('.analysis-head select').onchange=event=>change(Number(event.target.value))
    for (const button of panel.querySelectorAll('[data-shift]')) button.onclick=()=>change(selected+Number(button.dataset.shift))
    const pictures=panel.querySelector('.analysis-images')
    function image(source,title,marks,open) {
      const button=photoButton(source,title,open || (()=>{
        modal(figure.label,`<div class="analysis-large"><div class="analysis-base"><img src="${esc(source)}" alt="${esc(title)}"></div></div><p class="minor">${esc(caption(figure))}</p>`,true)
        if (marks) addOverlay($('.analysis-large img'),marks)
      }))
      const base=document.createElement('div')
      base.className='analysis-base'
      const img=button.querySelector('img')
      button.prepend(base)
      base.append(img)
      if (marks) addOverlay(img,marks)
      pictures.append(button)
      return button
    }
    function original(i) {
      const title='图 '+(i+1)+(turn.originals?.[i]?' · 原图':' · 历史预览')
      return image(url(files[i]),title,null,()=>showOriginal(turn,i,files[i]))
    }
    if (figure.kind==='reference') {
      const guide=guides[figure.guide]
      if (!guide?.file) return
      image('/'+guide.file,'汇报参考图')
      if (!files.some(Boolean)) return
      const compare=document.createElement('select')
      compare.setAttribute('aria-label','选择与参考图对照的本轮照片')
      compare.add(new Option('单看参考图',''))
      files.forEach((photo,i)=>{
        if (photo) compare.add(new Option('与图 '+(i+1)+' 对照',String(i+1)))
      })
      let paired
      compare.onchange=()=>{
        paired?.remove()
        if (compare.value) paired=original(Number(compare.value)-1)
      }
      pictures.after(compare)
      return
    }
    if (src) {
      if (figure.kind==='annotation') {
        image(src,'图 '+figure.image+' · 标注',figure)
        original(figure.image-1)
      } else if (figure.region) image(src,'图 '+figure.image+' · 选区',figure)
      else original(figure.image-1)
    }
    if (figure.blob) image(url(figure.blob),figure.kind==='comparison'?'多视角对照':figure.enhanced?'增强图':'局部放大')
    const info=panel.querySelector('.analysis-caption')
    if (Array.isArray(figure.marks) && figure.marks.some(point=>point?.label)) {
      const labels=document.createElement('small')
      labels.textContent=figure.marks.map((point,i)=>point?.label?(i+1)+' · '+point.label:'').filter(Boolean).join('　')
      info.before(labels)
    }
    if (!file || !review) return
    const actions=document.createElement('div')
    actions.className='figure-actions'
    function action(text,fn) {
      const button=document.createElement('button')
      button.type='button'
      button.className='text-button'
      button.textContent=text
      button.onclick=()=>busy()?toast('请等待当前回复完成。'):fn()
      actions.append(button)
    }
    action('调整选区',()=>editRegion(src,figure,newFigure=>{
      newFigure.id=figures.length+1
      figures.push(newFigure)
      change(figures.length-1)
      save()
    }))
    action('标注复核',()=>review(turn,reviewFigure(turn,figure),src))
    if (figure.blob) action('用局部图追问',()=>attach(figure.blob,'局部图 '+figure.id))
    info.append(actions)
  }
  return {showSent,showFigures,clear}
}
