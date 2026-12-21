import type { CapacitorConfig } from '@capacitor/cli';

/**
 * appId 与桌面版一致（ph.aitalking.editor）：桌面版不在移动应用商店上架，
 * 同一 id 便于将来统一品牌/深链；若将来要与另一款移动应用并存再改 .mobile 后缀。
 */
const config: CapacitorConfig = {
  appId: 'ph.aitalking.editor',
  appName: '菲律宾AI真人口播剪辑',
  webDir: 'dist',
  backgroundColor: '#141826',
  server: {
    // Android WebView 用 https scheme，避免 file:// 下的媒体/存储限制。
    androidScheme: 'https',
  },
  android: {
    // 不允许混合内容；应用本身不联网上传（见 README 权限说明）。
    allowMixedContent: false,
  },
  ios: {
    contentInset: 'automatic',
  },
};

export default config;
