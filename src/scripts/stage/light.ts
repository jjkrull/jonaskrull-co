/**
 * The light's look, fixed. These are the values settled on in the preview's
 * slider panel (B7, 10.12.2026); the panel itself is gone.
 *
 * Read by follow-spot.ts (the beam over the page), rig.ts (the spot in the
 * hero scene) and reel/morph.ts (the spot the reel carries).
 */
export const LIGHT = {
  /** Beam cross-section: 0 soft gauss … 1 plateau with a firm edge */
  beamEdge: 0.55,
  /** Beam width where it meets the spot, × the spot radius */
  beamWidth: 1,
  beamGain: 1.1,
  /** Haze streaks in the beam: strength and drift speed */
  haze: 0.8,
  hazeSpeed: 1,
  /** The spot on the page: size in ball radii, edge 0 hard … 1 soft */
  spotSize: 1.3,
  spotSoft: 0.6,
  /** Halo round the moving head's lens */
  halo: 0.35,
  haloSize: 0.55,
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
