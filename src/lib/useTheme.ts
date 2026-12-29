import { useEffect } from 'react';
import { usePersistentState } from './usePersistentState';

export type Theme = 'dark' | 'light';

// The site is made for the dark; light is one click away and sticks.
export function useTheme() {
  const [theme, setTheme] = usePersistentState<Theme>('ui.look', 'dark');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    // keep the browser chrome (mobile address bar) matching
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f6f7f5' : '#0b0e0d');
  }, [theme]);

  const toggle = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  return { theme, toggle };
}
