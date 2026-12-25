import { copyFileSync, mkdirSync, readFileSync, globSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const run=(exe,args,opts={})=>execFileSync(exe,args,{stdio:'inherit',...opts})
const roles=['gateway','remote']
mkdirSync('dist',{recursive:true})
for (const role of roles) {
  copyFileSync('shared/bridge.mjs',`${role}/bridge.js`)
  copyFileSync('shared/attachments.mjs',`${role}/attachments.mjs`)
  for (const file of ['supervisor.mjs','search.mjs']) copyFileSync(`shared/${file}`,`${role}/${file}`)
  for (const file of ['dsh-llm-tunnel.exe','THIRD_PARTY_NOTICES.txt']) copyFileSync(`transport/${file}`,`${role}/${file}`)
}
run(process.execPath,['--test','--test-reporter=spec',...globSync('shared/*.test.mjs'),...globSync('{remote,gateway}/*.test.js')])
for (const role of roles) {
  const name=`dsh-llm-${role}`
  const manifest=JSON.parse(readFileSync(`${role}/package.json`,'utf8'))
  if(manifest.name!==name) throw Error('Wrong package')
  const paths=['package.json',...manifest.files.flatMap(pattern=>{
    const list=globSync(pattern,{cwd:role})
    if(!list.length) throw Error(`Missing ${role}/${pattern}`)
    return list.map(f=>f.replaceAll('\\','/'))
  })]
  const archive=`${name}.zip`
  for(const path of paths){
    if(!/^[a-zA-Z0-9_./-]+$/.test(path)||path.includes('..')||path.startsWith('/')) throw Error('Invalid path')
    const src=`${role}/${path}`,dest=`dist/${name}/${path}`
    if(!statSync(src).size) throw Error(`Empty: ${path}`)
    if(path.endsWith('.js')) run(process.execPath,['--check',src])
    if(path.endsWith('.json')) JSON.parse(readFileSync(src,'utf8'))
    mkdirSync(dest.slice(0,dest.lastIndexOf('/')),{recursive:true})
    copyFileSync(src,dest)
  }
  copyFileSync('README.md','dist/README.md')
  run('tar.exe',['-a','-cf',archive,'README.md',...paths.map(p=>`${name}/${p}`)],{cwd:'dist'})
  const sum=createHash('sha256').update(readFileSync('dist/'+archive)).digest('hex')
  console.log(archive,sum)
}
