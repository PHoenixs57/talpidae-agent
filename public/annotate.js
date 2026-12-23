import { $, modal, close, icon, options, esc, toast, rounded } from './ui.js'
import { measurementPoints, normalizePoints, toothPoints } from './overlay.js'

function distance(from, to) {
  return Math.hypot(from.x - to.x, from.y - to.y)
}

function restorePoints(photo, width, height) {
  const seed = photo.seed
  const saved = photo.marks || seed?.measurement || {}
  const modes = ['upper','lower','length']
  const defaultMode = ['skull','animal'].includes(photo.view) ? 'length' : photo.view === 'lower' ? 'lower' : 'upper'
  const state = {
    mode: modes.includes(saved.mode) ? saved.mode : defaultMode,
    width, height, ruler: saved.ruler ?? '', metric: saved.metric || 'skull',
  }
  // Drafts store canvas pixels. Chat figures store coordinates on a 0–1000 scale.
  const oldWidth = saved.width > 0 ? saved.width : width
  const oldHeight = saved.height > 0 ? saved.height : height
  const teeth = toothPoints(seed)
  if (teeth.length) state.mode = seed.jaw
  if (seed?.measurement) state.mode = 'length'
  for (const mode of modes) {
    let points = normalizePoints(saved[mode],oldWidth,oldHeight)
    if (mode==='length' && seed?.measurement) points = measurementPoints(seed)
    if (teeth.length && mode===seed.jaw) points = teeth
    const limit = mode==='length' ? 4 : 12
    state[mode] = points.length<=limit ? points.map(p=>({x:p.x*width/1000, y:p.y*height/1000})) : []
  }
  return state
}

function paint(canvas, img, points, scaleMode) {
  const ctx = canvas.getContext('2d')
  const factor = canvas.width / canvas.getBoundingClientRect().width
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  ctx.lineWidth = 2 * factor
  ctx.font = 'bold ' + 12 * factor + 'px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  points.forEach(({ x, y }, i) => {
    const color = scaleMode && i < 2 ? '#ec9036' : '#00725e'
    if (scaleMode && i % 2) {
      ctx.beginPath()
      ctx.moveTo(points[i-1].x, points[i-1].y)
      ctx.lineTo(x, y)
      ctx.strokeStyle = color
      ctx.stroke()
    }
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, (scaleMode ? 4 : 9) * factor, 0, Math.PI*2)
    ctx.fill()
    ctx.strokeStyle = '#fff'
    ctx.stroke()
    ctx.fillStyle = '#fff'
    if (!scaleMode) ctx.fillText(i+1, x, y)
  })
}

