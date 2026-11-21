// Keyboard / mouse / wheel input with tiny action hooks.
export class Input {
  constructor(dom) {
    this.dom = dom;
    this.keys = new Set();
    this.wheel = 0;
    this.dx = 0;
    this.dy = 0;
    this.dragging = false;
    this.pointerLocked = false;
    this.sensitivity = 1;
    this.actions = {};

    const isEditable = (el) =>
      el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');

    window.addEventListener('keydown', (e) => {
      if (isEditable(e.target)) return;
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Tab') this.actions.togglePanel?.();
      else if (e.code === 'KeyV') this.actions.deploy?.();
      else if (e.code === 'KeyM') this.actions.mute?.();
      else if (e.code === 'Escape') this.actions.escape?.();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    dom.addEventListener('pointerdown', (e) => {
      if (e.button === 2 || e.button === 1 || e.button === 0) {
        this.dragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
      this.actions.pointerDown?.(e);
    });
    window.addEventListener('pointerup', () => { this.dragging = false; });
    window.addEventListener('pointermove', (e) => {
      if (this.pointerLocked) {
        this.dx += e.movementX || 0;
        this.dy += e.movementY || 0;
      } else if (this.dragging) {
        this.dx += e.clientX - this.lastX;
        this.dy += e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
    });

    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.wheel += e.deltaY;
    }, { passive: false });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === dom;
      this.actions.pointerLockChange?.(this.pointerLocked);
    });
    document.addEventListener('pointerlockerror', () => {
      this.pointerLocked = false;
    });
  }

  has(code) { return this.keys.has(code); }
  takeWheel() { const w = this.wheel; this.wheel = 0; return w; }
  takeMouse() {
    const d = { x: this.dx, y: this.dy };
    this.dx = 0; this.dy = 0;
    return d;
  }
  requestLock() {
    if (document.pointerLockElement === this.dom) return;
    try {
      const p = this.dom.requestPointerLock?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
  }
  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock?.();
  }
}
