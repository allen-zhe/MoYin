import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react(), {
    name: 'offline-pdf-resources',
    apply: 'build',
    generateBundle() {
      // 保留 PDF.js 约定的原始映射文件名及许可证，安装后无需网络。
      for (const folder of ['cmaps', 'standard_fonts']) {
        const dir = path.resolve('node_modules/pdfjs-dist', folder);
        for (const file of fs.readdirSync(dir)) {
          this.emitFile({ type: 'asset', fileName: 'pdfjs/' + folder + '/' + file,
            source: fs.readFileSync(path.join(dir, file)) });
        }
      }
    },
  }],
  server: { port: 5173, strictPort: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome124',
    sourcemap: false,
    chunkSizeWarningLimit: 3000,
  },
});
