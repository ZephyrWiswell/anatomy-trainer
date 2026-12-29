const LIGHT_KEY = 'anatomy-trainer.light';

/** Whether this device uses the light colors; dark is the default. */
export function lightMode(): boolean {
  try {
    return localStorage.getItem(LIGHT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setLightMode(on: boolean): void {
  localStorage.setItem(LIGHT_KEY, on ? '1' : '0');
  applyTheme();
}

export function applyTheme(): void {
  document.documentElement.dataset.theme = lightMode() ? 'light' : 'dark';
  const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (bar) bar.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}
