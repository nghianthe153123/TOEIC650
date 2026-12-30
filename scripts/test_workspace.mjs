import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

export const ROOT = fileURLToPath(new URL('../',import.meta.url))

/** Chép mã nguồn sang thư mục tạm, để test chạy trên memory/ riêng và không chạm dữ liệu thật. */
export function copyCode(dir){
  const names = (folder,ext) => fs.readdirSync(path.join(ROOT,folder)).filter(f=>f.endsWith(ext)).map(f=>path.join(folder,f))
  for(const file of ['scripts/toeic_memory.mjs','mcp-app/package.json',...names('mcp-app','.mjs'),...names('mcp-app/src','.js')]){
    fs.mkdirSync(path.join(dir,path.dirname(file)),{recursive:true})
    fs.copyFileSync(path.join(ROOT,file),path.join(dir,file))
  }
}
