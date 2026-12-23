import sharp from 'sharp'
import { readFile } from 'node:fs/promises'
import { guides } from './public/guides.js'
import { overlay } from './public/overlay.js'
import { guideFiles, validatePhoto } from './vision.mjs'

const coordinate={type:'number',minimum:0,maximum:1000}
const index={type:'integer',minimum:1,maximum:4,description:'本轮原图序号，从 1 开始'}
const label={type:'string',maxLength:48,description:'部位或复核目的，避免作诊断'}
const region={type:'object',description:'原图左上角为原点，横纵坐标分别归一化到 0–1000。x、y 为框左上角，w、h 为宽高。',
  properties:{x:coordinate,y:coordinate,w:coordinate,h:coordinate},required:['x','y','w','h'],additionalProperties:false}
const marks={type:'array',maxItems:12,items:{type:'object',required:['x','y'],additionalProperties:false,
  properties:{x:coordinate,y:coordinate,x2:coordinate,y2:coordinate,label}}}
const enhance={type:'boolean',description:'适度拉伸对比度和锐化'}
function tool(name,description,properties,required) {
  return {name,description,parameters:{type:'object',properties,required,additionalProperties:false}}
}
const guideIds=[...guideFiles.keys()]
export const referenceTool=guideIds.length ? tool('retrieve_reference_image',
  '取出汇报参考图用于对照。'+guideIds.map(id=>id+' '+guides[id].title).join('，'),
  {guide:{type:'string',enum:guideIds}},['guide']) : null
export const imageTools=[
  tool('crop_image','从指定原图裁剪关键结构并放大，复看细节。可同时增强。',{image:index,region,label,enhance},['image','region','label']),
  tool('enhance_image','增强原图或选区的对比度、锐度以检查细节。',{image:index,region,label},['image','label']),
  tool('annotate_image','标出待复核区域或点。所有位置均按整幅原图归一化到 0–1000。点附加 x2、y2 时画指向第二点的箭头。仅在逐颗标记清晰的单侧牙冠时设置 jaw。',
    {image:index,label,region,marks,jaw:{type:'string',enum:['upper','lower']}},['image','label']),
  tool('compare_images','将同一标本的 2 至 4 张原图按输入顺序等比例排在一起复看，避免重复计数。',
    {images:{type:'array',items:index,minItems:2,maxItems:4,uniqueItems:true},label},['images','label']),
]

const pointValue=n=>Number.isFinite(n) && n>=0 && n<=1000
const shortLabel=value=>typeof value==='string'?value.trim().slice(0,48):''
const asURL=buffer=>'data:image/jpeg;base64,'+buffer.toString('base64')
const source=buffer=>sharp(buffer,{limitInputPixels:60000000}).autoOrient().flatten({background:'#ffffff'})
const raster=picture=>picture.raw().toBuffer({resolveWithObject:true})
const encode=picture=>picture.jpeg({quality:92,chromaSubsampling:'4:4:4'}).toBuffer()

function checkedRegion(rect) {
  if (!rect || ![rect.x,rect.y,rect.w,rect.h].every(pointValue) || rect.w<8 || rect.h<8 || rect.x+rect.w>1000 || rect.y+rect.h>1000) {
    throw new RangeError('选区应在原图 0–1000 内，宽高至少为 8。')
  }
  const {x,y,w,h}=rect
  return {x,y,w,h}
}
function checkedMarks(values=[]) {
  if (!Array.isArray(values) || values.length>12) throw new RangeError('每张分析图最多标 12 处。')
  return Array.from(values,item=>{
    if (!pointValue(item?.x) || !pointValue(item.y)) throw new RangeError('请核对原图标记位置。')
    const mark={x:item.x,y:item.y,label:shortLabel(item.label)}
    if (item.x2!==undefined || item.y2!==undefined) {
      if (!pointValue(item.x2) || !pointValue(item.y2)) throw new RangeError('请核对箭头终点。')
      Object.assign(mark,{x2:item.x2,y2:item.y2})
    }
    return mark
  })
}
async function detail(buffer,region,enhanced) {
  const picture=source(buffer)
  if (region) {
    const {width,height}=(await picture.metadata()).autoOrient
    const left=Math.min(width-1,Math.floor(region.x*width/1000))
    const top=Math.min(height-1,Math.floor(region.y*height/1000))
    const right=Math.min(width,Math.ceil((region.x+region.w)*width/1000))
    const bottom=Math.min(height,Math.ceil((region.y+region.h)*height/1000))
    picture.extract({left,top,width:right-left,height:bottom-top})
  }
  picture.resize(1280,1280,{fit:'inside',withoutEnlargement:!region})
  if (enhanced) picture.normalise({lower:1,upper:99}).sharpen({sigma:1.1})
  return encode(picture)
}
async function montage(buffers) {
  const tiles=[]
  for (const [i,buffer] of buffers.entries()) {
    const {data,info}=await raster(source(buffer).resize(700,590,{fit:'contain',background:'#f5f7f4'}))
    tiles.push({input:data,raw:info,left:(i%2)*706,top:Math.floor(i/2)*596})
  }
  return encode(sharp({create:{width:1406,height:tiles.length>2?1186:590,channels:3,background:'#e2e8e4'}}).composite(tiles))
}

