/**
 * Reel morph — the droplet that follows the scroll.
 *
 * One WebGL quad on a canvas fixed to the viewport, drawn only while there is
 * something to draw. It carries one thing through five acts, all driven by
 * scroll so every one of them plays backwards too:
 *
 *   drop      the hero's stray chrome droplet lets go of the scene and falls
 *             out of the bottom of the panel onto the headline, one
 *             squash-and-stretch bounce, and rides on the type for a beat.
 *             The path is one curve (handoff.ts) that this engine owns and
 *             publishes as window.__heroDropletArc; the hero evaluates the
 *             same curve in its own frame and draws its droplet exactly
 *             there (scripts/stage/rig.ts), so the copy drawn here beneath the
 *             panel's fade is never a frame behind it. The hero publishes
 *             where its droplet is before the release as window.__heroDroplet.
 *   travel    freed, it floats down the page with you, damped behind the
 *             scroll, ahead of it in y so the slot rises to meet it, swaying
 *             only while the page moves, into the thumbnail slot of the
 *             reel's intro copy.
 *   bloom     as the reel pins, the sphere spreads into the rounded frame —
 *             the circle's SDF blends into the box's — while the frame peels
 *             out of its slot per vertex, tilts, and opens to the full
 *             width. Inside, the chrome dissolves into a flat ink card
 *             (uPanel, --reel-card-bg): the statement card. Its words sit on
 *             the overlay and light up as the hold scrolls on, read off
 *             --reel-read, which this engine writes on the section (0..1).
 *   close     late in the hold the frame folds back into a ball at its
 *             centre, and the ball drops out of it as the stage releases.
 *   deliver   it is flung out of the frame at the "Work" heading, punches
 *             through it — the letters part for it and close behind
 *             (type-field.ts) — drops under it and blooms into the lead
 *             card from where it landed, the card's own rest picture as
 *             its surface, at which point the real card takes over and the
 *             canvas lets go. The ball is used up where the work begins.
 *
 * Everything is measured in viewport pixels each frame, so a fixed canvas can
 * draw over the hero, the gaps and the sticky stage alike. Page-anchored
 * points (the headline, the heading, the card) are handled in document
 * space and converted, so a ball resting on the headline rides with it. The
 * reel's slots are still resolved with offsetTop/offsetLeft inside the
 * stage, which ignores the copy block's own translate.
 *
 *   - Progress is damped, so the frame trails the scroll by ~100ms: that lag
 *     is the "follows you" feeling, not a bug.
 *   - The scene only renders while it can be seen inside the frame, and at
 *     half rate once the held reel is idle.
 *   - Pixel ratio capped at 2 for the frame, 1.5 for the scene.
 *
 * The caller decides whether to run it at all (reduced motion, no WebGL).
 */
