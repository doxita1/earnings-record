'use strict'
const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('mikuDesktop',{getSyncHubInfo:()=>ipcRenderer.invoke('hub:info'),setSyncHubEnabled:enabled=>ipcRenderer.invoke('hub:set',enabled)})

// 账本直接使用浏览器的本地存储接口，无需向渲染进程开放 Node.js 权限。
