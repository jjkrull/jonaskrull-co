/**
 * Die Hero-Szene: eine Traverse mit Moving Heads über dem Publikum, deren
 * Kegel durch Dunst schwenken. Die Strahlen zielen auf den Cursor (nie höher
 * als die Köpfe des Publikums); ein Klick auf einen Scheinwerfer gibt ihm
 * einen Flash, ein Klick daneben allen. Ohne Zutun läuft alle paar Sekunden
 * ein Cue mit neuem Gobo.
 *
 * Dazu der Verfolger: ein Lichtfleck, der beim ersten Scrollen aufgeht und
 * auf dem gemeinsamen Bogen (reel/handoff.ts) aus der Szene auf die Seite
 * fällt. Sein Strahl kommt vom Moving Head unter der Navigation
 * (follow-spot.ts).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { COOL_WHITE, driftHaze, hazePoints, mountScene, truss } from './scene';
import { arcAt, copyOpacity, releaseAt, type ArcPoint } from '../reel/handoff';
import { LIGHT } from './light';

/** Kongo-Blau (Lee 181) wirkt im Dunst als tiefes Blauviolett. */
export const CONGO = new THREE.Color(0.32, 0.13, 1.0);
export const LAVENDER = new THREE.Color('#b9a2ff');

// Breit genug für sehr breite Fenster (Panel bis ~6:1); was nicht ins Bild
// passt, schneidet die Kamera ab.
const FLASH_WHITE = new THREE.Color(1, 1, 1);
const N = 19;
const SPACING = 1.45;
const TRUSS_Y = 2.35;
const FLOOR_Y = -2.1;
/** Oberkante der Köpfe im Publikum (FLOOR_Y + Körper + Kopf), Weltraum-y */
const CROWD_TOP_Y = FLOOR_Y + 0.55 + 0.35 + 0.65 + 0.1;

/** Gobos: 0 offen, 1 Speichen, 2 Punktring, 3 Breakup. p im Einheitskreis. */
const GOBO_GLSL = /* glsl */ `
  float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float gNoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y);
  }
  float gobo(float g, vec2 p, float rot) {
    if (g < 0.5) return 1.0;
    float r = length(p);
    float a = atan(p.y, p.x) + rot;
    if (g < 1.5) {
      float s = smoothstep(0.15, 0.45, sin(a * 6.0));
      return max(s, 1.0 - smoothstep(0.12, 0.18, r));
    }
    if (g < 2.5) {
      float seg = 6.2831853 / 8.0;
      float ca = mod(a, seg) - seg * 0.5;
      vec2 q = vec2(r * sin(ca), r * cos(ca) - 0.62);
      float ring = 1.0 - smoothstep(0.15, 0.21, length(q));
      return max(ring, 1.0 - smoothstep(0.17, 0.23, r));
    }
    vec2 rp = vec2(cos(rot) * p.x - sin(rot) * p.y, sin(rot) * p.x + cos(rot) * p.y);
    return smoothstep(0.48, 0.56, gNoise(rp * 3.2 + 7.0));
  }`;

