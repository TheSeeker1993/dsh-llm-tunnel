// Compare the actual npm tarballs with the exact source and transport build.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {globSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'

const sha = data=>createHash('sha256').update(data).digest('hex')
const tar = (...args)=>execFileSync('tar.exe',args,{maxBuffer:128*1024*1024})
let version
for (const role of ['gateway','remote']) {
  const manifest=JSON.parse(readFileSync(`${role}/package.json`,'utf8'))
  version??=manifest.version
  assert.match(version,/^\d+\.\d+\.\d+$/)
  assert.equal(manifest.version,version)
  assert.equal(manifest.name,`dsh-llm-${role}`)
  const name=`${manifest.name}-${version}.tgz`
  const file=resolve(process.argv[2]??'dist',name)
  const expected=['package.json',...manifest.files.flatMap(pattern=>globSync(pattern,{cwd:role}))].map(p=>'package/'+p.replaceAll('\\','/'))
  const members=tar('-tf',file).toString().trim().split(/\r?\n/)
  assert.deepEqual(members.sort(),expected.sort(),name)
  for (const member of members) {
    assert.match(member,/^package\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.patch)?\.(?:m?js|json|txt|svg|md|exe|yml)$/)
    const path=member.slice(8)
    const source=['dsh-llm-tunnel.exe','THIRD_PARTY_NOTICES.txt'].includes(path)?'transport':role
    assert.equal(sha(tar('-xOf',file,member)),sha(readFileSync(`${source}/${path}`)),member)
  }
  console.log(`${sha(readFileSync(file))}  ${name}`)
}
