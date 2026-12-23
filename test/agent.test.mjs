import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { pictures } from './fixtures.mjs'

// Use a unique data directory so this test can never edit an expert's records.
const dir = mkdtempSync(join(tmpdir(), 'talpidae-test-'))
process.env.TALPIDAE_DATA_DIR = dir
after(() => rmSync(dir, {recursive:true, force:true}))
const { identify } = await import('../agent.mjs')
const { loadKnowledge, updateExpert } = await import('../knowledge/store.mjs')
const { assess, searchTaxa } = await import('../service.mjs')
const { interpret } = await import('../vision.mjs')
const { propose } = await import('../public/proposals.js')
const { resolvePlace } = await import('../geography.mjs')
const uropsilus = {genus:'Uropsilus'}
const sichuan = {genus:'Euroscaptor',location:'四川'}
const sample = {...sichuan,measures:{skull:{value:[3.72,3.74,3.76],unit:'cm'}},photoFields:['skull']}
const picture = pictures[1]

test('原始名录的行号、暂定标签和来源可追溯',()=>{
  const {taxa,references} = loadKnowledge()
  const sheet = taxa.filter(t=>t.origin==='sheet')
  assert.deepEqual(sheet.map(t=>t.sheetRow),Array.from({length:52},(_,i)=>i+6))
  assert.equal(new Set(sheet.map(t=>t.genus)).size,18)
  assert.equal(sheet.filter(t=>t.provisional).length,3)
  assert.equal(taxa.filter(t=>t.origin==='report').length,6)
  assert.equal(taxa.length,78)
  for (const t of taxa) {
    const refs = [...t.notes,...t.places,...Object.values(t.measures),...Object.values(t.traits)]
    if (t.teeth) refs.push(t.teeth)
    for (const item of refs) assert.ok(references[item.source],t.name+' '+item.source)
    if (!t.provisional && t.origin==='sheet') assert.ok(Object.keys(t.measures).length,t.name)
  }
  assert.equal(searchTaxa('宽齿鼹').records[0].cn,'大长吻鼹')
})

test('地理初筛与多视图尺度分步缩小四川候选',()=>{
  assert.equal(identify(sichuan).ties,2)
  const result = identify(sample)
  assert.equal(result.observation.measures.skull.mean,37.4)
  assert.match(result.candidates[0].evidence.find(e=>e.field==='skull').detail,/均值高于参考值 0.4 mm/)
  assert.match(result.candidates[1].evidence.find(e=>e.field==='skull').detail,/均值高于参考上限 4 mm/)
  assert.deepEqual(result.candidates.slice(0,2).map(t=>t.name),['Euroscaptor grandis','Euroscaptor longirostris'])
  assert.ok(result.candidates[1].evidence.some(e=>e.field==='skull' && e.kind==='conflict'))
  assert.ok(result.candidates[0].notes.some(e=>e.text.includes('模式标本')))
  assert.equal(identify({...sichuan,measures:{skull:3.74}}).grade,'核对单位')
  assert.equal(identify({...sample,cusp:'step'}).candidates[0].name,'Euroscaptor grandis')
  assert.equal(identify({...sample,cusp:'gradual'}).grade,'存在冲突')
  assert.match(identify({...sample,cusp:'gradual'}).comparison.conclusion,/颅长支持大长吻鼹，下前臼齿形态支持长吻鼹/)
})

test('齿式决策树与原表检索范围',()=>{
  for (const [upper,lower,incisors,name] of [[9,9,2,'aequodonenia'],[10,9,2,'andersoni'],[9,8,1,'soricipes']]) {
    const result = identify({...uropsilus,upper,lower,incisors})
    assert.equal(result.candidates[0].name,'Uropsilus '+name)
    assert.deepEqual(result.dentalKey.steps.at(-1).matches,['Uropsilus '+name])
    assert.ok(result.suggestions.every(q=>q.field!=='total'))
  }
  const extended = identify({...uropsilus,upper:10,lower:9,incisors:1,scope:'all'})
  assert.deepEqual(extended.dentalKey.steps.map(step=>step.matches.length),[9,8])
  assert.equal(extended.dentalKey.steps.at(-1).missing.length,6)
  assert.equal(identify({...uropsilus,tiny:'minute'}).ties,2)
  assert.equal(identify({...uropsilus,upper:10,lower:9,incisors:1}).ties,8)
  const restricted = identify({...uropsilus,scope:'sheet',upper:9,lower:9,incisors:2})
  assert.ok(restricted.notes.some(n=>n.includes('原始名录外')))
  assert.equal(restricted.candidates.some(c=>c.origin!=='sheet'),false)
})

