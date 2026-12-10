/**
 * Der Verfolger über der ganzen Seite: ein Moving Head unter der Navigation
 * und sein Lichtkegel auf den Fleck, den die Reel-Mechanik zeichnet
 * (window.__stageBall, reel/morph.ts). Vorher zielt er auf den Fleck in der
 * Hero-Szene (window.__heroDroplet, rig.ts).
 *
 * Der Kegel ist ein WebGL-Shader auf einer festen Ebene mit
 * `mix-blend-mode: screen`, die Text und Bilder darunter aufhellt; ohne
 * WebGL ein einfaches 2D-Trapez. Der Kopf liegt auf einer eigenen Ebene mit
 * normaler Deckung.
 */
import { LIGHT } from './light';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function mountFollowSpot() {
  const cv = document.createElement('canvas');
  Object.assign(cv.style, {
    position: 'fixed', inset: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: '45',
    mixBlendMode: 'screen',
  } as CSSStyleDeclaration);
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d')!;
  let w = 0;
  let h = 0;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const resize = () => {
    w = window.innerWidth;
    h = window.innerHeight;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize);

  // Kegel von der Quelle s zum Kreis (cx, cy, r): Tangenten-Trapez mit Verlauf
  const cone = (sx: number, sy: number, cx: number, cy: number, r: number, rgb: string, a0: number, a1: number) => {
    const dx = cx - sx;
    const dy = cy - sy;
    const L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L;
    const ny = dx / L;
    const lens = Math.max(3, r * 0.08);
    const g = ctx.createLinearGradient(sx, sy, cx, cy);
    g.addColorStop(0, `rgba(${rgb},${a0})`);
    g.addColorStop(1, `rgba(${rgb},${a1})`);
    ctx.save();
    ctx.filter = 'blur(6px)';
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(sx + nx * lens, sy + ny * lens);
    ctx.lineTo(cx + nx * r, cy + ny * r);
    ctx.lineTo(cx - nx * r, cy - ny * r);
    ctx.lineTo(sx - nx * lens, sy - ny * lens);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  // --- Strahl als Shader (pro Pixel, daher ohne Lagenstufen) ------------------
  // Querschnitt als Gauß-Abfall wie beim Lightspot, Haze aus verwirbeltem fbm-
  // Rauschen in Strahlkoordinaten, Dithering gegen 8-Bit-Bänder im Dunkeln.
  const BEAM_FS = `
precision highp float;
uniform vec2 uRes; uniform float uScale;
uniform vec2 uSrc; uniform vec2 uTgt; uniform float uR; uniform float uLens; uniform vec2 uPool;
uniform float uOn; uniform float uTime;
uniform vec3 uOuter; uniform vec3 uCore; uniform float uPoolGain; uniform float uBloom; uniform float uBloomSize;
uniform float uEdge; uniform float uGain; uniform float uHaze; uniform float uHazeSpeed;
float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + vec2(1., 1.)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * vn(p); p = p * 2.03 + vec2(17.1, 9.7); a *= .5; } return s; }
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uScale;
  vec2 d = uTgt - uSrc; float L = max(length(d), 1.); vec2 dir = d / L; vec2 nrm = vec2(-dir.y, dir.x);
  vec2 rel = p - uSrc; float along = dot(rel, dir); float t = along / L; float perp = dot(rel, nrm);
  float w = mix(uLens, uR, clamp(t, 0., 1.3));
  float q = perp / w;
  // Querschnitt: weicher Kern plus breiter Streusaum
  float gauss = .6 * exp(-q * q * 2.4) + .4 * exp(-q * q * .7);
  // definierter: Plateau mit schmaler weicher Kante, dazu ein Rest Streusaum
  float plate = (1. - smoothstep(.72, 1.04, abs(q))) * .88 + .12 * exp(-q * q * .6);
  float cross = mix(gauss, plate, uEdge);
  float core = exp(-q * q * 8.);
  // Längs: hell an der Linse, ab der Mitte flacher, läuft im Ziel aus
  float lon = smoothstep(-.005, .03, t) * (.48 + .52 * exp(-t * 2.2)) * (1. - smoothstep(.78, 1.1, t));
  // Haze: gestreckte Schlieren, die langsam von der Lampe weg ziehen
  float tt = uTime * uHazeSpeed;
  vec2 hp = vec2(along * .0042 - tt * .07, q * .55 + tt * .015);
  float hz = fbm(hp + .8 * vec2(fbm(hp * 1.6 + tt * .04), fbm(hp * 1.3 - tt * .03)));
  float haze = max(0., mix(1., mix(.25, 1.6, smoothstep(.3, .78, hz)), uHaze));
  float beam = cross * lon * haze * uGain;
  // feiner Dunst im ganzen Raum um den Strahl
  float room = exp(-q * q * .08) * lon * (.5 + .5 * haze) * .1;
  // Pfütze: Gauß wie der Lightspot, leicht betonter Rand, etwas Haze darin
  vec2 e2 = (p - uTgt) / uPool; float e = length(e2);
  float pool = exp(-e * e * 2.2) + .1 * exp(-pow((e - .8) / .13, 2.));
  float pHaze = mix(.8, 1.15, fbm((p - uTgt) * .006 + vec2(uTime * .03, 0.)));
  // Linsen-Bloom
  float lr = length(p - uSrc);
  float bs = max(.05, uBloomSize);
  float bloom = exp(-lr * lr / (300. * bs * bs)) + .3 * exp(-lr / (45. * bs));
  vec3 violet = uOuter, lav = uCore, wht = vec3(.96, .95, 1.);
  vec3 col = violet * (beam * .4 + room + pool * .32 * pHaze * uPoolGain)
           + mix(lav, wht, core) * core * lon * haze * .2 * uGain
           + wht * exp(-e * e * 4.) * .16 * pHaze * uPoolGain
           + wht * bloom * .55 * uBloom;
  col *= uOn;
  col += (h(gl_FragCoord.xy + fract(uTime * 7.) * 91.) - .5) / 255.;
  gl_FragColor = vec4(max(col, 0.), 1.);
}`;
  const makeGlBeam = () => {
    const c = document.createElement('canvas');
    Object.assign(c.style, {
      position: 'fixed', inset: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: '44',
      mixBlendMode: 'screen', display: 'none',
    } as CSSStyleDeclaration);
    const gl = c.getContext('webgl', { alpha: false, antialias: false, premultipliedAlpha: false });
    if (!gl) return null;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    const vs = sh(gl.VERTEX_SHADER, 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }');
    const fs = sh(gl.FRAGMENT_SHADER, BEAM_FS);
    if (!vs || !fs) return null;
    const pr = gl.createProgram()!;
    gl.attachShader(pr, vs);
    gl.attachShader(pr, fs);
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const U = (n: string) => gl.getUniformLocation(pr, n);
    const u = { res: U('uRes'), scale: U('uScale'), src: U('uSrc'), tgt: U('uTgt'), r: U('uR'), lens: U('uLens'), pool: U('uPool'), on: U('uOn'), time: U('uTime'), outer: U('uOuter'), core: U('uCore'), poolGain: U('uPoolGain'), bloom: U('uBloom'), bloomSize: U('uBloomSize'), edge: U('uEdge'), gain: U('uGain'), haze: U('uHaze'), hazeSpeed: U('uHazeSpeed') };
    document.body.appendChild(c);
    // alles ist weich, daher reicht CSS-Auflösung; spart auf Retina drei Viertel
    const scale = Math.min(window.devicePixelRatio || 1, 1);
    let shown = false;
    return {
      draw(sx: number, sy: number, tx: number, ty: number, r: number, prx: number, pry: number, on: number, t: number) {
        const W = Math.round(w * scale);
        const H = Math.round(h * scale);
        if (c.width !== W || c.height !== H) {
          c.width = W;
          c.height = H;
          gl.viewport(0, 0, W, H);
        }
        gl.uniform2f(u.res, W, H);
        gl.uniform1f(u.scale, scale);
        gl.uniform2f(u.src, sx, sy);
        gl.uniform2f(u.tgt, tx, ty);
        gl.uniform1f(u.r, r);
        gl.uniform1f(u.lens, 7);
        gl.uniform2f(u.pool, prx, pry);
        gl.uniform1f(u.on, on);
        gl.uniform1f(u.time, t);
        // kühles Weiß
        gl.uniform3f(u.outer, 0.62, 0.66, 1.0);
        gl.uniform3f(u.core, 0.9, 0.92, 1.0);
        gl.uniform1f(u.poolGain, 0.55);
        gl.uniform1f(u.bloom, 0.7 * LIGHT.halo);
        gl.uniform1f(u.bloomSize, LIGHT.haloSize);
        gl.uniform1f(u.edge, LIGHT.beamEdge);
        gl.uniform1f(u.gain, LIGHT.beamGain);
        gl.uniform1f(u.haze, LIGHT.haze);
        gl.uniform1f(u.hazeSpeed, LIGHT.hazeSpeed);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (!shown) c.style.display = 'block';
        shown = true;
      },
      hide() {
        if (shown) c.style.display = 'none';
        shown = false;
      },
      destroy() {
        c.remove();
      },
    };
  };
  const glb = makeGlBeam();

  // --- Moving Head unter dem Menü: eigene Ebene mit normaler Deckung -----------
  const hc = document.createElement('canvas');
  Object.assign(hc.style, {
    position: 'fixed', left: '0', top: '0', width: '100vw', height: '180px', pointerEvents: 'none', zIndex: '46',
  } as CSSStyleDeclaration);
  document.body.appendChild(hc);
  const hx = hc.getContext('2d')!;
  let hcW = 0;
  const drawHead = (x: number, y: number, ang: number, alpha: number, lens: number, rgb: string) => {
    const W = Math.round(w * dpr);
    const H = Math.round(180 * dpr);
    if (hc.width !== W || hcW !== w) {
      hc.width = W;
      hc.height = H;
      hcW = w;
    }
    hx.setTransform(dpr, 0, 0, dpr, 0, 0);
    hx.clearRect(0, 0, w, 180);
    if (alpha < 0.01) return;
    hx.save();
    hx.globalAlpha = alpha;
    hx.translate(x, y);
    // Haken und Sockel an der Unterkante der Navigation
    hx.fillStyle = '#26232e';
    hx.fillRect(-4, -26, 8, 10);
    const base = hx.createLinearGradient(0, -18, 0, -8);
    base.addColorStop(0, '#3a3645');
    base.addColorStop(1, '#1c1a22');
    hx.fillStyle = base;
    hx.beginPath();
    hx.roundRect(-24, -18, 48, 10, 3);
    hx.fill();
    // Bügel (Yoke), schwenkt leicht mit
    hx.save();
    hx.scale(Math.max(0.55, Math.abs(Math.cos(ang * 0.6))), 1);
    hx.strokeStyle = '#2f2b38';
    hx.lineWidth = 6;
    hx.lineCap = 'round';
    hx.beginPath();
    hx.moveTo(-21, -9);
    hx.lineTo(-21, 6);
    hx.moveTo(21, -9);
    hx.lineTo(21, 6);
    hx.moveTo(-21, -9);
    hx.lineTo(21, -9);
    hx.stroke();
    hx.restore();
    // Kopf, zur Zielrichtung gekippt
    hx.rotate(ang);
    const body = hx.createLinearGradient(-16, 0, 16, 0);
    body.addColorStop(0, '#15131a');
    body.addColorStop(0.35, '#3b3648');
    body.addColorStop(0.6, '#25212e');
    body.addColorStop(1, '#100e14');
    hx.fillStyle = body;
    hx.beginPath();
    hx.moveTo(-15, -12);
    hx.lineTo(15, -12);
    hx.quadraticCurveTo(18, 6, 15, 22);
    hx.lineTo(-15, 22);
    hx.quadraticCurveTo(-18, 6, -15, -12);
    hx.fill();
    // Lüftungsschlitze
    hx.strokeStyle = 'rgba(255,255,255,0.07)';
    hx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      hx.beginPath();
      hx.moveTo(-9, -7 + i * 4);
      hx.lineTo(9, -7 + i * 4);
      hx.stroke();
    }
    // Drehachse
    hx.fillStyle = '#4a4458';
    hx.beginPath();
    hx.arc(0, 4, 3.2, 0, Math.PI * 2);
    hx.fill();
    // Linsenring und Linse
    hx.fillStyle = '#0c0b10';
    hx.beginPath();
    hx.ellipse(0, 22, 14, 4.5, 0, 0, Math.PI * 2);
    hx.fill();
    hx.globalCompositeOperation = 'lighter';
    const lg = hx.createRadialGradient(0, 22, 0, 0, 22, 22);
    lg.addColorStop(0, `rgba(255,255,255,${lens})`);
    lg.addColorStop(0.3, `rgba(${rgb},${0.8 * lens})`);
    lg.addColorStop(1, `rgba(${rgb},0)`);
    hx.fillStyle = lg;
    hx.beginPath();
    hx.ellipse(0, 22, 22, 12, 0, 0, Math.PI * 2);
    hx.fill();
    hx.restore();
  };
  const NAV_Y = 96; // Kopfmitte knapp unter der Navigationskante
  const vf = { ang: 0, a: 0, lens: 0, placed: false, tx: 0, ty: 0, seenPage: -1e9 };

  let raf = 0;
  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    ctx.clearRect(0, 0, w, h);

    {
      // Kopf unter dem Menü; zielt auf den Lichtfleck auf der Seite, vorher auf
      // den in der Szene (window.__heroDroplet)
      const head = { x: w * 0.86, y: NAV_Y };
      const b = window.__stageBall;
      const hd = (window as unknown as { __heroDroplet?: { x: number; y: number; at: number } }).__heroDroplet;
      const page = b && now - b.at < 300 && b.opacity > 0.01 ? b : null;
      const k = page ? page.opacity * (1 - Math.min(1, page.shape * 1.6)) : 0;
      // Szene nur, solange die Seite noch keinen Fleck hat; danach hält der
      // Kopf das letzte Ziel, statt auf die (ganz woanders liegende) Szene
      // zurückzuspringen
      if (page) vf.seenPage = now;
      const tgt = page ?? (hd && now - hd.at < 400 && now - vf.seenPage > 1500 && window.scrollY < h * 0.5 ? hd : null);
      // sichtbar, sobald die Iris aufgeht (wie in rig.ts)
      const irisS = window.scrollY / h;
      const iris = Math.min(1, Math.max(0, (irisS - 0.004) / 0.036));
      if (tgt) {
        // Zielpunkt glätten (Pan/Tilt hat Masse), Winkel ohne Sprung über ±180°
        // und mit begrenzter Schwenkgeschwindigkeit nachführen
        if (!vf.placed) {
          vf.tx = tgt.x;
          vf.ty = tgt.y;
        } else {
          const kt = 1 - Math.exp(-dt * 10);
          vf.tx = lerp(vf.tx, tgt.x, kt);
          vf.ty = lerp(vf.ty, tgt.y, kt);
        }
        const want = Math.atan2(Math.max(8, vf.ty - head.y), vf.tx - head.x) - Math.PI / 2;
        if (!vf.placed) vf.ang = want;
        else {
          let d = want - vf.ang;
          d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
          const step = d * (1 - Math.exp(-dt * 9));
          const cap = 4 * dt; // rad/s
          vf.ang += Math.max(-cap, Math.min(cap, step));
        }
        vf.placed = true;
      }
      vf.a = lerp(vf.a, tgt && iris > 0 ? 1 : 0, 1 - Math.exp(-dt * 5));
      vf.lens = lerp(vf.lens, iris * (page ? Math.max(0.35, k) : 1), 1 - Math.exp(-dt * 8));
      const lx = head.x - Math.sin(vf.ang) * 22;
      const ly = head.y + Math.cos(vf.ang) * 22;
      window.__stageHead = { x: lx, y: ly };
      if (page && k > 0.01) {
        const sr = page.r * LIGHT.spotSize;
        if (glb) glb.draw(lx, ly, page.x, page.y, sr * 0.75 * LIGHT.beamWidth, sr * 1.05, sr * 1.05, Math.min(1, k * 1.1), now / 1000);
        else cone(lx, ly, page.x, page.y, sr * 0.8, '205,212,255', 0.05 * k, 0.32 * k);
      } else glb?.hide();
      drawHead(head.x, head.y, vf.ang, vf.a, vf.lens, '205,212,255');
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
    cv.remove();
    glb?.destroy();
    hc.remove();
  };
}
