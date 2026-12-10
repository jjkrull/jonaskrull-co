/**
 * The light's look, fixed. These are the values settled on in the preview's
 * slider panel (B7, retuned 10.12.2026); the panel itself is gone.
 *
 * Read by follow-spot.ts (the beam over the page), rig.ts (the spot in the
 * hero scene) and reel/morph.ts (the spot the reel carries).
 */
export const LIGHT = {
  /** Beam cross-section: 0 soft gauss … 1 plateau with a firm edge */
  beamEdge: 0.96,
  /** Beam width where it meets the spot, × the spot radius */
  beamWidth: 1.56,
  beamGain: 2.42,
  /** Haze streaks in the beam: strength and drift speed */
  haze: 1.14,
  hazeSpeed: 4,
  /** The spot on the page: size in ball radii, edge 0 hard … 1 soft */
  spotSize: 1.55,
  spotSoft: 0.2,
  /** Halo round the moving head's lens */
  halo: 0,
  haloSize: 0.2,
} as const;

/** Shared between the hero scene, the reel and the beam, once per frame. */
declare global {
  interface Window {
    /** Where the reel draws the spot (viewport px), null while it draws none. */
    __stageBall?: { x: number; y: number; r: number; shape: number; opacity: number; at: number } | null;
    /** The lens of the moving head under the nav (viewport px). */
    __stageHead?: { x: number; y: number };
  }
}