function goboBeamMaterial(color: THREE.Color) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: color.clone() },
      uIntensity: { value: 1 },
      uTime: { value: 0 },
      uGobo: { value: 0 },
      uRot: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying float vLen; varying vec3 vNormalV; varying vec3 vViewDir; varying vec3 vWorld; varying vec2 vUv;
      void main() {
        vLen = -position.y; vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uIntensity; uniform float uTime; uniform float uGobo; uniform float uRot;
      varying float vLen; varying vec3 vNormalV; varying vec3 vViewDir; varying vec3 vWorld; varying vec2 vUv;
      ${GOBO_GLSL}
      float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float noise(vec3 p) {
        vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main() {
        float facing = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float edge = pow(facing, 1.6);
        float fall = pow(1.0 - clamp(vLen, 0.0, 1.0), 1.1);
        float core = smoothstep(0.12, 0.0, vLen) * 1.5;
        float haze = 0.6 + 0.4 * noise(vWorld * 1.3 + vec3(0.0, -uTime * 0.25, uTime * 0.15));
        // Gobo im Dunst: einzelne Schäfte rund um den Kegel
        float ang = vUv.x * 6.2831853;
        float shaft = gobo(uGobo, vec2(cos(ang), sin(ang)) * 0.62, uRot);
        float g = uGobo > 0.5 ? 0.08 + 1.5 * shaft : 1.0;
        float a = (edge * fall * haze * g + core * edge) * uIntensity;
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
}

function goboPoolMaterial(color: THREE.Color) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: color.clone() }, uIntensity: { value: 0.6 }, uGobo: { value: 0 }, uRot: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uIntensity; uniform float uGobo; uniform float uRot; varying vec2 vUv;
      ${GOBO_GLSL}
      void main(){
        vec2 p = (vUv - 0.5) * 2.0; float d = length(p);
        float a;
        if (uGobo < 0.5) { a = smoothstep(1.0, 0.0, d); a *= a; }
        else { a = (1.0 - smoothstep(0.82, 0.95, d)) * (0.07 + 1.3 * gobo(uGobo, p / 0.9, uRot)); }
        a *= uIntensity;
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
}

/** Verfolger: harter, gleichmäßig weißer Kreis mit leicht weicher Kante. */
function followspotTexture() {
  // Lichtfleck wie auf der Seite (morph.ts): Plateau, weich nach außen; Rand bei 102 von 256 px
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const R = 133; // 1,3 × 102
  const spot = g.createRadialGradient(128, 128, 0, 128, 128, R);
  for (let i = 0; i <= 12; i++) {
    const d = (i / 12) * 1.3;
    const t = Math.min(1, Math.max(0, (d - 0.2) / 1.1));
    const a = 1 - t * t * (3 - 2 * t);
    const wv = 1 - Math.min(1, Math.max(0, (d - 0.15) / 0.9));
    const col = [Math.round(189 + 61 * wv), Math.round(196 + 54 * wv), 255];
    spot.addColorStop(i / 12, `rgba(${col[0]},${col[1]},${col[2]},${(a * 0.95).toFixed(3)})`);
  }
  g.fillStyle = spot;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

export function mountRig(wrap: HTMLElement, canvas: HTMLCanvasElement) {
  return mountScene(wrap, canvas, ({ scene, camera, renderer, mouse, active }) => {
    camera.position.set(0, -0.2, 7.2);
    camera.lookAt(0, 0.95, 0);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.add(new THREE.AmbientLight(0xffffff, 0.15));

    const t1 = truss(N * SPACING + 8);
    t1.position.set(0, TRUSS_Y, 0);
    scene.add(t1);

    // Bühne: dunkler Grund, Spiegelboden unter einer Lasur, violetter Schein dahinter
    scene.background = new THREE.Color(0x040309);
    const mirror = new Reflector(new THREE.PlaneGeometry(60, 20), {
      textureWidth: 1024,
      textureHeight: 512,
      color: new THREE.Color(0x8a8a8a),
    });
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.y = FLOOR_Y - 0.01;
    scene.add(mirror);
    const glaze = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 20),
      new THREE.MeshBasicMaterial({ color: 0x040309, transparent: true, opacity: 0.72 }),
    );
    glaze.rotation.x = -Math.PI / 2;
    glaze.position.y = FLOOR_Y;
    scene.add(glaze);
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 12),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uC: { value: CONGO } },
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
        fragmentShader: `uniform vec3 uC; varying vec2 vUv; void main(){ vec2 d=(vUv-vec2(0.5,0.62))*vec2(0.7,2.2); float g=exp(-dot(d,d)*7.0); gl_FragColor=vec4(uC*g*0.12,1.0);}`,
      }),
    );
    glow.position.set(0, 0.8, -6);
    scene.add(glow);

    // Publikum: schwarze Silhouetten, einige mit erhobenem Arm, wippen im Takt
    const crowd: { m: THREE.InstancedMesh; base: THREE.Matrix4[]; ph: number[] }[] = [];
    {
      const black = new THREE.MeshBasicMaterial({ color: 0x010102 });
      const people = 150;
      const bodies = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.2, 0.7, 4, 10), black, people);
      const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 12, 10), black, people);
      const arms = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.032, 0.5, 3, 6), black, people);
      const rnd = (a: number, b: number) => a + Math.random() * (b - a);
      const bB: THREE.Matrix4[] = [], bH: THREE.Matrix4[] = [], bA: THREE.Matrix4[] = [];
      const ph: number[] = [];
      for (let i = 0; i < people; i++) {
        const z = rnd(2.2, 4.6);
        const x = rnd(-15, 15);
        const h = rnd(0.9, 1.1);
        const y = FLOOR_Y + 0.55 * h + 0.35;
        bB.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(1, h, 1)));
        bH.push(new THREE.Matrix4().makeTranslation(x, y + 0.65 * h, z));
        const up = Math.random() < 0.22;
        const side = Math.random() < 0.5 ? -1 : 1;
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, side * rnd(0.15, 0.5)));
        bA.push(
          up
            ? new THREE.Matrix4().compose(new THREE.Vector3(x + side * 0.22, y + 0.85 * h, z), q, new THREE.Vector3(1, 1, 1))
            : new THREE.Matrix4().makeScale(0, 0, 0),
        );
        ph.push(Math.random() * Math.PI * 2);
      }
      ([[bodies, bB], [heads, bH], [arms, bA]] as const).forEach(([im, base]) => {
        base.forEach((mm, i) => im.setMatrixAt(i, mm));
        im.frustumCulled = false;
        scene.add(im);
        crowd.push({ m: im, base, ph });
      });
    }

    // --- Scheinwerfer ---------------------------------------------------------
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, metalness: 0.6, roughness: 0.4 });
    const beamGeo = new THREE.CylinderGeometry(0.07, 1, 1, 64, 1, true);
    beamGeo.translate(0, -0.5, 0);
    const palette = (i: number) => (i % 2 === 0 ? CONGO : i % 4 === 1 ? LAVENDER : COOL_WHITE);
    const gain = (c: THREE.Color) => (c === CONGO ? 1.7 : 1);

    type Head = {
      pivot: THREE.Group;
      head: THREE.Group;
      beam: THREE.Mesh;
      beamMat: THREE.ShaderMaterial;
      pool: THREE.Mesh;
      poolMat: THREE.ShaderMaterial;
      lens: THREE.MeshBasicMaterial;
      cur: THREE.Vector3;
      color: THREE.Color;
      gobo: number;
      rot: number;
      spin: number;
      flash: number; // Klick: Flash auf Weiß, 100 %
      bump: number; // Cue: kurzes Aufleuchten in der eigenen Farbe
    };
    const heads: Head[] = [];
    for (let i = 0; i < N; i++) {
      const x = (i - (N - 1) / 2) * SPACING;
      const color = palette(i);
      const pivot = new THREE.Group();
      pivot.position.set(x, TRUSS_Y - 0.3, 0);
      scene.add(pivot);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.34), bodyMat);
      base.position.y = 0.06;
      pivot.add(base);
      const head = new THREE.Group();
      pivot.add(head);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.42, 24), bodyMat);
      body.position.y = 0.05;
      head.add(body);
      const lens = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(2.2), toneMapped: false });
      const lensMesh = new THREE.Mesh(new THREE.CircleGeometry(0.15, 24), lens);
      lensMesh.rotation.x = Math.PI / 2;
      lensMesh.position.y = -0.17;
      head.add(lensMesh);
      const beamMat = goboBeamMaterial(color);
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.y = -0.17;
      head.add(beam);
      const poolMat = goboPoolMaterial(color);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), poolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.y = FLOOR_Y + 0.01;
      scene.add(pool);
      heads.push({ pivot, head, beam, beamMat, pool, poolMat, lens, cur: new THREE.Vector3(x, FLOOR_Y, 1), color, gobo: 0, rot: 0, spin: 0.5, flash: 0, bump: 0 });
    }

    const hazeBox = new THREE.Vector3(34, 7, 6);
    const haze = hazePoints(2600, hazeBox, new THREE.Color('#a59cd8'));
    scene.add(haze);

    // --- Cues und Klicks -------------------------------------------------------
    let lastCue = -1e9;
    let clicked = false;
    const cue = (t: number) => {
      lastCue = t;
      const g = [1, 2, 3, 0, 2][Math.floor(Math.random() * 5)];
      const alt = Math.random() < 0.4;
      const spin = (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.7);
      heads.forEach((h, i) => {
        h.gobo = alt && i % 2 ? 0 : g;
        h.spin = i % 2 ? -spin : spin;
        h.bump = 0.6;
      });
    };

    // Hinweis für Besucher, verschwindet nach dem ersten Klick
    const hint = document.createElement('div');
    // On a phone the first tap also switches on tilt steering (scene.ts).
    hint.textContent = window.matchMedia('(pointer: coarse)').matches
      ? 'Tap a light to flash it · tilt to steer'
      : 'Click a light to flash it';
    Object.assign(hint.style, {
      position: 'absolute', top: '96px', left: '24px', zIndex: '3', padding: '6px 12px', borderRadius: '999px',
      font: '500 12px/1.2 ui-sans-serif, system-ui, sans-serif', color: '#e8e4ff', background: 'rgb(20 16 40 / 0.55)',
      border: '1px solid rgb(255 255 255 / 0.12)', backdropFilter: 'blur(6px)', transition: 'opacity .6s', opacity: '0',
      pointerEvents: 'none',
    } as CSSStyleDeclaration);
    wrap.appendChild(hint);
    setTimeout(() => { if (!clicked) hint.style.opacity = '1'; }, 1500);

    const scr = new THREE.Vector3();
    const headAt = (cx: number, cy: number) => {
      const rect = canvas.getBoundingClientRect();
      let best = -1;
      let bd = 46;
      heads.forEach((h, i) => {
        h.head.getWorldPosition(scr).project(camera);
        const d = Math.hypot(rect.left + ((scr.x + 1) / 2) * rect.width - cx, rect.top + ((1 - scr.y) / 2) * rect.height - cy);
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      return best;
    };
    let hover = -1;
    const inPanel = (e: MouseEvent) => {
      const r = wrap.getBoundingClientRect();
      return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    };
    const onMove = (e: PointerEvent) => {
      if (!canvas.isConnected) return window.removeEventListener('pointermove', onMove);
      const h = inPanel(e) ? headAt(e.clientX, e.clientY) : -1;
      if (h !== hover) {
        hover = h;
        document.documentElement.style.cursor = h >= 0 ? 'pointer' : '';
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!canvas.isConnected) return window.removeEventListener('click', onClick);
      if (!inPanel(e) || (e.target as HTMLElement).closest('a,button,input,textarea,select')) return;
      const i = headAt(e.clientX, e.clientY);
      // Klick auf einen Scheinwerfer: Flash auf Weiß, 100 %; daneben: alle
      if (i >= 0) heads[i].flash = 1;
      else heads.forEach((h) => (h.flash = 1));
      if (!clicked) {
        clicked = true;
        hint.style.opacity = '0';
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('click', onClick);

    // --- Der Verfolger-Fleck ---------------------------------------------------
    const orb = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: followspotTexture(),
        color: new THREE.Color(0.85, 0.85, 0.9),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        toneMapped: false,
      }),
    );
    const ORB_R = 0.26;
    const SPRITE = 256 / 102; // Sprite-Größe je Kernradius
    const spotK = LIGHT.spotSize / 1.3;
    // Sein Strahl: von oben vorn, außerhalb des Bildes (Quelle folgt dem Kopf
    // unter der Navigation, siehe unten)
    const fsSource = new THREE.Vector3(3.5, 5.2, 4.6);
    const fsMat = goboBeamMaterial(new THREE.Color(0.82, 0.85, 1.0));
    fsMat.uniforms.uIntensity.value = 0.75;
    const fsBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 1, 1, 48, 1, true).translate(0, -0.5, 0), fsMat);
    fsBeam.position.copy(fsSource);
    scene.add(fsBeam);
    let orbR = ORB_R;
    const home = new THREE.Vector3(1.4, 0.35, 2.0);
    orb.position.copy(home);
    scene.add(orb);
    const handoff = { x: 0, y: 0, r: 0, at: 0 };
    const arcPt = {} as ArcPoint;
    const ndc = new THREE.Vector3();
    const rayDir = new THREE.Vector3();
    const camFwd = new THREE.Vector3();
    const pxPerWorld = (depth: number, rect: DOMRect) =>
      rect.height / (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));

    const down = new THREE.Vector3(0, -1, 0);
    const dir = new THREE.Vector3();
    const goal = new THREE.Vector3();
    const aim = new THREE.Vector3();
    let follow = 0;

    // Breite Fenster: horizontalen Bildwinkel deckeln (sonst verzerren die
    // Ränder wie ein Weitwinkel) und die Kamera so weit zurücknehmen, dass die
    // Bildhöhe auf der Traverse gleich bleibt.
    const HALF_H = 7.2 * Math.tan(THREE.MathUtils.degToRad(19));
    let camZ = 7.2;
    const fitCamera = () => {
      const maxH = THREE.MathUtils.degToRad(62);
      const vf = Math.min(38, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(maxH / 2) / camera.aspect)));
      if (Math.abs(vf - camera.fov) > 0.01) {
        camera.fov = vf;
        camera.updateProjectionMatrix();
      }
      camZ = HALF_H / Math.tan(THREE.MathUtils.degToRad(vf / 2));
    };

    return (t, dt) => {
      fitCamera();
      camera.position.z = camZ;
      if (t - lastCue > 7) cue(t);
      follow += ((active() ? 1 : 0) - follow) * (1 - Math.exp(-dt * 3));

      // Cursor als Punkt im Raum (Ebene z = 1), die Strahlen zielen hindurch
      // Höher als bis auf die Köpfe des Publikums zielen sie nicht: darüber
      // folgt nur noch die Seite (Grenze in Bildschirmhöhe der Köpfe)
      ndc.set(0, CROWD_TOP_Y, 3.4).project(camera);
      const maxY = ndc.y;
      ndc.set(mouse.x, Math.min(mouse.y, maxY), 0.5).unproject(camera);
      rayDir.copy(ndc).sub(camera.position).normalize();
      aim.copy(camera.position).addScaledVector(rayDir, (1 - camera.position.z) / rayDir.z);

      heads.forEach((h, i) => {
        const ph = t * 0.55 + i * 0.6;
        const fan = Math.sin(t * 0.35) * 0.5;
        goal.set(h.pivot.position.x * (1 + fan * 0.6) + Math.sin(ph) * 1.6, FLOOR_Y, Math.cos(ph * 0.8) * 1.6 + 1.2);
        // Folgen: Richtung Linse → Cursor, bis zum Boden verlängert
        dir.set(aim.x + (h.pivot.position.x - aim.x) * 0.12, aim.y, aim.z).sub(h.pivot.position);
        if (dir.y > -0.15) dir.y = -0.15;
        const k = (FLOOR_Y - h.pivot.position.y) / dir.y;
        const fx = h.pivot.position.x + dir.x * k;
        const fz = THREE.MathUtils.clamp(h.pivot.position.z + dir.z * k, -3, 4);
        goal.lerp(dir.set(fx, FLOOR_Y, fz), follow * (hover === i ? 1 : 0.85));
        h.cur.lerp(goal, 1 - Math.exp(-dt * 3.2));

        dir.copy(h.cur).sub(h.pivot.position);
        const len = dir.length();
        h.head.quaternion.setFromUnitVectors(down, dir.normalize());
        // Mit Gobo fokussiert der Kegel etwas enger
        const spread = (h.gobo ? 0.3 : 0.38) + 0.08 * Math.sin(t * 0.5 + i);
        h.beam.scale.set(spread * len * 0.42, len * 1.15, spread * len * 0.42);
        h.rot += dt * h.spin;
        h.flash = Math.max(0, h.flash - dt * 1.4);
        h.bump = Math.max(0, h.bump - dt * 1.5);
        const fl = h.flash > 0.75 ? 1 : h.flash / 0.75; // kurz halten, dann abklingen
        const bu = h.beamMat.uniforms;
        const base = (0.75 + 0.3 * Math.max(0, Math.sin(t * 1.3 - i * 0.9)) + h.bump * 0.9 + (hover === i ? 0.5 : 0)) * gain(h.color);
        const pulse = THREE.MathUtils.lerp(base, 2.6, fl);
        bu.uColor.value.copy(h.color).lerp(FLASH_WHITE, fl);
        h.poolMat.uniforms.uColor.value.copy(bu.uColor.value);
        bu.uTime.value = t;
        bu.uIntensity.value = pulse;
        bu.uGobo.value = h.gobo;
        bu.uRot.value = h.rot;
        const pu = h.poolMat.uniforms;
        pu.uIntensity.value = pulse * 0.9;
        pu.uGobo.value = h.gobo;
        pu.uRot.value = h.rot;
        h.pool.position.set(h.cur.x, FLOOR_Y + 0.01, h.cur.z);
        const s = 0.6 + spread * len * 0.18;
        h.pool.scale.set(s, s, 1);
        h.lens.color.copy(bu.uColor.value).multiplyScalar(2.2 + fl * 3 + h.bump * 2 + (hover === i ? 1.5 : 0));
      });
      driftHaze(haze, hazeBox, dt);
      camera.position.x = mouse.x * 0.4;
      camera.lookAt(0, 0.95, 0);
      camera.updateMatrixWorld();
      const lift = new THREE.Matrix4();
      const mm = new THREE.Matrix4();
      crowd.forEach(({ m, base, ph }) => {
        base.forEach((b, i) => {
          mm.copy(b).premultiply(lift.makeTranslation(0, Math.max(0, Math.sin(t * 4.2 + ph[i])) * 0.05, 0));
          m.setMatrixAt(i, mm);
        });
        m.instanceMatrix.needsUpdate = true;
      });

      // Verfolger: vor der Freigabe schweben und Position melden, danach dem
      // gemeinsamen Bogen folgen (reel/handoff.ts).
      const rect = renderer.domElement.getBoundingClientRect();
      const vh = Math.max(1, window.innerHeight);
      const sP = window.scrollY;
      const e = releaseAt(sP / vh);
      const arc = window.__heroDropletArc;
      camera.getWorldDirection(camFwd);
      if (e > 0 && arc && !Number.isNaN(arc.x) && rect.height >= 1) {
        const p = arcAt(arc, sP, vh, arcPt);
        if (copyOpacity(p.yMax, arc.panelBottom) >= 1) {
          orb.visible = false;
        } else {
          orb.visible = true;
          ndc.set(((p.x - rect.left) / rect.width) * 2 - 1, -((p.y - window.scrollY - rect.top) / rect.height) * 2 + 1, 0.5);
          ndc.unproject(camera);
          rayDir.copy(ndc).sub(camera.position).normalize();
          const depth = home.clone().sub(camera.position).dot(camFwd);
          orb.position.copy(camera.position).addScaledVector(rayDir, depth / rayDir.dot(camFwd));
          const rw = p.r / pxPerWorld(depth, rect);
          orb.scale.set(rw * SPRITE * spotK, rw * SPRITE * p.squash * spotK, 1);
          orbR = rw;
        }
      } else {
        orb.visible = true;
        orb.position.set(home.x + Math.sin(t * 0.7) * 0.35 + mouse.x * 0.3, home.y + Math.sin(t * 1.1) * 0.18, home.z);
        const flick = 1 + 0.06 * Math.sin(t * 9.0) * Math.sin(t * 3.3);
        // Erst beim Scrollen an: die Iris öffnet sich (rückwärts schließt sie)
        const iris = THREE.MathUtils.smoothstep(sP / vh, 0.004, 0.04);
        orb.visible = iris > 0.001;
        orb.scale.set(ORB_R * SPRITE * flick * iris * spotK, ORB_R * SPRITE * flick * iris * spotK, 1);
        orbR = Math.max(1e-4, ORB_R * flick * iris);
        if (rect.height >= 1) {
          ndc.copy(orb.position).project(camera);
          const depth = orb.position.clone().sub(camera.position).dot(camFwd);
          handoff.x = rect.left + ((ndc.x + 1) / 2) * rect.width;
          handoff.y = rect.top + ((1 - ndc.y) / 2) * rect.height;
          handoff.r = ORB_R * pxPerWorld(depth, rect);
          handoff.at = performance.now();
          window.__heroDroplet = handoff;
        }
      }
      fsBeam.visible = orb.visible;
      // Quelle = Linse des Moving Heads unter der Navigation (follow-spot.ts), in die Szene projiziert
      const ph = window.__stageHead;
      if (ph && rect.height >= 1) {
        ndc.set(((ph.x - rect.left) / rect.width) * 2 - 1, -((ph.y - rect.top) / rect.height) * 2 + 1, 0.5);
        ndc.unproject(camera);
        rayDir.copy(ndc).sub(camera.position).normalize();
        fsSource.copy(camera.position).addScaledVector(rayDir, 3.2 / rayDir.dot(camFwd));
        fsBeam.position.copy(fsSource);
      }
      dir.copy(orb.position).sub(fsSource);
      const L = dir.length();
      fsBeam.quaternion.setFromUnitVectors(down, dir.normalize());
      fsBeam.scale.set(orbR * 1.7 * spotK, L * 2, orbR * 1.7 * spotK);
      fsMat.uniforms.uTime.value = t;
    };
  });
}
