import { useEffect } from 'react';
import { settings, useStore } from './store.ts';

/** Puts the language, theme and accent on <html>, where the CSS reads them. */
export function useAppearance(): void {
  const { lang, theme, accent } = useStore(settings);
  useEffect(() => {
    const root = document.documentElement;
    const system = matchMedia('(prefers-color-scheme: light)');
    const apply = (): void => {
      const light = theme === 'light' || (theme === 'system' && system.matches);
      root.dataset.theme = light ? 'light' : 'dark';
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', light ? '#f3f5f7' : '#12151a');
    };
    root.lang = lang;
    root.dataset.accent = accent;
    apply();
    system.addEventListener('change', apply);
    return () => system.removeEventListener('change', apply);
  }, [lang, theme, accent]);
}
