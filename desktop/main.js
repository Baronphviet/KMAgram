const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, ipcMain, net, protocol, shell } = require('electron');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'kmagram',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const rendererDir = app.isPackaged
  ? path.join(__dirname, 'renderer')
  : path.resolve(__dirname, '../frontend/dist');

const startUrl = process.env.ELECTRON_START_URL || 'kmagram://app/';
const allowedAppOrigin = new URL(startUrl).origin;

function isExternalHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin !== allowedAppOrigin;
  } catch {
    return false;
  }
}

function registerAppProtocol() {
  protocol.handle('kmagram', (request) => {
    const parsedUrl = new URL(request.url);
    let pathname = '/';
    try {
      pathname = decodeURIComponent(parsedUrl.pathname);
    } catch {
      return new Response('Bad Request', { status: 400 });
    }

    const relativePath = pathname.replace(/^\/+/, '');
    const candidate = path.resolve(rendererDir, relativePath || 'index.html');
    const isInsideRenderer = candidate === rendererDir || candidate.startsWith(rendererDir + path.sep);
    if (!isInsideRenderer) {
      return new Response('Forbidden', { status: 403 });
    }

    const targetFile = fs.existsSync(candidate) && fs.statSync(candidate).isFile()
      ? candidate
      : path.join(rendererDir, 'index.html');

    return net.fetch(pathToFileURL(targetFile).toString());
  });
}

function createMainWindow() {
  const windowIcon = path.join(__dirname, 'build', 'icon.png');
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 420,
    minHeight: 640,
    title: 'KMAgram',
    backgroundColor: '#0a0a0a',
    autoHideMenuBar: true,
    ...(fs.existsSync(windowIcon) ? { icon: windowIcon } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalHttpUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (isExternalHttpUrl(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  win.loadURL(startUrl);
}

app.whenReady().then(() => {
  registerAppProtocol();

  ipcMain.handle('app:get-version', () => app.getVersion());
  ipcMain.handle('app:open-external', (_event, url) => {
    if (typeof url === 'string' && isExternalHttpUrl(url)) {
      return shell.openExternal(url);
    }
    return undefined;
  });

  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
