import { $, api, close, esc, icon, link, modal, options, setupEffort, toast } from './ui.js'
import { modelLabel } from './reasoning.js'

export async function visionSettings(meta,photos,busy) {
  const original = meta.vision
  const models = meta.gpt.models
  const button = $('#gptButton')
  let settings

  function select(next) {
    settings = next
    const {session,model} = settings
    const vision = session ? {label:modelLabel(models[model],settings.reasoningEffort),mode:'gpt',destination:'api.openai.com'} : original
    photos.selectVision(vision,session)
    button.innerHTML = session ? icon('Settings2')+'GPT 设置' : icon('Sparkles')+'连接 GPT'
    $('#status').textContent = session ? 'GPT 已启用' : original.mode==='configured' ? '视觉模型已配置' : '本地服务在线'
    $('#status').title = vision.label+' · '+vision.destination
  }

  function open(requestedModel) {
    if (busy() || photos.reading) return toast('正在读图或鉴定，完成后即可切换模型。')
    const {session,model,canSave,hasEnvironmentKey} = settings
    const placeholder = session ? '已配置，留空沿用当前密钥' : hasEnvironmentKey ? '留空使用鼹鉴环境变量中的密钥' : '粘贴 sk- 开头的密钥'
    const back = original.mode==='configured' ? '切回 '+original.label : '切回本机'
    modal(session?'GPT 读图设置':'连接 GPT',`
      <form class="stack" id="gptForm" autocomplete="off">
        <div class="between"><label for="gptKey">OpenAI API Key</label>${link('获取 API Key','https://platform.openai.com/api-keys')}</div>
        <input type="password" id="gptKey" autocomplete="off" spellcheck="false" maxlength="1024" autofocus
          placeholder="${placeholder}" ${session||hasEnvironmentKey?'':'required'}>
        <div class="grid2">
          <label>读图模型<select id="gptModel">${options(models,requestedModel || model || 'gpt-6.3-astra')}</select></label>
          <label>思考强度<select id="gptReasoningEffort" name="reasoningEffort" aria-describedby="gptEffortHint"></select></label>
        </div>
        <p class="quiet" id="gptEffortHint">此设置仅用于表单读图。较高强度可能增加等待时间和费用。</p>
        ${canSave ? `<label class="check minor"><input type="checkbox" id="gptPersist" ${!session || settings.persisted?'checked':''}>用当前 Windows 账户加密保存，重启后自动使用</label>` : '<p class="quiet">密钥暂存在本机服务内存中，重启后清除。</p>'}
        <p class="minor">确认读图后，鼹鉴会把原图发送给 OpenAI。读图和可选的色块图测试按 API 用量计费。 ${link('查看 API 账单','https://platform.openai.com/settings/organization/billing/overview')}</p>
        <p id="gptError" role="alert" hidden></p>
        <div class="gpt-actions">
          <button class="primary" id="gptConnect">${icon('Check')}保存并启用</button>
          <button class="secondary" id="gptTest">测试并启用</button>
        </div>
        ${session?`<button class="text-button" type="button" id="gptDisconnect">删除已配置的密钥并${esc(back)}</button>`:''}
      </form>`)
    const form = $('#gptForm')
    const input = $('#gptKey')
    const modelField = $('#gptModel')
    const effort = $('#gptReasoningEffort')
    setupEffort(effort,settings.reasoningEffort,{model:modelField})
    const connect = $('#gptConnect')
    const error = $('#gptError')
    const disconnect = $('#gptDisconnect')
    const dialog = $('#modal')
    async function update(active) {
      if (connect.disabled) return
      const test = active.id==='gptTest'
      const remove = active===disconnect
      const label = active.innerHTML
      active.innerHTML = '<span class="spinner"></span>'+(test?'正在测试读图…':'正在更新…')
      error.hidden = true
      // Avoid applying a different provider while the user is editing another photo.
      for (const field of form.elements) field.disabled = true
      $('#close').disabled = true
      dialog.oncancel = e=>e.preventDefault()
      try {
        const result = remove ? await api('gpt/disconnect',{session}) : await api('gpt/connect',{
          session,model:modelField.value,reasoningEffort:effort.value,key:input.value.trim(),persist:Boolean($('#gptPersist')?.checked),test,
        })
        input.value = ''
        select(result)
        close()
        toast(remove ? '已断开 GPT，当前使用'+original.label+'。' : models[result.model]+(test?' 已通过读图测试。':' 已启用，可选择标本照片。'))
      } catch (e) {
        error.textContent = e.message
        error.hidden = false
        error.scrollIntoView({block:'nearest'})
      } finally {
        dialog.oncancel = null
        $('#close').disabled = false
        for (const field of form.elements) field.disabled = false
        active.innerHTML = label
      }
    }
    form.onsubmit = event=>{ event.preventDefault(); update(event.submitter || connect) }
    if (disconnect) disconnect.onclick = ()=>update(disconnect)
  }

  select(await api('gpt/status',{}))
  button.onclick = ()=>open()
  button.disabled = false
  return open
}
