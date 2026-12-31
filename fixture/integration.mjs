import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { join, resolve } from 'node:path'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
const runtime = process.env.INLINE_TEST_RUNTIME || resolve(import.meta.dirname,'../runtime')
const { startClient, DebugPipe } = await import(join(runtime,'pipe.mjs'))
const { InlineBridge } = await import(join(runtime,'bridge.mjs'))
const { UsageReader } = await import(join(runtime,'usage.mjs'))
const electron = createRequire(import.meta.url)('electron')
const dir = mkdtempSync(join(import.meta.dirname,'temp-profile-'))
const root = join(dir,'codex')
mkdirSync(join(root,'sessions'),{recursive:true})
const ids = ['01234567-1111-2222-3333-444455556666','01234567-7777-8888-9999-444455556666','01982345-7777-8888-9999-444455556666']
const now = Date.now()
const row = (t,v,offset=0)=>JSON.stringify({timestamp:new Date(now-18000+offset).toISOString(),type:t,payload:v})+'\n'
const logfile = i=>join(root,'sessions','rollout-'+ids[i]+'.jsonl')
for(const i of [0,1]){
  const stats={input_tokens: i ? 24000 : 140000, cached_input_tokens:i ? 12000 : 126000, output_tokens:i ? 619 : 470}
  writeFileSync(logfile(i),row('session_meta',{id:ids[i],creator_account_id:'local-sample'})+
    row('turn_context',{model:'GPT-5.5'})+row('event_msg',{type:'task_started'})+
    row('token_usage_record',{response_id:'example-'+i,usage:stats},10000)+
    row('event_msg',{type:'token_count',info:{model_context_window:200000,last_token_usage:{input_tokens:60000,output_tokens:800},total_token_usage:stats},rate_limits:{
      limit_id:'codex',primary:{window_minutes:300,used_percent:17,resets_at:Math.floor(now/1000)+7660},
      secondary:{window_minutes:10080,used_percent:26,resets_at:Math.floor(now/1000)+543200},
    }},10100)+row('event_msg',{type:'task_complete',time_to_first_token_ms:220,duration_ms:10100},10200))
}
const child = startClient(electron,[import.meta.dirname],{env:{...process.env,FIXTURE_HOME:dir,HOME:dir,CODEX_HOME:root}})
const pipe = new DebugPipe(child)
const exited = once(child,'exit')
const reader = new UsageReader(root)
const bridge = new InlineBridge(pipe,reader)
let session, n=0
const check = (condition, label) => { assert.ok(condition,label); console.log('PASS', ++n, label) }
const evalPage = async expr => {
  const {result,exceptionDetails}=await pipe.call('Runtime.evaluate',{
    expression:expr,returnByValue:true,awaitPromise:true,
  },session)
  if(exceptionDetails) throw new Error(exceptionDetails.exception?.description || 'Fixture evaluation failed')
  return result.value
}
const control = code=>evalPage('(()=>{const host=document.querySelector("#codex-dashboard-mac"); const root=host?.shadowRoot; const panel=root?.querySelector(".panel"); const buttons=root?[...root.querySelectorAll(".metric")]:[]; const editor=document.querySelector("#editor");const port=document.querySelector("[data-above-composer-conversation-id]");'+code+'})()')
const snapshot = ()=>control('return {count:document.querySelectorAll("#codex-dashboard-mac").length,place:host?.dataset.placement,bar:buttons.map(b=>b.textContent),open:panel&&!panel.hidden,active:root?.querySelector("[aria-selected=true]")?.textContent,text:root?.querySelector(".content").innerText,focused:document.activeElement===editor,main:typeof globalThis.__codexLocalMetrics}')
const point = expr=>control('const r=('+expr+').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}')
const mouse = (type,p)=>pipe.call('Input.dispatchMouseEvent',{type,...p,...(type==='mouseMoved'?{}:{button:'left',clickCount:1})},session)
const click = async expr=>{const p=await point(expr);await mouse('mouseMoved',p);await mouse('mousePressed',p);await mouse('mouseReleased',p);await delay(60)}
const screenshot = async(name,clip)=>{
  const {data}=await pipe.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{...clip,scale:2}},session)
  writeFileSync(join(import.meta.dirname,name+'.png'),Buffer.from(data,'base64'))
}
async function sync() { const r=await bridge.tick();await delay(120);return r }
try {
  const v = await pipe.call('Browser.getVersion',{},undefined,16000)
  console.log('Fixture',v.product,process.version)
  let target
  for(let i=0;i<60&&!target;i++){
    const {targetInfos}=await pipe.call('Target.getTargets')
    target=targetInfos.find(t=>t.type==='page'&&t.url==='app://-/index.html')
    if(!target)await delay(100)
  }
  if(!target)throw Error('Test page unavailable')
  session=(await pipe.call('Target.attachToTarget',{targetId:target.targetId,flatten:true})).sessionId
  for (let i=0;i<50&&!await evalPage('!!document.querySelector("#editor")').catch(()=>false);i++) await delay(70)
  await evalPage('document.querySelector("form").addEventListener("submit",event=>{event.preventDefault();window.sent=(window.sent??0)+1});document.querySelector("#editor").focus()')
  await evalPage('document.querySelector("form").inert=true')
  const noEditor=await sync()
  check(noEditor.length===1&&!noEditor[0].pending&&!noEditor[0].composerFound&&!(await snapshot()).count,'a hidden input is idle, not a failed connection')
  await evalPage('document.querySelector("form").inert=false;document.querySelector("#editor").focus()')
  const status=await sync()
  console.log(status)
  let s=await snapshot()
  console.log(s)
  check(s.count===1&&s.place==='native','one strip on native trailing toolbar')
  check(s.main==='undefined','isolated world does not expose controller to main page')
  assert.deepEqual(s.bar,['47 t/s','90%','30.4%','140.5K'])
  check(s.focused, 'editor keeps focus on insert')
  await screenshot('inline',{x:0,y:396,width:960,height:219})
  await mouse('mouseMoved',await point('buttons[0]'))
  await delay(100)
  s=await snapshot()
  check(s.open&&s.active==='速度'&&s.text.includes('47 tok/s'),'hover reveals throughput details')
  check(await control(`
    const expected = document.querySelector(".tag strong").textContent
    return expected && panel.querySelector("h2").textContent === expected &&
      panel.getAttribute("aria-label") === expected && root.querySelector(".bar").getAttribute("aria-label") === expected
  `), 'heading and accessible labels match the product name')
  await mouse('mouseMoved',{x:3,y:2})
  await delay(310)
  check(!(await snapshot()).open,'hover popover dismisses')
  await evalPage('document.addEventListener("keydown",e=>{ if(e.key==="Escape")window.escaped=(window.escaped??0)+1 })')
  await mouse('mouseMoved',await point('buttons[1]'))
  await delay(80)
  const escape=async()=>{for(const type of ['keyDown','keyUp'])await pipe.call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27},session)}
  await escape()
  check(!(await snapshot()).open && !(await evalPage('window.escaped')),'hover Escape closes only the popover')
  await escape()
  check(await evalPage('window.escaped===1'),'Escape outside the popover reaches the host')
  await click('buttons[2]')
  await mouse('mouseMoved',{x:3,y:2})
  await delay(310)
  s=await snapshot()
  check(s.open&&s.active==='上下文'&&s.text.includes('60,800 / 200,000')&&s.text.includes('83%'),'click pins context and quota')
  check(s.focused && !(await evalPage('window.sent')),'no submit, no stolen edit focus')
  await screenshot('expanded',{x:0,y:0,width:960,height:615})
  for(const [i,expected] of [[1,'缓存输入'],[3,'140,470'],[4,'7 天']]){
    await click('root.querySelectorAll(".tab")['+i+']')
    check((await snapshot()).text.includes(expected),'details '+i)
  }
  await pipe.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27},session)
  await pipe.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27},session)
  check(!(await snapshot()).open,'Escape closes the popover')
  await control('port.dataset.aboveComposerConversationId="'+ids[1]+'"')
  await delay(50)
  check((await snapshot()).bar.every(v=>v==='—'),'previous data cleared on thread change')
  await sync()
  s=await snapshot()
  check(s.bar[0]==='61.9 t/s' && s.bar[3]==='24.6K','the other thread shows only its own speed and usage')
  await click('buttons[0]')
  await mouse('mouseMoved',{x:3,y:2})
  appendFileSync(logfile(1),row('event_msg',{type:'task_started'},11000))
  await sync()
  check((await snapshot()).bar[0]==='61.9 t/s','pending response keeps the last measured speed')
  // The newest response is 161 / 5 = 32.2 tok/s. The session is (619 + 161) / (10 + 5) = 52 tok/s.
  appendFileSync(logfile(1),row('token_usage_record',{response_id:'second',usage:{input_tokens:220,output_tokens:161}},16000)+
    row('event_msg',{type:'task_complete',duration_ms:5000},16100))
  await sync()
  s=await snapshot()
  check(s.bar[3]==='25K','automatic refresh picks up appended data')
  check(s.bar[0]==='32.2 t/s','toolbar uses the latest response instead of the weighted session average')
  check(await control('return buttons[0].getAttribute("aria-label")')==='最近一次响应 32.2 tok/s','accessible speed label matches the toolbar')
  const speeds=await control('return [...panel.querySelectorAll(".line")].slice(0,2).map(row=>[...row.children].map(el=>el.textContent))')
  assert.deepEqual(speeds,[['最近一次响应','32.2 tok/s'],['会话加权速度','52 tok/s']])
  check(s.open && s.active==='速度','pinned speed details update with both rates')
  await screenshot('speed',{x:0,y:0,width:960,height:615})
  await escape()
  await control('port.dataset.aboveComposerConversationId="'+ids[2]+'"')
  await sync()
  check((await snapshot()).bar.every(v=>v==='—'),'unknown thread never uses another thread')
  await control('port.dataset.aboveComposerConversationId="'+ids[0]+'";document.documentElement.dataset.theme="dark"')
  await sync()
  await control('port.dataset.aboveComposerConversationId="'+ids[1]+'"')
  await delay(10)
  await control('port.dataset.aboveComposerConversationId="'+ids[0]+'"')
  await delay(10)
  await sync()
  check((await snapshot()).bar[3]==='140.5K','A-B-A switch within one poll restores the original data')
  await control('const second=port.cloneNode();second.dataset.aboveComposerConversationId="'+ids[1]+'";second.id="extra";port.after(second)')
  await sync()
  check((await snapshot()).bar.every(v=>v==='—'),'ambiguous markers do not select an arbitrary thread')
  await control('document.getElementById("extra").remove()')
  await sync()
  check((await snapshot()).bar[3]==='140.5K','data restored when the ambiguous marker disappears')
  await control('const other=port.cloneNode();other.dataset.aboveComposerConversationId="'+ids[1]+'";other.id="nested";document.querySelector(".frame").prepend(other)')
  await sync()
  check((await snapshot()).bar.every(v=>v==='—'),'inner and outer IDs must agree')
  await control('document.getElementById("nested").remove()')
  const back = await sync()
  console.log('resolved marker',back, await snapshot(), await evalPage('document.querySelectorAll("[data-above-composer-conversation-id]").length'))
  check((await snapshot()).bar[3]==='140.5K','data restored after nested marker disappears')
  await screenshot('dark',{x:0,y:396,width:960,height:219})
  await control('const extra=document.createElement("button"); extra.id="file";extra.type="button";extra.textContent="附件";extra.style.cssText="position:absolute;left:2500px;top:10px";document.querySelector(".frame").prepend(extra);host.remove()')
  await sync()
  check((await snapshot()).place==='native','offscreen attachment does not block mounting')
  await control('document.getElementById("file").remove()')
  for(const width of [635,505,412,334,260,960]){
    await pipe.call('Emulation.setDeviceMetricsOverride',{width,height:615,deviceScaleFactor:1,mobile:false},session)
    await delay(100)
    await sync()
    const layout=await control('const hit=n=>{const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};return {mode:host?.dataset.placement,visible:buttons.length===4&&buttons.every(b=>{const r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===host}),controls:["model","mic","send"].every(id=>hit(document.getElementById(id)))}')
    console.log(width,layout)
    if(width===960)check(layout.mode==='native','expanding the window restores the native toolbar')
    if(width===334)check(layout.mode==='row','narrow window puts the bar on its own row')
    if(width===334)await screenshot('narrow',{x:0,y:376,width,height:239})
    check((await snapshot()).bar[3]==='140.5K' && layout.visible&&layout.controls,'metrics and existing controls usable at '+width+'px')
  }
  await click('document.getElementById("send")')
  check(await evalPage('window.sent===1'),'page Submit button still works once')
  await control('document.querySelector(".frame").replaceWith(document.querySelector(".frame").cloneNode(true));document.getElementById("codex-dashboard-mac")?.remove()')
  await sync()
  check((await snapshot()).count===1,'remount after a new composer')
  await control('editor.textContent="第一行\\n第二行"; editor.style.height="134px";editor.focus()')
  await sync()
  check((await snapshot()).focused && (await snapshot()).place==='native','multiline editing keeps the toolbar and focus')
  await control('const original=document.querySelector("form");const other=original.cloneNode(true);other.id="alt";other.querySelector("#codex-dashboard-mac")?.remove();other.querySelector("button").id="alt-add";other.querySelector("#editor").id="second-editor";other.querySelector("[data-above-composer-conversation-id]").dataset.aboveComposerConversationId="'+ids[1]+'"; original.after(other);editor.blur()')
  await sync()
  check(!(await snapshot()).count,'two composers with no focus do not guess the thread')
  await evalPage('document.querySelector("#second-editor").focus()')
  await sync()
  check((await snapshot()).count===1&&(await snapshot()).bar[3]==='25K','focused composer wins with multiple visible threads')
  await control('document.querySelector("#alt").remove()')
  await sync()
  check((await snapshot()).bar[3]==='140.5K','original composer restored after secondary pane closes')
  await pipe.call('Page.reload',{},session)
  await delay(320)
  for(let i=0;i<4;i++){await sync(); if((await snapshot()).count)break}
  check((await snapshot()).bar[3]==='140.5K','re-attaches after a reload')
  await bridge.close()
  check(!(await snapshot()).count,'clean disconnect removes metrics')
} finally {
  await bridge.close()
  await reader.close()
  await pipe.call('Browser.close').catch(()=>{})
  const fallback=setTimeout(()=>child.kill('SIGTERM'),2400)
  await exited
  clearTimeout(fallback)
  rmSync(dir,{recursive:true,force:true})
}
