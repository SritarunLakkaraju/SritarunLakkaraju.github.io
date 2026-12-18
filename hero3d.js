// Hero scene: a GPU particle nebula that morphs, as you scroll the hero, from a spiral
// galaxy to a sphere, a torus knot and a DNA double helix. Particles burst outward between
// shapes and swirl away from the cursor. Inside sits a liquid, shader-distorted core with a
// fresnel glow, circled by tilted orbit rings.
//
// Hero 3D scene ("Paper" theme): it exposes the same window.__hero3d = { frame, canvas },
// and main.js calls frame(t, heroProgress, pointerX, pointerY) from its single animation loop.
// Everything is core three.js (vendored); no textures or model files.
const root = document.documentElement;
if (root.classList.contains('motion')) init();

async function init() {
  const host = document.querySelector('.hero');
  if (!host) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'three';
  canvas.setAttribute('aria-hidden', 'true');
  if (document.readyState !== 'complete') await new Promise((r) => addEventListener('load', r, { once: true }));
  let THREE, renderer;
  try {
    THREE = await import('./vendor/three.module.min.js');
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
  } catch (e) {
    return; // no WebGL: the hero keeps its 2D scene
  }
  host.insertBefore(canvas, host.querySelector('.hero-frame'));
  renderer.setClearColor(0x000000, 0);

  const css = getComputedStyle(root);
  const C1 = new THREE.Color(css.getPropertyValue('--cyan').trim() || '#c4532f');
  const C2 = new THREE.Color(css.getPropertyValue('--violet').trim() || '#1f7a6d');
  const C3 = new THREE.Color(css.getPropertyValue('--ember').trim() || '#b7800f');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  const world = new THREE.Group();
  scene.add(world);

  // ------------------------------------------------------------ particle shapes
  const lowEnd = innerWidth < 700 || (navigator.hardwareConcurrency || 8) <= 4;
  const N = lowEnd ? 3500 : 8000;
  let seed = 7;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.2831853 * rnd());
  const A = new Float32Array(N * 3), B = new Float32Array(N * 3), Cc = new Float32Array(N * 3), D = new Float32Array(N * 3), R = new Float32Array(N * 4);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const j = i * 3;
    // A: spiral galaxy, 3 arms, thin disk with a bright bulge
    const arm = i % 3, rr = Math.pow(rnd(), 0.6) * 2.6, ang = arm * 2.094 + rr * 2.2 + gauss() * 0.22;
    A[j] = Math.cos(ang) * rr; A[j + 1] = gauss() * 0.06 * (2.8 - rr) * 0.6; A[j + 2] = Math.sin(ang) * rr;
    // B: sphere shell (fibonacci lattice) with a little thickness
    const y = 1 - (i / (N - 1)) * 2, ry = Math.sqrt(1 - y * y), th = golden * i, rs = 1.75 + gauss() * 0.04;
    B[j] = Math.cos(th) * ry * rs; B[j + 1] = y * rs; B[j + 2] = Math.sin(th) * ry * rs;
    // C: (2,3) torus knot, particles spread around the tube
    const u = (i / N) * Math.PI * 2 * 1, p = 2, q = 3, rk = 1.15 + 0.45 * Math.cos(q * u);
    const cx = rk * Math.cos(p * u), cy = rk * Math.sin(p * u), cz = 0.45 * Math.sin(q * u);
    const tube = 0.16 * Math.sqrt(rnd()), ta = rnd() * 6.2831853;
    Cc[j] = cx + Math.cos(ta) * tube; Cc[j + 1] = cy + Math.sin(ta) * tube; Cc[j + 2] = cz + Math.cos(ta + 1.3) * tube;
    // D: DNA double helix (two strands + rungs), standing upright
    const h = (i / N) * 4.4 - 2.2, turn = h * 3.2;
    if (i % 5 === 0) { // rung between the strands
      const s = rnd() * 2 - 1;
      D[j] = Math.cos(turn) * 0.75 * s; D[j + 1] = h; D[j + 2] = Math.sin(turn) * 0.75 * s;
    } else {
      const strand = i % 2 ? 0 : Math.PI;
      D[j] = Math.cos(turn + strand) * 0.75 + gauss() * 0.03; D[j + 1] = h + gauss() * 0.02; D[j + 2] = Math.sin(turn + strand) * 0.75 + gauss() * 0.03;
    }
    R[i * 4] = rnd(); R[i * 4 + 1] = rnd(); R[i * 4 + 2] = rnd(); R[i * 4 + 3] = 0.4 + rnd() * 0.6;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(A, 3));
  geo.setAttribute('aB', new THREE.BufferAttribute(B, 3));
  geo.setAttribute('aC', new THREE.BufferAttribute(Cc, 3));
  geo.setAttribute('aD', new THREE.BufferAttribute(D, 3));
  geo.setAttribute('aRnd', new THREE.BufferAttribute(R, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4);

  const pU = {
    uTime: { value: 0 }, uMorph: { value: 0 }, uPix: { value: 500 }, uSize: { value: lowEnd ? 0.04 : 0.048 },
    uMouse: { value: new THREE.Vector2(9, 9) }, uC1: { value: C1 }, uC2: { value: C2 }, uC3: { value: C3 }, uFade: { value: 1 },
  };
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: pU, transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    vertexShader: /* glsl */`
      uniform float uTime, uMorph, uPix, uSize;
      uniform vec2 uMouse;
      uniform vec3 uC1, uC2, uC3;
      attribute vec3 aB, aC, aD;
      attribute vec4 aRnd;
      varying vec3 vCol;
      varying float vA;
      float ease(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
      void main() {
        // each particle starts its morph a little later than its neighbour, so shapes "pour" into each other
        float m = uMorph - aRnd.x * 0.35;
        float s1 = ease(m), s2 = ease(m - 1.0), s3 = ease(m - 2.0);
        vec3 p = mix(position, aB, s1);
        p = mix(p, aC, s2);
        p = mix(p, aD, s3);
        float burst = 4.0 * (s1 * (1.0 - s1) + s2 * (1.0 - s2) + s3 * (1.0 - s3)); // 1 at the middle of a morph
        float ph = aRnd.y * 6.2831853;
        vec3 swirl = vec3(sin(p.y * 1.9 + uTime * 0.8 + ph), sin(p.z * 1.7 + uTime * 0.9 + ph * 1.3), sin(p.x * 1.6 + uTime * 0.7 + ph * 0.7));
        p += swirl * (0.02 + burst * 0.45 * aRnd.w);
        p += normalize(p + 1e-4) * burst * 0.6 * aRnd.w;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vec4 clip = projectionMatrix * mv;
        // cursor: push particles away in screen space, with a sideways twist
        vec2 ndc = clip.xy / clip.w;
        vec2 d = ndc - uMouse;
        float near = smoothstep(0.38, 0.0, length(d));
        vec2 dir = normalize(d + 1e-5);
        clip.xy += (dir + vec2(-dir.y, dir.x) * 0.6) * near * 0.12 * clip.w;
        gl_Position = clip;
        gl_PointSize = uSize * (0.35 + aRnd.z * 1.3) * (1.0 + burst * 0.5 + near * 0.5) * uPix / -mv.z;
        float g = fract(aRnd.y * 0.3 + length(p) * 0.22 + uTime * 0.025) * 0.92;
        g = pow(g, 1.7); // most particles in iris, magenta and orange as highlights
        vCol = g < 0.5 ? mix(uC1, uC2, g * 2.0) : mix(uC2, uC3, (g - 0.5) * 2.0);
        vCol = mix(vCol, uC1, near * 0.5);
        vA = (0.45 + 0.55 * aRnd.w) * (1.0 + near * 0.4);
      }`,
    fragmentShader: /* glsl */`
      uniform float uFade;
      varying vec3 vCol;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float core = smoothstep(0.22, 0.12, d);          // sharp centre
        float halo = smoothstep(0.5, 0.15, d) * 0.35;    // faint glow around it
        vec3 c = mix(vCol, vec3(1.0), 0.18 + halo);          // lighter, brighter tints on paper
        gl_FragColor = vec4(c, (core + halo * 0.6) * vA * 0.7 * uFade);
      }`,
  }));
  world.add(points);

  // ------------------------------------------------------------ liquid core
  const cU = { uTime: { value: 0 }, uAmp: { value: 0.18 }, uC1: { value: C1 }, uC2: { value: C2 }, uC3: { value: C3 }, uFade: { value: 1 } };
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62, lowEnd ? 10 : 28), new THREE.ShaderMaterial({
    uniforms: cU, transparent: true, depthWrite: true, blending: THREE.NormalBlending,
    vertexShader: /* glsl */`
      uniform float uTime, uAmp;
      varying vec3 vN, vV;
      varying float vW;
      float wave(vec3 p) {
        return sin(p.x * 3.1 + uTime * 1.3) * sin(p.y * 2.7 - uTime * 1.1) * sin(p.z * 3.3 + uTime * 0.9)
             + 0.5 * sin(p.x * 6.0 - uTime * 1.7 + p.z * 4.0) * sin(p.y * 5.0 + uTime * 1.2);
      }
      void main() {
        float w = wave(normal * 1.4);
        vW = w;
        vec3 p = position + normal * w * uAmp;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uC1, uC2, uC3;
      uniform float uFade, uTime;
      varying vec3 vN, vV;
      varying float vW;
      void main() {
        // matte, softly lit gradient blob (reads like clay or glass on a light page)
        vec3 L = normalize(vec3(-0.5, 0.8, 0.6));
        float diff = dot(vN, L) * 0.5 + 0.5;
        float rim = pow(1.0 - abs(dot(vN, vV)), 3.0);
        vec3 col = mix(uC1, uC3, smoothstep(-0.9, 0.9, vN.y + vW * 0.4));
        col = mix(col, uC2, smoothstep(0.3, 1.0, -vN.x) * 0.6);
        col = mix(col, vec3(1.0), 0.12);
        col *= 0.82 + diff * 0.35;
        col += rim * 0.25 + pow(max(dot(reflect(-L, vN), vV), 0.0), 24.0) * 0.35;   // soft highlight
        gl_FragColor = vec4(col, 0.96 * uFade);
      }`,
  }));
  world.add(core);

  // ------------------------------------------------------------ orbit rings
  const rings = [];
  [[2.35, 0.5, 0, C1], [2.6, -0.35, 0.9, C2], [2.9, 1.2, -0.4, C3]].forEach(([r, rx, rz, c]) => {
    const pts = [];
    for (let k = 0; k <= 256; k++) { const a = (k / 256) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r)); }
    const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.35, blending: THREE.NormalBlending, depthWrite: false }));
    line.rotation.set(rx, 0, rz);
    world.add(line); rings.push(line);
  });

  // ------------------------------------------------------------ sizing
  let W = 1, H = 1, wide = true, dprCap = 1.5, quality = 1;
  const resize = () => {
    W = host.clientWidth || innerWidth; H = host.clientHeight || innerHeight; wide = W >= 980;
    dprCap = W < 700 ? 1 : 1.5;
    renderer.setPixelRatio(Math.max(0.6, Math.min(devicePixelRatio || 1, dprCap) * quality));
    renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    pU.uPix.value = (H * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  };
  resize();
  addEventListener('resize', resize);

  // ------------------------------------------------------------ frame (called by main.js)
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  let slow = 0, good = 0, last = 0, morph = 0, cx = 0, cy = 0, mx = 9, my = 9, spin = 0;
  const born = performance.now();
  const frame = (t, p, px, py) => {
    const raw = last ? t - last : 16; last = t;
    const dt = Math.min(0.05, raw / 1000);
    // adaptive quality: if frames are slow for a while, render fewer pixels; recover when there is headroom
    slow = slow * 0.95 + (raw > 24 ? 1 : 0) * 0.05;
    if (slow > 0.5 && quality > 0.6) { quality -= 0.15; slow = 0; resize(); }
    else if (slow < 0.02 && quality < 1 && ++good > 240) { quality = Math.min(1, quality + 0.15); good = 0; resize(); }
    const time = (t - born) / 1000;
    // scroll drives the morph: galaxy -> sphere -> knot -> helix over the first 60% of the hero
    const target = clamp(p / 0.6) * 3;
    morph += (target - morph) * (1 - Math.exp(-dt * 5));
    pU.uMorph.value = morph; pU.uTime.value = time; cU.uTime.value = time;
    cU.uAmp.value = 0.09 + 0.05 * Math.sin(time * 0.9) + 0.14 * Math.abs(Math.sin(morph * Math.PI));
    // pointer: smooth parallax for the camera, raw position for the particle swirl
    cx += (px - cx) * (1 - Math.exp(-dt * 4)); cy += (py - cy) * (1 - Math.exp(-dt * 4));
    const active = Math.abs(px) + Math.abs(py) > 0.001;
    mx += ((active ? px * 2 : 9) - mx) * (1 - Math.exp(-dt * 10)); my += ((active ? -py * 2 : 9) - my) * (1 - Math.exp(-dt * 10));
    pU.uMouse.value.set(mx, my);
    spin += dt * (0.12 + 0.5 * Math.abs(Math.sin(morph * Math.PI)));
    world.rotation.y = spin + p * 1.4;
    world.rotation.x = 0.35 - p * 0.5 + cy * 0.35;
    world.position.x = wide ? 2.5 : 0;
    world.scale.setScalar(wide ? 0.82 : 0.7);
    world.position.y = wide ? 0 : 1.2; // on phones float it above the text block
    rings.forEach((r, i) => { r.rotation.y += dt * (0.15 + i * 0.07) * (i % 2 ? -1 : 1); r.material.opacity = 0.14 + 0.12 * Math.sin(time * 1.2 + i * 2); });
    camera.position.set(cx * 1.6 + (wide ? 0.4 : 0), -cy * 1.0, (wide ? 7.2 : 8.6) - p * 2.2);
    camera.lookAt(wide ? 1.4 : 0, 0, 0);
    const fade = wide ? 1 : 0.16; // behind the centred text on narrow screens, keep it quieter
    pU.uFade.value = fade; cU.uFade.value = fade;
    renderer.render(scene, camera);
  };
  window.__hero3d = { frame, canvas };
}
