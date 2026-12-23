import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import './fixtures.mjs'
const { imageWorkshop } = await import('../image-tools.mjs')

async function photo(left,right,orientation=1) {
  const half={create:{width:48,height:48,channels:3,background:right}}
  const jpeg=await sharp({create:{width:96,height:48,channels:3,background:left}})
    .composite([{input:half,left:48,top:0}]).withMetadata({orientation}).jpeg().toBuffer()
  return 'data:image/jpeg;base64,'+jpeg.toString('base64')
}
async function pixels(result) {
  const jpeg=Buffer.from(result.data.split(',')[1],'base64')
  const {data,info}=await sharp(jpeg).raw().toBuffer({resolveWithObject:true})
  return {size:[info.width,info.height],at(x,y) {
    const offset=(y*info.width+x)*info.channels
    return data.subarray(offset,offset+3)
  }}
}

test('裁剪和标注共用 EXIF 转正后的坐标，选区可贴右下边界',async()=>{
  const source=await photo('#cc2211','#1122cc',6)
  const workshop=imageWorkshop([source],undefined,()=>{})
  const crop=await pixels(await workshop.run('crop_image',{image:1,region:{x:500,y:500,w:500,h:500}}))
  assert.deepEqual(crop.size,[640,1280])
  assert.ok(crop.at(320,640)[2]>180)
  const marked=await pixels(await workshop.run('annotate_image',{image:1,region:{x:250,y:500,w:500,h:250}}))
  assert.deepEqual(marked.size,[640,1280])
  assert.ok(marked.at(320,200)[0]>180 && marked.at(160,800)[1]>200)
  assert.equal(workshop.figures[1].data,undefined)
})

test('整图增强保留小图尺寸并拉开灰阶，拼图按指定顺序等比居中',async()=>{
  const grey=await photo('#696969','#989898')
  const portrait=await photo('#cc2211','#1122cc',6)
  const workshop=imageWorkshop([grey,portrait],undefined,()=>{})
  const enhanced=await pixels(await workshop.run('enhance_image',{image:1}))
  assert.deepEqual(enhanced.size,[96,48])
  assert.ok(enhanced.at(72,24)[0]-enhanced.at(24,24)[0]>90)
  const pair=await pixels(await workshop.run('compare_images',{images:[2,1]}))
  assert.deepEqual(pair.size,[1406,590])
  assert.ok(pair.at(350,100)[0]>180 && pair.at(350,490)[2]>180)
  assert.ok(pair.at(150,100)[1]>230 && pair.at(900,295)[1]<130)
})

test('无效参数不占名额，并发生成也最多返回十张分析图',async()=>{
  const source=await photo('#666','#999')
  assert.throws(()=>imageWorkshop(Array(5).fill(source)),RangeError)
  const workshop=imageWorkshop([source],undefined,()=>{})
  await assert.rejects(workshop.run('unknown',{image:1}),RangeError)
  await assert.rejects(workshop.run('crop_image',{image:1,region:{x:993,y:0,w:8,h:8}}),RangeError)
  await assert.rejects(workshop.run('annotate_image',{image:1,marks:Array(13).fill({x:0,y:0})}),RangeError)
  await assert.rejects(workshop.run('compare_images',{images:[1,1]}),RangeError)
  const results=await Promise.allSettled(Array.from({length:11},()=>workshop.run('enhance_image',{image:1})))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,10)
  assert.match(results[10].reason.message,/10 张/)
  assert.deepEqual(workshop.figures.map(f=>f.id),[1,2,3,4,5,6,7,8,9,10])
})

test('损坏图片仍报告失败，有效视角保留原序号并生成拼图和参考图',async()=>{
  const broken='data:image/png;base64,iVBORw0KGgo='
  const images=[await photo('#666','#999'),broken,await photo('#cc2211','#1122cc',6)]
  const workshop=imageWorkshop(images,undefined,()=>{})
  await assert.rejects(workshop.complete({genus:'Uropsilus'}))
  assert.deepEqual(workshop.figures.map(f=>[f.kind,f.image ?? f.images ?? f.guide]),[
    ['crop',1],['crop',3],['comparison',[1,3]],['reference','teeth'],
  ])
})
