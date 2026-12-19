// The embed player's message API, for pages that show it in an iframe.
//   parent -> player: { target: 'sorot', action: 'seek', value: 90 }
//   player -> parent: { source: 'sorot', event: 'timeupdate', state: {...} }
export const ACTIONS = ['play', 'pause', 'togglePlay', 'restart', 'seek', 'seekBy', 'setVolume', 'mute', 'unmute', 'setSpeed', 'setSource', 'setSubtitle', 'setEpisode', 'nextEpisode', 'prevEpisode', 'getState'] as const;
export type Action = (typeof ACTIONS)[number];
export type Command = { action: Action; value?: number | string; season?: number; episode?: number };

const NUMERIC: Partial<Record<Action, [number, number]>> = { seek: [0, 864_000], seekBy: [-864_000, 864_000], setVolume: [0, 1], setSpeed: [0.25, 3] };

export function parseCommand(data: unknown): Command | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.target !== 'sorot' || !ACTIONS.includes(d.action as Action)) return null;
  const action = d.action as Action;
  const range = NUMERIC[action];
  if (range) {
    const v = d.value;
    return typeof v === 'number' && v >= range[0] && v <= range[1] ? { action, value: v } : null;
  }
  if (action === 'setSource' || action === 'setSubtitle') return typeof d.value === 'string' && d.value.length < 100 ? { action, value: d.value } : null;
  if (action === 'setEpisode') {
    const s = d.season ?? 1;
    return Number.isInteger(s) && Number.isInteger(d.episode) && (d.episode as number) > 0 ? { action, season: s as number, episode: d.episode as number } : null;
  }
  return { action };
}
