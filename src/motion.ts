// Read once: users with "reduce motion" skip the boot, typing, tilt and glitches
export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
