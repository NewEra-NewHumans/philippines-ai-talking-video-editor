/**
 * 保存/分享导出文件：
 * - Capacitor 原生环境：Filesystem 写到 Documents 目录 + Share 分享面板
 * - Web 环境：a[download] 下载；支持 Web Share 文件分享时也可分享
 * 全部本地操作，不上传。
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export const isNative = () => Capacitor.isNativePlatform();

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(new Error('读取导出文件失败'));
    reader.readAsDataURL(blob);
  });

export interface SaveResult { kind: 'native-file' | 'download'; uri?: string; }

/** 保存二进制文件（成片）。原生环境写入 Documents 并返回 uri 供分享。 */
export async function saveBlob(blob: Blob, filename: string): Promise<SaveResult> {
  if (isNative()) {
    const data = await blobToBase64(blob);
    const written = await Filesystem.writeFile({
      path: filename,
      data,
      directory: Directory.Documents,
      recursive: true,
    });
    return { kind: 'native-file', uri: written.uri };
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { kind: 'download' };
}

/** 保存文本文件（SRT）。 */
export async function saveText(text: string, filename: string): Promise<SaveResult> {
  if (isNative()) {
    const written = await Filesystem.writeFile({
      path: filename,
      data: text,
      directory: Directory.Documents,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    return { kind: 'native-file', uri: written.uri };
  }
  return saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), filename);
}

/** 分享已保存的原生文件，或在 Web 上用 Web Share 分享 Blob。 */
export async function shareBlob(blob: Blob, filename: string, savedUri?: string): Promise<void> {
  if (isNative()) {
    let uri = savedUri;
    if (!uri) uri = (await saveBlob(blob, filename)).uri;
    await Share.share({ title: filename, files: uri ? [uri] : undefined });
    return;
  }
  const file = new File([blob], filename, { type: blob.type });
  const nav = navigator as Navigator & {
    canShare?: (data: { files: File[] }) => boolean;
    share?: (data: { files: File[]; title: string }) => Promise<void>;
  };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    await nav.share({ files: [file], title: filename });
    return;
  }
  throw new Error('此浏览器不支持文件分享，请用「保存/下载」按钮。');
}
