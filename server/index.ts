// Production server: API, your own media, and the built app.
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApi } from './api.ts';
import { apiOptions, loadEnv, ROOT } from './env.ts';
import { sendFile } from './static.ts';

loadEnv();
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const api = createApi(apiOptions());
const port = Number(process.env.PORT) || 4173;
const host = process.env.HOST || '127.0.0.1';

// Paths the app knows. Anything else gets a real 404 status, not a 200.
const APP = /^\/(|free|movie|tv|anime|search|list|history|calendar|trailers|settings|embed-builder|title\/(free|movie|tv|anime)\/[\w-]+|(watch|embed)\/(free|movie|tv|anime)\/[\w-]+(\/\d+\/\d+)?)\/?$/;

const PAGE_HEADERS = {
  'cache-control': 'no-cache',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

createServer(async (req, res) => {
  try {
    if (await api(req, res)) return;
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405, { allow: 'GET, HEAD' }).end();
    if (path.startsWith('/media/')) {
      if (await sendFile(req, res, `${ROOT}media`, path.slice(7), { 'cache-control': 'private, max-age=3600' })) return;
      return void res.writeHead(404).end('Not found');
    }
    const longLived = path.startsWith('/assets/');
    if (path !== '/' && path !== '/index.html' && (await sendFile(req, res, dist, path, { 'cache-control': longLived ? 'public, max-age=31536000, immutable' : 'public, max-age=3600' }))) return;
    if (longLived || /\.\w+$/.test(path)) return void res.writeHead(404).end('Not found');
    // Only the embed player may be framed by other sites.
    const framing: Record<string, string> = path.startsWith('/embed/') ? {} : { 'content-security-policy': "frame-ancestors 'self'" };
    if (!APP.test(path)) res.statusCode = 404;
    const status = res.statusCode;
    const write = res.writeHead.bind(res);
    res.writeHead = ((code: number, headers: Record<string, string>) => write(code === 200 ? status : code, headers)) as typeof res.writeHead;
    if (!(await sendFile(req, res, dist, 'index.html', { ...PAGE_HEADERS, ...framing }))) write(503).end('Run "npm run build" first.');
  } catch (e) {
    console.error('[server]', e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}).listen(port, host, () => console.log(`Sorot is running at http://${host === '127.0.0.1' ? 'localhost' : host}:${port}`));
