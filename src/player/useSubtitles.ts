import { useEffect, useState, type RefObject } from 'react';
import type { Subtitle } from '../../shared/types.ts';
import { setSetting, settings } from '../lib/store.ts';
import { parseCues, type Cue } from './cues.ts';

export interface SubtitleChoice { id: string; label: string; lang: string; url?: string; cues?: Cue[] }

/** Loads, times and exposes the current subtitle line. Drawn by the player itself, so size and delay can change. */
export function useSubtitles(video: RefObject<HTMLVideoElement | null>, attempt: number, offered: Subtitle[]) {
  const [local, setLocal] = useState<SubtitleChoice[]>([]);
  const choices: SubtitleChoice[] = [...offered.map((s) => ({ id: s.url, label: s.label, lang: s.lang, url: s.url })), ...local];
  const [chosen, setChosen] = useState(() => offered.find((s) => s.lang === settings.get().subtitleLang)?.url ?? '');
  const [cues, setCues] = useState<Cue[]>([]);
  const [delay, setDelay] = useState(0);
  const [line, setLine] = useState('');
  const [error, setError] = useState<'bad' | 'failed' | null>(null);

  const current = choices.find((c) => c.id === chosen);
  const url = current?.url;
  const ownCues = current?.cues;
  useEffect(() => {
    setError(null);
    if (ownCues) { setCues(ownCues); return; }
    setCues([]);
    if (!url) return;
    const abort = new AbortController();
    fetch(url, { signal: abort.signal }).then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      const parsed = parseCues(await r.text());
      if (!parsed.length) throw new Error('empty');
      setCues(parsed);
    }).catch(() => { if (!abort.signal.aborted) setError('failed'); });
    return () => abort.abort();
  }, [url, ownCues]);

  // A hidden "metadata" track lets the browser do the timing.
  useEffect(() => {
    setLine('');
    const v = video.current;
    if (!v || !cues.length) return;
    const track = v.textTracks[0] ?? v.addTextTrack('metadata', 'sorot');
    track.mode = 'hidden';
    for (const c of cues) {
      const start = Math.max(0, c.start + delay);
      const end = c.end + delay;
      if (end > start) track.addCue(new VTTCue(start, end, c.text));
    }
    const show = (): void => setLine([...(track.activeCues ?? [])].map((c) => (c as VTTCue).text).join('\n'));
    track.addEventListener('cuechange', show);
    show();
    return () => {
      track.removeEventListener('cuechange', show);
      for (const c of [...(track.cues ?? [])]) track.removeCue(c);
    };
  }, [video, attempt, cues, delay]);

  return {
    choices, chosen, line, delay, error, setDelay,
    choose(id: string): void {
      setChosen(id);
      const lang = choices.find((c) => c.id === id)?.lang;
      if (id === '' || lang) setSetting({ subtitleLang: lang ?? '' });
    },
    async addFile(file: File): Promise<void> {
      const parsed = file.size < 5_000_000 ? parseCues(await file.text()) : [];
      if (!parsed.length) { setError('bad'); return; }
      const choice: SubtitleChoice = { id: `local-${local.length}`, label: file.name, lang: '', cues: parsed };
      setLocal((l) => [...l, choice]);
      setChosen(choice.id);
    },
  };
}
