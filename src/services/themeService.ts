export type AppThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'sada_hisab_theme_v1';

export function getAppTheme(): AppThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export function applyAppTheme(mode: AppThemeMode): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (mode === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
    }
    const metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme) {
      metaTheme.setAttribute('content', mode === 'dark' ? '#090d16' : '#F6F8FB');
    }
    window.dispatchEvent(new CustomEvent('sada-theme-change', { detail: mode }));
  }
}

export function toggleAppTheme(): AppThemeMode {
  const next: AppThemeMode = getAppTheme() === 'dark' ? 'light' : 'dark';
  applyAppTheme(next);
  return next;
}
