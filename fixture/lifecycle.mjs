// Run the complete production controller loop against the offline Electron fixture.
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
const runtime = process.env.INLINE_TEST_RUNTIME || resolve(import.meta.dirname,'../runtime')
const {startClient} = await import(join(runtime,'pipe.mjs'))
const {monitorClient} = await import(join(runtime,'session.mjs'))
const electron = createRequire(import.meta.url)('electron')
const dir = mkdtempSync(join(import.meta.dirname,'temp-lifecycle-'))
const home = join(dir,'CODEX HOME')
const root = join(home,'sessions')
mkdirSync(root,{recursive:true})
const id = '01234567-1111-2222-3333-444455556666'
const row=(type,payload)=>JSON.stringify({timestamp:new Date().toISOString(),type,payload})+'\n'
const child=startClient(electron,[import.meta.dirname],{env:{...process.env,FIXTURE_HOME:dir,HOME:dir,CODEX_HOME:home,FIXTURE_AUTOCLOSE:'1'}})
const timeout=setTimeout(()=>child.kill('SIGTERM'),18000)
const states=[]
try {
  const code=await monitorClient(child,home,status=>{
    if(states.at(-1)!==status)states.push(status)
    if(status===14 && !states.includes(15)){
      writeFileSync(join(root,'rollout-'+id+'.jsonl'),row('session_meta',{id})+
        row('token_usage_record',{usage:{input_tokens:1234,output_tokens:42}}))
    }
  })
  assert.equal(code,0)
  assert(states.includes(10)&&states.includes(14)&&states.includes(15)&&!states.some(s=>s>=20),JSON.stringify(states))
  console.log('PASS automatic discovery, waiting, file appearance, real timers, UI status and clean client exit',states)
} finally {
  clearTimeout(timeout)
  rmSync(dir,{recursive:true,force:true})
}
