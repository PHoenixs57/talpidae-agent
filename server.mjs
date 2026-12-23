import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { extname } from 'node:path'
import { loadKnowledge, updateExpert } from './knowledge/store.mjs'
import { assess, metadata, searchTaxa } from './service.mjs'
import { observe, guideFiles } from './vision.mjs'
import { guides } from './public/guides.js'
import { connectGPT, gptModels, gptReader } from './gpt.mjs'
import { gptStatus, removeKey } from './gpt-credentials.mjs'
import { chatTurn, chatPhotoLimit } from './chat.mjs'
import { chatStatus, configureChat, listChatModels } from './chat-provider.mjs'

const port=Number(process.env.TALPIDAE_PORT||4186)
const address='http://127.0.0.1:'+port+'/'
const cookieName='talpidae_gpt_'+port
const clientPattern = new RegExp('(?:^|; *)'+cookieName+'=([a-f0-9-]{36})(?:;|$)')
const chatCookie='talpidae_chat_'+port
const chatClientPattern = new RegExp('(?:^|; *)'+chatCookie+'=([a-f0-9-]{36})(?:;|$)')
const contentTypes={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8',
  '.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf'}
const browserAssets=new Map([
  ...Array.from(guideFiles,([id,path])=>[guides[id].file,path]),
  ['markdown-it.js','./node_modules/markdown-it/dist/browser/markdown-it.esm.min.mjs'],
  ['purify.js','./node_modules/dompurify/dist/purify.es.mjs'],
  ['katex.js','./node_modules/katex/dist/katex.mjs'],
  ['katex.css','./node_modules/katex/dist/katex.min.css'],
])

function staticAsset(name) {
  if (browserAssets.has(name)) return browserAssets.get(name)
  if (/^fonts\/KaTeX_[\w-]+\.(woff2?|ttf)$/.test(name)) return './node_modules/katex/dist/'+name
  if (/^species\/[a-z0-9-]+\.(jpg|png|webp)$/.test(name)) return './public/'+name
  if (/^[\w-]+\.[a-z]+$/.test(name)) return './public/'+name
}

async function libraryData(data) {
  // Attach the local gallery only to browser records, outside the identification evidence.
  try {
    const images=JSON.parse(await readFile(new URL('./knowledge/images.json',import.meta.url),'utf8'))
    for (const taxon of data.taxa || data.records) taxon.images=images[taxon.name] || []
  } catch (error) {
    console.warn('物种图片目录读取失败',error.name)
  }
  return data
}