test('牙冠下限和原图标签不作为完整齿数',async()=>{
  const partial=identify({...uropsilus,visibleUpper:9,visibleLower:8})
  assert.equal(partial.dentalKey,undefined)
  const branches = partial.dentalOptions.options
  assert.deepEqual(branches.map(o=>[o.upper,o.lower,o.incisors,o.species.length]),[
    [9,8,1,1],[9,9,2,1],[10,9,2,1],[10,9,1,8]
  ])
  assert.ok(partial.dentalOptions.sources.every(key=>partial.sources[key]))
  const minute = identify({...uropsilus,visibleUpper:9,visibleLower:8,tiny:'minute'})
  assert.deepEqual(minute.dentalOptions.options.map(o=>o.species[0].name),['Uropsilus aequodonenia','Uropsilus andersoni'])
  assert.equal(identify({...uropsilus,visibleUpper:10,visibleLower:9,incisors:1}).dentalOptions.options.length,1)
  assert.equal(identify({...uropsilus,upper:10,lower:9,incisors:2}).dentalOptions,undefined)
  assert.equal(partial.positive,0)
  assert.deepEqual(partial.candidates,[])
  assert.equal(partial.unresolved.length,11)
  assert.ok(partial.suggestions.some(q=>q.field==='lower'))
  const report=await assess({images:[{data:picture}]})
  assert.equal(report.observations[0].suggestions.visibleLower,8)
  assert.equal(report.positive,0)
  assert.equal(report.grade,'证据不足')
  assert.equal(report.observation.lower,undefined)
  assert.equal(report.observation.visibleLower,undefined)
  assert.equal(report.dentalOptions.title,'鼩鼹属齿式检索表')
  assert.equal(report.dentalOptions.options.length,4)
  assert.equal(partial.dentalOptions.title,'待核对的完整齿式')
  const incomplete=interpret(JSON.stringify({view:'animal',form:'digger',note:'假设牙数',visible:9,cusp:'step'}))
  assert.deepEqual(incomplete.suggestions,{form:'digger'})
  assert.doesNotMatch(incomplete.note,/假设牙数/)
  const different=propose({},[incomplete,{suggestions:{form:'shrew'}}])
  assert.deepEqual(different,{auto:{},disagreements:['form']})
})

test('处理地名别称、经纬度与文字矛盾、未收录地点',()=>{
  assert.deepEqual(resolvePlace('高黎贡山').sites,['高黎贡山'])
  assert.deepEqual(resolvePlace('Moupin').sites,['宝兴'])
  assert.deepEqual(resolvePlace('四川九龙').sites,['九龙县'])
  assert.deepEqual(resolvePlace('越南高平').sites,['高平省'])
  assert.deepEqual(resolvePlace('Lào Cai').sites,['老街省'])
  assert.deepEqual(resolvePlace('山西高平').sites,[])
  assert.deepEqual(resolvePlace('广西永福县').sites,[])
  assert.deepEqual(resolvePlace('九龙').sites,[])
  assert.equal(resolvePlace('',30.67,104.06).area,'四川')
  assert.match(resolvePlace('四川',35.68,139.7).notes.join(''),/差异/)
  assert.equal(identify({location:'未知地点'}).positive,0)
  assert.equal(identify({location:'高黎贡山',genus:'Scaptonyx',measures:{tail:48}}).candidates[0].name,'Scaptonyx wangi')
})

test('阻止相互矛盾及无效的观测量',()=>{
  for (const input of [{},{latitude:10},{upper:10,lower:9,total:36},{incisors:1,tiny:'minute'},
    {upper:9,visibleUpper:10},{upper:3.2},{measures:{body:0}},{measures:{weight:{value:5,unit:'cm'}}}]) {
    assert.throws(()=>identify(input),RangeError)
  }
})

test('不同端点的齿列长独立计分，冠突形态可进一步区分同齿式的鼩鼹',()=>{
  const ren = searchTaxa('Uropsilus huanggangensis').records[0]
  const song = searchTaxa('Scaptonyx wangi').records[0]
  assert.equal(ren.measures.lowerRow.source,'ren')
  assert.equal(ren.measures.lowerExclI1,undefined)
  assert.equal(song.measures.lowerExclI1.source,'song')
  assert.equal(song.measures.lowerRow,undefined)
  const result = identify({...uropsilus,upper:10,lower:9,incisors:1,coronoid:'sickle'})
  assert.equal(result.dentalKey.steps.at(-1).matches.length,8)
  assert.equal(result.candidates[0].name,ren.name)
  assert.equal(result.candidates[0].evidence.find(e=>e.field==='coronoid').source,'ren')
  assert.equal(identify({genus:'Scaptonyx',upperP2:'equal'}).ties,2)
})

test('本地补录可以改变排序，撤销后恢复来源和排序',()=>{
  const entry = {name:'Euroscaptor grandis',field:'skull',min:70,max:70,source:'临时测试标本'}
  assert.throws(()=>updateExpert({...entry,source:''}),RangeError)
  const {entries}=updateExpert(entry)
  assert.equal(updateExpert(entry).entries.length,1)
  assert.notEqual(identify(sample).candidates[0].name,entry.name)
  updateExpert({remove:entries[0].id})
  assert.equal(identify(sample).candidates[0].name,entry.name)
  assert.equal(searchTaxa(entry.name).records[0].measures.skull.source,'zem')
})

