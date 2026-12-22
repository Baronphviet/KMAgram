const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, Menu, Notification, clipboard, ipcMain, net, protocol, shell } = require('electron');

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
const windowStatePath = () => path.join(app.getPath('userData'), 'window-state.json');

let mainWindow = null;

function isExternalHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin !== allowedAppOrigin;
  } catch {
    return false;
  }
}

function loadWindowState() {
  try {
    const raw = fs.readFileSync(windowStatePath(), 'utf-8');
    const state = JSON.parse(raw);
    return {
      width: Math.max(420, Number(state.width) || 1280),
      height: Math.max(640, Number(state.height) || 820),
      x: typeof state.x === 'number' ? state.x : undefined,
      y: typeof state.y === 'number' ? state.y : undefined,
      isMaximized: Boolean(state.isMaximized),
    };
  } catch {
    return { width: 1280, height: 820, isMaximized: false };
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const bounds = win.getNormalBounds();
    const state = {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      isMaximized: win.isMaximized(),
    };
    fs.writeFileSync(windowStatePath(), JSON.stringify(state));
  } catch {
    // Ignore non-critical state persistence error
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

    const hasFile = fs.existsSync(candidate) && fs.statSync(candidate).isFile();
    const targetFile = hasFile ? candidate : path.join(rendererDir, 'index.html');

    return net.fetch(pathToFileURL(targetFile).toString());
  });
}

function createMainWindow() {
  const state = loadWindowState();
  const windowIcon = path.join(__dirname, 'build', 'icon.png');
  const win = new BrowserWindow({
    width: state.width,
    height: state.height,
    ...(typeof state.x === 'number' && typeof state.y === 'number' ? { x: state.x, y: state.y } : {}),
    minWidth: 420,
    minHeight: 640,
    title: 'KMAgram',
    backgroundColor: '#090b0e',
    autoHideMenuBar: true,
    ...(fs.existsSync(windowIcon) ? { icon: windowIcon } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (state.isMaximized) {
    win.maximize();
  }

  win.on('close', () => saveWindowState(win));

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

  // Vietnamese Context Menu for desktop polish
  win.webContents.on('context-menu', (_event, params) => {
    const template = [];
    if (params.isEditable) {
      template.push(
        { label: 'Cắt', role: 'cut', enabled: params.editFlags.canCut },
        { label: 'Sao chép', role: 'copy', enabled: params.editFlags.canCopy },
        { label: 'Dán', role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { label: 'Chọn tất cả', role: 'selectAll' },
      );
    } else if (params.selectionText && params.selectionText.trim().length > 0) {
      template.push({ label: 'Sao chép', role: 'copy' });
    }
    if (params.linkURL && isExternalHttpUrl(params.linkURL)) {
      if (template.length > 0) template.push({ type: 'separator' });
      template.push(
        { label: 'Mở liên kết bằng trình duyệt', click: () => shell.openExternal(params.linkURL) },
        { label: 'Sao chép địa chỉ liên kết', click: () => clipboard.writeText(params.linkURL) },
      );
    }
    if (template.length > 0) {
      Menu.buildFromTemplate(template).popup({ window: win });
    }
  });

  // Helpful desktop keyboard shortcuts
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mod = input.control || input.meta;
    if (mod && input.key.toLowerCase() === 'r') {
      win.webContents.reload();
      event.preventDefault();
    } else if (input.alt && input.key === 'ArrowLeft' && win.webContents.navigationHistory?.canGoBack?.()) {
      win.webContents.navigationHistory.goBack();
      event.preventDefault();
    } else if (input.alt && input.key === 'ArrowRight' && win.webContents.navigationHistory?.canGoForward?.()) {
      win.webContents.navigationHistory.goForward();
      event.preventDefault();
    } else if (mod && (input.key === '=' || input.key === '+')) {
      win.webContents.setZoomLevel(Math.min(3, win.webContents.getZoomLevel() + 0.5));
      event.preventDefault();
    } else if (mod && input.key === '-') {
      win.webContents.setZoomLevel(Math.max(-2, win.webContents.getZoomLevel() - 0.5));
      event.preventDefault();
    } else if (mod && input.key === '0') {
      win.webContents.setZoomLevel(0);
      event.preventDefault();
    }
  });

  win.loadURL(startUrl);
  mainWindow = win;
  return win;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    registerAppProtocol();

    ipcMain.handle('app:get-version', () => app.getVersion());
    ipcMain.handle('app:open-external', (_event, url) => {
      if (typeof url === 'string' && isExternalHttpUrl(url)) {
        return shell.openExternal(url);
      }
      return undefined;
    });
    ipcMain.handle('app:write-clipboard', (_event, text) => {
      if (typeof text === 'string') {
        clipboard.writeText(text);
        return true;
      }
      return false;
    });
    ipcMain.handle('app:set-unread-count', (_event, count) => {
      const safe = Math.max(0, Math.min(999, Number(count) || 0));
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setTitle(safe > 0 ? `(${safe}) KMAgram` : 'KMAgram');
      }
      if (typeof app.setBadgeCount === 'function') {
        try {
          app.setBadgeCount(safe);
        } catch {
          // Some Linux environments ignore badge count
        }
      }
    });
    ipcMain.handle('app:show-notification', (_event, payload) => {
      if (!Notification.isSupported() || !payload || typeof payload.title !== 'string') return;
      const notif = new Notification({
        title: payload.title,
        body: typeof payload.body === 'string' ? payload.body : '',
      });
      notif.on('click', () => {
        if (!mainWindow || mainWindow.isDestroyed()) {
          createMainWindow();
        }
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        if (typeof payload.route === 'string' && payload.route.startsWith('/')) {
          mainWindow.webContents.send('desktop:navigate', payload.route);
        }
      });
      notif.show();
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
}
