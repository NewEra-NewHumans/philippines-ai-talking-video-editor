import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './'：Capacitor WebView 从本地文件加载，资源必须用相对路径。
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    // 移动端 WebView 内核较新即可；es2020 兼顾旧 Android WebView。
    target: 'es2020',
    sourcemap: false,
  },
});
