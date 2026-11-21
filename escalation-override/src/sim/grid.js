/**
 * Uniform spatial hash for units. Two resolutions are used: a coarse grid for
 * target acquisition and a fine grid for crowd separation.
 */
export class UnitGrid {
  constructor(half, cellSize, capacity) {
    this.cell = cellSize;
    this.half = half;
    this.dim = Math.ceil((half * 2) / cellSize) + 1;
    this.cells = this.dim * this.dim;
    this.head = new Int32Array(this.cells).fill(-1);
    this.next = new Int32Array(capacity);
    this.counts = new Uint16Array(this.cells);
  }

  cellIndex(x, z) {
    let cx = ((x + this.half) / this.cell) | 0;
    let cz = ((z + this.half) / this.cell) | 0;
    if (cx < 0) cx = 0; else if (cx >= this.dim) cx = this.dim - 1;
    if (cz < 0) cz = 0; else if (cz >= this.dim) cz = this.dim - 1;
    return cz * this.dim + cx;
  }

  rebuild(units, faction = -1) {
    this.head.fill(-1);
    this.counts.fill(0);
    const px = units.px, pz = units.pz, flags = units.flags;
    const fac = units.faction;
    const n = units.usedMax;
    for (let i = 0; i < n; i++) {
      if (!(flags[i] & 1)) continue;
      if (faction >= 0 && fac[i] !== faction) continue;
      const c = this.cellIndex(px[i], pz[i]);
      this.next[i] = this.head[c];
      this.head[c] = i;
      if (this.counts[c] < 65000) this.counts[c]++;
    }
  }

  /**
   * Visit every unit whose cell intersects the square around (x,z,r).
   * Callback receives a unit index. Returning true stops iteration early.
   */
  query(x, z, r, cb) {
    const cell = this.cell;
    let cx0 = (((x - r) + this.half) / cell) | 0;
    let cx1 = (((x + r) + this.half) / cell) | 0;
    let cz0 = (((z - r) + this.half) / cell) | 0;
    let cz1 = (((z + r) + this.half) / cell) | 0;
    if (cx0 < 0) cx0 = 0;
    if (cz0 < 0) cz0 = 0;
    if (cx1 >= this.dim) cx1 = this.dim - 1;
    if (cz1 >= this.dim) cz1 = this.dim - 1;
    const dim = this.dim;
    const head = this.head;
    const next = this.next;
    for (let cz = cz0; cz <= cz1; cz++) {
      const row = cz * dim;
      for (let cx = cx0; cx <= cx1; cx++) {
        let i = head[row + cx];
        while (i >= 0) {
          const ni = next[i];
          if (cb(i) === true) return;
          i = ni;
        }
      }
    }
  }
}