// A local focus suggestion favours fine detail, without assigning an anatomical meaning to it.
async function focus(buffer) {
  const grid=64
  const pixels=await source(buffer).resize(grid,grid,{fit:'fill'}).greyscale().raw().toBuffer()
  let best=0
  let region={x:250,y:250,w:500,h:500}
  for (let y=0;y<=32;y+=4) {
    for (let x=0;x<=32;x+=4) {
      let score=0
      for (let j=y+1;j<y+32;j++) for (let i=x+1;i<x+32;i++) {
        const p=j*grid+i
        score+=Math.min(48,Math.abs(pixels[p]-pixels[p-1])+Math.abs(pixels[p]-pixels[p-grid]))
      }
      if (score>best) {
        best=score
        region={x:x*1000/grid,y:y*1000/grid,w:500,h:500}
      }
    }
  }
  return region
}

export function imageWorkshop(images,signal,onFigure) {
  if (!Array.isArray(images) || images.length>index.maximum) throw new RangeError('同一标本每轮最多可选 4 张照片。')
  const buffers=Array.from(images,(data,i)=>{
    try { return validatePhoto(data).buffer }
    catch (error) { throw new RangeError('图 '+(i+1)+' · '+error.message) }
  })
  const figures=[]
  let pending=0
  const full=()=>figures.length+pending>=10
  function original(number) {
    if (!Number.isInteger(number) || number<1 || number>buffers.length) throw new RangeError('图片序号超出本轮照片范围。')
    return buffers[number-1]
  }
  async function render(name,args,automatic) {
    const {image,guide}=args
    const label=shortLabel(args.label) || '观察细节'
    let figure,output
    if (name==='retrieve_reference_image') {
      if (!guideFiles.has(guide)) throw new RangeError('请选用已有的汇报参考图。')
      const {title,caption}=guides[guide]
      figure={kind:'reference',guide,label:title,caption}
      if (!automatic) output=await detail(await readFile(guideFiles.get(guide)),null,false)
    } else if (name==='compare_images') {
      const order=args.images
      if (!Array.isArray(order) || order.length<2 || order.length>index.maximum || new Set(order).size!==order.length) {
        throw new RangeError('请选择 2 至 4 张不同视角。')
      }
      figure={kind:'comparison',images:[...order],label}
      output=await montage(figure.images.map(original))
    } else {
      const buffer=original(image)
      const region=args.region==null?undefined:checkedRegion(args.region)
      if (name==='annotate_image') {
        const marks=checkedMarks(args.marks)
        if (!region && !marks.length) throw new RangeError('请提供方框或标记点。')
        const jaw=['upper','lower'].includes(args.jaw)?args.jaw:undefined
        figure={kind:'annotation',image,label,region,marks,jaw}
        const {data,info}=await raster(source(buffer).resize(1280,1280,{fit:'inside'}))
        const drawing=overlay(figure,info.width,info.height)
        output=await encode(sharp(data,{raw:info}).composite([{input:Buffer.from(drawing)}]))
      } else if (name==='crop_image' || name==='enhance_image') {
        if (name==='crop_image' && !region) throw new RangeError('请提供裁剪区域。')
        const enhanced=name==='enhance_image' || args.enhance===true
        figure={kind:region?'crop':'enhanced',image,label,region,enhanced}
        output=await detail(buffer,region,enhanced)
      } else throw new RangeError('请选择当前可用的图片工具。')
    }
    return {figure,output}
  }
  async function run(name,args,automatic=false) {
    signal?.throwIfAborted()
    if (full()) throw new RangeError('每轮最多生成 10 张分析图，请综合现有结果。')
    let result
    pending++
    try {
      result=await render(name,args,automatic)
    } finally {
      pending--
    }
    signal?.throwIfAborted()
    const {figure,output}=result
    const id=figures.length+1
    const info={id,...figure,automatic}
    const data=output?asURL(output):undefined
    const saved=['annotation','reference'].includes(figure.kind)?info:{...info,data}
    figures.push(saved)
    onFigure(saved)
    return {info,data}
  }
  async function autoDetail(image,photo) {
    let region,label
    if (photo?.reference) {
      const upper=photo.suggestions.visibleUpper
      region=upper?{x:650,y:425,w:250,h:137}:{x:742,y:277,w:250,h:148}
      label=upper?'汇报图 4 · 前臼齿区':'汇报图 5 · 下颌前端'
    } else {
      region=await focus(original(image))
      label='纹理密集区 · 请核对位置'
    }
    await run('crop_image',{image,region,label,enhance:!photo?.reference},true)
  }
  async function complete(facts,photos=[]) {
    const views=[]
    let failure
    for (let image=1;image<=buffers.length && !full();image++) {
      signal?.throwIfAborted()
      try {
        if (!figures.some(f=>f.image===image)) await autoDetail(image,photos[image-1])
        views.push(image)
      } catch (error) {
        signal?.throwIfAborted()
        // Keep the original numbering and report partial failure after the usable views.
        failure??=error
      }
    }
    if (views.length>1 && !full() && !figures.some(f=>f.kind==='comparison')) {
      await run('compare_images',{images:views,label:'多视角对照'},true)
    }
    const guide=facts.genus==='Uropsilus'?'teeth':facts.genus==='Euroscaptor'?'cusp':null
    if (guideFiles.has(guide) && !full() && !figures.some(f=>f.guide===guide)) await run('retrieve_reference_image',{guide},true)
    if (failure) throw failure
  }
  return {run,complete,figures}
}
