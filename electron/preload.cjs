const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  isElectron: true,
  ffmpegExport: (args) => ipcRenderer.invoke('ffmpeg-export', args),
  transcodePreview: (filePath) => ipcRenderer.invoke('transcode-preview', filePath),
  pickSavePath: () => ipcRenderer.invoke('pick-save-path'),
  // Electron 32+ removed File.path; webUtils is the supported way to get a real path.
  getPathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  asrCheck: () => ipcRenderer.invoke('asr-check'),
  asrTranscribe: (payload) => ipcRenderer.invoke('asr-transcribe', payload),
  asrCancel: (jobId) => ipcRenderer.invoke('asr-cancel', jobId),
  onAsrProgress: (cb) => ipcRenderer.on('asr-progress', (_e, p) => cb(p)),
  // Local-only deployment: app info, network-guard settings, model manager.
  appInfo: () => ipcRenderer.invoke('app-info'),
  localSettingsGet: () => ipcRenderer.invoke('local-settings-get'),
  localSettingsSet: (next) => ipcRenderer.invoke('local-settings-set', next),
  modelsList: () => ipcRenderer.invoke('models-list'),
  modelDownload: (id) => ipcRenderer.invoke('model-download', id),
  modelCancel: (id) => ipcRenderer.invoke('model-cancel', id),
  modelDelete: (id) => ipcRenderer.invoke('model-delete', id),
  onModelProgress: (cb) => ipcRenderer.on('model-progress', (_e, p) => cb(p)),
});
