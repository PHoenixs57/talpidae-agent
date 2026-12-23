// Shared by the settings forms and the server. An empty value uses the provider's default.
const levels={'':'模型默认',none:'关闭',minimal:'极低',low:'低',medium:'中',high:'高',xhigh:'极高',max:'最高'}

export function effortOptions({model,protocol,baseURL}) {
  // Compatible gateways can use their own model aliases and supported levels.
  if (baseURL && !/^https:\/\/api\.openai\.com(?:\/|$)/i.test(baseURL)) return levels
  const options={...levels}
  if (model==='gpt-6.3-astra') {
    delete options.none
    delete options.minimal
    if (protocol==='chat') delete options.max
  } else if (model==='gpt-5.4' || model==='gpt-5.4-mini') {
    delete options.minimal
    delete options.max
  }
  return options
}

export function checkEffort(config) {
  const {reasoningEffort=''}=config
  if (typeof reasoningEffort!=='string' || !Object.hasOwn(effortOptions(config),reasoningEffort)) {
    throw new RangeError('请选择当前模型和协议支持的思考强度，或选用“模型默认”。')
  }
}

export function modelLabel(model,reasoningEffort) {
  return reasoningEffort ? model+' · 思考强度 '+levels[reasoningEffort] : model
}
