#!/usr/bin/env node
/**
 * 构建期生成移动端图标与启动图 PNG（文本快照推送通道带不了二进制 PNG）。
 *
 * 来源：桌面版 build/icon.svg（../../build/icon.svg）；找不到时用
 * mobile/assets/icon.svg（同一份 SVG 的副本，保证 mobile 可独立构建）。
 *
 * 生成：
 * - Android mipmap 各密度 ic_launcher.png / ic_launcher_round.png /
 *   ic_launcher_foreground.png（自适应图标前景）
 * - Android drawable* /splash.png（Capacitor 模板启动图，各密度/方向）
 * - iOS AppIcon.appiconset 全部尺寸（按 Contents.json 解析）
 * - iOS Splash.imageset 全部尺寸（按 Contents.json 解析，缺失时用默认三档）
 *
 * 用法：npm run icons   （CI 必须在 gradle / xcodebuild 之前跑）
 * 生成的 PNG 已在 mobile/.gitignore 中忽略，不要提交。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const mobileDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const candidates = [
  resolve(mobileDir, '..', 'build', 'icon.svg'), // 桌面版 build/icon.svg
  join(mobileDir, 'assets', 'icon.svg'),        // 副本兜底
];
const svgPath = candidates.find(p => existsSync(p));
if (!svgPath) {
  console.error('找不到图标 SVG：', candidates.join(' / '));
  process.exit(1);
}
const svg = readFileSync(svgPath);
const BG = { r: 0x14, g: 0x18, b: 0x26, alpha: 1 }; // 与 icon.svg 底色一致
console.log(`图标来源: ${svgPath}`);

let count = 0;
async function writePng(file, pipeline) {
  mkdirSync(dirname(file), { recursive: true });
  await pipeline.png().toFile(file);
  count++;
}

/** 方形图标：SVG 直接栅格化到目标尺寸。 */
const squareIcon = (size) =>
  sharp(svg, { density: 300 }).resize(size, size, { fit: 'cover' });

/** 启动图：深色底 + 居中图标（图标占短边 38%）。 */
async function splash(file, w, h) {
  const iconSize = Math.round(Math.min(w, h) * 0.38);
  const icon = await squareIcon(iconSize).png().toBuffer();
  await writePng(file, sharp({
    create: { width: w, height: h, channels: 4, background: BG },
  }).composite([{ input: icon, gravity: 'centre' }]));
}

/* ---------------- Android ---------------- */
const androidRes = join(mobileDir, 'android', 'app', 'src', 'main', 'res');
if (existsSync(join(mobileDir, 'android'))) {
  // 传统启动图标（48dp 基准）与自适应前景（108dp 基准）
  const densities = [
    ['mdpi', 48, 108], ['hdpi', 72, 162], ['xhdpi', 96, 216],
    ['xxhdpi', 144, 324], ['xxxhdpi', 192, 432],
  ];
  for (const [name, launcher, foreground] of densities) {
    const dir = join(androidRes, `mipmap-${name}`);
    await writePng(join(dir, 'ic_launcher.png'), squareIcon(launcher));
    await writePng(join(dir, 'ic_launcher_round.png'), squareIcon(launcher));
    await writePng(join(dir, 'ic_launcher_foreground.png'), squareIcon(foreground));
  }
  // Capacitor 模板启动图尺寸（drawable-port-*/drawable-land-*）
  const splashes = [
    ['drawable-port-mdpi', 320, 480], ['drawable-port-hdpi', 480, 800],
    ['drawable-port-xhdpi', 720, 1280], ['drawable-port-xxhdpi', 960, 1600],
    ['drawable-port-xxxhdpi', 1280, 1920],
    ['drawable-land-mdpi', 480, 320], ['drawable-land-hdpi', 800, 480],
    ['drawable-land-xhdpi', 1280, 720], ['drawable-land-xxhdpi', 1600, 960],
    ['drawable-land-xxxhdpi', 1920, 1280],
    ['drawable', 480, 320],
  ];
  for (const [dir, w, h] of splashes) {
    await splash(join(androidRes, dir, 'splash.png'), w, h);
  }
  console.log('Android 图标/启动图已生成');
} else {
  console.log('跳过 Android（android/ 工程不存在，先 npx cap add android）');
}

/* ---------------- iOS ---------------- */
const iosAssets = join(mobileDir, 'ios', 'App', 'App', 'Assets.xcassets');
if (existsSync(join(mobileDir, 'ios'))) {
  // AppIcon：按 Contents.json 的 size×scale 生成每个 filename
  const appIconDir = join(iosAssets, 'AppIcon.appiconset');
  mkdirSync(appIconDir, { recursive: true });
  const contentsPath = join(appIconDir, 'Contents.json');
  let images = [];
  if (existsSync(contentsPath)) {
    try { images = JSON.parse(readFileSync(contentsPath, 'utf8')).images ?? []; } catch { images = []; }
  }
  if (!images.length) {
    // Contents.json 缺失/为空时写标准单尺寸（1024）集，工程仍可编译
    images = [{ idiom: 'iphone', size: '1024x1024', scale: '1x', filename: 'AppIcon-512@2x.png' }];
    writeFileSync(contentsPath, JSON.stringify({
      images, info: { author: 'xcode', version: 1 },
    }, null, 2));
  }
  for (const img of images) {
    const filename = img.filename || 'AppIcon-512@2x.png';
    const pt = parseFloat(String(img.size || '1024x1024').split('x')[0]) || 1024;
    const scale = parseFloat(String(img.scale || '1x')) || 1;
    const px = Math.round(pt * scale);
    // iOS 图标不允许透明通道：铺底色后输出
    await writePng(join(appIconDir, filename),
      squareIcon(px).flatten({ background: BG }));
  }
  // Splash：按 Contents.json 生成，缺失时默认 2732x2732 三档
  const splashDir = join(iosAssets, 'Splash.imageset');
  mkdirSync(splashDir, { recursive: true });
  const splashContents = join(splashDir, 'Contents.json');
  let splashImages = [];
  if (existsSync(splashContents)) {
    try { splashImages = JSON.parse(readFileSync(splashContents, 'utf8')).images ?? []; } catch { splashImages = []; }
  }
  if (!splashImages.length) {
    splashImages = [1, 2, 3].map(s => ({
      idiom: 'universal', filename: `splash-2732x2732${s === 1 ? '' : `-${s}`}.png`, scale: `${s}x`,
    }));
    writeFileSync(splashContents, JSON.stringify({
      images: splashImages, info: { author: 'xcode', version: 1 },
    }, null, 2));
  }
  for (const img of splashImages) {
    const filename = img.filename || 'splash-2732x2732.png';
    const m = filename.match(/(\d+)x(\d+)/);
    const w = m ? Number(m[1]) : 2732;
    const h = m ? Number(m[2]) : 2732;
    await splash(join(splashDir, filename), w, h);
  }
  console.log('iOS 图标/启动图已生成');
} else {
  console.log('跳过 iOS（ios/ 工程不存在，先 npx cap add ios）');
}

console.log(`完成：共生成 ${count} 个 PNG（已 gitignore，勿提交）`);
