import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function localBinaryB64Plugin() {
  return {
    name: 'local-binary-b64',
    enforce: 'pre' as const,
    load(id: string) {
      if (!id.endsWith('?b64')) return null;
      const cleanPath = id.slice(0, -4);
      const resolved = path.isAbsolute(cleanPath) ? cleanPath : path.resolve(__dirname, cleanPath);
      const buf = fs.readFileSync(resolved);
      return `export default ${JSON.stringify(buf.toString('base64'))};`;
    },
  };
}

function devCspRelaxPlugin() {
  return {
    name: 'dev-csp-preamble',
    apply: 'serve' as const,
    transformIndexHtml(html: string) {
      // Vite dev mode injects a small inline React Refresh preamble script in serve mode only.
      // Production build uses strict script-src 'self' 'wasm-unsafe-eval' with zero inline scripts.
      return html.replace(
        "script-src 'self' 'wasm-unsafe-eval';",
        "script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline';",
      );
    },
  };
}

export default defineConfig(() => {
  return {
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    plugins: [
      localBinaryB64Plugin(),
      devCspRelaxPlugin(),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'assets/fonts/JetBrainsMono-Regular.ttf',
          'assets/fonts/JetBrainsMono-Bold.ttf',
          'assets/dict/kn-freq.gz',
        ],
        manifest: {
          id: '/',
          name: 'silo-book — Private Offline Document Editor',
          short_name: 'silo-book',
          description:
            'Private offline document editor with instant screen hiding, local password lock, and Word, PDF, Markdown, and Text downloads.',
          theme_color: '#0F172A',
          background_color: '#F8FAFC',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,ttf,wasm,gz}'],
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          navigateFallback: '/index.html',
        },
        devOptions: {
          enabled: false,
        },
      }),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    worker: {
      format: 'es' as const,
      plugins: () => [localBinaryB64Plugin()],
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
