import { join } from 'node:path';
import { is } from '@electron-toolkit/utils';
import { BrowserWindow, desktopCapturer, shell } from 'electron';
import { createNavigationGuard, shouldOpenWindowExternally } from './desktop-navigation.ts';
import { installDesktopForceReloadShortcut } from './desktop-reload.ts';
import { installSystemAudioCapture } from './desktop-system-audio.ts';
import { installDesktopPageZoomShortcuts } from './desktop-zoom.ts';
import { loadWithRetry } from './window-loader.ts';

/**
 * `getAppUrl` is read on every navigation, not captured once: after a local API
 * restart on a different port, in-app links must follow the new origin rather
 * than being treated as external.
 */
export function createDesktopWindow(getAppUrl: () => string, onClosed: () => void): BrowserWindow {
  const isMac = process.platform === 'darwin';

  const window = new BrowserWindow({
    width: 1280,
    height: 832,
    minWidth: 720,
    minHeight: 480,
    show: false,
    backgroundColor: '#041f1d',
    // Frameless on macOS removes the traffic-light window controls; drag regions
    // in the renderer topbar replace the native title bar for moving the window.
    ...(isMac ? { frame: false } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // The preload only uses sandbox-safe modules (contextBridge, ipcRenderer, webFrame).
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  window.once('ready-to-show', () => {
    window.show();
    if (is.dev) window.webContents.openDevTools({ mode: 'right' });
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (shouldOpenWindowExternally(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const guardNavigation = createNavigationGuard(getAppUrl, (url) => {
    void shell.openExternal(url);
  });
  window.webContents.on('will-navigate', guardNavigation);
  // Server-side redirects skip will-navigate; apply the same policy to them.
  window.webContents.on('will-redirect', guardNavigation);

  // View-menu accelerators are not reliable across platforms and keyboard
  // layouts. Handle the actual key input at the window boundary as a fallback.
  installDesktopForceReloadShortcut(window.webContents);
  installDesktopPageZoomShortcuts(window.webContents);
  // Keep in step with `systemAudioLoopback` in the preload.
  if (process.platform === 'win32') {
    installSystemAudioCapture(window.webContents.session, desktopCapturer, getAppUrl);
  }

  // View-menu / shortcut zoom does not reliably fire DOM `resize`; forward the
  // factor so the renderer can keep the page-zoom indicator in sync.
  window.webContents.on('zoom-changed', () => {
    window.webContents.send('agendex:page-zoom', window.webContents.getZoomFactor());
  });

  window.on('closed', onClosed);
  loadWithRetry(window, getAppUrl());

  return window;
}
