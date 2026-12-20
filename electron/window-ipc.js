/* Undula · 窗口控制（无边框窗口的红黄绿交通灯） */
const { ipcMain, BrowserWindow } = require('electron')

function registerWindowIpc () {
  if (registerWindowIpc.done) return
  registerWindowIpc.done = true

  ipcMain.handle('xy:win', (event, action) => {
    const win = BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow()
    if (!win || win.isDestroyed()) return false
    if (action === 'close') { win.close(); return true }
    if (action === 'min') { win.minimize(); return true }
    if (action === 'max') {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
      return true
    }
    if (action === 'fullscreen') {
      win.setFullScreen(!win.isFullScreen())
      return true
    }
    return false
  })
}

module.exports = { registerWindowIpc }
