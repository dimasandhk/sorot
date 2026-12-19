// One Vercel Function for every /api route, so the site and its API are served
// from the same deployment. `vercel dev` and `vercel --prod` pick this up.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApi } from '../server/api.ts';
import { apiOptions } from '../server/env.ts';

const api = createApi(apiOptions());

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  // createApi expects the full path with the /api prefix.
  const url = req.url ?? '/';
  if (!url.startsWith('/api/')) req.url = `/api${url.startsWith('/') ? '' : '/'}${url}`;
  if (await api(req, res)) return;
  res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'not_found' }));
}
