// Мост между рендерером (игрой) и главным процессом (сервер мультиплеера).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tropaMP', {
  startServer: (port) => ipcRenderer.invoke('mp:start', port),
  stopServer: () => ipcRenderer.invoke('mp:stop')
});

// отладочный лог в файл (используется только с ?blob)
contextBridge.exposeInMainWorld('tropaLog', (msg) => {
  ipcRenderer.send('dbg:log', String(msg));
});