import {
  Color,
  Mesh,
  NoColorSpace,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three';
import { DropletScene, STUDIO_GLSL, type ScenePalette } from './droplet-scene';
import { createTypeField, type FieldBall, type TypeField } from './type-field';
import { LIGHT } from '../stage/light';
import { type BrakeZone, setBrakeZones } from '../stage/scroll-brake';
import {
  EXIT_START,
  LAND_SIZE,
  LAND_T,
  REST_END,
  arcAt,
  copyOpacity,
  onPageAt,
  releaseAt,
  type ArcPoint,
  type DropletArc,
} from './handoff';

declare global {
  interface Window {
    /** Written by the hero each rendered frame: its stray droplet, in
     *  viewport px, and when. */
    __heroDroplet?: { x: number; y: number; r: number; at: number };
  }
}

export interface ReelMorphOptions {
  canvas: HTMLCanvasElement;
  /** The section, for state attributes the stylesheet reads. */
  root: HTMLElement;
  /** The sticky, 100vh stage the slots are laid out in. */
  stage: HTMLElement;
  /** The tall wrapper that gives the stage its scroll distance. */
  runway: HTMLElement;
  /** Where the droplet lands and the frame starts — an empty box in the copy. */
  thumb: HTMLElement;
  /** Where the frame ends — an empty box in the middle of the stage. */
  full: HTMLElement;
  /** The block that should scroll away 1:1 while the stage is pinned. */
  copy?: HTMLElement;
  /** The hero's picture panel: the droplet emerges beneath its lower edge. */
  heroPanel?: HTMLElement | null;
  /** The hero's foot block: the droplet lands on top of it if there is no
   *  baseline to land on. */
  heroFloor?: HTMLElement | null;
  /** A zero-size inline-block sat on the headline's second baseline: the
   *  surface the ball lands on. */
  heroBaseline?: HTMLElement | null;
  /** The headline itself: its letters give under the ball (type-field.ts). */
  heroHead?: HTMLElement | null;
  /** The reel's own heading, which the ball floats through on its way to
   *  the slot: its letters part for it. */
  reelHead?: HTMLElement | null;
  /** Element to read the --hero-* palette hooks from. */
  paletteScope?: HTMLElement | null;
  /** The fixed layer holding the copy and call to action on the open frame. */
  overlay?: HTMLElement | null;
  /** The "Work" heading the ball punches through (its letters part for it),
   *  and the card it becomes. */
  workHead?: HTMLElement | null;
  leadCard?: HTMLElement | null;
  /** Corner radius in CSS px. */
  radius?: number;
  /** Normalised scroll velocity, -1…1. Defaults to a scroll delta. */
  velocity?: () => number;
}

export interface ReelMorph {
  start(): void;
  stop(): void;
  destroy(): void;
  /** Current damped progress of the bloom/peel, 0…1. */
  readonly progress: number;
  /** Where the droplet is in its journey: 0 in the hero … 1 landed. */
  readonly travel: number;
}

// --- The timeline before the pin lives in handoff.ts (EXIT_*, FALL_END, REST_END).
// --- The pinned hold, as fractions of the hold distance -----------------------
/** The frame is fully open at this point of the hold. */
const OPEN_SPAN = 0.22;
/** The statement's words light up, first to last, over this stretch … */
const READ_START = 0.24;
const READ_END = 0.6;
/** The card's button comes in over this stretch, while the last quarter
 *  of the words light up, and goes again over the next, just before the
 *  frame folds (--reel-foot, Hans's choice). */
const FOOT_IN_START = 0.46;
const FOOT_IN_END = 0.54;
const FOOT_OUT_START = 0.63;
const FOOT_OUT_END = 0.67;
/** The brake on the statement card starts here (stage/scroll-brake.ts, 'stmt'). */
const STMT_BRAKE_START = 0.56;
/** … it folds back into a ball over this one … */
const CLOSE_START = 0.68;
const CLOSE_END = 0.82;
/** … and drops out from here. */
const DROP_START = 0.85;
/** Delivery ends when the lead card's centre reaches this viewport height …
 *  (0.62: the hand-over happens while the card is still coming up the
 *  screen, so nobody has to scroll on, past it, to see it finish.) */
const DELIVER_AT = 0.62;
/** … or, if that comes first, when its top is this far below the fixed nav.
 *  A tall card centred at DELIVER_AT would already have its top under the
 *  bar, so the card would never be seen open in full. */
const DELIVER_CLEAR = 24;

/** Landing radius in the slot, as a fraction of the slot's height. */
const LAND_RADIUS = 0.2;
/** The closed ball, as a fraction of the frame's height. */
const CLOSE_RADIUS = 0.11;
/** The ball just before it becomes the card, as a fraction of the card's height. */
const CARD_RADIUS = 0.2;
/** Of the delivery: when the ball meets the "Work" heading, and when it is
 *  through it. */
const PUNCH_AT = 0.5;
const PUNCH_END = 0.62;
/** Scene render target size relative to the full frame, and its DPR cap. */
const SCENE_SCALE = 0.8;
const SCENE_DPR = 1.5;

const VERT = /* glsl */ `
uniform vec4 uStart;   // x, y, w, h in viewport px, y down
uniform vec4 uEnd;
uniform float uProgress;
uniform float uVelocity;
uniform float uBend;   // px of bend at full velocity

varying vec2 vUv;

const float SPREAD = 0.38;   // how far apart the corners' timings are
const float TILT   = 0.055;  // radians, peak mid-travel

vec2 rectPoint(vec4 r, vec2 uv) {
  // PlaneGeometry uv: (0,0) bottom-left, (1,1) top-right. Viewport px is y-down.
  return vec2(r.x + r.z * uv.x, r.y + r.w * (1.0 - uv.y));
}

vec2 rotateAbout(vec2 p, vec2 c, float a) {
  float s = sin(a), k = cos(a);
  p -= c;
  return vec2(p.x * k - p.y * s, p.x * s + p.y * k) + c;
}

void main() {
  // Per-vertex delay by distance from the top-right corner, weighted toward
  // x so the right EDGE leads as a rounded front rather than the corner
  // alone spiking out. Bottom-left (0,0) trails at delay 1.
  float dx = 1.0 - uv.x;
  float dy = 1.0 - uv.y;
  float delay = sqrt(dx * dx * 0.65 + dy * dy * 0.35);
  float t0 = delay * SPREAD;
  float local = smoothstep(t0, t0 + (1.0 - SPREAD), uProgress);

  vec2 p = mix(rectPoint(uStart, uv), rectPoint(uEnd, uv), local);

  // Swing: rotate about the interpolated centre, peaking mid-travel.
  vec2 c0 = uStart.xy + uStart.zw * 0.5;
  vec2 c1 = uEnd.xy + uEnd.zw * 0.5;
  vec2 c = mix(c0, c1, uProgress);
  p = rotateAbout(p, c, -sin(local * 3.14159265) * TILT);

  // Scroll bend: the centre of the sheet leads, the sides trail. On the
  // droplet this reads as a liquid stretch.
  float across = uv.x * 2.0 - 1.0;
  p.y -= uVelocity * (1.0 - across * across) * uBend;

  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p.x, -p.y, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp float;

uniform sampler2D uMap;
uniform float uTexAspect;
uniform vec4 uStart;
uniform vec4 uEnd;
uniform float uProgress;
uniform float uRadius;
uniform float uShape;    // 0 droplet … 1 rounded frame
uniform float uMix;      // 0 chrome … 1 the picture
uniform float uFloat;    // shadow under the floating droplet
uniform float uOpacity;
uniform float uSquash;   // vertical scale of the droplet, 1 = round
uniform vec3 uDrop;      // droplet centre (viewport px) and radius
uniform float uSoft;     // half-width of the edge, px: wide in the scene's fog
uniform float uDim;      // 1 = still under the scene's vignette
uniform float uCard;     // 1 = the picture is a work card at rest
uniform vec3 uCardRest;  // grayscale, contrast, opacity of that rest look
uniform vec3 uCardBg;    // the card's own backdrop, sRGB
uniform vec3 uInk, uMid, uSilver, uBg, uBg2, uWarm, uCool;
uniform vec3 uAccent;    // the ball's own colour (--hero-accent)
uniform vec3 uPanel;     // the open frame's fill: the statement card, sRGB
uniform float uSpotSize; // the follow spot's size, in ball radii
uniform float uSpotSoft; // its edge: 0 hard … 1 soft

varying vec2 vUv;

${STUDIO_GLSL}

float roundedBox(vec2 q, vec2 b, float r) {
  vec2 d = abs(q) - b + vec2(r);
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}

// The work card's rest treatment, as the stylesheet applies it: grayscale,
// contrast, then the picture at partial opacity over the card's backdrop.
vec3 cardRest(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, vec3(luma), uCardRest.x);
  c = (c - 0.5) * uCardRest.y + 0.5;
  return mix(uCardBg, clamp(c, 0.0, 1.0), uCardRest.z);
}

void main() {
  vec2 size = mix(uStart.zw, uEnd.zw, uProgress);
  vec2 centre = mix(uStart.xy + uStart.zw * 0.5, uEnd.xy + uEnd.zw * 0.5, uProgress);
  vec2 q = (vUv - 0.5) * size;                       // local px, y up
  vec2 dc = vec2(uDrop.x - centre.x, centre.y - uDrop.y);
  float r = max(uDrop.z, 1.0);
  // Squash: shorter and wider, the same area, about its own centre.
  vec2 squash = vec2(sqrt(uSquash), 1.0 / uSquash);
  vec2 dq = (q - dc) * squash;

  // Shape: a rounded box that starts as the droplet itself — half-size r,
  // corner radius r, centred on it — and inflates into the frame: ball, then
  // pill, then the frame. Its centre slides to the frame's as it grows.
  vec2 bc = dc * (1.0 - uShape);
  vec2 bh = mix(vec2(r), size * 0.5, uShape);
  float br = mix(r, uRadius, uShape);
  vec2 qq = (q - bc) * mix(squash, vec2(1.0), uShape);
  float sd = roundedBox(qq, bh, br);
  // The spot has no hard edge; the frame it opens into does.
  float soft = mix(uSoft, max(uSoft, r * 0.04), 1.0 - uShape);
  float alpha = 1.0 - smoothstep(-soft, soft * 0.6, sd);

  // Surface: chrome, then the picture (object-fit: cover).
  float aspect = size.x / size.y;
  vec2 s = aspect > uTexAspect ? vec2(1.0, uTexAspect / aspect) : vec2(aspect / uTexAspect, 1.0);
  vec2 tuv = (vUv - 0.5) * s + 0.5;
  // The follow spot: a white plateau running out softly, like a real spot on
  // a floor; it only takes the frame's firm shape as it opens.
  float dv = length(dq) / (r * uSpotSize);
  vec3 col = mix(vec3(0.74, 0.77, 1.0), vec3(0.98, 0.98, 1.0), 1.0 - smoothstep(0.15, 1.05, dv));
  float spot = (1.0 - smoothstep(mix(0.85, 0.2, uSpotSoft), mix(1.02, 1.3, uSpotSoft), dv)) * 0.92;
  alpha = mix(spot, alpha, smoothstep(0.0, 0.35, uShape));
  if (uMix > 0.001) {
    // The lead card shows its own picture; the open frame is the flat card.
    vec3 pic = uCard > 0.5 ? cardRest(texture2D(uMap, tuv).rgb) : uPanel;
    // The light that opened it stays as a glow at the top of the card.
    if (uCard < 0.5) { vec2 g = (vUv - vec2(0.5, 1.05)) * vec2(1.3, 2.0); pic += uAccent * 0.07 * exp(-dot(g, g) * 2.5) * uShape; }
    col = mix(col, pic, uMix);
  }

  // Light casts no shadow and needs no halo: the beam above the page
  // (stage/follow-spot.ts) carries the glow.
  float a = alpha * uOpacity;
  gl_FragColor = vec4(col * a, a);
}
`;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const damp = (a: number, b: number, lambda: number, dt: number) =>
  a + (b - a) * (1 - Math.exp(-lambda * dt));

/** Box of `el` in `stage` space, ignoring transforms on anything between. */
function offsetRect(el: HTMLElement, stage: HTMLElement, out: Vector4) {
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = el;
  while (node && node !== stage) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  out.set(x, y, el.offsetWidth, el.offsetHeight);
}

/** Resolve a CSS colour expression to a linear Color, the way the hero does. */
function makeColorReader(scope: HTMLElement) {
  const probe = document.createElement('span');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return (expr: string, fallback: string, linear = true) => {
    try {
      if (!ctx) throw new Error('no 2d context');
      probe.style.color = expr;
      scope.appendChild(probe);
      const computed = getComputedStyle(probe).color;
      probe.remove();
      ctx.fillStyle = computed;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      const c = new Color(r / 255, g / 255, b / 255);
      return linear ? c.convertSRGBToLinear() : c;
    } catch {
      probe.remove();
      const c = new Color(fallback);
      return linear ? c.convertSRGBToLinear() : c;
    }
  };
}

function readPalette(read: ReturnType<typeof makeColorReader>): ScenePalette & { accent: Color } {
  return {
    accent: read('var(--hero-accent, #7c3aed)', '#7c3aed'),
    ink: read('var(--hero-ink, var(--color-foreground))', '#0c1016'),
    mid: read('var(--hero-mid, var(--gray-500))', '#7a7f86'),
    silver: read('var(--hero-chrome, var(--gray-200))', '#e2e5e8'),
    bg: read('var(--color-background-secondary)', '#e6ebef'),
    bg2: read('var(--color-background-tertiary)', '#d9dfe4'),
    warm: read('var(--hero-warm, #ffffff)', '#ffffff'),
    cool: read('var(--hero-cool, #f4f7fa)', '#f4f7fa'),
  };
}

export function createReelMorph(options: ReelMorphOptions): ReelMorph {
  const {
    canvas,
    root,
    stage,
    runway,
    thumb,
    full,
    copy,
    heroPanel,
    heroFloor,
    heroBaseline,
    heroHead,
    reelHead,
    paletteScope,
    overlay,
    workHead,
    leadCard,
    radius = 16,
  } = options;

  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  // 1.5, not 2: this canvas covers the whole viewport and is composited
  // every frame the journey is live, and the ball and frame edges are
  // anti-aliased in the shader, so a retina screen loses almost nothing
  // while the layer loses nearly half its pixels.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.autoClear = true;

  const scene = new Scene();
  const camera = new OrthographicCamera(0, 1, 0, -1, -10, 10);
  camera.position.set(0, 0, 1);
  camera.lookAt(new Vector3(0, 0, 0));

  const droplets = new DropletScene();

  const colors = {
    uInk: { value: new Color() },
    uMid: { value: new Color() },
    uSilver: { value: new Color() },
    uAccent: { value: new Color() },
    uPanel: { value: new Color() },
    uBg: { value: new Color() },
    uBg2: { value: new Color() },
    uWarm: { value: new Color() },
    uCool: { value: new Color() },
  };
  const readColor = makeColorReader(paletteScope ?? document.body);
  const applyPalette = () => {
    const p = readPalette(readColor);
    droplets.setPalette(p);
    colors.uInk.value.copy(p.ink);
    colors.uMid.value.copy(p.mid);
    colors.uSilver.value.copy(p.silver);
    colors.uAccent.value.copy(p.accent);
    // sRGB, like the card textures: it is mixed in after the chrome's finish.
    colors.uPanel.value.copy(readColor('var(--reel-card-bg, #0c1016)', '#0c1016', false));
    colors.uBg.value.copy(p.bg);
    colors.uBg2.value.copy(p.bg2);
    colors.uWarm.value.copy(p.warm);
    colors.uCool.value.copy(p.cool);
  };
  applyPalette();

  const uniforms = {
    ...colors,
    uMap: { value: droplets.target.texture as Texture },
    uTexAspect: { value: 16 / 9 },
    uStart: { value: new Vector4() },
    uEnd: { value: new Vector4() },
    uProgress: { value: 0 },
    uVelocity: { value: 0 },
    uBend: { value: 26 },
    uRadius: { value: radius },
    uShape: { value: 0 },
    uMix: { value: 0 },
    uFloat: { value: 0 },
    uOpacity: { value: 0 },
    uSquash: { value: 1 },
    uDrop: { value: new Vector3() },
    uSoft: { value: 0.75 },
    uDim: { value: 0 },
    uCard: { value: 0 },
    uCardRest: { value: new Vector3(1, 1, 1) },
    uCardBg: { value: new Color(0.9, 0.9, 0.9) },
    uSpotSize: { value: LIGHT.spotSize },
    uSpotSoft: { value: LIGHT.spotSoft },
  };

  const material = new ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    premultipliedAlpha: true,
    depthTest: false,
    depthWrite: false,
  });

  // 48×48 is plenty for a smooth peel; the vertex shader is trivial.
  const mesh = new Mesh(new PlaneGeometry(1, 1, 48, 48), material);
  mesh.frustumCulled = false;
  scene.add(mesh);

  // --- The card the ball becomes ----------------------------------------------
  // Its rest picture, as a texture, with the stylesheet's rest treatment
  // read off the element so the shader can draw exactly what the card will
  // show the moment it takes over.
  let cardTexture: Texture | null = null;
  let cardAspect = 16 / 9;
  const cardImg = leadCard?.querySelector<HTMLImageElement>('.card__img--rest') ?? null;
  const prepareCard = async () => {
    if (!leadCard || !cardImg) return;
    try {
      await cardImg.decode();
    } catch {
      return;
    }
    if (!cardImg.naturalWidth) return;
    // A bitmap, not the element: three sizes an <img> texture by its layout
    // box and then uploads the intrinsic pixels, which overflows it. The
    // bitmap is also immune to a later srcset swap.
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(cardImg, {
        imageOrientation: 'flipY',
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
    } catch {
      return;
    }
    const tex = new Texture(bitmap);
    tex.colorSpace = NoColorSpace;
    tex.flipY = false;
    tex.needsUpdate = true;
    cardTexture = tex;
    cardAspect = cardImg.naturalWidth / cardImg.naturalHeight;
    const cs = getComputedStyle(cardImg);
    const num = (name: string, fallback: number) => {
      const m = cs.filter.match(new RegExp(name + '\\(([\\d.]+)\\)'));
      return m ? parseFloat(m[1]) : fallback;
    };
    uniforms.uCardRest.value.set(
      num('grayscale', 1),
      num('contrast', 1),
      parseFloat(cs.opacity) || 1
    );
    uniforms.uCardBg.value.copy(
      readColor(getComputedStyle(leadCard).backgroundColor, '#e6ebef', false)
    );
  };
  void prepareCard();

  // --- The type that gives way ---------------------------------------------------
  // The hero headline is a rope the ball lands on; the "Work" heading parts
  // for it. Both are split into glyphs once, here.
  const heroField: TypeField | null = heroHead ? createTypeField(heroHead) : null;
  const reelField: TypeField | null = reelHead ? createTypeField(reelHead) : null;
  const workField: TypeField | null = workHead
    ? createTypeField(workHead, { mask: workHead.querySelector<HTMLElement>('.sh__mask') })
    : null;
  const heroBall: FieldBall = { x: 0, y: 0, r: 0, impact: 0, sag: 0, push: 0 };
  const reelBall: FieldBall = { x: 0, y: 0, r: 0, impact: 0, sag: 0, push: 0 };
  const workBall: FieldBall = { x: 0, y: 0, r: 0, impact: 0, sag: 0, push: 0 };

  // --- layout ------------------------------------------------------------------
  let width = 0;
  let height = 0;
  let holdDistance = 1; // px the stage stays pinned for
  let navHeight = 0; // the fixed bar the delivered card must sit clear of
  let workXHeight = 0; // px from the "Work" heading's box top to its x-height
  let copyExit = 0; // px the copy travels before it is fully off the stage
  const thumbOff = new Vector4();
  const fullOff = new Vector4();
  const thumbV = new Vector4();
  const fullV = new Vector4();
  const leadV = new Vector4();

  const measure = () => {
    width = window.innerWidth;
    height = window.innerHeight;
    renderer.setSize(width, height, false);
    camera.left = 0;
    camera.right = width;
    camera.top = 0;
    camera.bottom = -height;
    camera.updateProjectionMatrix();

    offsetRect(thumb, stage, thumbOff);
    offsetRect(full, stage, fullOff);
    holdDistance = Math.max(1, runway.offsetHeight - stage.offsetHeight);
    copyExit = copy ? copy.offsetTop + copy.offsetHeight : 0;
    // Published by the nav once its display font has loaded (see Nav.astro).
    navHeight =
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sw-nav-h')) || 0;
    workXHeight = workHead ? 0.37 * (parseFloat(getComputedStyle(workHead).fontSize) || 0) : 0;

    const dpr = Math.min(window.devicePixelRatio || 1, SCENE_DPR) * SCENE_SCALE;
    const sw = Math.min(1600, Math.round(fullOff.z * dpr));
    const sh = Math.round(sw * (fullOff.w / Math.max(1, fullOff.z)));
    droplets.setSize(sw, sh);

    // The overlay sits on the frame's rectangle while the stage is pinned,
    // which is the only time it shows.
    if (overlay) {
      const left = stage.getBoundingClientRect().left + fullOff.x;
      overlay.style.left = `${left}px`;
      overlay.style.top = `${fullOff.y}px`;
      overlay.style.width = `${fullOff.z}px`;
      overlay.style.height = `${fullOff.w}px`;
    }
  };

  // --- state -------------------------------------------------------------------
  let raf = 0;
  let running = false;
  let active = false; // the journey's stretch of page is near the viewport
  let cleared = false;
  let progress = 0;
  let travel = 0;
  let lastTop = Number.NaN;
  let lastTime = 0;
  // The arc the hero's droplet falls on, shared with the hero (handoff.ts).
  const arc: DropletArc = { x: Number.NaN, y: 0, r: 20, landR: 30, floor: 0, panelBottom: 0 };
  const arcPoint: ArcPoint = { x: 0, y: 0, r: 0, squash: 1, impact: 0, t: 0, yMax: 0 };
  const pos = new Vector2();
  let rad = 0;
  let squash = 1;
  let placed = false;
  let delivered = false;
  let overlayOpen = false;
  let clearState = false;
  const pointer = { x: 0, y: 0, dirty: false, inside: false, down: false };
  let pointerLast = -Infinity;
  let asleep = false;
  let lastRead = -1;
  let lastFoot = -1;
  // The display's own frame interval: the shortest gap the loop has seen.
  // The scene's governor judges lateness against this, not a fixed 60 Hz,
  // so a 30 Hz screen or a throttled tab is not mistaken for a slow GPU.
  let refresh = Infinity;
  let lastScrollY = Number.NaN;

  const scrollVelocity = () => {
    const top = runway.getBoundingClientRect().top;
    const v = Number.isNaN(lastTop) ? 0 : lastTop - top; // px per frame, down = +
    lastTop = top;
    return clamp(v / 42, -1, 1);
  };
  const velocityOf = options.velocity ?? scrollVelocity;

  const setDelivered = (next: boolean) => {
    if (next === delivered || !leadCard) return;
    delivered = next;
    leadCard.classList.toggle('is-in', next);
  };
  const setOpen = (next: boolean) => {
    if (next === overlayOpen) return;
    overlayOpen = next;
    if (next) root.dataset.reelOpen = '';
    else delete root.dataset.reelOpen;
  };
  const setClear = (next: boolean) => {
    if (next === clearState) return;
    clearState = next;
    if (next) root.dataset.reelClear = '';
    else delete root.dataset.reelClear;
  };

  const frame = (now: number) => {
    window.__stageBall = null; // the beam above the page aims at it (stage/follow-spot.ts)
    raf = 0;
    if (!running) return;

    const dt = Math.min(0.05, (now - (lastTime || now)) / 1000);
    lastTime = now;
    if (dt > 0.003) refresh = Math.min(refresh, dt * 1000);

    const stageRect = stage.getBoundingClientRect();
    const runwayRect = runway.getBoundingClientRect();
    thumbV.set(stageRect.left + thumbOff.x, stageRect.top + thumbOff.y, thumbOff.z, thumbOff.w);
    fullV.set(stageRect.left + fullOff.x, stageRect.top + fullOff.y, fullOff.z, fullOff.w);

    const sY = window.scrollY;
    // Scroll brake (stage/scroll-brake.ts): the stretches where the light
    // does something worth watching, in document px. The fall into the
    // headline, the trip to the reel's heading, the frame opening, the statement
    // card before it leaves, the frame closing, and the flight through "Latest projects" to the lead card
    // (not the empty approach before it).
    {
      const pin0 = runwayRect.top + sY;
      const vh0 = height || 1;
      const zones: BrakeZone[] = [
        { id: 'fall', a: EXIT_START * vh0, b: REST_END * vh0 },
        { id: 'reise', a: REST_END * vh0, b: pin0 },
        { id: 'open', a: pin0, b: pin0 + holdDistance * OPEN_SPAN },
        // The statement card: from shortly after it is fully in until it has faded out.
        { id: 'stmt', a: pin0 + holdDistance * STMT_BRAKE_START, b: pin0 + holdDistance * FOOT_OUT_END },
        { id: 'close', a: pin0 + holdDistance * CLOSE_START, b: pin0 + holdDistance * CLOSE_END },
      ];
      if (leadCard) {
        const lr = leadCard.getBoundingClientRect();
        const deliver0 = Math.min(
          lr.top + sY + lr.height / 2 - DELIVER_AT * vh0,
          lr.top + sY - navHeight - DELIVER_CLEAR
        );
        const drop0 = pin0 + holdDistance * DROP_START;
        if (deliver0 > drop0) zones.push({ id: 'work', a: drop0 + (deliver0 - drop0) * (PUNCH_AT - 0.2), b: deliver0 });
      }
      setBrakeZones(zones);
    }
    // Stillness comes from the scroll position itself, not from Lenis's
    // velocity, which can hold a stale value after a programmatic jump.
    const moved = Number.isNaN(lastScrollY) || Math.abs(sY - lastScrollY) >= 0.5;
    lastScrollY = sY;
    const vh = height || 1;
    const s = sY / vh;
    const pinScroll = runwayRect.top + sY;
    const dropScroll = pinScroll + holdDistance * DROP_START;

    // The copy leaves at native speed, then parks off the top of the stage.
    const scrolled = clamp(-runwayRect.top, 0, holdDistance);
    if (copy) {
      copy.style.transform = `translate3d(0, ${-Math.min(scrolled, copyExit).toFixed(1)}px, 0)`;
    }

    // --- Act 1: the arc the hero's droplet is on ---------------------------------
    // Before the release the anchor follows the hero's droplet; from the
    // release on it is frozen, in document space, and the arc runs from it.
    // A stale hero (a slow frame, not hydrated yet) keeps the last anchor
    // rather than jumping to a stand-in: the ball must never teleport.
    const panel = heroPanel?.getBoundingClientRect() ?? null;
    const panelBottomDoc = (panel ? panel.bottom : -1e5) + sY;
    const h = window.__heroDroplet;
    if (s < EXIT_START && h && h.r > 0 && now - h.at < 400) {
      arc.x = h.x;
      arc.y = h.y + sY;
      arc.r = Math.max(6, h.r);
    }
    if (Number.isNaN(arc.x)) {
      // Nothing published yet (opened mid-page): a plausible spot on the panel.
      arc.x = panel ? panel.left + panel.width * 0.42 : width * 0.4;
      arc.y = panel ? panel.top + sY + panel.height * 0.5 : sY + vh * 0.5;
      arc.r = panel ? panel.height * 0.05 : 18;
    }
    arc.panelBottom = panelBottomDoc;
    arc.landR = panel ? panel.height * LAND_SIZE : 30;
    // The surface the ball lands on, in document space: the headline's
    // second baseline, so it sits on the type. Failing that, the top of the
    // foot block.
    const base = heroBaseline?.getBoundingClientRect() ?? null;
    const floor = base ? null : (heroFloor?.getBoundingClientRect() ?? null);
    arc.floor = base ? base.top + sY : floor ? floor.top + sY - 4 : panelBottomDoc + 0.3 * vh;
    // The light swings onto the type as it falls (the word before the line's
    // end) instead of landing in the empty space beside it.
    if (base && heroHead) {
      const left = heroHead.getBoundingClientRect().left;
      arc.landX = base.left - (base.left - left) * 0.28;
    }
    const p = arcAt(arc, sY, vh, arcPoint);

    // Where in the hold, and after it.
    const f = scrolled / holdDistance;
    const openT = clamp(f / OPEN_SPAN, 0, 1);
    const close = smoothstep(CLOSE_START, CLOSE_END, f);
    // How much of the statement is lit. Off the raw hold, not the damped
    // progress, so the words track the scroll exactly.
    const read = smoothstep(READ_START, READ_END, f);
    if (Math.abs(read - lastRead) > 0.0005) {
      lastRead = read;
      root.style.setProperty('--reel-read', read.toFixed(4));
    }
    // The button: in near the end of the reading, out before the fold.
    const foot =
      smoothstep(FOOT_IN_START, FOOT_IN_END, f) * (1 - smoothstep(FOOT_OUT_START, FOOT_OUT_END, f));
    if (Math.abs(foot - lastFoot) > 0.0005) {
      lastFoot = foot;
      root.style.setProperty('--reel-foot', foot.toFixed(4));
    }
    const inHold = sY >= pinScroll && sY < dropScroll;

    if (!active) {
      // Off the journey's stretch: snap and sleep. The observer wakes us.
      progress = openT;
      uniforms.uVelocity.value = 0;
      lastTop = Number.NaN;
      setDelivered(Boolean(leadCard) && sY >= dropScroll);
      setOpen(false);
      return;
    }
    progress = damp(progress, openT, 9, dt);
    // A damped value only approaches its target; snap the last hair so
    // "fully open" is a state the rest of the frame can test for.
    if (Math.abs(progress - openT) < 1e-3) progress = openT;

    // --- Where the ball wants to be ---------------------------------------------
    let tx = p.x;
    let ty = p.y - sY;
    let tr = p.r;
    let squashT = 1;
    let opacity = 0;
    let float = 0;
    let onPage = 1; // 0 = still in the scene's fog: soft edge, no shadow, dimmer
    let heroOn = false; // the ball is on the headline's line
    let heroImpact = 0;
    let heroHold = 0;
    let workPush = 0;
    let workImpact = 0;
    let reelPush = 0;
    let direct = false; // follow exactly, no damping
    let shape = 0;
    let mixAmt = 0;
    let card = false;
    let geometry: 'ball' | 'frame' | 'card' = 'ball';
    let visible = true;

    const thumbCx = thumbV.x + thumbV.z / 2;
    const thumbCy = thumbV.y + thumbV.w / 2;
    const landR = thumbV.w * LAND_RADIUS;
    const fullCx = fullV.x + fullV.z / 2;
    const fullCy = fullV.y + fullV.w / 2;
    const closeR = fullV.w * CLOSE_RADIUS;

    if (sY < pinScroll) {
      // Acts 1 and 2: on the arc, exactly — the hero draws the same point,
      // so there is nothing for damping to smooth and a lag would show as
      // a ghost. Visible once the ball is in the fade band at the panel's
      // lower edge; on the page (shadow, crisp edge) once clear of it.
      setDelivered(false);
      direct = true;
      squashT = p.squash;
      opacity = copyOpacity(p.yMax, panelBottomDoc);
      onPage = onPageAt(p.yMax, p.r, panelBottomDoc);
      float = onPage;

      // Freed, it floats down the page into the slot. Ahead of the scroll in
      // y, so it seems to drift down and the slot to rise to meet it, and
      // swaying with the scroll, never on its own.
      const floatStart = REST_END * vh;
      const pLin =
        pinScroll - floatStart > 40
          ? clamp((sY - floatStart) / (pinScroll - floatStart), 0, 1)
          : sY >= pinScroll
            ? 1
            : 0;
      const pS = smoothstep(0, 1, pLin);
      travel = pS;
      // The headline is a rope: struck on landing, weighed down while the
      // ball sits on it — its letters make room — and released as it
      // floats off.
      heroOn = opacity > 0;
      heroImpact = p.impact;
      heroHold =
        (p.t >= LAND_T ? 1 : 0) *
        smoothstep(6, 0, arc.floor - (p.y + p.r * p.squash)) *
        (1 - pS) *
        (1 - pS);
      if (pLin > 0) {
        direct = false;
        // The reel's heading is in the way: its letters part for the ball.
        reelPush = 1;
        // Along the line first, then down: it rolls off, not through.
        const pY = Math.pow(smoothstep(0.15, 1, pS), 0.65);
        const sway = pS * (1 - pS);
        const phase = sY / 110;
        tx = lerp(p.x, thumbCx, pS) + Math.sin(phase) * 14 * sway;
        // Once the headline has left the top, the light starts from the top
        // edge rather than invisibly above it.
        const startY = Math.max(p.y - sY, 110 + p.r);
        ty = lerp(startY, thumbCy, pY) + Math.sin(phase * 1.6) * 10 * sway;
        tr = lerp(p.r, landR, pS);
      }
      visible = opacity > 0 && ty - tr * 2 < vh + 40 && ty + tr * 2 > -40;
    } else if (inHold) {
      // Act 3, and the close.
      setDelivered(false);
      travel = 1;
      opacity = 1;
      geometry = 'frame';
      const toCentre = smoothstep(0.62, CLOSE_START, f);
      tx = lerp(thumbCx, fullCx, toCentre);
      ty = lerp(thumbCy, fullCy, toCentre);
      tr = lerp(landR, closeR, toCentre);
      shape = smoothstep(0, 0.3, progress) * (1 - close);
      mixAmt = smoothstep(0.08, 0.5, progress) * (1 - close);
      float = 1 - shape;
    } else if (leadCard) {
      // Acts 4 and 5.
      travel = 1;
      const lead = leadCard.getBoundingClientRect();
      leadV.set(lead.left, lead.top, lead.width, lead.height);
      const leadCx = lead.left + lead.width / 2;
      const leadCyDoc = lead.top + sY + lead.height / 2;
      // Whichever the scroll reaches first: the card centred, or its top
      // about to slip under the nav. Either way it is open while whole.
      const deliverScroll = Math.min(
        leadCyDoc - DELIVER_AT * vh,
        lead.top + sY - navHeight - DELIVER_CLEAR
      );
      const d =
        deliverScroll - dropScroll > 40
          ? clamp((sY - dropScroll) / (deliverScroll - dropScroll), 0, 1)
          : 1;
      const head = workHead?.getBoundingClientRect() ?? null;
      // The heading's box is a line box; the lowercase letters start about
      // 0.37em below its top, and that is what the ball hits.
      const headTopDoc = head ? head.top + sY + workXHeight : lead.top + sY - 120;
      const headBotDoc = head ? head.bottom + sY : headTopDoc + 80;
      const headCx = head ? head.left + head.width / 2 : leadCx;
      // The ball's document position as it lets go: the frame's centre while
      // the stage was still pinned, not wherever the stage has scrolled to.
      const y0Doc = dropScroll + fullOff.y + fullOff.w / 2;
      const cardR = lead.height * CARD_RADIUS;
      // Where it comes to rest under the heading, and blooms from: a little
      // toward the card's centre, never as far as it.
      const landX = lerp(headCx, leadCx, 0.3);
      // It meets the heading at PUNCH_AT and is through by PUNCH_END.
      const contact = Math.exp(-(((d - PUNCH_AT) / 0.04) ** 2));

      opacity = 1;
      float = 1;
      if (d < PUNCH_AT) {
        // Flung out of the frame toward the heading: steady across, falling.
        const a = d / PUNCH_AT;
        tr = closeR;
        tx = lerp(fullCx, headCx, a);
        squashT = 1 - 0.28 * contact;
        ty = lerp(y0Doc + closeR, headTopDoc, a * a) - sY - tr * squashT;
      } else if (d < PUNCH_END) {
        // Through the word, slowed by it: its letters are shoved aside.
        const b = smoothstep(0, 1, (d - PUNCH_AT) / (PUNCH_END - PUNCH_AT));
        tr = closeR;
        tx = headCx;
        squashT = 1 - 0.28 * contact;
        ty = lerp(headTopDoc - closeR * squashT, headBotDoc + closeR, b) - sY;
      } else if (d < 0.85) {
        const c = smoothstep(0, 1, (d - PUNCH_END) / (0.85 - PUNCH_END));
        tr = lerp(closeR, cardR, c);
        tx = lerp(headCx, landX, c);
        ty = lerp(headBotDoc + closeR, leadCyDoc, c) - sY;
      } else {
        const c = (d - 0.85) / 0.15;
        geometry = 'card';
        card = true;
        tr = cardR;
        tx = landX;
        ty = leadCyDoc - sY;
        // The ball opens into the card's shape over the first half, and its
        // surface turns into the card's own picture early, so the canvas
        // never lingers as a tinted copy over the card. Then the real card
        // (sharp, the page's own image) takes over: it fades in from 0.88
        // while the canvas fades out by 0.93.
        shape = smoothstep(0, 0.35, c);
        mixAmt = cardTexture ? smoothstep(0, 0.25, c) : 0;
        opacity = 1 - smoothstep(0.88, 0.93, d);
        float = 1 - shape;
      }
      // The heading parts for the ball while it is passing, and dips as it
      // is struck.
      workPush =
        smoothstep(PUNCH_AT - 0.04, PUNCH_AT + 0.04, d) *
        (1 - smoothstep(PUNCH_END, PUNCH_END + 0.16, d));
      workImpact = contact;
      setDelivered(d >= 0.88);
      visible = opacity > 0 && ty - tr * 2 < vh + 40 && ty + tr * 2 > -40;
    } else {
      // No card to become: the closed ball just leaves with the stage.
      travel = 1;
      opacity = 1;
      float = 1;
      tx = fullCx;
      ty = fullCy;
      tr = closeR;
      visible = ty + tr * 2 > -40 && ty - tr * 2 < vh + 40;
    }

    // --- Follow ------------------------------------------------------------------
    if (!placed || direct) {
      pos.set(tx, ty);
      rad = tr;
      squash = squashT;
      placed = true;
    } else {
      pos.x = damp(pos.x, tx, 9, dt);
      pos.y = damp(pos.y, ty, 9, dt);
      rad = damp(rad, tr, 9, dt);
      squash = damp(squash, squashT, 14, dt);
    }

    // --- The type under it -----------------------------------------------------
    if (heroField) {
      heroBall.x = pos.x;
      heroBall.y = pos.y + sY;
      heroBall.r = rad;
      heroBall.impact = heroImpact;
      heroBall.sag = heroHold;
      heroBall.push = 0.45 * heroHold;
      if (heroOn || heroField.moving) heroField.update(dt, heroOn ? heroBall : null);
    }
    if (reelField) {
      reelBall.x = pos.x;
      reelBall.y = pos.y + sY;
      reelBall.r = rad;
      reelBall.push = reelPush;
      const on = reelPush > 0.001;
      if (on || reelField.moving) reelField.update(dt, on ? reelBall : null);
    }
    if (workField) {
      workBall.x = pos.x;
      workBall.y = pos.y + sY;
      workBall.r = rad;
      workBall.impact = workImpact;
      workBall.sag = 0;
      workBall.push = workPush;
      const on = workPush > 0.001 || workImpact > 0.001;
      if (on || workField.moving) workField.update(dt, on ? workBall : null);
    }

    // --- Draw ----------------------------------------------------------------------
    if (!visible) {
      if (!cleared) {
        renderer.clear();
        cleared = true;
      }
      setOpen(false);
      raf = requestAnimationFrame(frame);
      return;
    }
    cleared = false;

    const u = uniforms;
    if (geometry === 'frame') {
      u.uStart.value.copy(thumbV);
      u.uEnd.value.copy(fullV);
      u.uProgress.value = progress;
      u.uBend.value = 26;
    } else if (geometry === 'card') {
      u.uStart.value.copy(leadV);
      u.uEnd.value.copy(leadV);
      u.uProgress.value = 0;
      u.uBend.value = 0;
    } else {
      // A square around the ball, with room for the spot's soft edge and the
      // squash. Too tight and the edge shows a straight cut.
      const side = rad * Math.max(5.4, 2 * (LIGHT.spotSize * 1.3 + 0.6));
      u.uStart.value.set(pos.x - side / 2, pos.y - side / 2 + rad * 0.5, side, side);
      u.uEnd.value.copy(u.uStart.value);
      u.uProgress.value = 0;
      u.uBend.value = 10;
    }
    u.uShape.value = shape;
    u.uMix.value = mixAmt;
    u.uFloat.value = float;
    u.uOpacity.value = opacity;
    u.uSquash.value = squash;
    u.uDrop.value.set(pos.x, pos.y, rad);
    window.__stageBall = { x: pos.x, y: pos.y, r: rad, shape, opacity, at: now };
    u.uSoft.value = lerp(2.0, 0.75, onPage);
    u.uDim.value = 1 - onPage;
    u.uCard.value = card ? 1 : 0;
    if (card && cardTexture) {
      u.uMap.value = cardTexture;
      u.uTexAspect.value = cardAspect;
    } else {
      u.uMap.value = droplets.target.texture;
      u.uTexAspect.value = droplets.target.width / Math.max(1, droplets.target.height);
    }
    const v = moved ? velocityOf() : 0;
    u.uVelocity.value = damp(u.uVelocity.value, v, 12, dt);

    // --- The words on the open frame -------------------------------------------
    // The frame is a flat card now; nothing inside it animates on its own, so
    // once it is open and the page is still there is nothing to redraw.
    if (geometry === 'frame' && mixAmt > 0.001) {
      asleep = !moved && progress >= 1 && close === 0;
      setOpen(progress > 0.9 && close < 0.02);
    } else {
      asleep = false;
      setOpen(false);
    }
    pointer.down = false;

    if (import.meta.env.DEV) {
      (window as unknown as { __reelDebug?: object }).__reelDebug = {
        x: Math.round(pos.x),
        y: Math.round(pos.y),
        r: +rad.toFixed(1),
        squash: +squash.toFixed(2),
        release: +releaseAt(s).toFixed(2),
        arc: [Math.round(arc.x), Math.round(arc.y), +arc.r.toFixed(1), Math.round(arc.floor)],
        fall: +p.t.toFixed(2),
        onPage: +onPage.toFixed(2),
        heroHold: +heroHold.toFixed(2),
        push: +workPush.toFixed(2),
        travel: +travel.toFixed(2),
        progress: +progress.toFixed(2),
        hold: +f.toFixed(2),
        shape: +shape.toFixed(2),
        mix: +mixAmt.toFixed(2),
        geometry,
        delivered,
        clarity: +droplets.clarity.toFixed(2),
        quality: droplets.quality,
        texture: [droplets.target.width, droplets.target.height],
        refresh: +refresh.toFixed(1),
        quiet: Math.round(now - pointerLast),
        asleep,
      };
    }

    // Asleep: nothing on the canvas changes, so nothing is drawn.
    if (asleep) {
      raf = requestAnimationFrame(frame);
      return;
    }
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };

  const kick = () => {
    if (running && !raf) {
      lastTime = 0;
      raf = requestAnimationFrame(frame);
    }
  };

  // Run while the stretch from the hero to the delivered card is near the
  // viewport and the tab is visible.
  // A batch only carries the targets whose state changed, so each target's
  // state is kept and the union decides.
  const inView = new Map<Element, boolean>();
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) inView.set(e.target, e.isIntersecting);
      active = Array.from(inView.values()).some(Boolean);
      kick();
    },
    { rootMargin: '150% 0px' }
  );
  // Nothing draws while the tab is hidden or the menu is open over the page
  // (the nav flags that on <html> and announces it as `sw:menu`).
  const onVisibility = () => {
    const covered =
      document.visibilityState === 'hidden' || document.documentElement.dataset.menuOpen === 'true';
    if (covered) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      droplets.pause();
    } else {
      lastTime = 0;
      kick();
    }
  };
  const onPointerMove = (e: PointerEvent) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.dirty = true;
    pointerLast = performance.now();
  };
  const onPointerDown = (e: PointerEvent) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.dirty = true;
    pointer.down = true;
  };
  const onResize = () => {
    measure();
    kick();
  };
  const ro = new ResizeObserver(onResize);

  // Follow the theme toggle, as the hero does.
  let dark = document.documentElement.classList.contains('dark');
  const themeObserver = new MutationObserver(() => {
    const next = document.documentElement.classList.contains('dark');
    if (next === dark) return;
    dark = next;
    applyPalette();
    kick();
  });

  measure();

  return {
    get progress() {
      return progress;
    },
    get travel() {
      return travel;
    },
    start() {
      if (running) return;
      running = true;
      window.__heroDropletArc = arc;
      io.observe(runway);
      if (leadCard) io.observe(leadCard);
      ro.observe(stage);
      window.addEventListener('resize', onResize);
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('pointerdown', onPointerDown, { passive: true });
      document.addEventListener('visibilitychange', onVisibility);
      document.addEventListener('sw:menu', onVisibility);
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      });
      kick();
    },
    stop() {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      io.disconnect();
      ro.disconnect();
      themeObserver.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('sw:menu', onVisibility);
      if (window.__heroDropletArc === arc) delete window.__heroDropletArc;
      setOpen(false);
      setClear(false);
    },
    destroy() {
      this.stop();
      if (copy) copy.style.removeProperty('transform');
      mesh.geometry.dispose();
      material.dispose();
      droplets.dispose();
      heroField?.destroy();
      reelField?.destroy();
      workField?.destroy();
      cardTexture?.dispose();
      renderer.dispose();
    },
  };
}
