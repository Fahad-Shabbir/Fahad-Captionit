/** Fahad Captionit (formerly Urdu Caption Studio) — desktop application main process. */

const { app, BrowserWindow, dialog, safeStorage, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const APP_NAME = 'Fahad Captionit';
// Saved clips, captions, settings and the encrypted API keys live in %APPDATA%\Urdu Caption Studio.
// The app was renamed, but it keeps using that folder so nothing is lost; set before anything reads it.
app.setPath('userData', path.join(app.getPath('appData'), 'Urdu Caption Studio'));
app.setName(APP_NAME);
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  let mainWindow = null;
  let backendServer = null;
  let backendModule = null;
  let quitRequested = false;

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  async function startBackendServer() {
    const bundledServerPath = path.join(__dirname, 'dist-server', 'server.cjs');
    const distPath = path.join(__dirname, 'dist');
    if (!fs.existsSync(bundledServerPath) || !fs.existsSync(path.join(distPath, 'index.html'))) {
      throw new Error('The desktop app files are incomplete. Rebuild the app with npm run desktop:exe.');
    }

    process.env.NODE_ENV = 'production';
    // The same address every time, so the app's saved preferences (timeline layout, etc.) are kept;
    // the server falls back to any free port if this one is busy
    process.env.PORT = '47321';
    process.env.UCS_PORT_FALLBACK = '1';
    process.env.UCS_DESKTOP = '1';
    process.env.HOST = '127.0.0.1';
    process.env.UCS_USER_DATA_DIR = app.getPath('userData');
    process.env.UCS_ENV_PATH = path.join(app.getPath('userData'), '.env');
    process.env.UCS_APP_ROOT = __dirname;
    process.env.UCS_SESSION_ONLY = '1';
    const existingJobsDir = path.join(app.getPath('userData'), 'data', 'jobs');
    const hasPriorDesktopData =
      fs.existsSync(existingJobsDir) && fs.readdirSync(existingJobsDir).length > 0;
    process.env.UCS_TOUR_DEFAULT_SEEN = hasPriorDesktopData ? '1' : '0';
    process.env.UCS_DIST_DIR = distPath;
    globalThis.ucsSafeStorage = safeStorage;

    backendModule = require(bundledServerPath);
    if (!backendModule.serverReady) {
      throw new Error('The bundled server did not expose its startup status. Rebuild the desktop app.');
    }
    backendServer = await backendModule.serverReady;
    const address = backendServer.address();
    if (!address || typeof address === 'string') {
      throw new Error('The local server did not provide a usable address.');
    }
    return `http://127.0.0.1:${address.port}`;
  }

  async function createWindow() {
    if (mainWindow) return;
    const appUrl = await startBackendServer();
    const window = new BrowserWindow({
      width: 1480,
      height: 920,
      minWidth: 1024,
      minHeight: 680,
      title: APP_NAME,
      backgroundColor: '#F3F5F9',
      autoHideMenuBar: true,
      icon: path.join(__dirname, 'public', 'pwa-512x512.png'),
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    mainWindow = window;

    window.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url);
      return { action: 'deny' };
    });

    let checkingSaves = false;
    window.on('close', (event) => {
      event.preventDefault();
      if (checkingSaves) return;
      checkingSaves = true;
      void closeAfterSaving(window, appUrl).then((closed) => {
        if (!closed) {
          checkingSaves = false;
          quitRequested = false;
        }
      }).catch((error) => {
        console.error('Could not finish closing the project window:', error);
        checkingSaves = false;
        quitRequested = false;
      });
    });
    window.on('closed', () => {
      mainWindow = null;
      if (quitRequested) app.quit();
    });
    try {
      await window.loadURL(appUrl);
    } catch (error) {
      if (!window.isDestroyed()) throw error;
    }
  }

  async function closeAfterSaving(window, appUrl) {
    const contents = window.webContents;
    const rendererUrl = contents.getURL();
    if (rendererUrl && new URL(rendererUrl).origin === appUrl && !contents.isCrashed()) {
      let timer;
      let editsProtected = false;
      try {
        editsProtected = await Promise.race([
          contents.executeJavaScript('window.ucsFlushProjectSaves?.() ?? true'),
          new Promise((resolve) => { timer = setTimeout(() => resolve(false), 18_000); }),
        ]);
      } catch (error) {
        console.warn('Could not confirm project saves:', error);
      } finally {
        clearTimeout(timer);
      }
      if (!editsProtected) {
        const { response } = await dialog.showMessageBox(window, {
          type: 'warning',
          message: 'Some project edits could not be saved.',
          detail: 'Keep the app open to retry, or close now and discard any edits that could not be recovered.',
          buttons: ['Keep editing', 'Close anyway'],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        });
        if (response === 0) return false;
      }
    }
    window.destroy();
    return true;
  }

  app.whenReady().then(() => createWindow()).catch(async (err) => {
    console.error(`${APP_NAME} failed to start:`, err);
    await dialog.showMessageBox({
      type: 'error',
      title: `${APP_NAME} could not start`,
      message: 'The desktop app could not start its local service.',
      detail: err?.message || String(err),
    });
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow().catch(console.error);
  });

  app.on('before-quit', (event) => {
    if (!mainWindow) return;
    event.preventDefault();
    quitRequested = true;
    mainWindow.close();
  });

  app.on('will-quit', () => {
    backendModule?.clearDesktopSessionData?.();
    if (backendServer?.listening) backendServer.close();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
