import { effortOptions } from './reasoning.js'

export const $ = selector=>document.querySelector(selector)
export const $$ = selector=>Array.from(document.querySelectorAll(selector))
export const esc = value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))
export const icon = name=>`<svg aria-hidden="true"><use href="/icons.svg#${name}"></use></svg>`
export const options = (values,current='')=>Object.entries(values).map(([key,value])=>`<option value="${esc(key)}" ${String(current)===key?'selected':''}>${esc(value)}</option>`).join('')

export function setupEffort(select,current,{model,protocol,url}) {
  function refresh() {
    const levels=effortOptions({model:model.value.trim(),protocol:protocol?.value || 'responses',baseURL:url?.value.trim()})
    const labels=Object.fromEntries(Object.entries(levels).map(([value,label])=>[value,value ? label+' · '+value : label]))
    select.innerHTML=options(labels,select.value)
  }
  refresh()
  if (current && [...select.options].some(option=>option.value===current)) select.value=current
  for (const field of [model,protocol,url]) field?.addEventListener('input',refresh)
  return refresh
}

export const span=(a,b)=>a===b?String(a):a+'–'+b
export const rounded = n=>Math.round(n*1000)/1000
export const chip=(text,cls='')=>`<span class="chip ${cls}">${esc(text)}</span>`
export const taxName = taxon=>`<span class="taxname"><b>${esc(taxon.cn||taxon.commonName||taxon.genus)}${taxon.provisional?chip('暂定','warm'):''}</b><em>${esc(taxon.name)}</em></span>`
export function link(title,url) {
  return /^https?:\/\//i.test(url||'')?`<a class="evidence-source" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)} ${icon('ExternalLink')}</a>`:esc(title)
}
export function cite(key,references) {
  const ref=references[key]
  if (!ref) return ''
  return ref[1]?link(ref[0],ref[1]):`<span class="minor">${esc(ref[0])}</span>`
}
export function sourceList(references) {
  return `<div class="source-list">${Object.values(references).filter(Boolean).map(([title,url,note])=>`<div>${link(title,url)}<p>${esc(note)}</p></div>`).join('')}</div>`
}
export function modal(title,html,large=false) {
  const el=$('#modal')
  el.classList.toggle('large',large)
  $('#modalTitle').textContent=title
  $('#modalContent').innerHTML=html
  if (!el.open) el.showModal()
  el.scrollTop=0
}
export function close(){ $('#modal').close() }
let timer
export function toast(text){
  const el=$('#toast')
  clearTimeout(timer)
  const dest=$('#modal').open?$('#modal'):document.body
  dest.append(el)
  el.hidden=false
  el.textContent=text
  timer=setTimeout(()=>el.hidden=true,3800)
}

export async function api(path,data,signal) {
  const options=data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}
  let res
  try {res=await fetch('/api/'+path,{...options,signal})} catch {throw Error(signal?.aborted?'已停止本轮对话。':'无法连接本地服务。请检查启动窗口，再试一次。')}
  const value=await res.json()
  if (!res.ok) throw Error(value.error||'请求失败，请重试。')
  return value
}

