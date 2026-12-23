import { $, api, close, esc, icon, modal, options, setupEffort, toast } from './ui.js'

export function showChatSettings(current,onChange,baseURL=current.baseURL) {
  const connected=Boolean(current.session)
  const selected=baseURL===current.baseURL ? current.model : ''
  const initialModel=selected || (baseURL==='https://api.openai.com/v1'?'gpt-5.4-mini':'')
  modal('对话 API 设置',`
    <form class="stack" id="chatSettings" autocomplete="off">
      <label>服务地址 · Base URL
        <input id="chatURL" type="url" required value="${esc(baseURL)}" maxlength="512"></label>
      <label>API Key<input id="chatKey" type="password" autocomplete="off" spellcheck="false" maxlength="1024"></label>
      <div class="grid2">
        <label>接口协议<select id="chatProtocol">${options({chat:'Chat Completions',responses:'Responses'},current.protocol)}</select></label>
        <div class="model-field">
          <div class="between"><label for="chatModel">模型 ID</label>
            <button type="button" id="chatFetchModels" class="text-button">${icon('RotateCw')}获取模型</button></div>
          <input id="chatModel" maxlength="150" required list="chatModels" placeholder="获取模型或手动填写" value="${esc(initialModel)}">
          <datalist id="chatModels"></datalist>
        </div>
      </div>
      <p class="quiet" id="chatModelHint" role="status" hidden></p>
      <div class="grid2">
        <label>思考强度<select id="chatReasoningEffort" name="reasoningEffort" aria-describedby="chatEffortHint"></select></label>
        <p class="quiet" id="chatEffortHint">较高强度可能增加等待时间和费用。可用档位取决于模型和平台。</p>
      </div>
      ${current.canSave?`<label class="check minor"><input id="chatPersist" type="checkbox" ${!connected || current.persisted?'checked':''}>用当前 Windows 账户加密保存</label>`:'<p class="quiet">重启服务后需重新填写密钥。</p>'}
      <div class="callout" id="chatDestination"></div>
      <p class="minor">图文复核需要模型同时支持多轮图片输入与工具调用。测试会发起一次简短的工具请求，平台可能收费。</p>
      <p role="alert" class="chat-error" id="chatConfigError" hidden></p>
      <div class="gpt-actions"><button class="primary" id="chatSave">${icon('Check')}保存并启用</button>
        <button class="secondary" id="chatTest">测试并启用</button></div>
      ${connected?'<button class="text-button" type="button" id="chatDisconnect">删除对话密钥并切回本机</button>':''}
    </form>`)
  const form=$('#chatSettings')
  const url=$('#chatURL')
  const key=$('#chatKey')
  const model=$('#chatModel')
  const protocol=$('#chatProtocol')
  const effort=$('#chatReasoningEffort')
  const refreshEffort=setupEffort(effort,current.reasoningEffort,{model,protocol,url})
  const fetchModels=$('#chatFetchModels')
  const choices=$('#chatModels')
  const hint=$('#chatModelHint')
  const error=$('#chatConfigError')
  const dialog=$('#modal')
  function resetModels() {
    choices.replaceChildren()
    hint.hidden=true
    error.hidden=true
  }
  function destination() {
    resetModels()
    const reuse=connected && url.value.trim()===current.baseURL
    key.required=!reuse
    key.placeholder=reuse?'留空沿用当前密钥':'粘贴此平台签发的密钥'
    let host=''
    try { host=new URL(url.value).host } catch { /* Incomplete while editing. */ }
    $('#chatDestination').textContent=host?'调用时，密钥、对话和检索到的证据会发送至 '+host+'。':'请输入完整的 HTTPS 服务地址。'
  }
  url.oninput=destination
  key.oninput=resetModels
  destination()
  async function update(button) {
    const disconnect=button.id==='chatDisconnect'
    const test=button.id==='chatTest'
    const listing=button===fetchModels
    if (listing && (!url.reportValidity() || !key.reportValidity())) return
    const label=button.innerHTML
    const data={session:current.session,baseURL:url.value.trim(),key:key.value.trim()}
    for (const field of form.elements) field.disabled=true
    error.hidden=true
    const progress=listing?'获取中…':test?'测试工具调用…':'正在更新…'
    button.innerHTML='<span class="spinner"></span>'+progress
    $('#close').disabled=true
    dialog.oncancel=e=>e.preventDefault()
    try {
      if (listing) {
        const {models}=await api('chat/models',data)
        choices.replaceChildren(...models.map(id=>new Option(id,id)))
        if (!models.includes(model.value.trim())) model.value=models.length===1?models[0]:''
        refreshEffort()
        hint.textContent='已获取 '+models.length+' 个模型。'+(model.value?'请核对模型 ID。':'点击模型 ID 选择，或输入名称筛选。')
        hint.hidden=false
        return
      }
      const settings=await api('chat/settings',disconnect?{disconnect:true,session:current.session}:{
        ...data,model:model.value.trim(),protocol:protocol.value,reasoningEffort:effort.value,
        persist:Boolean($('#chatPersist')?.checked),test,
      })
      key.value=''
      onChange(settings)
      if (form.isConnected) close()
      toast(disconnect?'已切回本机规则。':test?'工具调用测试通过，已启用对话模型。':'已保存并启用对话模型。')
    } catch (e) {
      error.textContent=e.message
      error.hidden=false
      error.scrollIntoView({block:'nearest'})
    } finally {
      $('#close').disabled=false
      dialog.oncancel=null
      for (const field of form.elements) field.disabled=false
      button.innerHTML=label
      if (listing && !hint.hidden) model.focus()
    }
  }
  form.onsubmit=event=>{ event.preventDefault(); update(event.submitter || $('#chatSave')) }
  fetchModels.onclick=()=>update(fetchModels)
  if (connected) $('#chatDisconnect').onclick=event=>update(event.currentTarget)
}