async function streamChat(res,client,input,signal) {
  res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store, no-transform'})
  const emit=event=>{
    if (!res.destroyed) res.write(JSON.stringify(event)+'\n')
  }
  try {
    const {figures,...turn}=await chatTurn(client,input,signal,emit)
    // Each image has already been sent in its own event.
    emit({type:'done',turn})
  } catch (error) {
    const message=signal.aborted?'本轮已停止或超时。':error instanceof RangeError?error.message:'本机分析失败，请重试。'
    emit({type:'error',message})
  } finally { res.end() }
}
function respond(res,status,data) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
  res.end(JSON.stringify(data))
}
async function parse(req,limit) {
  if (req.headers['content-type']?.split(';')[0]!=='application/json') throw new RangeError('请求需要 JSON。')
  const chunks=[]
  let size=0
  for await (const chunk of req) {
    size+=chunk.length
    if (size>limit) throw new RangeError('图片过大，请缩小后重试。')
    chunks.push(chunk)
  }
  const value=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (!value||typeof value!=='object'||Array.isArray(value)) throw new RangeError('请检查输入。')
  return value
}
const server=createServer(async (req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'")
  try {
    const host=req.headers.host
    if (!['localhost:'+port,'127.0.0.1:'+port].includes(host)) return respond(res,403,{error:'只接受本机请求。'})
    if (req.headers.origin && req.headers.origin!=='http://'+host) return respond(res,403,{error:'请从本机工作台访问。'})
    const {pathname:path,searchParams}=new URL(req.url,address)
    if (path.startsWith('/api/')) {
      if (req.method==='GET') {
        if (path==='/api/status') return respond(res,200,{app:'talpidae',...metadata,guides:[...guideFiles.keys()],gpt:{models:gptModels},chat:true,chatPhotoLimit})
        if (path==='/api/knowledge') return respond(res,200,await libraryData(loadKnowledge()))
        if (path==='/api/species') {
          const results=searchTaxa(searchParams.get('q')||'',Number(searchParams.get('limit')||80))
          return respond(res,200,await libraryData(results))
        }
      }
      if (req.method==='POST') {
        if (path.startsWith('/api/chat/')) {
          const id=req.headers.cookie?.match(chatClientPattern)?.[1] || randomUUID()
          const client='chat:'+id
          // Allow a full batch of base64 images and the six-turn text context.
          const input=await parse(req,path==='/api/chat/turn'?chatPhotoLimit*11200000+400000:4096)
          if (path==='/api/chat/status') return respond(res,200,chatStatus(client))
          if (path==='/api/chat/models') return respond(res,200,await listChatModels(client,input))
          if (path==='/api/chat/settings') {
            const saved=await configureChat(client,input)
            const lifetime=saved.session?'31536000':'0'
            res.setHeader('Set-Cookie',chatCookie+'='+id+'; HttpOnly; SameSite=Strict; Path=/api/chat/; Max-Age='+lifetime)
            return respond(res,200,saved)
          }
          if (path==='/api/chat/turn') {
            const controller=new AbortController()
            res.once('close',()=>controller.abort())
            const localImages=input.mode!=='api' && Array.isArray(input.images) ? input.images.length : 0
            const timeout=input.mode==='api'?300000:150000*Math.min(chatPhotoLimit,Math.max(1,localImages))
            const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(timeout)])
            if (req.headers.accept==='application/x-ndjson') return await streamChat(res,client,input,signal)
            return respond(res,200,await chatTurn(client,input,signal))
          }
        }
        if (path.startsWith('/api/gpt/')) {
          const client = req.headers.cookie?.match(clientPattern)?.[1] || randomUUID()
          const input = await parse(req,path==='/api/gpt/observe'?11300000:4096)
          const cookie = cookieName+'='+client+'; HttpOnly; SameSite=Strict; Path=/api/gpt/; Max-Age='
          if (path==='/api/gpt/status') return respond(res,200,gptStatus(client))
          if (path==='/api/gpt/connect') {
            const saved = await connectGPT(client,input)
            res.setHeader('Set-Cookie',cookie+'31536000')
            return respond(res,200,saved)
          }
          if (path==='/api/gpt/disconnect') {
            const status = removeKey(client,input.session)
            res.setHeader('Set-Cookie',cookie+'0')
            return respond(res,200,status)
          }
          if (path==='/api/gpt/observe') {
            return respond(res,200,await observe(input.data,input,gptReader(client,input.session)))
          }
        }
        if (path==='/api/identify') return respond(res,200,await assess(await parse(req,45000000)))
        if (path==='/api/observe') {
          const input=await parse(req,11300000)
          return respond(res,200,await observe(input.data,input))
        }
        if (path==='/api/expert') return respond(res,200,await libraryData(updateExpert(await parse(req,8000))))
      }
      return respond(res,404,{error:'没有对应的接口。'})
    }
    const name=path==='/'?'index.html':path.slice(1)
    const type=contentTypes[extname(name)]
    const asset=staticAsset(name)
    if (!['GET','HEAD'].includes(req.method)||!type||!asset) return respond(res,404,{})
    const data=await readFile(new URL(asset,import.meta.url))
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache'})
    res.end(data)
  } catch (e) {
    if (e.code==='ENOENT') return respond(res,404,{error:'文件未找到。'})
    if (e instanceof RangeError || e instanceof SyntaxError) return respond(res,400,{error:e instanceof RangeError?e.message:'数据格式有误。'})
    console.error('请求失败',e.name,e.code)
    respond(res,500,{error:'本地服务出错，请检查知识库文件。'})
  }
})
function ready(){
  console.log('鼹鉴 · '+address)
  if (process.platform==='win32'&&process.argv.includes('--open')) {
    execFile('rundll32.exe',['url.dll,FileProtocolHandler',address+'#chat'],{windowsHide:true})
  }
}
server.on('error',async error=>{
  if (error.code==='EADDRINUSE') {
    const info=await fetch(address+'api/status',{signal:AbortSignal.timeout(2000),redirect:'error'}).then(r=>r.json()).catch(()=>null)
    if (info?.app==='talpidae') return ready()
  }
  console.error('服务启动失败，请检查 TALPIDAE_PORT。',error.code)
  process.exitCode=1
})
server.listen(port,'127.0.0.1',ready)
