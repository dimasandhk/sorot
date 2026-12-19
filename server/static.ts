// Serves your own videos from /media (with seeking) and, in production, the
// built app.
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t', '.m4s': 'video/iso.segment',
  '.vtt': 'text/vtt; charset=utf-8', '.srt': 'text/plain; charset=utf-8',
};

/** Parses a single byte range. Returns null when absent, 'invalid' when unsatisfiable. */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | null | 'invalid' {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start >= size || start > end ? 'invalid' : { start, end };
}

/** Sends a file from root, or returns false if it is missing or outside root. */
export async function sendFile(req: IncomingMessage, res: ServerResponse, root: string, path: string, headers: Record<string, string> = {}): Promise<boolean> {
  let file: string;
  try {
    const name = decodeURIComponent(path);
    if (name.includes('\0')) return false;
    const base = await realpath(root);
    // realpath follows links, so the check below also covers symlinks.
    file = await realpath(join(base, name));
    if (!file.startsWith(base + sep)) return false;
  } catch {
    return false;
  }
  const info = await stat(file);
  const type = TYPES[extname(file).toLowerCase()];
  if (!info.isFile() || !type) return false;
  const range = parseRange(req.headers.range, info.size);
  const common = { 'content-type': type, 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff', ...headers };
  if (range === 'invalid') {
    res.writeHead(416, { 'content-range': `bytes */${info.size}` }).end();
    return true;
  }
  if (range) res.writeHead(206, { ...common, 'content-range': `bytes ${range.start}-${range.end}/${info.size}`, 'content-length': range.end - range.start + 1 });
  else res.writeHead(200, { ...common, 'content-length': info.size });
  if (req.method === 'HEAD') { res.end(); return true; }
  const stream = createReadStream(file, range ?? undefined);
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
  return true;
}
