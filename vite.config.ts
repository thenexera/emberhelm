import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {readFileSync} from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

/** Puts the mark itself into index.html and the stylesheet below it, so it is on the screen before anything else has arrived. */
const markFirst: Plugin = {
  name: 'mark-first',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const mark = readFileSync(path.resolve(__dirname, 'public/emberhelm-mark.svg'), 'utf8').replace(/\n\s*/g, '');
      const [styles] = html.match(/\n *<link rel="stylesheet"[^>]*>/) ?? [''];
      return html.replace('<!-- public/emberhelm-mark.svg -->', mark).replace(styles, '').replace('\n  </body>', `${styles}\n  </body>`);
    },
  },
};

/**
 * Says that the panel's own program, which the build puts beside the pages, is not a module as the rest of the project is.
 * Otherwise PM2 imports it and swallows the error when it cannot start: the panel would be "online" and never answer.
 */
const programIsNoModule: Plugin = {
  name: 'program-is-no-module',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'package.json', source: '{ "type": "commonjs" }\n' });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), markFirst, programIsNoModule],
  build: {
    chunkSizeWarningLimit: 700,
    // The small pictures belong to pages people see later. As text inside the main script everybody would wait for them.
    assetsInlineLimit: (file: string) => (file.includes('/textures/') ? undefined : false),
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-dom/client', 'react-router-dom'],
          'vendor-icons': ['lucide-react'],
          'vendor-network': ['axios', 'socket.io-client'],
        },
      },
    },
  },
  // The source may lie on a disk that says nothing when a file changes, as in a container.
  server: { allowedHosts: ['localhost', '.sslip.io'], watch: { usePolling: true } },
});
