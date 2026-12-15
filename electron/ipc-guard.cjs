'use strict';
/** Guarded IPC send: closing the window destroys webContents while long
 * tasks (model download, ASR) still emit progress. Sending then throws
 * "Object has been destroyed" in the main process. Never throw here. */
function isSenderAlive(sender) {
  try {
    return !!sender && typeof sender.send === 'function'
      && !(typeof sender.isDestroyed === 'function' && sender.isDestroyed());
  } catch { return false; }
}
function safeSend(sender, channel, payload) {
  if (!isSenderAlive(sender)) return false;
  try { sender.send(channel, payload); return true; } catch { return false; }
}
/** Abort an in-flight download control, keeping any .part file for resume. */
function abortDownload(control) {
  if (!control) return;
  control.cancelled = true;
  for (const key of ['res', 'out', 'req']) {
    try { control[key] && control[key].destroy(); } catch { /* already gone */ }
  }
  try { typeof control.abort === 'function' && control.abort(); } catch { /* noop */ }
}
module.exports = { isSenderAlive, safeSend, abortDownload };
