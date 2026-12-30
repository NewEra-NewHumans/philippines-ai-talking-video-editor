/**
 * Electron main-process i18n (v0.7.6). The renderer owns the language choice
 * (persisted in localStorage, default zh-CN) and pushes it here over the
 * 'set-ui-lang' IPC channel on load and on every switch, so dialogs and
 * update/export errors come out in the current interface language:
 * Simplified Chinese (default) / English / Tagalog.
 * Every key carries ALL THREE languages — tests/i18n-076.test.ts enforces
 * parity. Tagalog strings are natural spoken Filipino, not yet native-proofread.
 */
const STRINGS = {
  // update check / download errors
  updParseFail: { zh: 'GitHub 返回了无法解析的更新信息。可打开下载页手动查看。', en: 'GitHub returned update information that could not be parsed. Open the download page to check manually.', fil: 'Nagbalik ang GitHub ng update info na hindi ma-parse. Buksan ang download page para manu-manong tingnan.' },
  updVersionUnknown: { zh: 'GitHub 最新发布版的版本号无法识别。可打开下载页手动查看。', en: 'Could not recognize the version number of the latest GitHub release. Open the download page to check manually.', fil: 'Hindi makilala ang numero ng bersyon ng pinakabagong GitHub release. Buksan ang download page para manu-manong tingnan.' },
  updCheckConnFail: { zh: '检查更新失败：无法连接 GitHub（{msg}）。请检查网络后重试，或打开下载页。', en: 'Update check failed: could not reach GitHub ({msg}). Check your network and retry, or open the download page.', fil: 'Nabigo ang pagsuri ng update: hindi maabot ang GitHub ({msg}). Suriin ang network mo at subukan ulit, o buksan ang download page.' },
  updBusy: { zh: '更新检查/下载正在进行中，请稍候。', en: 'An update check/download is already in progress. Please wait.', fil: 'May tumatakbo nang pagsuri/pag-download ng update. Maghintay muna.' },
  updDownloadHttp: { zh: '下载更新包失败：GitHub 返回 HTTP {status}。可打开下载页手动下载。', en: 'Update download failed: GitHub returned HTTP {status}. You can download manually from the download page.', fil: 'Nabigo ang pag-download ng update: nagbalik ang GitHub ng HTTP {status}. Puwede mong i-download nang mano-mano sa download page.' },
  updTooLarge: { zh: '更新包大小超过发布页标注，已中止并删除。', en: 'The update package is larger than the release page says; it was stopped and deleted.', fil: 'Mas malaki ang update package kaysa sa nakasaad sa release page; itinigil at binura ito.' },
  updStalled: { zh: '更新包下载停滞（120 秒无数据），已中止。可重试或打开下载页。', en: 'Update download stalled (no data for 120 seconds) and was stopped. Retry or open the download page.', fil: 'Huminto ang pag-download ng update (walang data sa loob ng 120 segundo) at itinigil ito. Subukan ulit o buksan ang download page.' },
  updUpToDate: { zh: '已是最新版（v{version}），无需下载。', en: 'Already on the latest version (v{version}); nothing to download.', fil: 'Pinakabagong bersyon na ito (v{version}); walang kailangang i-download.' },
  updNoAsset: { zh: '这个平台没有可自动下载的安装包。请打开下载页手动选择对应版本。', en: 'No auto-downloadable package for this platform. Open the download page and pick your version manually.', fil: 'Walang auto-downloadable na package para sa platform na ito. Buksan ang download page at manu-manong piliin ang bersyon mo.' },
  updDigestMissing: { zh: '发布页没有提供这个安装包的 SHA256 校验值，无法校验完整性，已拒绝自动安装。请打开下载页手动下载。', en: 'The release page has no SHA256 checksum for this package, so its integrity cannot be verified and auto-install was refused. Please download manually from the download page.', fil: 'Walang SHA256 checksum ang release page para sa package na ito, kaya hindi ma-verify ang integridad nito at tinanggihan ang auto-install. Pakidownload nang mano-mano sa download page.' },
  updBadUrl: { zh: '更新包下载地址不在 GitHub 白名单内，已拒绝。请打开下载页手动下载。', en: 'The update download address is not on the GitHub allowlist and was refused. Please download manually from the download page.', fil: 'Wala sa GitHub allowlist ang address ng pag-download ng update at tinanggihan ito. Pakidownload nang mano-mano sa download page.' },
  updCancelled: { zh: '已取消下载更新包。', en: 'Update download cancelled.', fil: 'Kinansela ang pag-download ng update.' },
  updSizeMismatch: { zh: '更新包大小不对（得到 {received}，应为 {expected}），已删除。请重试或打开下载页。', en: 'Update package size is wrong (got {received}, expected {expected}); it was deleted. Retry or open the download page.', fil: 'Mali ang laki ng update package (nakuha {received}, dapat {expected}); binura ito. Subukan ulit o buksan ang download page.' },
  updShaFail: { zh: '更新包 SHA256 校验失败，已删除，未安装。请重试，或打开下载页手动下载。', en: 'Update package SHA256 verification failed; it was deleted and not installed. Retry, or download manually from the download page.', fil: 'Nabigo ang SHA256 verification ng update package; binura ito at hindi in-install. Subukan ulit, o i-download nang mano-mano sa download page.' },
  updLaunchFailed: { zh: '安装程序启动失败：{msg}。更新包已校验并保存在更新文件夹，请手动双击 {file} 安装。', en: 'The installer failed to launch: {msg}. The verified package is saved in the updates folder; double-click {file} to install manually.', fil: 'Hindi nailunsad ang installer: {msg}. Naka-save ang na-verify na package sa updates folder; i-double click ang {file} para manu-manong i-install.' },
  updRateLimited: { zh: 'GitHub 接口限流（未登录每小时 60 次）{when}。稍后再点「检查更新」，或打开下载页手动查看。', en: 'GitHub API rate limit reached (60/hour when not signed in){when}. Click “Check for updates” again later, or open the download page.', fil: 'Naabot ang GitHub API rate limit (60/oras kapag hindi naka-sign in){when}. I-click ulit ang “Suriin ang update” mamaya, o buksan ang download page.' },
  updRateReset: { zh: '，约 {time} 后重置', en: ', resets around {time}', fil: ', magre-reset bandang {time}' },
  updRateRetry: { zh: '，请约 {sec} 秒后再试', en: ', try again in about {sec} seconds', fil: ', subukan ulit pagkalipas ng mga {sec} segundo' },
  updNoRelease: { zh: 'GitHub 上还没有找到正式发布版（404）。可打开下载页确认。', en: 'No official release found on GitHub yet (404). Open the download page to confirm.', fil: 'Wala pang nakitang opisyal na release sa GitHub (404). Buksan ang download page para makumpirma.' },
  updCheckHttp: { zh: '检查更新失败：GitHub 返回 HTTP {status}。请检查网络后重试，或打开下载页。', en: 'Update check failed: GitHub returned HTTP {status}. Check your network and retry, or open the download page.', fil: 'Nabigo ang pagsuri ng update: nagbalik ang GitHub ng HTTP {status}. Suriin ang network mo at subukan ulit, o buksan ang download page.' },
  updBadHost: { zh: '拒绝从非白名单主机下载：{host}', en: 'Refusing download from non-allowlisted host: {host}', fil: 'Tinatanggi ang pag-download mula sa host na wala sa allowlist: {host}' },
  updTooManyRedirects: { zh: '下载更新包时重定向次数过多。', en: 'Too many redirects downloading the update package.', fil: 'Masyadong maraming redirect sa pag-download ng update package.' },
  // dialogs
  dialogOutputFolder: { zh: '选择 MP4 输出文件夹', en: 'Choose MP4 output folder', fil: 'Piliin ang MP4 output folder' },
  dialogMp4Filter: { zh: 'MP4 视频', en: 'MP4 Video', fil: 'MP4 Video' },
  // AI image (cloud, off by default)
  imageNoKey: { zh: '尚未保存 AI 生图 API 密钥（待接入）。请在设置中粘贴密钥——由操作系统加密保存。', en: 'No AI image API key is saved (not connected yet). Paste your key in Settings — it is stored encrypted by the operating system.', fil: 'Wala pang naka-save na AI image API key (hindi pa naka-connect). I-paste ang key mo sa Settings — naka-encrypt itong sine-save ng operating system.' },
};

