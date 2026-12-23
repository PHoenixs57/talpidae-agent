import { $, $$, esc, icon, options, modal, close, toast, rounded } from './ui.js'

const readings = text => text.trim().split(/[\s,，、/；;]+/).filter(Boolean).map(Number)
const convert = (values,factor) => values.map(value=>rounded(value*factor)).join(' / ')
const countLabels={visibleUpper:['上颌可见冠数',12],visibleLower:['下颌可见冠数',12]}

export function sampleForm(meta,changed) {
  const form=$('#sample')
  const el=key=>form.elements.namedItem(key)
  const counts={...meta.toothFields,...countLabels}
  const keys=Object.keys(meta.fields).filter(k=>k!=='elevation')
  const estimates=new Set()
  let unit='mm'
  let specimen=''
  let scope='report'
  let note=''
  const genera=Object.fromEntries(Object.entries(meta.genera).map(([k,cn])=>[k,cn?cn+' · '+k:k]))
  $('#genus').insertAdjacentHTML('beforeend',options(genera))
  function inputs(keys) {
    return keys.map(key=>{
      const [name,base,code]=meta.fields[key]
      return `<label title="${name} · ${code}">${name}${base==='g'?' (g)':''}<input name="${key}" inputmode="decimal" autocomplete="off" maxlength="128" placeholder="${code}"></label>`
    }).join('')
  }
  $('#measures').innerHTML=inputs(keys.slice(0,3))
  $('#more').innerHTML=inputs(keys.slice(3))
  $('#counts').innerHTML=Object.entries(counts).map(([k,[title,max]])=>`
    <label>${title}<input type="number" name="${k}" min="1" max="${max}" placeholder="未知"></label>`).join('')
  $('#traits').innerHTML=Object.entries(meta.traits).map(([k,[title,choices]])=>`
    <label>${title}<select name="${k}">${options({'':'未知或无法确认',...choices})}</select></label>`).join('')
  function toggle(id,visible) {
    const coords=id==='coords'
    const button=$(coords?'#coordToggle':'#moreToggle')
    const active=visible??$('#'+id).hidden
    $('#'+id).hidden=!active
    button.setAttribute('aria-expanded',String(active))
    button.innerHTML=icon(active?'Minus':'Plus')+(coords?'经纬度与海拔':'更多测量项')
  }
  $('#coordToggle').onclick=()=>toggle('coords')
  $('#moreToggle').onclick=()=>toggle('more')
  function refresh() {
    const active=Object.keys({...counts,...meta.traits}).filter(k=>el(k).value!=='')
    $('#toothCount').textContent=active.length?'已填 '+active.length+' 项':''
    $('#caseNote').textContent=note
    $('#caseNote').hidden=!note
    $('#settings').innerHTML=icon('SlidersHorizontal')+esc(specimen||({sheet:'仅原始名录',all:'扩展名录'})[scope]||'鉴定设置')
    const lines=[]
    for (const key of keys) {
      const value=el(key).value.trim()
      if (!value) continue
      const values=readings(value)
      const [name,base]=meta.fields[key]
      if (values.length>1 && values.every(Number.isFinite)) {
        const mean=rounded(values.reduce((total,x)=>total+x,0)/values.length)
        lines.push(name+' · '+values.length+' 次均值 '+mean+' '+(base==='mm'?unit:base))
      }
      if (estimates.has(key)) lines.push(name+'来自图上估测')
    }
    $('#multi').textContent=lines.join('　')
    $('#multi').hidden=!lines.length
    for (const btn of $$('[data-unit]')) btn.setAttribute('aria-pressed',String(btn.dataset.unit===unit))
  }
  function setUnit(next) {
    if (next===unit) return
    const filled=keys.filter(k=>meta.fields[k][1]==='mm' && el(k).value.trim())
    const invalid=filled.find(k=>!readings(el(k).value).length || !readings(el(k).value).every(Number.isFinite))
    if (invalid) return toast('请核对'+meta.fields[invalid][0]+'后再转换单位。')
    for (const k of filled) el(k).value=convert(readings(el(k).value),next==='mm'?10:0.1)
    unit=next
    refresh()
  }
  for (const btn of $$('[data-unit]')) btn.onclick=()=>setUnit(btn.dataset.unit)
  $('#settings').onclick=()=>{
    modal('鉴定设置',`<form id="prefs" class="stack">
      <label>标本编号<input name="specimen" maxlength="100" value="${esc(specimen)}" placeholder="可选，供保存和导出时使用"></label>
      <label>检索范围<select name="scope">${options(meta.scopes,scope)}</select></label>
      <p class="minor">默认包含名录 52 条及汇报补充 6 种。扩展范围共 78 条，部分物种仅有分布资料。3 条暂定标签保留原始名称。</p>
      <details><summary>标记图上估测项目 ${icon('ChevronDown')}</summary><div class="grid2 spaced">
        ${keys.filter(k=>meta.fields[k][1]==='mm').map(k=>`<label class="check"><input name="photoFields" type="checkbox" value="${k}" ${estimates.has(k)?'checked':''}>${meta.fields[k][0]}</label>`).join('')}
      </div></details>
      <button class="primary">应用设置</button></form>`)
    $('#prefs').onsubmit=event=>{
      event.preventDefault()
      const data=new FormData(event.target)
      specimen=data.get('specimen').trim()
      scope=data.get('scope')
      estimates.clear()
      for (const key of data.getAll('photoFields')) estimates.add(key)
      close()
      refresh()
      changed()
    }
  }
  function focus(key,move=true) {
    const field=key==='photos'?$('#photos button, #drop:not([hidden])'):el(key)
    if (!field) return
    if (field.closest('#dental')) $('#dental').open=true
    if (field.closest('#more')) toggle('more',true)
    if (field.closest('#coords')) toggle('coords',true)
    if (move) {
      field.scrollIntoView({block:'center'})
      field.focus({preventScroll:true})
    }
  }
  function read() {
    const result={scope,specimen}
    const location=el('location').value.trim()
    if (location) result.location=location
    const coordinates=['latitude','longitude']
    if (coordinates.filter(k=>el(k).value!=='').length===1) {
      toggle('coords',true)
      throw Error('请同时填写经度和纬度。')
    }
    for (const key of [...coordinates,...Object.keys(counts)]) {
      if (el(key).value!=='') result[key]=Number(el(key).value)
    }
    for (const key of ['genus',...Object.keys(meta.traits)]) if (el(key).value) result[key]=el(key).value
    const measures={}
    for (const [key,[name,base]] of Object.entries(meta.fields)) {
      const raw=el(key).value.trim()
      if (!raw) continue
      const values=readings(raw)
      if (!values.length || !values.every(Number.isFinite)) throw Error('请核对'+name+'，多次测量可用逗号或空格分隔。')
      measures[key]={value:values,unit:base==='mm'?unit:base}
    }
    if (Object.keys(measures).length) result.measures=measures
    result.photoFields=[...estimates].filter(k=>measures[k])
    return result
  }
  function reset() {
    form.reset()
    unit='mm'
    specimen=''
    scope='report'
    note=''
    estimates.clear()
    $('#dental').open=false
    toggle('coords',false)
    toggle('more',false)
    refresh()
  }
  function load(input,context='') {
    reset()
    scope=input.scope||'report'
    specimen=input.specimen||''
    note=context
    for (const key of input.photoFields||[]) estimates.add(key)
    for (const [key,value] of Object.entries(input)) {
      if (!el(key)) continue
      el(key).value=value
      focus(key,false)
    }
    const values=Object.entries(input.measures||{})
    if (values.some(([,m])=>m.unit==='cm')) unit='cm'
    for (const [key,m] of values) {
      const value=m.value??m
      const factor=unit==='cm' && meta.fields[key][1]==='mm' && m.unit!=='cm'?0.1:1
      el(key).value=convert([value].flat(),factor)
      focus(key,false)
    }
    refresh()
  }
  function apply(data,append=false) {
    const edits=Object.entries(data).map(([key,value])=>{
      const metric=meta.fields[key]
      const converted=metric?convert([value],unit==='mm'?1:0.1):String(value)
      const old=el(key).value.trim()
      const add=metric && append && old
      const replace=old && !add && old!==converted
      const name=metric?.[0]||counts[key]?.[0]||meta.traits[key]?.[0]||'属名'
      return {key,value:add?old+' / '+converted:converted,replace,name}
    })
    const overwritten=edits.filter(e=>e.replace).map(e=>e.name)
    if (overwritten.length && !confirm('覆盖表单已有的'+overwritten.join('、')+'？')) return false
    for (const {key,value} of edits) {
      if (meta.fields[key]) estimates.add(key)
      el(key).value=value
      focus(key,false)
    }
    refresh()
    changed()
    if (edits.length) setTimeout(()=>toast('已写入'+edits.map(e=>e.name).join('、')+'。'),0)
  }
  form.addEventListener('input',event=>{
    const key=event.target.name
    if (!key) return
    if (!event.target.value) estimates.delete(key)
    refresh()
    changed()
  })
  form.addEventListener('invalid',event=>{focus(event.target.name,false)},true)
  return { read, reset, apply, load, focus, get note(){return note} }
}
