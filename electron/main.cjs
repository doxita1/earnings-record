'use strict'

const { app, BrowserWindow, Menu, screen, ipcMain } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

app.commandLine.appendSwitch('lang', 'zh-CN')
const indexPath = path.join(__dirname, '..', 'dist', 'index.html')
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json')
let hub, enabled=true, failure='', operations=Promise.resolve()
const hubConfig=()=>path.join(app.getPath('userData'),'hub-config.json')
const info=()=>({enabled,running:!!hub,port:hub?.port??null,localUrl:hub?.localUrl??'',lanUrls:hub?.lanUrls??[],error:failure})
async function configure(value,persist){
  enabled=value;failure=''
  try {
    if(persist) fs.writeFileSync(hubConfig(),JSON.stringify({enabled}))
    if(!enabled && hub){await hub.close();hub=null}
    if(enabled && !hub){
      const {createSyncServer}=app.isPackaged?await import(pathToFileURL(path.join(process.resourcesPath,'server','syncServer.mjs')).href):await import('../server/syncServer.mjs')
      const options={dbPath:path.join(app.getPath('userData'),'sync-hub.db'),staticDir:path.dirname(indexPath),host:'0.0.0.0'}
      try{hub=await createSyncServer({...options,port:3939})}catch(error){if(error.code!=='EADDRINUSE')throw error;hub=await createSyncServer({...options,port:0})}
    }
  }catch(error){failure=error.message}
  return info()
}

function getInitialState() {
  const defaults = { width: 1280, height: 840, maximized: false }
  try {
    const saved = JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
    const { width, height, x, y } = saved
    if (![width, height, x, y].every(Number.isSafeInteger) || width < 380 || height < 640) return defaults
    const visible = screen.getAllDisplays().some(({ workArea }) =>
      x + width > workArea.x + 80 && x < workArea.x + workArea.width - 80 &&
      y >= workArea.y && y < workArea.y + workArea.height - 64)
    if (!visible) return defaults
    return { width, height, x, y, maximized: saved.maximized === true }
  } catch {
    return defaults
  }
}

function createWindow() {
  const { maximized, ...bounds } = getInitialState()
  const win = new BrowserWindow({
    ...bounds,
    minWidth: 380,
    minHeight: 640,
    show: false,
    title: 'MikuLedger · 接单账本',
    icon: path.join(__dirname, '..', 'dist', 'icon-512.png'),
    backgroundColor: '#F3FBF9',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  let timer
  function persist() {
    clearTimeout(timer)
    const filename = stateFile()
    const state = { ...win.getNormalBounds(), maximized: win.isMaximized() }
    try {
      fs.mkdirSync(path.dirname(filename), { recursive: true })
      fs.writeFileSync(filename + '.tmp', JSON.stringify(state), 'utf8')
      fs.renameSync(filename + '.tmp', filename)
    } catch (error) {
      console.warn('无法保存窗口位置。', error.message)
    }
  }
  for (const name of ['resize', 'move', 'maximize', 'unmaximize']) {
    win.on(name, () => {
      clearTimeout(timer)
      timer = setTimeout(persist, 250)
    })
  }
  win.on('close', persist)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== pathToFileURL(indexPath).href) event.preventDefault()
  })
  win.once('ready-to-show', () => {
    // Native Windows frame creation can round the requested width at fractional DPI.
    if (bounds.x !== undefined && bounds.y !== undefined) win.setBounds(bounds)
    if (maximized) win.maximize()
    win.show()
  })
  void win.loadFile(indexPath)
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
  })
  app.whenReady().then(async () => {
    try{enabled=JSON.parse(fs.readFileSync(hubConfig(),'utf8')).enabled!==false}catch{}
    await configure(enabled,false)
    const trusted=event=>{if(event.senderFrame?.url!==pathToFileURL(indexPath).href && event.senderFrame?.url.split('#')[0]!==pathToFileURL(indexPath).href)throw Error('Invalid sender')}
    ipcMain.handle('hub:info',event=>{trusted(event);return info()})
    ipcMain.handle('hub:set',(event,value)=>{trusted(event);if(typeof value!=='boolean')throw Error('Invalid setting');return operations=operations.then(()=>configure(value,true))})
    Menu.setApplicationMenu(null)
    createWindow()
  })
  app.on('window-all-closed', () => app.quit())
} else {
  app.quit()
}
