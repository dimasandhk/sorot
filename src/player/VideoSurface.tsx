// One <video> element playing one source. The parent gives it a new key for
// every attempt, so no state from a failed source can leak into the next one.
import type Hls from 'hls.js';
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { Source } from '../../shared/types.ts';
import { LIMITS, type FailReason } from './failover.ts';

export interface Quality { levels: { index: number; height: number }[]; set: (index: number) => void }
interface Props {
  source: Source;
  startAt: number;
  autoPlay: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  onReady: () => void;
  onBlocked: () => void;
  onFail: (reason: FailReason, at: number) => void;
  onQuality: (q: Quality | null) => void;
}

export function VideoSurface({ source, startAt, autoPlay, videoRef, onReady, onBlocked, onFail, onQuality }: Props) {
  const el = useRef<HTMLVideoElement>(null);
  const cb = useRef({ onReady, onBlocked, onFail, onQuality });
  cb.current = { onReady, onBlocked, onFail, onQuality };
  const start = useRef({ startAt, autoPlay });
  const attach = useCallback((node: HTMLVideoElement | null) => { el.current = node; videoRef.current = node; }, [videoRef]);

  useEffect(() => {
    const video = el.current!;
    let hls: Hls | null = null;
    let over = false;
    let ready = false;
    let lastTime = start.current.startAt;
    let frozenSince = 0;

    const fail = (reason: FailReason): void => {
      if (over) return;
      over = true;
      cb.current.onFail(reason, lastTime);
    };
    const onLoaded = (): void => {
      if (ready || over) return;
      ready = true;
      clearTimeout(startTimer);
      const { startAt: at, autoPlay: auto } = start.current;
      if (at > 0) video.currentTime = Number.isFinite(video.duration) ? Math.min(at, Math.max(0, video.duration - 5)) : at;
      cb.current.onReady();
      if (auto) video.play().catch((e: unknown) => { if ((e as DOMException).name === 'NotAllowedError') cb.current.onBlocked(); });
    };
    const onTime = (): void => { if (ready) lastTime = video.currentTime; frozenSince = 0; };
    const onError = (): void => {
      if (hls) return; // hls.js reports its own errors
      const code = video.error?.code;
      fail(code === MediaError.MEDIA_ERR_DECODE ? 'decode' : code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED ? (navigator.onLine ? 'unsupported' : 'network') : 'network');
    };
    const startTimer = setTimeout(() => fail('timeout'), LIMITS.startMs);
    // Frozen while it should be playing: not paused, not ended, time not moving.
    const watchdog = setInterval(() => {
      if (!ready || video.paused || video.ended || document.hidden) { frozenSince = 0; return; }
      if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) { frozenSince = 0; return; }
      frozenSince ||= Date.now();
      if (Date.now() - frozenSince > LIMITS.stallMs) fail('stalled');
    }, 1000);

    video.addEventListener('loadeddata', onLoaded);
    video.addEventListener('timeupdate', onTime);
    video.addEventListener('error', onError);

    const nativeHls = video.canPlayType('application/vnd.apple.mpegurl') !== '';
    if (source.type === 'mp4') video.src = source.url;
    else void import('hls.js').then(({ default: HlsLib }) => {
      if (over) return;
      if (!HlsLib.isSupported()) { if (nativeHls) video.src = source.url; else fail('unsupported'); return; }
      hls = new HlsLib({ startPosition: start.current.startAt || -1, capLevelToPlayerSize: true, abrEwmaDefaultEstimate: 3_000_000 });
      let recovered = false;
      hls.on(HlsLib.Events.MANIFEST_PARSED, (_e, d) => {
        const levels = d.levels.map((l, index) => ({ index, height: l.height })).filter((l) => l.height > 0).sort((a, b) => b.height - a.height);
        cb.current.onQuality(levels.length > 1 ? { levels, set: (i) => { if (hls) hls.nextLevel = i; } } : null);
      });
      hls.on(HlsLib.Events.ERROR, (_e, d) => {
        if (!d.fatal) return;
        // One repair attempt in place, then hand over to the next source.
        if (d.type === HlsLib.ErrorTypes.MEDIA_ERROR && !recovered) { recovered = true; hls?.recoverMediaError(); return; }
        fail(d.type === HlsLib.ErrorTypes.MEDIA_ERROR ? 'decode' : 'network');
      });
      hls.loadSource(source.url);
      hls.attachMedia(video);
    }, () => fail('network'));

    return () => {
      over = true;
      clearTimeout(startTimer);
      clearInterval(watchdog);
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('timeupdate', onTime);
      video.removeEventListener('error', onError);
      cb.current.onQuality(null);
      hls?.destroy();
      // Stops the download of a source we are leaving.
      video.removeAttribute('src');
      video.load();
    };
  }, [source]);

  return <video ref={attach} playsInline preload="auto" crossOrigin={source.cors ? 'anonymous' : undefined} />;
}
