// Vidy embeds a click-through ad script that opens a new tab. Sandboxing the
// iframe stops it, but Vidy detects the sandbox and shows an error instead of
// playing. So we serve its page through our own origin, inject the provider's
// URL as the base, and skip the ad script as it is added to the DOM.
import type { EmbedOptions } from './embed.ts';
import { HttpError } from './upstream.ts';

export function embedProxyOrigins(embed: EmbedOptions | null | undefined): Set<string> {
  const origins = new Set<string>();
  const add = (url: URL): void => {
    origins.add(url.origin);
    if (!url.hostname.startsWith('www.') && !/^[\d.]+$/.test(url.hostname) && url.hostname !== 'localhost') {
      const www = new URL(url.href);
      www.hostname = `www.${url.hostname}`;
      origins.add(www.origin);
    }
  };
  for (const template of Object.values(embed?.templates ?? {})) {
    if (!template) continue;
    try {
      const url = new URL(template);
      if (url.protocol === 'https:' || url.protocol === 'http:') add(url);
    } catch { /* ignore a bad template */ }
  }
  // Vidy serves its data and streams from these two hosts.
  if ([...origins].some((o) => new URL(o).hostname.endsWith('vidy.st'))) {
    origins.add('https://api.wecollege.net');
    origins.add('https://db.wecollege.net');
  }
  return origins;
}

export function isAllowedEmbedUrl(value: string, origins: Set<string>): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password && origins.has(url.origin);
  } catch {
    return false;
  }
}

/** Any public http(s) URL the provider's player may fetch (streams, subtitles, thumbs). */
export function isProxyableUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.startsWith('[')) return false;
    const ip = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (ip) {
      const [a, b] = [Number(ip[1]), Number(ip[2])];
      if (ip.slice(1).some((n) => Number(n) > 255)) return false;
      if (a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchEmbedPage(url: string, timeoutMs = 12_000): Promise<{ html: string; origin: string }> {
  let res: Response | null = null;
  let last: unknown;
  // One retry covers a cold DNS/TLS handshake or a transient provider timeout.
  for (let attempt = 0; attempt < 2 && !res; attempt++) {
    if (attempt) await wait(300);
    try {
      res = await fetch(url, {
        redirect: 'follow',
        headers: {
          accept: 'text/html,application/xhtml+xml',
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      last = e;
    }
  }
  if (!res) {
    console.warn('[embed] provider unreachable:', last instanceof Error ? last.message : last);
    throw new HttpError(504, 'upstream_unreachable', 'Embed provider did not respond');
  }
  if (!res.ok) throw new HttpError(502, 'upstream_error', `Embed provider answered ${res.status}`);
  const html = await res.text();
  let origin: string;
  try { origin = new URL(res.url || url).origin; } catch { origin = new URL(url).origin; }
  return { html, origin };
}

// Runs before the provider's scripts. The base makes its root-relative assets
// load from the provider while the document itself stays same-origin with us.
// The history patch lets Next.js's router accept that base URL.
const INJECTED_SCRIPT = String.raw`(function () {
  var append = Node.prototype.appendChild;
  Node.prototype.appendChild = function (child) {
    try {
      if (child && child.tagName === 'SCRIPT' && (child.id === 'adpfton' || (child.src && /\/scripts\/vidy\.js(?:[?#]|$)/.test(child.src)))) return child;
    } catch (e) {}
    return append.call(this, child);
  };
  ['replaceState', 'pushState'].forEach(function (key) {
    var original = history[key];
    history[key] = function (state, title, url) {
      try { return original.call(this, state, title, url); }
      catch (e) {
        if (url == null) throw e;
        var x = new URL(String(url), location.href);
        return original.call(this, state, title, location.origin + x.pathname + x.search + x.hash);
      }
    };
  });
  var provider = new URL(document.baseURI).origin;
  function proxied(url) {
    return location.origin + '/api/embed/request?url=' + encodeURIComponent(url) + '&ref=' + encodeURIComponent(provider);
  }
  function shouldProxy(full) {
    try { return /^https?:/i.test(full) && new URL(full).origin !== location.origin; } catch (e) { return false; }
  }
  var nativeFetch = window.fetch;
  window.fetch = function (input, init) {
    try {
      var url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      var full = url ? new URL(url, document.baseURI).href : '';
      if (shouldProxy(full)) {
        if (typeof input === 'string' || input instanceof URL) return nativeFetch.call(window, proxied(full), init);
        return nativeFetch.call(window, new Request(proxied(full), input), init);
      }
    } catch (e) {}
    return nativeFetch.apply(window, arguments);
  };
  var nativeOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    var args = [].slice.call(arguments);
    try {
      var text = String(url);
      var full = new URL(text, document.baseURI).href;
      if (shouldProxy(full)) args[1] = proxied(full);
    } catch (e) {}
    return nativeOpen.apply(this, args);
  };
})();`;

export function injectEmbed(html: string, origin: string): string {
  const base = new URL('/', origin).href.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const inject = `<base href="${base}"><script>${INJECTED_SCRIPT}</script>`;
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (m) => m + inject);
  return inject + html;
}
