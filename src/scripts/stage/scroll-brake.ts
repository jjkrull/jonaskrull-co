/**
 * Scroll brake: wheel and trackpad input is damped where the light does
 * something worth watching, so a flick of the wheel does not skip it.
 *
 * reel/morph.ts reports the stretches every frame (document px); Lenis hands
 * every wheel delta to `brake` through its virtualScroll hook
 * (smooth-scroll.ts). Touch stays native (Lenis syncTouch: false) and is not
 * braked.
 */
export type ZoneId = 'fall' | 'reise' | 'open' | 'stmt' | 'close' | 'work';
export type BrakeZone = { id: ZoneId; a: number; b: number };

/** Speed factor inside a zone is 1 − STRENGTH (0.6 → 40 % of the input). */
const STRENGTH = 0.6;

/** Zones that brake (10.12.2026: opening and closing the reel frame scroll
 *  freely; the statement card "What drives me" brakes before it leaves). */
const ACTIVE = new Set<ZoneId>(['fall', 'reise', 'stmt', 'work']);

/** Soft edges, in viewport heights. */
const RAMP = 0.06;

let zones: BrakeZone[] = [];

export function setBrakeZones(z: BrakeZone[]) {
  zones = z.filter((zone) => ACTIVE.has(zone.id));
}

function scrollPos(): number {
  return window.__lenis?.targetScroll ?? window.scrollY;
}

/** Speed factor at y: 1 outside every zone, 1 − STRENGTH inside. */
function factorAt(y: number): number {
  const ramp = Math.max(1, window.innerHeight * RAMP);
  let f = 1;
  for (const z of zones) {
    if (y <= z.a - ramp || y >= z.b + ramp) continue;
    const inA = Math.min(1, Math.max(0, (y - (z.a - ramp)) / ramp));
    const inB = Math.min(1, Math.max(0, (z.b + ramp - y) / ramp));
    const w = Math.min(inA, inB);
    f = Math.min(f, 1 - STRENGTH * w * w * (3 - 2 * w));
  }
  return f;
}

/** Lenis virtualScroll hook: damps the delta in place. */
export function brake(d: { deltaY: number }) {
  if (zones.length) d.deltaY *= factorAt(scrollPos());
}
