// Entry point used by the signed local Mac launcher. It supplies the path of
// the verified official app, which must be closed before the user starts it.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { startClient } from './pipe.mjs'
import { monitorClient } from './session.mjs'

const announced = new Set()
let currentState = 0
process.stdout.on('error',()=>{})
function notify(code) {
  if (code < 20) {
    if (currentState === code) return
  } else {
    if (announced.has(code)) return
    announced.add(code)
  }
  currentState = code
  process.stdout.write('CODEX_STATUS ' + code + '\n')
}

async function run() {
  const executable = process.argv[2]
  if (process.platform !== 'darwin' || process.argv.length !== 3 ||
      !/^\/.*\/(ChatGPT|Codex)\.app\/Contents\/MacOS\/(ChatGPT|Codex)$/.test(executable) ||
      !existsSync(executable)) return 21
  const env = { ...process.env }
  for (const name of ['NODE_OPTIONS','NODE_PATH','ELECTRON_RUN_AS_NODE','ELECTRON_NO_ASAR','ELECTRON_ENABLE_LOGGING'])
    delete env[name]
  const home = env.CODEX_HOME || join(homedir(),'.codex')
  const child = startClient(executable,[],{env,cwd:homedir()})
  return monitorClient(child,home,notify)
}
try { process.exitCode = await run() }
catch { notify(21); process.exitCode = 21 }
