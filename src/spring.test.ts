import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Spring } from './spring.ts';

test('spring settles on its target, and a critically damped one never overshoots', () => {
  const bouncy = new Spring(0, 120, 8);
  const smooth = new Spring(0, 100, 20);
  bouncy.target = smooth.target = 10;
  let max = 0;
  for (let i = 0; i < 240; i++) {
    bouncy.step(1 / 60);
    max = Math.max(max, smooth.step(1 / 60));
  }
  assert.ok(Math.abs(bouncy.x - 10) < 0.01 && Math.abs(smooth.x - 10) < 0.01);
  assert.ok(max <= 10.0001);
});

test('a long frame does not blow up a stiff spring', () => {
  const s = new Spring(0, 400, 10);
  s.target = 1;
  for (let i = 0; i < 20; i++) s.step(0.25);
  assert.ok(Number.isFinite(s.x) && Math.abs(s.x - 1) < 0.05);
});
