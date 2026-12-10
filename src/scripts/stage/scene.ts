/**
 * Gerüst der Hero-Szene (rig.ts): Renderer, Größe, Maus, Loop, Teardown,
 * dazu Dunst und Traverse.
 */
import * as THREE from 'three';

export const COOL_WHITE = new THREE.Color('#dfe8ff');

export interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Maus in -1..1, geglättet */
  mouse: THREE.Vector2;
  /** true, solange die Maus in den letzten 2 s bewegt wurde */
  active: () => boolean;
  reduced: boolean;
}

export type Frame = (t: number, dt: number) => void;

export function mountScene(
  wrap: HTMLElement,
  canvas: HTMLCanvasElement,
  build: (ctx: Ctx) => Frame,
  fov = 38,
): () => void {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 200);
  const mouse = new THREE.Vector2();
  const target = new THREE.Vector2();
  let lastMove = -1e9;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const ctx: Ctx = { renderer, scene, camera, mouse, active: () => performance.now() - lastMove < 2000, reduced };
  const frame = build(ctx);

  const onMove = (e: PointerEvent) => {
    const r = wrap.getBoundingClientRect();
    target.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    target.clampScalar(-1.4, 1.4);
    lastMove = performance.now();
  };
  window.addEventListener('pointermove', onMove, { passive: true });

  // Touch screens: tilting the phone steers like the cursor (10.12.2026).
  // Left/right tilt (gamma) is x; forward/back (beta) is y, measured from
  // how the phone was held when the first reading came in, and re-centred
  // slowly so a new grip becomes the new rest. iOS asks for permission, and
  // only from a tap, so the first tap on the stage asks; elsewhere it starts
  // at once. Needs a secure context (https).
  const TILT = 28; // degrees of tilt for full travel
  let rest: number | null = null;
  const onTilt = (e: DeviceOrientationEvent) => {
    if (e.beta == null || e.gamma == null) return;
    const angle = (screen.orientation?.angle ?? 0) % 360;
    // In landscape the axes swap.
    let side = e.gamma;
    let fwd = e.beta;
    if (angle === 90) [side, fwd] = [e.beta, -e.gamma];
    else if (angle === 270 || angle === -90) [side, fwd] = [-e.beta, e.gamma];
    if (rest == null) rest = fwd;
    rest += (fwd - rest) * 0.004;
    target.set(side / TILT, -(fwd - rest) / TILT);
    target.clampScalar(-1.4, 1.4);
    lastMove = performance.now();
  };
  const touch = window.matchMedia('(pointer: coarse)').matches && 'DeviceOrientationEvent' in window;
  const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
  const onFirstTap = (e: MouseEvent) => {
    // The stage may let clicks through (pointer-events), so test its box.
    const r = wrap.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    window.removeEventListener('click', onFirstTap);
    ask?.().then((state) => state === 'granted' && window.addEventListener('deviceorientation', onTilt), () => {});
  };
  if (touch && !reduced) {
    if (typeof ask === 'function') window.addEventListener('click', onFirstTap);
    else window.addEventListener('deviceorientation', onTilt);
  }

  const resize = () => {
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(wrap);
  resize();

  let visible = true;
  const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
  io.observe(wrap);

  const clock = new THREE.Clock();
  let t = reduced ? 4 : 0;
  let raf = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (!visible || document.hidden) return;
    if (!reduced) t += dt;
    mouse.lerp(target, 1 - Math.exp(-dt * 3));
    frame(t, dt);
    renderer.render(scene, camera);
  };
  frame(t, 0);
  renderer.render(scene, camera);
  if (!reduced) loop();
  requestAnimationFrame(() => wrap.classList.add('is-ready'));

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('deviceorientation', onTilt);
    window.removeEventListener('click', onFirstTap);
    ro.disconnect();
    io.disconnect();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
    });
    renderer.dispose();
  };
}

/** Schwebender Dunst: langsam treibende, weiche Partikel. */
export function hazePoints(count: number, box: THREE.Vector3, color = new THREE.Color('#9aa3b5')): THREE.Points {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * box.x;
    pos[i * 3 + 1] = (Math.random() - 0.5) * box.y;
    pos[i * 3 + 2] = (Math.random() - 0.5) * box.z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color,
    size: 0.05,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  return new THREE.Points(geo, mat);
}

export function driftHaze(points: THREE.Points, box: THREE.Vector3, dt: number) {
  const a = points.geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) {
    let x = a.getX(i) + dt * 0.06;
    let y = a.getY(i) + Math.sin(i + x) * dt * 0.02;
    if (x > box.x / 2) x -= box.x;
    if (y > box.y / 2) y -= box.y;
    a.setXY(i, x, y);
  }
  a.needsUpdate = true;
}

/** Traverse (3-Punkt): drei Rohre mit Zickzack-Verstrebung entlang X. */
export function truss(length: number, size = 0.32, mat?: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const m = mat ?? new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.9, roughness: 0.35 });
  const r = size / 2;
  const corners = [new THREE.Vector2(0, r), new THREE.Vector2(-r * 0.87, -r * 0.5), new THREE.Vector2(r * 0.87, -r * 0.5)];
  const chord = new THREE.CylinderGeometry(0.025, 0.025, length, 10);
  chord.rotateZ(Math.PI / 2);
  for (const c of corners) {
    const mesh = new THREE.Mesh(chord, m);
    mesh.position.set(0, c.x, c.y);
    g.add(mesh);
  }
  const step = size;
  const brace = new THREE.CylinderGeometry(0.012, 0.012, 1, 6);
  for (let k = 0; k < 3; k++) {
    const a = corners[k];
    const b = corners[(k + 1) % 3];
    for (let x = -length / 2; x < length / 2 - step; x += step) {
      const p1 = new THREE.Vector3(x, a.x, a.y);
      const p2 = new THREE.Vector3(x + step, b.x, b.y);
      const mid = p1.clone().add(p2).multiplyScalar(0.5);
      const dir = p2.clone().sub(p1);
      const mesh = new THREE.Mesh(brace, m);
      mesh.position.copy(mid);
      mesh.scale.y = dir.length();
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      g.add(mesh);
    }
  }
  return g;
}
