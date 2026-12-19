import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { createApi } from './server/api.ts';
import { apiOptions, loadEnv, ROOT } from './server/env.ts';
import { sendFile } from './server/static.ts';

/** Runs the API inside the dev server, so `npm run dev` is the only command needed. */
function sorotApi(): Plugin {
  return {
    name: 'sorot-api',
    configureServer(server) {
      loadEnv();
      const api = createApi(apiOptions());
      server.middlewares.use(async (req, res, next) => {
        try {
          if (await api(req, res)) return;
          const path = new URL(req.url ?? '/', 'http://localhost').pathname;
          if (path.startsWith('/media/')) {
            if (await sendFile(req, res, `${ROOT}media`, path.slice(7))) return;
            return void res.writeHead(404).end('Not found');
          }
          next();
        } catch (e) {
          next(e);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), sorotApi()],
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022', sourcemap: false },
});
