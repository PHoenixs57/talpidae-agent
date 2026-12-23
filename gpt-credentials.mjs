import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = process.env.TALPIDAE_DATA_DIR || fileURLToPath(new URL('./local/',import.meta.url))
const windows = process.platform==='win32'
const temporary = new Map()
const environmentKey = process.env.TALPIDAE_OPENAI_API_KEY?.trim()

// Each browser holds an opaque HttpOnly cookie. Only its digest is used on disk.
function fileFor(client) {
  const digest = createHash('sha256').update(client).digest('hex')
  return join(directory,'openai-'+digest+'.json')
}

function dpapi(operation,data) {
  const script = `$ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Security
    $bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())
    $entropy = [Text.Encoding]::UTF8.GetBytes('talpidae-openai-v1')
    $result = [Security.Cryptography.ProtectedData]::${operation}($bytes, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
    [Console]::Write([Convert]::ToBase64String($result))`
  return new Promise((resolve,reject)=>{
    const child = execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
      {windowsHide:true,timeout:10000},(err,stdout)=>{
        if (err || !stdout) reject(new RangeError('Windows 密钥保护失败，请使用保存密钥时的 Windows 账户，或重新填写密钥。'))
        else resolve(stdout)
      })
    // Keep the key out of command lines, environment variables and console logs.
    child.stdin.on('error',()=>reject(new RangeError('无法访问 Windows 密钥保护服务。')))
    child.stdin.end(data)
  })
}

function read(client) {
  if (!client) return null
  if (temporary.has(client)) return temporary.get(client)
  if (!windows) return null
  try {
    return JSON.parse(readFileSync(fileFor(client),'utf8'))
  } catch (error) {
    if (error.code==='ENOENT') return null
    throw new RangeError('无法读取 GPT 设置，请检查本机数据目录。')
  }
}

export function gptStatus(client) {
  const record = read(client)
  return {
    model:record?.model || '',session:record?.session || '',reasoningEffort:record?.reasoningEffort || '',
    canSave:windows,persisted:Boolean(record?.encrypted),hasEnvironmentKey:Boolean(environmentKey),
    ...(record?.baseURL ? {baseURL:record.baseURL,protocol:record.protocol} : {}),
  }
}

function current(client,session) {
  const record = read(client)
  if ((record?.session || '')!==session) throw new RangeError('GPT 设置已更新，请刷新页面后重试。')
  return record
}

export async function loadKey(client,session) {
  const record = current(client,session)
  if (!record) return environmentKey
  if (record.encrypted) return Buffer.from(await dpapi('Unprotect',record.encrypted),'base64').toString('utf8')
  return record.key
}

export async function saveKey(client,session,model,key,persist,settings={}) {
  const record = {model,session:randomUUID(),reasoningEffort:settings.reasoningEffort || ''}
  if (settings.baseURL) {
    record.baseURL = settings.baseURL
    record.protocol = settings.protocol
  }
  if (windows && persist) {
    record.encrypted = await dpapi('Protect',Buffer.from(key,'utf8').toString('base64'))
  }
  // Check again after any async I/O so an older request cannot undo a deletion.
  current(client,session)
  if (record.encrypted) {
    mkdirSync(directory,{recursive:true})
    const temp = join(directory,randomUUID()+'.tmp')
    try {
      writeFileSync(temp,JSON.stringify(record),{flag:'wx'})
      renameSync(temp,fileFor(client))
    } finally {
      rmSync(temp,{force:true})
    }
    temporary.delete(client)
  } else {
    if (windows) rmSync(fileFor(client),{force:true})
    temporary.set(client,{...record,key})
  }
  return gptStatus(client)
}

export function removeKey(client,session) {
  current(client,session)
  if (windows && client) rmSync(fileFor(client),{force:true})
  temporary.delete(client)
  return gptStatus(client)
}
