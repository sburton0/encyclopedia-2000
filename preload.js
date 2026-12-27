const { contextBridge, ipcRenderer } = require('electron');

// Mark the page with its platform ("win32", "darwin", or "linux") for platform-specific styles.
// Segoe UI only ships with Windows, so other platforms load a bundled stand-in (see src/fonts/fonts.css).
const platform = process.platform;
window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.dataset.platform = platform;
  // With the system's title bar (Options), the app's own is hidden (styles.css).
  if (process.argv.includes('--e2k-system-title-bar')) document.documentElement.dataset.systemTitleBar = '';
  if (platform !== 'win32') document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'fonts/fonts.css' }));
});

// The regional format setting (not the display language), for the default units. Read once; nothing leaves the computer.
let systemLocale = '';
try { systemLocale = ipcRenderer.sendSync('app:locale') || ''; } catch {}

// Offline mode (the status bar's connection menu). Read once at startup; the page changes it with setOffline.
let offlineMode = false;
try { offlineMode = !!ipcRenderer.sendSync('net:offline'); } catch {}

contextBridge.exposeInMainWorld('e2k', {
  platform,
  systemLocale,
  // macOS shows the app's menus in the menu bar at the top of the screen; the page sends their contents here.
  setMenu: (template) => ipcRenderer.send('menu:set', template),
  onMenu: (cb) => ipcRenderer.on('menu:run', (_e, id) => cb(id)),
  win: (cmd) => ipcRenderer.send('win', cmd),
  copyText: (text) => ipcRenderer.send('clipboard:text', text),
  copyImageAt: (x, y) => ipcRenderer.send('picture:copy', x, y),
  savePicture: (urls) => ipcRenderer.invoke('picture:save', urls),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onMaximized: (cb) => ipcRenderer.on('maximized', (_e, v) => cb(v)),
  onFullscreen: (cb) => ipcRenderer.on('fullscreen', (_e, v) => cb(v)),
  splashDone: () => ipcRenderer.send('splash-done'),
  appInfo: () => ipcRenderer.invoke('app:info'),
  net: {
    offline: () => offlineMode,
    setOffline: (on) => { offlineMode = !!on; ipcRenderer.send('net:set-offline', offlineMode); },
  },
  // The offline library (library.js): reading (info, find, titles, random) and managing it (the Offline Library
  // dialog). onUpdate hears about downloads, new editions, and library changes.
  // Downloaded articles (downloads.js): find one by title, download one (or as text only), delete one.
  saved: {
    find: (title) => ipcRenderer.invoke('downloads:find', title),
    get: (title) => ipcRenderer.invoke('downloads:get', title),
    list: () => ipcRenderer.invoke('downloads:list'),
    state: () => ipcRenderer.invoke('downloads:state'),
    download: (title, opts) => ipcRenderer.invoke('downloads:download', title, opts),
    remove: (title) => ipcRenderer.invoke('downloads:remove', title),
    // An article's videos and about how much downloading them adds: { count, size }, or null if it can't be told.
    videos: (title) => ipcRenderer.invoke('downloads:videos', title),
    // Free space on the drive downloads go to, in bytes.
    free: () => ipcRenderer.invoke('downloads:free'),
    onUpdate: (cb) => ipcRenderer.on('downloads:update', (_e, s) => cb(s)),
  },
  library: {
    info: () => ipcRenderer.invoke('library:info'),
    find: (title) => ipcRenderer.invoke('library:find', title),
    titles: (q, limit, deep) => ipcRenderer.invoke('library:titles', q, limit, deep),
    // The last error reading the library ({ what, message, at }, or null), and the log of them in the data folder.
    lastError: () => ipcRenderer.invoke('library:last-error'),
    showErrorLog: () => ipcRenderer.invoke('library:show-error-log'),
    random: () => ipcRenderer.invoke('library:random'),
    daily: (key) => ipcRenderer.invoke('library:daily', key),
    featuredOn: (lang, key) => ipcRenderer.invoke('library:featured-on', lang, key),   // works without a library too
    state: () => ipcRenderer.invoke('library:state'),
    catalog: (lang) => ipcRenderer.invoke('library:catalog', lang),   // the packs in one language
    space: (pack) => ipcRenderer.invoke('library:space', pack),
    download: (pack, opts) => ipcRenderer.invoke('library:download', pack, opts),
    pause: () => ipcRenderer.invoke('library:pause'),
    cancel: () => ipcRenderer.invoke('library:cancel'),
    remove: () => ipcRenderer.invoke('library:remove'),
    chooseDir: () => ipcRenderer.invoke('library:choose-dir'),
    openFile: () => ipcRenderer.invoke('library:open-file'),
    useFile: (file) => ipcRenderer.invoke('library:use-file', file),
    cancelMove: () => ipcRenderer.invoke('library:cancel-move'),
    openDir: () => ipcRenderer.invoke('library:open-dir'),
    onUpdate: (cb) => ipcRenderer.on('library:update', (_e, s) => cb(s)),
    // Closing mid-download or mid-move: the main process asks the page to confirm, and quit() goes ahead.
    onConfirmQuit: (cb) => ipcRenderer.on('library:confirm-quit', (_e, info) => cb(info)),
    quit: () => ipcRenderer.send('library:quit'),
  },
  // Notices from encyclopedia2000.com (notices.js): { news, important }, and a nudge after the switches change.
  notice: {
    get: () => ipcRenderer.invoke('notice:get'),
    onChange: (cb) => ipcRenderer.on('notice', (_e, n) => cb(n)),
    refresh: () => ipcRenderer.send('notice:refresh'),
  },
  update: {
    state: () => ipcRenderer.invoke('update:state'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    // The Windows portable only (see selfUpdate in updater.js): download an update, install a downloaded one when the
    // app closes, or delete it; tell it the update options changed, and that the first screen is up.
    download: () => ipcRenderer.invoke('update:download'),
    installOnQuit: () => ipcRenderer.invoke('update:install-on-quit'),
    discard: () => ipcRenderer.invoke('update:discard'),
    settingsChanged: () => ipcRenderer.send('update:settings'),
    started: () => ipcRenderer.send('update:started'),
    onChange: (cb) => ipcRenderer.on('update', (_e, s) => cb(s)),
  },
  printPreview: () => ipcRenderer.invoke('print:open'),
  print: {
    render: (opts) => ipcRenderer.invoke('print:render', opts),
    print: () => ipcRenderer.invoke('print:print'),
    save: () => ipcRenderer.invoke('print:save'),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (patch) => ipcRenderer.invoke('settings:set', patch),
  },
});
