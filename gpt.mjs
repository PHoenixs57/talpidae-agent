import { execFile } from 'node:child_process'
import https from 'node:https'
import { json } from 'node:stream/consumers'
import { promisify } from 'node:util'
import { gptStatus, loadKey, saveKey } from './gpt-credentials.mjs'
import { checkEffort, modelLabel } from './public/reasoning.js'

export const gptModels = {
  'gpt-6.3-astra':'GPT-6.3 Astra',
  'gpt-5.4-mini':'GPT-5.4 mini',
  'gpt-5.4':'GPT-5.4',
}
const endpoint = 'https://api.openai.com/v1/responses'

// 128 × 128 blue square. Connection tests never accept an image from the browser.
const testImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAAyUlEQVR42u3RMQ0AAAgEsReBRvyPjMiAockpuKZ6dFgsAABAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAFwAAEAAAAgAAAEAIAAABACAAAAQAAACAEAAAAgAAAEAIAAABACAAAAQAAACAEAAAAgAAAEAIAAABACAAAAQAAACAEAAAAgAAAEAIAAABACAAHxoAYafhWW+la6QAAAAAElFTkSuQmCC'
const testSchema = {
  type:'object', additionalProperties:false, required:['color'],
  properties:{color:{type:'string',enum:['red','green','blue','yellow','other']}},
}

export async function apiAgent(url) {
  if (process.env.HTTPS_PROXY || process.env.https_proxy) {
    return new https.Agent({proxyEnv:process.env})
  }
  if (process.platform !== 'win32') return https.globalAgent
  // Only a base64 literal can reach the script, even for a custom API endpoint.
  const encoded = Buffer.from(url).toString('base64')
  const script = `$target = [uri][Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'))
    $proxy = [Net.WebRequest]::GetSystemWebProxy().GetProxy($target)
    if ($proxy -ne $target -and !$proxy.UserInfo) { $proxy.GetLeftPart([UriPartial]::Authority) }`
  const result = await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,timeout:6000}).catch(()=>null)
  const proxy = result?.stdout.trim()
  if (!/^https?:\/\//i.test(proxy)) return https.globalAgent
  return new https.Agent({proxyEnv:{HTTPS_PROXY:proxy}})
}

function failure(status,code) {
  if (status===401) return 'API Key 无效或已撤销，请重新粘贴有效的 OpenAI API Key。'
  if (status===403 || status===404) return '当前项目或地区无法使用所选模型，请核对访问权限或更换模型。'
  if (code==='insufficient_quota' || status===402) return 'OpenAI API 可用额度不足，请检查 API 账单和项目预算。'
  if (status===429) return 'OpenAI API 请求受限，请稍后再试或检查项目额度。'
  if (status>=500) return 'OpenAI 服务暂时不可用，请稍后再试。'
  if (code?.startsWith?.('invalid_image')) return 'OpenAI 无法读取这张图片，请转为 JPG 或 PNG 后重试。'
  return 'OpenAI 未接受读图请求，请检查所选模型和图片格式。'
}

export function checkEffortError(status,payload,raw='') {
  if (status!==400 && status!==422 && !(status===200 && payload?.error)) return
  const detail=payload ? JSON.stringify(payload.error ?? payload) : raw
  if (/reasoning[_.\s-]*effort|"(?:param|field)"\s*:\s*"reasoning"|思考强度|推理强度/i.test(detail)) {
    throw new RangeError('当前模型或服务未接受所选思考强度，请选择其他档位或“模型默认”。')
  }
}

async function requestVision({key,model,agent,reasoningEffort},image,prompt,schema) {
  const body = JSON.stringify({
    model, store:false,
    reasoning:reasoningEffort ? {effort:reasoningEffort} : undefined,
    input:[{role:'user',content:[
      {type:'input_text',text:prompt},
      {type:'input_image',image_url:image,detail:'high'},
    ]}],
    text:{format:{type:'json_schema',name:'observation',strict:true,schema}},
  })
  let response, payload
  try {
    // Use only the fixed HTTPS origin. In particular, never follow a redirect with the key.
    response = await new Promise((resolve,reject)=>{
      const req = https.request(endpoint,{
        method:'POST',agent,signal:AbortSignal.timeout(90000),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
      },resolve)
      req.on('error',reject)
      req.end(body)
    })
    payload = await json(response).catch(()=>null)
  } catch (error) {
    throw new RangeError(error.name==='AbortError' ? 'GPT 读图超时，请稍后重试。' : '无法连接 OpenAI，请检查网络或系统代理。')
  }
  // Upstream errors can quote credentials. Return only locally authored messages.
  if (reasoningEffort) checkEffortError(response.statusCode,payload)
  if (response.statusCode!==200 || payload?.error) throw new RangeError(failure(response.statusCode,payload?.error?.code))
  const incomplete = 'GPT 未返回完整的观察结果，请重试或改用图上标注。'
  if (payload?.status!=='completed' || !Array.isArray(payload.output)) throw new RangeError(incomplete)
  const parts = payload.output.filter(item=>item?.type==='message').flatMap(item=>item.content || [])
  if (parts.some(part=>part?.type==='refusal')) throw new RangeError('GPT 未能分析这张图，请更换照片或使用图上标注。')
  const text = parts.find(part=>part?.type==='output_text')?.text
  let result
  try { result = JSON.parse(text) } catch { throw new RangeError(incomplete) }
  for (const [field,rule] of Object.entries(schema.properties)) {
    const value = result?.[field]
    const valid = rule.enum ? rule.enum.includes(value) : Number.isInteger(value) && value>=rule.minimum && value<=rule.maximum
    if (!valid) throw new RangeError(incomplete)
  }
  return result
}

export async function connectGPT(client,{model,key,session='',test=false,persist=true,reasoningEffort=''}) {
  if (typeof model!=='string' || !Object.hasOwn(gptModels,model)) throw new RangeError('请选择可用的 GPT 模型。')
  if (typeof test!=='boolean' || typeof persist!=='boolean') throw new RangeError('请检查 GPT 设置。')
  checkEffort({model,reasoningEffort})
  const apiKey = (typeof key==='string' && key.trim()) || await loadKey(client,session)
  if (!apiKey || !/^sk-[A-Za-z0-9_-]{10,1021}$/.test(apiKey)) throw new RangeError('请填写 sk- 开头的 OpenAI API Key。')
  if (test) {
    const entry = {model,reasoningEffort,key:apiKey,agent:await apiAgent(endpoint)}
    const result = await requestVision(entry,testImage,'What is the main color of the image?',testSchema)
    if (result.color!=='blue') throw new RangeError('读图测试未通过，请重新测试或选择其他模型。')
  }
  return saveKey(client,session,model,apiKey,persist,{reasoningEffort})
}

export function gptReader(client,session) {
  const saved = gptStatus(client)
  if (!saved.session || session!==saved.session) throw new RangeError('GPT 设置已更新，请刷新页面后重试。')
  return {
    label:modelLabel(gptModels[saved.model],saved.reasoningEffort),
    async read(image,prompt,schema) {
      const key = await loadKey(client,session)
      return requestVision({model:saved.model,reasoningEffort:saved.reasoningEffort,key,agent:await apiAgent(endpoint)},image,prompt,schema)
    },
  }
}
