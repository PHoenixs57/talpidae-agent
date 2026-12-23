import katex from './katex.js'
import { esc } from './ui.js'

const displayEnds=new Map([['\\[','\\]'],['$$','$$'],['[',']']])

// Read the source before Markdown treats the backslashes as punctuation escapes.
function blockMath(state,start,end,silent) {
  const line=i=>state.src.slice(state.bMarks[i]+state.tShift[i],state.eMarks[i]).trimEnd()
  const open=line(start)
  const close=displayEnds.get(open)
  if (!close || state.sCount[start]-state.blkIndent>=4) return false
  let last=start+1
  while (last<end && line(last)!==close) last++
  if (last===end) return false
  const formula=state.getLines(start+1,last,state.blkIndent,false).trim()
  // Older replies can have bare square brackets. Require a TeX command in that case.
  if (!formula || (open==='[' && !/\\[a-zA-Z]+/.test(formula))) return false
  if (!silent) {
    const token=state.push('math_display','span',0)
    token.content=formula
    token.map=[start,last+1]
    state.line=last+1
  }
  return true
}

function inlineMath(state,silent) {
  const {src,pos,posMax}=state
  if (src[pos]!=='$' && src[pos]!=='\\') return false
  const open=src[pos]==='$' && src[pos+1]!=='$'?'$':src.slice(pos,pos+2)
  const close=open==='\\('?'\\)':displayEnds.get(open) || (open==='$'?'$':'')
  if (!close) return false
  const start=pos+open.length
  if (open==='$' && (/\s/.test(src[start]) || src[pos-1]==='$')) return false
  for (let i=start;i<=posMax-close.length;i++) {
    if (src[i]==='\n' && open==='$') return false
    if (src.startsWith(close,i)) {
      if (open==='$' && (/\s/.test(src[i-1]) || /[0-9$]/.test(src[i+1]))) return false
      const formula=src.slice(start,i).trim()
      if (!formula) return false
      if (!silent) {
        const type=displayEnds.has(open)?'math_display':'math_inline'
        state.push(type,'span',0).content=formula
      }
      state.pos=i+close.length
      return true
    }
    if (src[i]==='\\') i++
  }
  return false
}

export function mathRules(markdown) {
  markdown.block.ruler.before('fence','math_display',blockMath,{alt:['paragraph']})
  markdown.inline.ruler.before('escape','math_inline',inlineMath)
  markdown.renderer.rules.math_display=(tokens,i)=>`<span data-tex="display">${esc(tokens[i].content)}</span>`
  markdown.renderer.rules.math_inline=(tokens,i)=>`<span data-tex="inline">${esc(tokens[i].content)}</span>`
}

// Keep the HTML allowlist narrow. Only KaTeX creates formula markup, after sanitizing.
export function renderMath(fragment) {
  for (const node of fragment.querySelectorAll('[data-tex]')) {
    const formula=node.textContent
    try {
      katex.render(formula,node,{
        displayMode:node.dataset.tex==='display',trust:false,maxSize:10,maxExpand:500,strict:'ignore',
      })
    } catch {
      node.textContent=formula
    }
  }
}
