import MarkdownIt from './markdown-it.js'
import purify from './purify.js'
import { mathRules, renderMath } from './chat-math.js'
import { cite, esc, icon } from './ui.js'
import { comparisonTable, dentalOptionsTable, dentalSteps } from './results.js'

const markdown=new MarkdownIt({html:false,breaks:true,maxNesting:20}).use(mathRules)
// Only host-generated photo panels may load images. Resolve citations against this turn's records.
markdown.renderer.rules.image=(tokens,index)=>esc(tokens[index].content)
markdown.renderer.rules.text=(tokens,index,options,env)=>esc(tokens[index].content).replace(
  /\[来源[:：]\s*([a-zA-Z0-9_-]+)\]/g,(_,key)=>{
    const source=Object.hasOwn(env.sources,key) && env.sources[key]
    if (!source) return ''
    const title='〔'+esc(source[0])+'〕'
    return source[1]?`<a href="${esc(source[1])}">${title}</a>`:`<span>${title}</span>`
  })

export function renderMarkdown(text,sources={}) {
  const clean=purify.sanitize(markdown.render(text,{sources}),{
    ALLOWED_TAGS:['p','h1','h2','h3','h4','h5','h6','strong','em','s','blockquote','ol','ul','li','code','pre','br','hr',
      'table','thead','tbody','th','tr','td','a','span'],
    ALLOWED_ATTR:['href','start','data-tex'],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,RETURN_DOM_FRAGMENT:true,
  })
  for (const link of clean.querySelectorAll('a')) {
    if (!/^https?:\/\//i.test(link.getAttribute('href')||'')) link.replaceWith(...link.childNodes)
    else {
      link.target='_blank'
      link.rel='noopener noreferrer'
    }
  }
  for (const table of clean.querySelectorAll('table')) {
    const scroll=document.createElement('div')
    scroll.className='chat-table'
    table.replaceWith(scroll)
    scroll.append(table)
  }
  renderMath(clean)
  return clean
}

export function taxonButton(taxon) {
  return `<button class="chat-taxon" type="button" data-profile="${esc(taxon.name)}">
    <span>${esc(taxon.cn || taxon.name)}${taxon.cn?`<em>${esc(taxon.name)}</em>`:''}</span>${icon('ArrowUpRight')}</button>`
}

function results(result) {
  if (!result) return ''
  const {candidates,comparison,dentalOptions,dentalKey,sources}=result
  const sections=[dentalSteps(dentalKey,sources),dentalOptionsTable(dentalOptions,sources),comparisonTable(comparison,sources)]
  if (candidates.length && !comparison) {
    const rows=candidates.slice(0,4).map(item=>{
      const byKind=kind=>item.evidence.filter(e=>e.kind===kind).map(e=>esc(e.title)).join('、') || '—'
      return `<tr><td>${taxonButton(item)}</td><td>${byKind('support')}</td><td>${byKind('conflict')}</td></tr>`
    })
    const title=result.positive>4?'候选对照 · 前 4 / '+result.positive+' 种':'候选对照'
    sections.unshift(`<section><h3>${title}</h3><table class="output-table"><thead><tr><th>物种</th><th>支持项</th><th>冲突项</th></tr></thead><tbody>${rows.join('')}</tbody></table></section>`)
  }
  return sections.filter(Boolean).map(html=>`<div class="chat-table">${html}</div>`).join('')
}

export function stepLine(step) {
  return `<div>${icon(step.error?'CircleAlert':'Check')}${esc(step.name)} · ${esc(step.detail)}</div>`
}

export function replyContent(turn) {
  const {steps,label,answer,matches,result}=turn
  const sources=turn.sources || result?.sources || {}
  const items=Object.keys(sources).filter(id=>sources[id])
  const hasTables=result?.comparison || result?.dentalKey || result?.dentalOptions
  const references=!hasTables && items.length?`<details class="chat-sources"><summary>${icon('BookOpen')}资料来源 · ${items.length}${icon('ChevronDown')}</summary>
    ${items.map(key=>`<p>${cite(key,sources)}</p>`).join('')}</details>`:''
  const reply=document.createElement('div')
  reply.className='chat-reply'
  const shortcuts=[]
  if (turn.figures?.length) shortcuts.push(`<button type="button" data-scroll=".chat-figures">${icon('Images')}图片 · ${turn.figures.length}</button>`)
  const tables=results(result)
  if (tables) shortcuts.push(`<button type="button" data-scroll=".chat-reply > .chat-table">${icon('BookOpen')}比对表</button>`)
  reply.innerHTML=`<div class="chat-author">${icon('Bot')}鼹鉴助手 <small>${esc(label)}</small></div>
    <div class="reply-tools">${steps.length?`<details class="chat-steps"><summary>${icon('Layers')}分析过程 · ${steps.length} 步${icon('ChevronDown')}</summary>${steps.map(stepLine).join('')}</details>`:''}
    ${shortcuts.join('')}</div>
    ${(turn.warnings||[]).map(warning=>`<p class="callout caution">${esc(warning)}</p>`).join('')}
    <div class="chat-answer chat-markdown"></div>
    ${tables}
    ${matches.length?`<div class="chat-matches">${matches.slice(0,6).map(taxonButton).join('')}</div>`:''}
    ${references}`
  const body=reply.querySelector('.chat-answer')
  body.append(renderMarkdown(answer,sources))
  const gallery=document.createElement('div')
  gallery.className='chat-figures'
  // Keep the conclusion and the first photo together, even in a long report.
  let intro=body.querySelector(':scope > p') || body.firstElementChild
  // A display formula can complete the preceding sentence.
  while (intro?.nextElementSibling?.matches('[data-tex="display"]')) intro=intro.nextElementSibling
  if (intro) intro.after(gallery)
  else body.append(gallery)
  for (const button of reply.querySelectorAll('[data-scroll]')) button.onclick=()=>{
    const log=reply.closest('#chatMessages')
    const dest=reply.querySelector(button.dataset.scroll)
    log.scrollTop+=dest.getBoundingClientRect().top-log.getBoundingClientRect().top-10
  }
  return reply
}

export async function requestTurn(query,signal,onEvent) {
  const response=await fetch('/api/chat/turn',{
    method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},
    signal,body:JSON.stringify(query),
  })
  if (!response.headers.get('content-type')?.includes('application/x-ndjson')) {
    const data=await response.json()
    if (!response.ok) throw Error(data.error || '请求失败，请重试。')
    return data
  }
  let pending=''
  const figures=[]
  const stream=response.body.pipeThrough(new TextDecoderStream()).getReader()
  try {
    while (true) {
      const {value,done}=await stream.read()
      if (done) throw Error('对话中断，请重试。')
      const lines=(pending+value).split('\n')
      pending=lines.pop()
      for (const line of lines) {
        if (!line) continue
        const event=JSON.parse(line)
        if (event.type==='error') throw Error(event.message)
        if (event.type==='done') return {...event.turn,figures}
        if (event.type==='figure') {
          const {figure}=event
          if (figure.data) {
            const encoded=figure.data.split(',')[1]
            const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(encoded):Uint8Array.from(atob(encoded),letter=>letter.charCodeAt(0))
            figure.blob=new Blob([bytes],{type:'image/jpeg'})
            delete figure.data
          }
          figures.push(figure)
        }
        onEvent(event)
      }
    }
  } finally { stream.releaseLock() }
}
