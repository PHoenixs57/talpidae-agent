// Measurements and complete tooth counts always come from an observer.
export function propose(input, observations) {
  const pending = new Map()
  for (const photo of observations) {
    for (const [key, value] of Object.entries(photo.suggestions)) {
      if (!['form', 'cusp', 'genus', 'gap', 'upperP2', 'coronoid', 'tiny'].includes(key) || input[key] || photo.reviewed) continue
      if (key==='tiny' && Number(input.incisors)===1) continue
      if (pending.has(key) && pending.get(key) !== value) pending.set(key, null)
      else pending.set(key, value)
    }
  }
  const auto = Object.fromEntries([...pending].filter(([, value]) => value !== null))
  const disagreements = [...pending].filter(([, value]) => value === null).map(([key]) => key)
  return { auto, disagreements }
}

export function imageNotes(result, observations, auto, disagreements, meta) {
  const labels = { genus: '属名', ...Object.fromEntries(Object.entries(meta.traits).map(([k, [name]]) => [k, name])) }
  const notes = []
  if (disagreements.length) notes.push('多张图的' + disagreements.map(key => labels[key]).join('、') + '建议不一致，这些特征待核实。')
  if (Object.keys(auto).length) {
    if (result.positive && result.grade!=='存在冲突') result.grade = '图像待复核'
    notes.push('试排采用了图像建议中的' + Object.keys(auto).map(key => labels[key]).join('、') + '。请在照片下核对后重新鉴定。')
  }
  const reference = observations.find(photo => photo.reference)?.reference
  if (reference) notes.push('图像与汇报中标注为 ' + reference + ' 的参考文件一致。原标签仅供回查，独立比对需核实牙位。')
  if (observations.some(photo => photo.error)) notes.push('有照片未能读取，请在图上标注或重试。')
  result.observations = observations
  result.suggestedFields = Object.keys(auto)
  result.notes.unshift(...notes)
  return result
}

export function pendingResult() {
  return {
    grade:'证据不足', status:'待补充', summary:'请核对照片中的牙位、外形或比例尺后再鉴定。',
    suggestions:[{field:'photos', text:'在图中标注同侧牙位，或用比例尺测量。'}],
    candidates:[], unresolved:[], others:[], notes:[], trace:[], sources:{}, positive:0, ties:0, examined:0,
  }
}
