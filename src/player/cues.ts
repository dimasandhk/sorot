// Reads SRT and WebVTT into plain cues.
export interface Cue { start: number; end: number; text: string }

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
const LINE = new RegExp(`^\\s*${TIME.source}\\s*-->\\s*${TIME.source}`);
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ', '&quot;': '"', '&#39;': "'", '&lrm;': '', '&rlm;': '' };
const seconds = (m: RegExpExecArray, i: number): number => Number(m[i] ?? 0) * 3600 + Number(m[i + 1]) * 60 + Number(m[i + 2]) + Number((m[i + 3] ?? '0').padEnd(3, '0')) / 1000;
/** Tags are removed, so a subtitle file can never inject markup. */
const clean = (s: string): string => s.replace(/<[^>]*>|\{\\[^}]*\}/g, '').replace(/&(?:amp|lt|gt|nbsp|quot|lrm|rlm|#39);/g, (e) => ENTITIES[e] ?? e).trim();

export function parseCues(file: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of file.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => LINE.test(l));
    if (at < 0) continue;
    const m = LINE.exec(lines[at]!)!;
    const start = seconds(m, 1);
    const end = seconds(m, 5);
    const text = clean(lines.slice(at + 1).join('\n'));
    if (text && end > start) cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}
