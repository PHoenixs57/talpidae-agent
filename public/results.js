import { $, icon, esc, chip, taxName, cite, sourceList } from './ui.js'

const signs = {support:['支持','CircleCheck'], conflict:['冲突','CircleAlert'], uncertain:['待核实','CircleDashed']}
function ruler({min,max,mean,reference}) {
  const low = Math.min(reference.min,min)
  const high = Math.max(reference.max,max)
  if (high === low) return ''
  const padding = (high-low)*0.15
  const axis = x => (x-low+padding)/(high-low+2*padding)*100
  return `<div class="barbox" title="绿色为参考区间或点值，棕色为观测均值">
    <span style="left:${axis(reference.min)}%;width:${axis(reference.max)-axis(reference.min)}%"></span>
    <b style="left:${axis(mean)}%"></b></div><small>绿色 · 文献参考　棕线 · 观测均值</small>`
}
function proof(item,refs) {
  const [label,sign]=signs[item.kind]
  return `<div class="proof ${item.kind}">${icon(sign)}<div>
    <b>${esc(item.title)} · ${label} <small>${item.score>0?'+':''}${item.score} 分</small></b>
    <div>${esc(item.detail)}</div>${item.comparison?ruler(item.comparison):''}
    <div>${cite(item.source,refs)}</div></div></div>`
}
function candidate(row,rank,refs,open=false) {
  const missing = row.missing.length ? '暂无对应资料 · '+row.missing.join('、') : ''
  const tag=row.conflicts?chip(row.conflicts+' 项冲突','warm'):row.supports?chip(row.supports+' 项支持'):chip('待补证','gray')
  return `<details class="candidate ${rank===1?'top-rank':''}" ${open?'open':''}>
    <summary>${rank?`<span class="rank">${rank}</span>`:''}${taxName(row)}${tag}${icon('ChevronDown')}</summary>
    <div class="candidate-body">
      ${row.evidence.map(ev=>proof(ev,refs)).join('')}
      ${missing ? `<div class="proof uncertain">${icon('CircleDashed')}<div>${esc(missing)}</div></div>`:''}
      ${row.notes.map(n=>`<div class="callout caution">${esc(n.text)}<div>${cite(n.source,refs)}</div></div>`).join('')}
      <div class="between"><span class="minor">排序分 ${row.score}</span>
        <button class="text-button" data-taxon="${esc(row.name)}">查看物种档案 ${icon('ArrowUpRight')}</button></div>
    </div>
  </details>`
}
function fold(title,html,expanded=false) {
  return `<details class="audit" ${expanded?'open':''}><summary>${esc(title)}${icon('ChevronDown')}</summary>${html}</details>`
}
export function dentalSteps(key, references) {
  if (!key) return ''
  const rows = key.steps.map(step =>
    '<tr><th>' + esc(step.title) + '</th><td>' + esc(step.detail) + '</td></tr>'
  ).join('')
  const citations = key.sources.map(id => cite(id,references)).join('　')
  return '<section><h3>' + esc(key.title) + '</h3><table class="output-table"><tbody>' + rows +
    '</tbody></table><div class="minor">' + citations + '</div></section>'
}
export function dentalOptionsTable(data, refs) {
  if (!data) return ''
  const rows = data.options.map(option => {
    const species = option.species.map(t => '<button class="text-button" data-taxon="'+esc(t.name)+'">'+esc(t.label)+'</button>')
    return '<tr><th>' + esc(option.description) + '</th><td>' + species.join('、') + '</td></tr>'
  })
  return '<section><h3>' + esc(data.title) + '</h3><p class="minor">' + esc(data.note) +
    '</p><table class="output-table dental-options"><tbody>' + rows.join('') +
    '</tbody></table><div class="minor">' + data.sources.map(key => cite(key,refs)).join('　') + '</div></section>'
}
export function comparisonTable(comparison,refs) {
  if (!comparison) return ''
  const sources = new Set(comparison.rows.flatMap(row=>row.sources))
  return '<section><h3>'+esc(comparison.title)+'</h3><table class="output-table">'+
    '<thead><tr><th>物种</th><th>头骨最大长</th><th>下前臼齿</th></tr></thead><tbody>'+
    comparison.rows.map(row=>'<tr><th>'+esc(row.cn)+'</th><td>'+esc(row.skull)+'</td><td>'+esc(row.cusp)+'</td></tr>').join('')+
    '</tbody></table><p class="minor">'+esc(comparison.conclusion)+'</p>'+
    [...sources].map(key=>cite(key,refs)).join('　')+'</section>'
}
function hints(items) {
  if (!items.length) return ''
  return `<section class="hints"><h3>${icon('Target')}建议补充</h3>${items.map(q=>`
    <button data-focus="${esc(q.field)}">${esc(q.text)}${icon('ArrowRight')}</button>`).join('')}</section>`
}
export function renderResults(result, focus, profile) {
  const {grade,summary,examined,candidates,positive,notes,trace,sources,others,suggestions,ties,observations=[]}=result
  const issue=!positive||grade==='存在冲突'||grade==='图像待复核'
  const showing = positive ? Math.max(3,Math.min(8,ties)) : 0
  let rank = 0
  const records = positive ? candidates : (result.unresolved ?? candidates)
  const rows=records.map((c,index)=>{
    if (c.score!==records[index-1]?.score) rank=index+1
    return candidate(c,positive?rank:0,sources,index===0&&ties===1)
  })
  const more = rows.slice(showing)
  const details = trace.map(t=>`<p><b>${esc(t.title)}</b>　${esc(t.detail)}</p>`).join('')
  const photos=observations.map(p=>`<p><b>${esc(p.name)}</b> · ${esc(p.view)} · ${esc(p.source)}</p><p>${esc(p.note)}</p>`).join('')
  const resultEl=$('#result')
  resultEl.innerHTML = `
    <section class="conclusion ${issue?'caution':''}">
      <div class="between">${chip(grade,issue?'warm':'')}<small>${examined?'比对 '+examined+' 条 · ':''}待专家复核</small></div>
      <p>${esc(summary)}</p>
      ${result.place?.label?`<div class="minor">${icon('MapPin')} ${esc(result.place.label)}</div>`:''}
    </section>
    ${notes.length?`<section class="minor remarks">${notes.map(n=>`<p>${icon('Info')} ${esc(n)}</p>`).join('')}</section>`:''}
    ${dentalSteps(result.dentalKey,sources)}
    ${dentalOptionsTable(result.dentalOptions,sources)}
    ${positive?`<section><div class="between"><h3>候选物种</h3><span class="quiet">${ties>1?'前 '+ties+' 项并列':'按证据排序'}</span></div>${rows.slice(0,showing).join('')}</section>`:''}
    ${comparisonTable(result.comparison,sources)}
    ${hints(suggestions)}
    ${more.length?fold((positive?(ties>showing?'其余并列及后续候选':'更多候选'):'可继续核对的记录')+' · '+more.length,more.join('')):''}
    ${others.length?fold('其余记录与冲突项 · '+others.length,others.map(c=>candidate(c,0,sources)).join('')):''}
    ${details||photos?fold('鉴定过程与图像记录',details+photos+'<p class="minor">排序分为各类证据的加权和，每类上限和下限为 ±8 分，缺少资料计 0 分。分值仅作候选排序，尚未校准为概率。</p>'):''}
    ${Object.keys(sources).length?fold('本次比对来源',sourceList(sources)):''}`
  resultEl.onclick=event=>{
    const button=event.target.closest('button')
    if (button?.dataset.focus) focus(button.dataset.focus)
    if (button?.dataset.taxon) profile(button.dataset.taxon)
  }
  resultEl.scrollTop=0
  resultEl.hidden=false
  $('#resultTools').hidden=false
  $('#welcome').hidden=true
}