let uiLang = 'zh-CN';
function setUiLang(lang) {
  uiLang = lang === 'en' || lang === 'fil' ? lang : 'zh-CN';
  return uiLang;
}
function getUiLang() { return uiLang; }
function mt(key, vars) {
  const entry = STRINGS[key];
  if (!entry) return key;
  let s = uiLang === 'en' ? entry.en : uiLang === 'fil' ? entry.fil : entry.zh;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/**
 * Localize known English main-process errors (ffmpeg export, ASR, cloud,
 * model download) into the current UI language. Machine codes the renderer
 * compares against ('cancelled', 'safe-storage-unavailable', 'unknown model')
 * pass through untouched; unknown technical detail (e.g. raw ffmpeg stderr)
 * is kept verbatim so errors stay honest and debuggable.
 */
const PASSTHROUGH_CODES = new Set(['cancelled', 'safe-storage-unavailable', 'unknown model', 'timeout']);
const ERROR_RULES = [
  [/^Invalid ffmpeg command rejected\.$/, '导出命令无效，已拒绝。', 'Hindi wasto ang export command at tinanggihan ito.'],
  [/^ffmpeg option not allowed: (.+)$/, '不允许的 ffmpeg 选项：$1', 'Hindi pinapayagang ffmpeg option: $1'],
  [/^Network URLs are not allowed in ffmpeg export/, '导出不允许网络地址（纯本地）。', 'Hindi pinapayagan ang network URL sa export (lokal lang).'],
  [/^Only local file inputs are allowed in ffmpeg export\.$/, '导出只允许本地文件输入。', 'Local file input lang ang pinapayagan sa export.'],
  [/^ffmpeg input file not found: (.+)$/, '找不到导出输入文件：$1', 'Hindi nakita ang export input file: $1'],
  [/^That ffmpeg filter is not allowed/, '不允许该 ffmpeg 滤镜（纯本地导出）。', 'Hindi pinapayagan ang ffmpeg filter na iyon (lokal na export lang).'],
  [/^ffmpeg output must be an/, '导出输出必须是 .mp4/.mov/.webm/.mkv 文件路径。', 'Dapat .mp4/.mov/.webm/.mkv file path ang export output.'],
  [/^ffmpeg not available \((.+?)\):/, 'ffmpeg 不可用（$1）。打包版已内置 ffmpeg；开发环境请运行 npm install。', 'Hindi available ang ffmpeg ($1). Naka-bundle ang ffmpeg sa packaged build; sa dev, patakbuhin ang npm install.'],
  [/^ffmpeg exited (\d+)$/, 'ffmpeg 退出，代码 $1。', 'Huminto ang ffmpeg, code $1.'],
  [/^Video file not found\.$/, '找不到视频文件。', 'Hindi nakita ang video file.'],
  [/^Preview repair only accepts video files\.$/, '预览修复只接受视频文件。', 'Video file lang ang tinatanggap ng preview repair.'],
  [/^Exported file not found\.$/, '找不到已导出的文件。', 'Hindi nakita ang na-export na file.'],
  [/^Invalid export job\.$/, '导出任务无效。', 'Hindi wasto ang export job.'],
  [/^Too many export temp files\.$/, '导出临时文件太多。', 'Masyadong maraming export temp file.'],
  [/^Invalid export temp file\.$/, '导出临时文件无效。', 'Hindi wasto ang export temp file.'],
  [/^Export temp file too large\.$/, '导出临时文件太大。', 'Masyadong malaki ang export temp file.'],
  [/^Could not prepare export files: (.+)$/, '无法准备导出文件：$1', 'Hindi maihanda ang mga export file: $1'],
  [/^Output folder does not exist: (.+)$/, '输出文件夹不存在：$1', 'Walang output folder: $1'],
  [/^Unsupported video extension for batch staging\.$/, '批量暂存不支持该视频扩展名。', 'Hindi suportado ng batch staging ang video extension na iyon.'],
  [/^Empty batch input\.$/, '批量输入为空。', 'Walang laman ang batch input.'],
  [/^Batch input too large to stage/, '批量输入太大，无法暂存（上限 2 GB）。', 'Masyadong malaki ang batch input para i-stage (2 GB ang limit).'],
  [/^Could not stage batch input: (.+)$/, '无法暂存批量输入：$1', 'Hindi ma-stage ang batch input: $1'],
  [/^Not a staged batch file\.$/, '不是已暂存的批量文件。', 'Hindi ito naka-stage na batch file.'],
  [/^Staged file already gone\.$/, '暂存文件已不存在。', 'Wala na ang naka-stage na file.'],
  [/^Source video not found for denoise preview\.$/, '降噪预览找不到源视频。', 'Hindi nakita ang source video para sa denoise preview.'],
  [/^Denoise preview only accepts video files\.$/, '降噪预览只接受视频文件。', 'Video file lang ang tinatanggap ng denoise preview.'],
  [/^Not enough free disk space in (.+?) \(need ~(\d+) MB\)\.$/, '$1 磁盘空间不足（约需 $2 MB）。', 'Kulang ang free disk space sa $1 (kailangan ng mga $2 MB).'],
  [/^Download paused — partial files kept/, '下载已暂停——已保留部分文件，再次下载可续传。', 'Naka-pause ang download — itinago ang partial file, puwedeng ituloy sa susunod na download.'],
  [/^Python was not found/, '未找到 Python，且没有内置辅助程序。请从 python.org 安装 Python 3.10+ 后重试。', 'Hindi nakita ang Python at walang naka-bundle na sidecar. Mag-install ng Python 3.10+ mula sa python.org at subukan ulit.'],
  [/^ASR sidecar did not respond\.$/, 'ASR 辅助程序无响应。', 'Hindi sumasagot ang ASR sidecar.'],
  [/^Unknown local model\.$/, '未知的本地模型。', 'Hindi kilalang local model.'],
  [/^Invalid ASR device\.$/, 'ASR 设备无效。', 'Hindi wasto ang ASR device.'],
  [/^Invalid ASR language code\.$/, 'ASR 语言代码无效。', 'Hindi wasto ang ASR language code.'],
  [/^Invalid ASR prompt\.$/, 'ASR 提示词无效。', 'Hindi wasto ang ASR prompt.'],
  [/^Audio payload too large for local ASR\.$/, '音频数据太大，本地 ASR 无法处理。', 'Masyadong malaki ang audio payload para sa local ASR.'],
  [/^Audio file not found\.$/, '找不到音频文件。', 'Hindi nakita ang audio file.'],
  [/^Local model '(.+?)' is not downloaded yet\./, '本地模型「$1」尚未下载。请在设置 → 模型管理中下载一次，之后识别完全离线。软件绝不静默下载模型。', 'Hindi pa naka-download ang local model na “$1”. I-download ito nang isang beses sa Settings → Model manager; pagkatapos, ganap na offline ang transcription. Hindi kailanman tahimik na nagda-download ng model ang app.'],
  [/^No audio file was provided to the ASR sidecar\.$/, '没有向 ASR 辅助程序提供音频文件。', 'Walang audio file na ibinigay sa ASR sidecar.'],
  [/^Could not start ASR sidecar \((.+?)\): (.+)$/, '无法启动 ASR 辅助程序（$1）：$2', 'Hindi masimulan ang ASR sidecar ($1): $2'],
  [/^ASR sidecar exited with code (\d+)\./, 'ASR 辅助程序异常退出，代码 $1。', 'Biglang huminto ang ASR sidecar, code $1.'],
  [/^Invalid cloud endpoint URL\.$/, '云端接口地址无效。', 'Hindi wasto ang cloud endpoint URL.'],
  [/^Cloud endpoint redirected \(HTTP (\d+)\)/, '云端接口发生了重定向（HTTP $1）；为保护 API 密钥已拒绝跟随。请检查设置中的接口地址。', 'Nag-redirect ang cloud endpoint (HTTP $1); tinanggihang sundan ito para protektahan ang API key. Suriin ang endpoint URL sa Settings.'],
  [/^Cloud response too large/, '云端响应太大，已中止。', 'Masyadong malaki ang cloud response; itinigil ito.'],
  [/^Could not reach the cloud endpoint \((.+)\)\.$/, '无法连接云端接口（$1）。', 'Hindi maabot ang cloud endpoint ($1).'],
  [/^No cloud ASR API key is saved\./, '尚未保存云端 ASR API 密钥。请在设置中粘贴密钥——由操作系统加密保存，绝不明文。', 'Wala pang naka-save na cloud ASR API key. I-paste ang key sa Settings — naka-encrypt itong sine-save ng OS, hindi kailanman plaintext.'],
  [/^No AI image API key is saved/, null, null], // replaced by mt('imageNoKey') at source
];

function localizeMainError(msg) {
  if (typeof msg !== 'string' || !msg) return msg;
  if (PASSTHROUGH_CODES.has(msg)) return msg;
  if (uiLang === 'en') return msg;
  for (const [re, zh, fil] of ERROR_RULES) {
    const m = msg.match(re);
    if (m) {
      if (!zh) return msg;
      let out = uiLang === 'fil' ? fil : zh;
      m.forEach((g, i) => { if (i > 0) out = out.split(`$${i}`).join(g); });
      return out;
    }
  }
  return msg;
}

module.exports = { STRINGS, setUiLang, getUiLang, mt, localizeMainError };
