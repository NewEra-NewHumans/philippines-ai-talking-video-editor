const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  isElectron: true,
  // v0.7.6: tell the main process the UI language for dialogs/errors.
  setUiLang: (lang) => ipcRenderer.invoke('set-ui-lang', lang),
  ffmpegExport: (args) => ipcRenderer.invoke('ffmpeg-export', args),
  ffmpegExportJob: (job) => ipcRenderer.invoke('ffmpeg-export-job', job),
  onFfmpegProgress: (cb) => {
    const listener = (_e, p) => cb(p);
    ipcRenderer.on('ffmpeg-export-progress', listener);
    return () => ipcRenderer.removeListener('ffmpeg-export-progress', listener);
  },
  showInFolder: (filePath) => ipcRenderer.invoke('show-in-folder', filePath),
  transcodePreview: (filePath) => ipcRenderer.invoke('transcode-preview', filePath),
  pickSavePath: (defaultName) => ipcRenderer.invoke('pick-save-path', defaultName),
  // v0.7.5: batch MP4 output folder, hardware encoder probe, staged
  // batch inputs (no-path files), denoise A/B preview render.
  pickOutputFolder: () => ipcRenderer.invoke('pick-output-folder'),
  ffmpegEncoders: () => ipcRenderer.invoke('ffmpeg-encoders'),
  stageBatchInput: (payload) => ipcRenderer.invoke('stage-batch-input', payload),
  deleteStagedInput: (filePath) => ipcRenderer.invoke('delete-staged-input', filePath),
  denoisePreview: (payload) => ipcRenderer.invoke('denoise-preview', payload),
  // Electron 32+ removed File.path; webUtils is the supported way to get a real path.
  getPathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  asrCheck: () => ipcRenderer.invoke('asr-check'),
  asrTranscribe: (payload) => ipcRenderer.invoke('asr-transcribe', payload),
  asrCancel: (jobId) => ipcRenderer.invoke('asr-cancel', jobId),
  onAsrProgress: (cb) => {
    const listener = (_e, p) => cb(p);
    ipcRenderer.on('asr-progress', listener);
    return () => ipcRenderer.removeListener('asr-progress', listener);
  },
  // Local-only deployment: app info, network-guard settings, model manager.
  appInfo: () => ipcRenderer.invoke('app-info'),
  localSettingsGet: () => ipcRenderer.invoke('local-settings-get'),
  localSettingsSet: (next) => ipcRenderer.invoke('local-settings-set', next),
  modelsList: () => ipcRenderer.invoke('models-list'),
  modelDownload: (id) => ipcRenderer.invoke('model-download', id),
  modelCancel: (id) => ipcRenderer.invoke('model-cancel', id),
  modelDelete: (id) => ipcRenderer.invoke('model-delete', id),
  onModelProgress: (cb) => {
    const listener = (_e, p) => cb(p);
    ipcRenderer.on('model-progress', listener);
    return () => ipcRenderer.removeListener('model-progress', listener);
  },
  // v0.7.1: API keys live in main-process safeStorage. The renderer can
  // set/has/clear but can never read a key back; cloud requests run in main.
  secretStatus: () => ipcRenderer.invoke('secret-status'),
  secretSet: (id, value) => ipcRenderer.invoke('secret-set', id, value),
  secretClear: (id) => ipcRenderer.invoke('secret-clear', id),
  cloudAsr: (payload) => ipcRenderer.invoke('cloud-asr', payload),
  imageGen: (payload) => ipcRenderer.invoke('image-gen', payload),
  cloudCancel: (jobId) => ipcRenderer.invoke('cloud-cancel', jobId),
  // v0.7.1: in-app update. No URL parameters — main owns the release data.
  updateCheck: (manual) => ipcRenderer.invoke('update-check', { manual: manual === true }),
  updateDownload: () => ipcRenderer.invoke('update-download'),
  updateCancel: () => ipcRenderer.invoke('update-cancel'),
  updateOpenPage: () => ipcRenderer.invoke('update-open-page'),
  onUpdateProgress: (cb) => {
    const listener = (_e, p) => cb(p);
    ipcRenderer.on('update-progress', listener);
    return () => ipcRenderer.removeListener('update-progress', listener);
  },
});
