// ---------------------------------------------------------------------------
// COMBAT PROCESS — input & pointer lock
// ---------------------------------------------------------------------------
export class Input {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.keys = new Set();
    this.just = new Set();
    this.mouse = { left: false, right: false };
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
    this.locked = false;
    this.dragging = false;
    this.enabled = false;
    this.onLockChange = opts.onLockChange || (() => {});
    this.onPauseKey = opts.onPauseKey || (() => {});

    window.addEventListener('keydown', (e) => {
      if (e.repeat) {
        if (this.enabled && this._capture(e.code)) e.preventDefault();
        return;
      }
      this.keys.add(e.code);
      this.just.add(e.code);
      if (e.code === 'Escape') this.onPauseKey();
      if (this.enabled && this._capture(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouse.left = false;
      this.mouse.right = false;
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (this.locked) {
        this.dx += e.movementX || 0;
        this.dy += e.movementY || 0;
      } else if (this.dragging) {
        this.dx += e.movementX || 0;
        this.dy += e.movementY || 0;
      }
    });

    const down = (e) => {
      if (e.button === 0) this.mouse.left = true;
      if (e.button === 2) this.mouse.right = true;
      this.just.add('Mouse' + e.button);
      if (e.button === 0 && this.enabled) {
        if (!this.locked) {
          this.dragging = true;
          if (this.requestLock) this.requestLock();
        }
      }
      if (e.button === 2) e.preventDefault();
    };
    const up = (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
      if (e.button === 0) this.dragging = false;
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('mouseup', up);
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.wheel += Math.sign(e.deltaY);
    }, { passive: false });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      this.dragging = false;
      this.onLockChange(this.locked);
    });
    document.addEventListener('pointerlockerror', () => {
      this.locked = false;
      this.dragging = false;
      this.onLockChange(false);
    });
  }

  _capture(code) {
    return ['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyF', 'KeyP', 'Tab', 'ShiftLeft', 'ShiftRight', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].includes(code);
  }

  requestLock() {
    try {
      const p = this.canvas.requestPointerLock({ unadjustedMovement: false });
      if (p && p.catch) p.catch(() => {});
    } catch (e) {
      try { this.canvas.requestPointerLock(); } catch (e2) {}
    }
  }

  down(code) {
    return this.keys.has(code);
  }

  pressed(code) {
    return this.just.has(code);
  }

  consumeMouse() {
    const d = { dx: this.dx, dy: this.dy };
    this.dx = 0;
    this.dy = 0;
    return d;
  }

  consumeWheel() {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }

  endFrame() {
    this.just.clear();
  }
}
