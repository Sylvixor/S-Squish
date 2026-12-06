// A damped spring. Every moving part chases its target with one of these, so motion stays fluid
// even when a target changes halfway through a move.
export class Spring {
  v = 0;
  x: number;
  target: number;
  k: number; // stiffness
  c: number; // damping; 2 * sqrt(k) is the fastest move without overshoot

  constructor(x: number, k = 120, c = 18) {
    this.x = this.target = x;
    this.k = k;
    this.c = c;
  }

  step(dt: number) {
    // Semi-implicit Euler in small substeps stays stable for stiff springs and long frames
    const n = Math.max(1, Math.ceil(dt * 240));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (this.k * (this.target - this.x) - this.c * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }

  snap(to = this.target) {
    this.x = this.target = to;
    this.v = 0;
  }
}
