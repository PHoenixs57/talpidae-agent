import { $, esc, icon, modal, close, toast } from './ui.js'

const dateText = time => new Date(time).toLocaleString('zh-CN',{hour12:false})
const key = 'talpidae-identification-v1'
function records() {
  const data=JSON.parse(localStorage.getItem(key)||'[]')
  if (!Array.isArray(data)) throw Error('记录格式不正确。')
  return data
}
function markdown(record) {
  const {input, result, created, note} = record
  const clean = text => String(text??'').replace(/[\\<>()*_\[\]`#]/g,'\\$&').replace(/[\r\n]/g,' ')
  const lines = ['# 鼹科标本鉴定记录','',clean(input.specimen)||'未编号标本','',dateText(created)+' · '+result.status,'',
    '## '+result.grade,'',clean(result.summary),'',clean(note),'']
  if (input.location) lines.push('采集地点　'+clean(input.location),'')
  if (input.latitude!==undefined) lines.push('采集坐标　'+input.latitude+'°, '+input.longitude+'°','')
  for (const step of result.trace) lines.push('- '+step.title+'　'+clean(step.detail))
  lines.push('')
  for (const photo of result.observations||[]) lines.push('- '+clean(photo.name)+' · '+clean(photo.source)+' · '+clean(photo.note))
  lines.push('',...result.notes.filter(n=>n!==note).map(n=>'- '+clean(n)),'','## 建议补充','',...result.suggestions.map(s=>'- '+s.text),'')
  const refs=new Set()
  if (result.dentalOptions) {
    const {title,note,options,sources} = result.dentalOptions
    lines.push('## ' + title,'',clean(note),'')
    for (const option of options) {
      const species = option.species.map(t => clean(t.label)+' *'+clean(t.name)+'*')
      lines.push('- '+clean(option.description)+'　'+species.join('、'))
    }
    for (const id of sources) refs.add(id)
    lines.push('')
  }
  if (result.dentalKey) {
    lines.push('## ' + result.dentalKey.title, '')
    for (const step of result.dentalKey.steps) lines.push('- ' + clean(step.title) + '　' + clean(step.detail))
    for (const id of result.dentalKey.sources) refs.add(id)
    lines.push('')
  }
  if (result.comparison) {
    const {title,rows,conclusion}=result.comparison
    lines.push('## '+title,'',conclusion,'')
    for (const row of rows) {
      lines.push('- '+clean(row.cn)+'　'+clean(row.skull)+'　'+clean(row.cusp))
      for (const key of row.sources) refs.add(key)
    }
    lines.push('')
  }
  if (input.latitude!==undefined) refs.add('geo')
  if (note) refs.add('report')
  const rows = result.positive ? result.candidates : []
  if (rows.length) lines.push('## 候选物种','','分值仅用于排序，尚未校准为概率。','')
  for (const candidate of rows) {
    lines.push('### '+clean(candidate.cn)+' *'+clean(candidate.name)+'*','', '排序分 '+candidate.score,'')
    for (const ev of [...candidate.evidence,...candidate.notes]) {
      const kind={support:'支持',conflict:'冲突',uncertain:'待核实'}[ev.kind]
      const source=result.sources[ev.source]?.[0]
      const text=ev.text||kind+' · '+ev.title+'　'+ev.detail
      if (source) refs.add(ev.source)
      lines.push('- '+clean(text)+(source?'〔'+clean(source)+'〕':''))
    }
    if (candidate.missing.length) lines.push('- 资料缺项　'+candidate.missing.join('、'))
    lines.push('')
  }
  if (refs.size) lines.push('## 来源','')
  for (const id of refs) {
    const [title,url] = result.sources[id]||[]
    if (title) lines.push('- '+clean(title)+' '+(url||''))
  }
  return lines.join('\n')+'\n'
}
function download(record,type) {
  const name=(record.input.specimen || '鼹科鉴定_'+record.created.slice(0,10)).replace(/[<>:"/\\|?*]/g,'_')
  const data=type==='json'?JSON.stringify(record,null,2):markdown(record)
  const url=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}))
  const anchor=document.createElement('a')
  anchor.href=url
  anchor.download=name+'.'+type
  anchor.click()
  setTimeout(()=>URL.revokeObjectURL(url),10000)
  close()
}
export function historyPanel(current,restore) {
  const panel=$('#history')
  function show() {
    panel.innerHTML=`<div class="titlebar"><div><h1>鉴定记录</h1><p>本机浏览器保留已保存的观测值与鉴定结果，原图请另行保存。</p></div>
      <a href="#chat-history" class="secondary">${icon('History')}聊天记录</a></div>`
    let list
    try { list=records() }
    catch { panel.innerHTML+='<p class="callout caution">本机记录暂时无法读取，请检查浏览器的站点存储权限。</p>'; return }
    panel.innerHTML+=list.length ? `<div class="history-grid">${list.map(({id,created,result,input})=>`
        <div class="panel history-card">
          <button class="history-row" data-open="${esc(id)}"><span class="example-icon">${icon('NotebookPen')}</span>
            <span><strong>${esc(input.specimen||input.location||input.genus||'未编号标本')}</strong>
              <small>${esc(dateText(created))} · ${esc(result.summary)}</small>
            </span>${icon('ArrowUpRight')}</button>
          <button class="icon-button" aria-label="删除此条鉴定记录" data-delete="${esc(id)}">${icon('X')}</button>
        </div>`).join('')}</div>` : `<div class="empty panel">${icon('History')}<h3>暂无保存记录</h3><p>完成鉴定后可在结果右上角保存。</p><a href="#identify">开始鉴定</a></div>`
    panel.onclick=event=>{
      const action=event.target.closest('button')?.dataset
      if (!action) return
      if (action.open) return restore(list.find(r=>r.id===action.open))
      if (action.delete && confirm('删除此条本地鉴定记录？')) {
        try {
          localStorage.setItem(key,JSON.stringify(records().filter(r=>r.id!==action.delete)))
          show()
        } catch { toast('暂时无法删除记录。') }
      }
    }
  }
  $('#save').onclick=()=>{
    const record=current()
    if (!record) return
    try {
      const list=records()
      if (list.some(item=>item.id===record.id)) return toast('该次鉴定已保存。')
      localStorage.setItem(key,JSON.stringify([record,...list]))
      toast('已保存到本机鉴定记录。')
    } catch { toast('本机存储不可用或空间不足，请导出结果。') }
  }
  $('#export').onclick=()=>{
    const record=current()
    if (!record) return
    modal('导出鉴定记录',`<p class="minor">文件包含采集地点、标本编号和本次鉴定依据，照片原件另存。</p>
      <div class="stack">
        <button class="chooser" id="markdown">${icon('FileText')} Markdown 报告 · 候选、解释和文献</button>
        <button class="chooser" id="structured">${icon('Database')} JSON 数据 · 输入、完整比对与图上标注</button>
      </div>`)
    $('#markdown').onclick=()=>download(record,'md')
    $('#structured').onclick=()=>download(record,'json')
  }
  return show
}