test('专家牙数仅替换对应牙位的属级证据，撤销后恢复原始权重和出处',()=>{
  const name = 'Euroscaptor longirostris'
  const input = {genus:'Euroscaptor',upper:11,lower:11}
  const evidence = result => result.candidates.find(t=>t.name===name).evidence
  const before = evidence(identify(input))
  const upper = before.find(e=>e.field==='upper')
  assert.match(upper.detail,/属级典型/)
  assert.equal(upper.score,0.88)
  const source = '临时测试标本 A 的上颌'
  const entry = updateExpert({name,field:'upper',value:11,source}).entries.at(-1)
  const result = identify(input)
  const replaced = evidence(result).find(e=>e.field==='upper')
  assert.equal(replaced.score,2.5)
  assert.equal(replaced.source,'expert-'+entry.id)
  assert.equal(result.sources[replaced.source][0],source)
  assert.doesNotMatch(replaced.detail,/属级典型/)
  assert.deepEqual(evidence(result).find(e=>e.field==='lower'),before.find(e=>e.field==='lower'))
  const whole = identify({genus:'Euroscaptor',total:44})
  const total = evidence(whole)[0]
  assert.equal(total.score,1.05)
  assert.match(whole.sources[total.source][0],/临时测试标本 A 的上颌，下颌据Kawada/)
  assert.deepEqual(whole.sources[total.source],searchTaxa(name).sources[total.source])
  const bottom = updateExpert({name,field:'lower',value:11,source:'临时测试标本 B 的下颌'}).entries.at(-1)
  const both = identify({genus:'Euroscaptor',total:44})
  assert.equal(evidence(both)[0].score,3)
  assert.match(both.sources[total.source][0],/临时测试标本 B 的下颌/)
  updateExpert({remove:bottom.id})
  updateExpert({remove:entry.id})
  assert.deepEqual(evidence(identify(input)),before)
})

test('再次采用之前的单点量值，按补录顺序回退',()=>{
  const name = 'Euroscaptor longirostris'
  const entry = {name,field:'elevation',min:-20,source:'临时标本采集记录'}
  const getAltitude = () => searchTaxa(name).records[0].measures.elevation
  const original = getAltitude()
  const first = updateExpert(entry).entries.at(-1)
  const second = updateExpert({...entry,min:0}).entries.at(-1)
  const latest = updateExpert(entry).entries.at(-1)
  assert.notEqual(first.id,latest.id)
  assert.deepEqual(getAltitude(),{min:-20,max:-20,source:'expert-'+latest.id,note:''})
  updateExpert({remove:latest.id})
  assert.equal(getAltitude().min,0)
  updateExpert({remove:second.id})
  assert.equal(getAltitude().source,'expert-'+first.id)
  updateExpert({remove:first.id})
  assert.deepEqual(getAltitude(),original)
})

test('MCP 的候选截断规则保留八个并列结果，工具输出可解析',()=>{
  const calls = [
    ['initialize',{protocolVersion:'2025-06-18'}],['notifications/initialized'],['tools/list'],
    ['tools/call',{name:'search_talpidae',arguments:{query:'宽齿鼹'}}],
    ['tools/call',{name:'observe_talpidae',arguments:{data:picture}}],
    ['tools/call',{name:'identify_talpidae',arguments:{...uropsilus,upper:10,lower:9,incisors:1}}],
    ['tools/call',{name:'identify_talpidae',arguments:{...uropsilus,visibleUpper:9,visibleLower:8}}],
  ]
  const input = calls.map(([method,params],i)=>JSON.stringify({jsonrpc:'2.0',method,params,id:i===1?undefined:i})).join('\n')+'\n'
  const out = spawnSync(process.execPath,[fileURLToPath(new URL('../mcp.mjs',import.meta.url))],{input,encoding:'utf8'})
  assert.equal(out.status,0,out.stderr)
  const results=out.stdout.trim().split('\n').map(line=>JSON.parse(line).result)
  assert.equal(results.length,6)
  assert.equal(results[0].protocolVersion,'2025-06-18')
  assert.equal(results[1].tools.length,3)
  assert.equal(results[2].structuredContent.records[0].name,'Euroscaptor grandis')
  assert.equal(results[3].structuredContent.suggestions.visibleLower,8)
  assert.equal(results[4].structuredContent.candidates.length,8)
  const {dentalKey,sources} = results[4].structuredContent
  assert.ok(dentalKey.sources.every(key=>sources[key]))
  assert.deepEqual(results[5].structuredContent.candidates,[])
  assert.equal(results[5].structuredContent.unresolved.length,11)
  assert.equal(results[5].structuredContent.dentalOptions.options.length,4)
  assert.ok(results[5].structuredContent.dentalOptions.sources.every(key=>results[5].structuredContent.sources[key]))
})
