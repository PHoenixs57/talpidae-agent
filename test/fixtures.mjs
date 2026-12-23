import { after } from 'node:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { guides } from '../public/guides.js'

// Use four distinct color swatches to exercise exact matches and tool calls without specimen photos.
const dir = mkdtempSync(join(tmpdir(),'talpidae-guides-'))
after(() => rmSync(dir,{recursive:true, force:true}))
process.env.TALPIDAE_GUIDE_DIR = dir
const colors = {upper:'#234567', lower:'#765432', teeth:'#325467', cusp:'#435267'}
const photos = {}
for (const [id,background] of Object.entries(colors)) {
  const png = await sharp({create:{width:160,height:120,channels:3,background}}).png().toBuffer()
  writeFileSync(join(dir,guides[id].file),png)
  photos[id] = 'data:image/png;base64,'+png.toString('base64')
}
export const pictures = [photos.upper,photos.lower]
