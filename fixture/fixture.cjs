const { app, protocol, BrowserWindow, session } = require('electron')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { name } = require('../runtime/product.json')
const preview = readFileSync(join(__dirname, 'composer.html'), 'utf8')
  .replaceAll('{{appName}}', name.replaceAll('&', '&amp;').replaceAll('<', '&lt;'))
app.setPath('userData', process.env.FIXTURE_HOME)
app.setPath('logs', process.env.FIXTURE_HOME)
app.setAppLogsPath(process.env.FIXTURE_HOME)
app.commandLine.appendSwitch('disable-background-networking')
app.dock?.hide()
protocol.registerSchemesAsPrivileged([{scheme:'app', privileges:{standard:true, secure:true}}])
let host
app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !d.url.startsWith('app://-/') }))
  protocol.handle('app', () => new Response(preview, {
    headers:{'Content-Type':'text/html; charset=utf-8', 'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'"}
  }))
  host = new BrowserWindow({show:false,width:960,height:615,webPreferences:{
    sandbox:true,contextIsolation:true, nodeIntegration:false,backgroundThrottling:false,
  }})
  await host.loadURL('app://-/index.html')
})
app.on('window-all-closed', () => app.quit())
if (process.env.FIXTURE_AUTOCLOSE === '1') {
  app.whenReady().then(()=>{
    const check=setInterval(async()=>{
      if(!host || host.isDestroyed())return
      const ready=await host.webContents.executeJavaScript('document.getElementById("codex-dashboard-mac")?.shadowRoot?.querySelectorAll(".metric")[3]?.textContent === "1.3K"').catch(()=>false)
      if (ready) {clearInterval(check); app.quit()}
    },250)
  })
}
