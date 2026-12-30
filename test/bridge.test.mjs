import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { DebugPipe } from '../runtime/pipe.mjs'
import { appPage, InlineBridge } from '../runtime/bridge.mjs'

test('only local composer pages qualify, not external, auxiliary or unrelated windows',()=>{
  for (const page of ['app://-/index.html','app://-/index.html?initialRoute=%2Flocal%2Fthread','app://-/'])
    assert.equal(appPage(page),true)
  for (const page of ['http://localhost/','https://chatgpt.com/','app://-/index.html?initialRoute=%2Favatar-overlay',
    'app://-/index.html?initialRoute=%2Fsettings%2Ftheme','app://-/detached-window.html','app://-/index.html?initialRoute=%2Fbrowser',
    'app://other/index.html','app://user@-/index.html','app://-:8080/index.html','about:blank','bad'])
    assert.equal(appPage(page),false,page)
})
function channel(){
  const child = new EventEmitter()
  const out = new PassThrough(), input = new PassThrough()
  child.stdio=[null,null,null,out,input]
  const pipe=new DebugPipe(child)
  const read=()=>JSON.parse(out.read().toString().slice(0,-1))
  return {pipe,input,child,read}
}
test('private pipe matches sessions and handles split UTF-8, invalid events and out-of-order replies', async()=>{
  const {pipe,input,read}=channel()
  const first=pipe.call('Page.getFrameTree',{},'alpha')
  const request=read()
  const second=pipe.call('Target.getTargets')
  const other=read()
  const frame=Buffer.from(JSON.stringify({id:request.id,sessionId:'alpha',result:{ok:'本地'}})+'\0')
  input.write('bad\0{"method":"other"}\0' + JSON.stringify({id:request.id,sessionId:'beta',result:{ok:'other'}})+'\0')
  input.write(JSON.stringify({id:other.id,result:{targets:[]}})+'\0')
  input.write(frame.subarray(0,frame.length-6))
  input.write(frame.subarray(frame.length-6))
  assert.deepEqual(await second,{targets:[]})
  assert.deepEqual(await first,{ok:'本地'})
})
test('pipe closes pending calls, redacts protocol errors and handles timeouts',async()=>{
  const {pipe,input,read,child}=channel()
  const failure=pipe.call('Page.getFrameTree')
  input.write(JSON.stringify({id:read().id,error:{message:'hidden'}})+'\0')
  await assert.rejects(failure,{message:'Protocol command failed'})
  await assert.rejects(pipe.call('Target.getTargets',{},undefined,20),{message:'Client timeout'})
  const pending=pipe.call('Target.getTargets')
  child.emit('exit',0)
  await assert.rejects(pending,{message:'Client closed'})
  await assert.rejects(pipe.call('Target.getTargets'),{message:'Client closed'})
  assert(pipe.closed)
})
const uuid='0c732411-4acd-4ba1-a334-16a974872a19'
function mock(available=[uuid]){
  const methods=[]
  const sessions=[]
  const pipe={call:async(method,params,session)=>{
    methods.push(method)
    if(method==='Target.getTargets')return {targetInfos:[
      {type:'page',targetId:'outside',url:'https://example.com/'},
      {type:'worker',targetId:'worker',url:'app://-/index.html'},
      {type:'page',targetId:'preview',url:'app://-/index.html?initialRoute=/avatar-overlay'},
      {type:'page',targetId:'inner',url:'app://-/index.html'},
    ]}
    if(method==='Target.attachToTarget'){
      assert.equal(params.targetId,'inner')
      assert.equal(params.flatten,true)
      sessions.push(params.targetId)
      return {sessionId:'safe'}
    }
    if(method==='Target.detachFromTarget')return {}
    assert.equal(session,'safe')
    if(method==='Page.getFrameTree')return {frameTree:{frame:{id:'frame-1',url:'app://-/index.html'}}}
    if(method==='Page.createIsolatedWorld'){
      assert.deepEqual(Object.keys(params).sort(),['frameId','worldName'])
      return {executionContextId:123}
    }
    if(method==='Runtime.evaluate'){
      assert.equal(params.contextId,123)
      assert.equal(params.userGesture,false)
      assert.match(params.expression,/location\.href/)
      const probe={composerFound:true,candidates:available,placement:'native'}
      return {result:{value:params.expression.includes('?.update(...[')?true:probe}}
    }
    throw new Error('Unexpected request')
  }}
  return {pipe,methods,sessions}
}
test('no reads for ambiguous, missing, malformed markers, no attachment to browser pages', async()=>{
  for(const candidates of [[],[uuid,uuid],['bogus']]){
    const {pipe,sessions,methods}=mock(candidates)
    let reads=0
    const adapter=new InlineBridge(pipe,{read(){reads++}})
    const stats=await adapter.tick()
    assert.equal(stats[0].identified,false)
    assert.equal(reads,0)
    assert.deepEqual(sessions,['inner'])
    assert.equal(methods.filter(v=>v==='Runtime.evaluate').length,1)
    await adapter.close()
    assert.equal(methods.at(-1),'Target.detachFromTarget')
  }
})
test('wrong session result is never forwarded, errors produce a local status without sensitive text',async()=>{
  for(const failure of [true,false]){
    const {pipe}=mock()
    const notices=[], expressions=[]
    const orig=pipe.call
    pipe.call=async(method,params,sid)=>{
      if(method==='Runtime.evaluate')expressions.push(params.expression)
      return orig(method,params,sid)
    }
    const adapter=new InlineBridge(pipe,{read:async()=>{
      if(failure)throw Error('sensitive text')
      return {selected:'different',model:'sensitive text'}
    }},c=>notices.push(c))
    const [s]=await adapter.tick()
    assert.equal(s.hasData,false)
    assert.equal(s.identified,true)
    assert.deepEqual(notices,failure?[24]:[])
    assert.equal(expressions.length,2)
    assert(!expressions.join('').includes('sensitive text'))
    await adapter.close()
  }
})