export function renderHelp(meta) {
  modal('使用说明',`
    <h3>对话鉴定</h3><p>分轮描述同一件标本，例如“四川采集”“长吻鼹属”“头骨最大长 37.4 mm”。在“当前标本”核对线索，点物种查看文献。换标本时点“新标本”。</p>
    <p>点“添加照片”多选同一标本的不同视角，或复制图片后按 Ctrl + V 追加。每轮最多 4 张，每张不超过 8 MB，支持 JPG、PNG 和 WebP。可在文字中按图号说明视角，例如“图 1 是头骨腹面，图 2 是下颌侧面”。</p>
    <p>在对话页点“API 设置”，填写签发平台的服务地址、协议、模型 ID 和新密钥。模型需要支持工具调用。点击“发送”或按 Enter 直接发送文字和所选照片，按 Shift + Enter 换行。</p>
    <h3>图像分析与复核</h3><p>点击回复中的“图片”查看原图、放大图、标记或参考图。模型可以调用工具并复看局部。本机自动选区以纹理为线索，位置需人工核实。点“调整选区”重新框选，保存后可点“用局部图追问”。展开“分析过程”查看本轮实际调用。</p>
    <p>点“标注复核”逐颗点选同侧清晰牙冠，点击已有点可移除。仅在确认整列完整时勾选完整齿数。也可选择“按比例尺测长”，先后点选标尺与待测部位的两端。应用后本机更新当前标本并重新比对。</p>
    <h3>聊天记录</h3><p>每轮回复完成后，当前浏览器自动保存对话、原图、分析图和比对结果。点击“聊天记录”可搜索、重命名、删除或继续提问。旧版记录保留预览图。点击历史照片可重新添加到输入框。点击“新标本”开始另一段对话。</p>
    <h3>从已知信息开始</h3><p>同一次鉴定请使用同一标本。只知道采集地点时就能开始，随后在“建议补充”里选取一项线索，更新排序。属名只在有把握时选择。</p>
    <h3>测量方法</h3><p>GLS 自第一上门齿前缘量到枕部最后端。颅全长 PL 和髁基长 CBL 各按原论文定义独立比较。多次测量用空格、斜杠或逗号分隔，例如 3.71、3.77、3.74。各视图的宽度与高度另行保存为记录。</p>
    <p>鼩鼹属下齿列长 LBTR 按 Ren 等的口径测量。长尾鼹属 LTR 从排除第一下门齿 i1 后的牙位起量。Id–Gol 为下齿槽点至下颌角外点的距离。测量端点以各物种档案中列出的原文为准。</p>
    <h3>检查照片</h3><p>支持拖放、粘贴或选择同一标本的多张照片。点击“读图”查看建议，或在“图上标注”中逐颗点选同侧牙冠。遇到缺牙、模糊和遮挡时保留完整齿数为空。图上测长先标尺再选两个解剖端点。</p>
    <p>点“标本照片”旁的“连接 GPT”，填入 OpenAI API Key 后点“保存并启用”。可在“GPT 设置”中测试、切换模型或删除密钥。测试和读图按 API 用量计费。</p>
    <p class="hint">表单图像分析 · ${esc(meta.vision.label)}，处理位置为${esc(meta.vision.destination)}。“鉴定记录”保存表单观测值与结果，表单照片原件请另存。</p>
    <h3>查看鉴定结果</h3><p>候选按已知证据排序，展开可见支持、冲突、缺项和文献出处。并列候选需要补证。原始名录、汇报补充和扩展物种可以在鉴定设置中切换。</p>
    <h3>查看物种图片</h3><p>在物种知识库或对话候选中点物种名，选择缩略图切换视角，点大图可放大。多物种图版请按图注中的字母或位置核对。暂定条目中的文献暂名需要对照原始标本编号确认。</p>
    <h3>更新知识库</h3><p>在物种档案中选择“补录证据”，记录参考区间、地点或形态，并填入文献或标本编号。同一指标以最近的本地补录为准。移除补录可恢复先前判据。</p>`)
}
export function renderSources(knowledge) {
  modal('数据来源与方法',`
    <h3>检索和排序</h3>
    <p>先限定检索范围与已知属，再核对采集地、形态和测量值。地区有记录时增加支持，模式产地只是一条地理线索。区间内、区间重叠及距样本 5% 以内分别计入不同强度的支持，超出参考值时显示差异。</p>
    <p class="hint">这些阈值与权重是检索用的启发式规则。单件标本、照片估测与海拔会降低权重，每类证据最多计 8 分。资料空缺得 0 分。分值只用于排序，尚未校准为统计概率。</p>
    <h3>知识库来源</h3>${sourceList(knowledge.references)}`)
}
