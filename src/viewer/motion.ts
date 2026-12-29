const SPIN_KEY = 'anatomy-trainer.spin';

export const prefersLessMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Whether the 3D views turn on their own: the student's choice, or off when the device asks for less motion. */
export function spinOn(): boolean {
  try {
    const saved = localStorage.getItem(SPIN_KEY);
    if (saved !== null) return saved === '1';
  } catch {
    // storage blocked: use the device's preference
  }
  return !prefersLessMotion();
}

export function saveSpin(on: boolean): void {
  try {
    localStorage.setItem(SPIN_KEY, on ? '1' : '0');
  } catch {
    // storage blocked: the choice lasts for this session
  }
}