export async function annotate(photo, meta, apply, review=false) {
  const img = new Image()
  img.src = photo.data
  try { await img.decode() }
  catch { return toast('图片解码失败，请选择其他照片。') }
  const ratio = Math.min(1,4096/Math.max(img.naturalWidth,img.naturalHeight))
  const width = Math.max(1,Math.round(img.naturalWidth*ratio))
  const height = Math.max(1,Math.round(img.naturalHeight*ratio))
  const state = restorePoints(photo,width,height)
  photo.marks = state
  const lengths = Object.fromEntries(Object.entries(meta.fields).filter(([,v])=>v[1]==='mm').map(([k,v])=>[k,v[0]+' · '+v[2]]))
  modal('图上标注', `
    <div class="tools between">
      <div class="minor">${esc(photo.name)}</div>
      <div class="row"><button class="icon-button" id="zoomOut" aria-label="缩小">${icon('ZoomOut')}</button>
        <span class="minor" id="scaleLabel">100%</span><button class="icon-button" id="zoomIn" aria-label="放大">${icon('ZoomIn')}</button>
        <button class="text-button" id="fit">适应窗口</button></div>
    </div>
    <div class="photo-board">
      <div class="viewer"><canvas id="board" aria-label="标本照片，点击选择标注点"></canvas></div>
      <div>
        <label>标注项目<select id="mode">${options({upper:'上颌单侧牙冠',lower:'下颌单侧牙冠',length:'按比例尺测长'},state.mode)}</select></label>
        <div class="stack" id="calibration">
          <label>标尺对应长度（mm）<input id="ruler" type="number" min="0.001" step="any" placeholder="如 10" value="${esc(state.ruler)}"></label>
          <label>测量指标<select id="metric">${options(lengths,state.metric)}</select></label>
          <label class="check"><input type="checkbox" id="append">追加到已有测量值</label>
        </div>
        <div id="instructions" class="hint"></div>
        <div class="row"><button class="secondary" id="undo">${icon('RotateCcw')}撤销一点</button><button class="subtle" id="clearBoard">清空本项</button></div>
        <div class="readout" id="value" aria-live="polite"></div>
        <label id="completeWrap" class="check"><input type="checkbox" id="complete">已确认同侧牙列完整，无缺齿或遮挡</label>
        <div class="actions"><button class="primary" id="applyMark"></button><button class="subtle" id="finish">${review?'取消':'暂存标注'}</button></div>
        <p class="hint">${review?'点击已标记的牙位可移除，测量端点可撤销后重选。应用后更新当前标本并在本机重新比对。':'暂存的标注随本次照片保留。写入后可在左侧表单复核和更正。'}</p>
      </div>
    </div>`, true)
  const canvas = $('#board')
  canvas.width = width
  canvas.height = height
  canvas.style.marginInline = 'auto'
  const viewer = canvas.parentElement
  state.metric = $('#metric').value
  state.ruler = $('#ruler').value
  let zoom = 1
  let millimetres
  const redraw = () => {
    const points = state[state.mode]
    const scaleMode = state.mode === 'length'
    paint(canvas, img, points, scaleMode)
    $('#calibration').hidden = !scaleMode
    $('#completeWrap').hidden = scaleMode
    $('#undo').disabled = $('#clearBoard').disabled = !points.length
    $('#applyMark').disabled = !points.length
    if (scaleMode) {
      const steps = ['先点击标尺起点。','点击标尺终点。','点击测量部位起点。','点击测量部位终点。','已选取四个端点。']
      $('#instructions').textContent = steps[points.length]+' 橙线为标尺，绿线为测量段。请确认两者共面。'
      const px = points.length>=2 ? distance(points[0],points[1]) : 0
      const object = points.length===4 ? distance(points[2],points[3]) : 0
      millimetres = px > 0 ? rounded(object * Number(state.ruler) / px) : 0
      const valid = state.metric && Number(state.ruler)>=0.001 && Number.isFinite(millimetres) && millimetres > 0 && millimetres <= 100000
      $('#value').textContent = valid ? '图上估计 '+millimetres+' mm' : '已取 '+points.length+'/4 点，请填写有效标尺长度并分开端点。'
      $('#applyMark').disabled = !valid
      $('#applyMark').textContent = '写入测量值'
    } else {
      $('#instructions').textContent = '沿同一侧牙列，逐颗点击清晰牙冠。保留模糊、缺失和被遮挡位置待查。'
      $('#value').textContent = '单侧已标记 '+points.length+' 枚'
      $('#applyMark').textContent = $('#complete').checked ? '写入完整齿数' : '写入可见冠数'
    }
    if (review) $('#applyMark').textContent+='并重新比对'
  }
  const refresh = () => { $('#complete').checked = false; redraw() }
  canvas.onclick = event => {
    const points = state[state.mode]
    const box = canvas.getBoundingClientRect()
    const point = { x:(event.clientX-box.left)*canvas.width/box.width, y:(event.clientY-box.top)*canvas.height/box.height }
    if (point.x<0 || point.y<0 || point.x>canvas.width || point.y>canvas.height) return
    const measuring = state.mode==='length'
    const distances = points.map(p=>distance(p,point)*box.width/canvas.width)
    const nearest = Math.min(...distances)
    if (review && !measuring && nearest<9) {
      points.splice(distances.indexOf(nearest),1)
      return refresh()
    }
    if (points.length >= (measuring ? 4 : 12)) return toast('已到本项标注上限，可撤销或清空后重标。')
    // The ruler and the measured segment may share an endpoint.
    const tooClose = measuring ? points.length%2===1 && distances.at(-1)<2 : nearest<2
    if (tooClose) return toast('选点太近，请放大后重新选择。')
    points.push(point)
    refresh()
  }
  $('#mode').onchange = event => { state.mode = event.target.value; refresh() }
  $('#ruler').oninput = event => { state.ruler = event.target.value; redraw() }
  $('#metric').onchange = event => { state.metric = event.target.value; redraw() }
  $('#complete').onchange = redraw
  $('#undo').onclick = () => { state[state.mode].pop(); refresh() }
  $('#clearBoard').onclick = () => { state[state.mode] = []; refresh() }
  const setZoom = value => {
    const centerX = canvas.clientWidth>viewer.clientWidth ? (viewer.scrollLeft+viewer.clientWidth/2)/canvas.clientWidth : 0.5
    const centerY = canvas.clientHeight>viewer.clientHeight ? (viewer.scrollTop+viewer.clientHeight/2)/canvas.clientHeight : 0.5
    const maxHeight = parseFloat(getComputedStyle(viewer).maxHeight)
    const fitWidth = Math.min(viewer.clientWidth,maxHeight*width/height)
    zoom = value
    canvas.style.width = fitWidth*zoom+'px'
    $('#scaleLabel').textContent = zoom*100+'%'
    viewer.scrollLeft = canvas.clientWidth*centerX-viewer.clientWidth/2
    viewer.scrollTop = canvas.clientHeight*centerY-viewer.clientHeight/2
    redraw()
  }
  $('#zoomIn').onclick = () => setZoom(Math.min(6,zoom+0.5))
  $('#zoomOut').onclick = () => setZoom(Math.max(1,zoom-0.5))
  $('#fit').onclick = () => setZoom(1)
  $('#finish').onclick = close
  $('#applyMark').onclick = async event => {
    const button=event.currentTarget
    const key = state.mode === 'upper' ? 'visibleUpper' : 'visibleLower'
    const data = state.mode === 'length' ? { [state.metric]:millimetres } : { [key]:state[state.mode].length }
    if (state.mode !== 'length' && $('#complete').checked) data[state.mode] = data[key]
    const board = canvas.closest('.photo-board')
    board.inert=true
    button.disabled=true
    try {
      const done=await apply(data, state.mode==='length' && $('#append').checked)
      if (done!==false && button.isConnected) close()
    } finally {
      board.inert=false
      button.disabled=false
    }
  }
  const resize = ()=>{ if (canvas.isConnected) setZoom(zoom) }
  window.addEventListener('resize',resize)
  $('#modal').addEventListener('close',()=>window.removeEventListener('resize',resize),{once:true})
  setZoom(1)
}
