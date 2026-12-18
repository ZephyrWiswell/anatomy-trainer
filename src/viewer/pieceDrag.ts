export const TAP_SLOP_PX = 6;

export function isTap(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) < TAP_SLOP_PX;
}

/** True once the pointer has moved far enough from where it went down that it's a drag, not a tap. */
export function pastSlop(startX: number, startY: number, x: number, y: number): boolean {
  return !isTap(x - startX, y - startY);
}

/** Trackball spin: dragging across the whole view turns the piece once. */
export function spinAngles(dx: number, dy: number, viewWidth: number): { yaw: number; pitch: number } {
  const perPx = (2 * Math.PI) / Math.max(1, viewWidth);
  return { yaw: dx * perPx, pitch: dy * perPx };
}

/** World distance along the camera's right/up axes that keeps a piece at `depth` under the pointer. */
export function slideAmounts(dx: number, dy: number, viewHeight: number, fovDeg: number, depth: number): { right: number; up: number } {
  const perPx = (2 * depth * Math.tan((fovDeg * Math.PI) / 360)) / Math.max(1, viewHeight);
  return { right: dx * perPx, up: -dy * perPx };
}

export type DragMode = 'move' | 'spin';

export interface PieceDragHost {
  /** True when a drag starting here should move the selected piece rather than turn the view. */
  canDrag(x: number, y: number): boolean;
  tap(x: number, y: number): void;
  slide(dx: number, dy: number): void;
  spin(dx: number, dy: number): void;
}

/**
 * Pointer handling for the whole-body view. Listens on the container in the capture phase, so it sees
 * presses before OrbitControls on the canvas does: a press on the selected piece is kept from reaching
 * OrbitControls (the view doesn't turn), every other press passes through untouched. Taps are
 * recognised either way. A right-button drag always spins.
 */
export class PieceDrag {
  mode: DragMode = 'move';
  private readonly pointers = new Set<number>();
  private tapStart: { x: number; y: number } | null = null;
  // `x`/`y` are the last pointer position; `active` turns on once the pointer passes the tap slop.
  private drag: { id: number; startX: number; startY: number; x: number; y: number; mode: DragMode; active: boolean } | null = null;

  private readonly container: HTMLElement;
  private readonly surface: HTMLElement;
  private readonly host: PieceDragHost;

  constructor(container: HTMLElement, surface: HTMLElement, host: PieceDragHost) {
    this.container = container;
    this.surface = surface;
    this.host = host;
    container.addEventListener('pointerdown', this.onDown, true);
    container.addEventListener('pointermove', this.onMove, true);
    container.addEventListener('pointerup', this.onUp, true);
    container.addEventListener('pointercancel', this.onUp, true);
    surface.addEventListener('contextmenu', this.onContextMenu);
  }

  dispose(): void {
    this.container.removeEventListener('pointerdown', this.onDown, true);
    this.container.removeEventListener('pointermove', this.onMove, true);
    this.container.removeEventListener('pointerup', this.onUp, true);
    this.container.removeEventListener('pointercancel', this.onUp, true);
    this.surface.removeEventListener('contextmenu', this.onContextMenu);
  }

  private readonly onContextMenu = (e: Event) => e.preventDefault();

  private readonly onDown = (e: PointerEvent) => {
    if (e.target !== this.surface) return; // the name label and buttons work as normal
    if (e.isPrimary && this.pointers.size > 0 && !this.drag) {
      // A release we never saw would otherwise leave a stale pointer here and disable taps.
      this.pointers.clear();
      this.tapStart = null;
    }
    this.pointers.add(e.pointerId);
    if (this.pointers.size > 1) {
      this.tapStart = null; // a pinch is never a tap
      if (this.drag) {
        // A finger is holding a piece: keep the second one from reaching OrbitControls and turning the view.
        e.stopPropagation();
        e.preventDefault();
      }
      return;
    }
    this.tapStart = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
    const spin = e.button === 2;
    if ((e.button === 0 || spin) && this.host.canDrag(e.clientX, e.clientY)) {
      e.stopPropagation();
      e.preventDefault();
      this.drag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, mode: spin ? 'spin' : this.mode, active: false };
      this.container.setPointerCapture(e.pointerId);
    }
  };

  private readonly onMove = (e: PointerEvent) => {
    const drag = this.drag;
    if (!drag) return;
    if (drag.id !== e.pointerId) {
      if (this.pointers.has(e.pointerId)) e.stopPropagation(); // the extra finger of a pinch
      return;
    }
    e.stopPropagation();
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    // A press that hasn't moved past the tap slop moves nothing (finger jitter on a re-tap).
    if (!drag.active) {
      if (!pastSlop(drag.startX, drag.startY, e.clientX, e.clientY)) return;
      drag.active = true;
    }
    if (drag.mode === 'spin') this.host.spin(dx, dy);
    else this.host.slide(dx, dy);
  };

  private readonly onUp = (e: PointerEvent) => {
    if (!this.pointers.has(e.pointerId)) return;
    const start = this.tapStart;
    const tap = e.type === 'pointerup' && this.pointers.size === 1 && start !== null && isTap(e.clientX - start.x, e.clientY - start.y);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0) this.tapStart = null;
    if (this.drag?.id === e.pointerId) {
      e.stopPropagation();
      if (this.container.hasPointerCapture(e.pointerId)) this.container.releasePointerCapture(e.pointerId);
      this.drag = null;
    }
    if (tap) this.host.tap(e.clientX, e.clientY);
  };
}
