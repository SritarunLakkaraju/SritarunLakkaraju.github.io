(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
  const jobs = [];                                   // everything that moves shares one rAF loop
  const seen = (el, fn, opt) => new IntersectionObserver(es => es.forEach(e => fn(e.isIntersecting, e)), opt).observe(el);

  const touch = !matchMedia('(hover:hover) and (pointer:fine)').matches, small = innerWidth <= 860;

  /* ---------- in-page links ---------- */
  const go = y => scrollTo({ top: y, behavior: still ? 'auto' : 'smooth' });
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]'); if (!a) return;
    const t = a.getAttribute('href') === '#top' ? document.body : $(a.getAttribute('href')); if (!t) return;
    e.preventDefault();
    go(t === document.body ? 0 : t.getBoundingClientRect().top + scrollY - (t.matches('.band') ? 0 : 90));
    if (t !== document.body) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
    history.replaceState(null, '', a.getAttribute('href'));
  });

  /* ---------- positions: measured when the page changes size, never while scrolling ---------- */
  const spots = []; let vh = innerHeight, sy = scrollY, vel = 0, moved = 0;
  const measure = () => { vh = innerHeight; for (const s of spots) { const r = s.el.getBoundingClientRect(); s.top = r.top + scrollY; s.h = r.height; } };
  const spot = el => { const s = { el, top: 0, h: 0 }; spots.push(s); return s; };

  /* ---------- ink ---------- */
  const COBALT = [2.3, 1.55, .09], CORAL = [.0, 1.15, 1.3], SKY = [.75, .28, .0];
  const WHITE = [.55, .5, .2], ROSE = [1.5, .35, .2], LIGHT = [.25, .7, .35], NONE = [0, 0, 0, 0, [0, 0, 0], 1];
  const add = (c, k) => c.map(v => v * k);
  const inks = [];
  function ink(sel, opt, tint, ahead) {
    const c = $(sel); if (!c || still) return;
    try {
      const f = new Fluid(c, opt); inks.push(f); f.tint = tint;
      seen(c, v => { f.on = v; }, { rootMargin: ahead });
      new ResizeObserver(() => f.size()).observe(c);
      jobs.push((t, ms) => { if (!touch || t - moved > 140) f.frame(ms); });   // on phones the ink waits while a finger scrolls
    } catch (e) { /* the CSS gradient underneath stays */ }
  }
  ink('#ink', {
    paper: [1, 1, 1], mode: small ? 2 : 1, fade: .99, warm: 2.5, lite: small || touch,
    emit(t, k) {
      const a = Math.sin(t * .37), b = Math.cos(t * .29), cx = small ? .55 : .76, r = small ? 1.7 : 1;
      return [
        [cx + a * .1, .8 + b * .05, -.05 * b * k, -.085 * k, add(COBALT, .062 * k), .006 * r],
        [cx + .05 + .12 * b, .24 + a * .08, .07 * a * k, .06 * k, add(CORAL, .07 * k), .0045 * r],
        [cx - .1 + .06 * Math.sin(t * .6), .52, .05 * Math.cos(t * .8) * k, .05 * a * k, add(SKY, .036 * k), .008 * r]];
    }
  }, n => add(n % 3 ? COBALT : CORAL, .11), '0px');
  // phones keep the plain blue footer; elsewhere the second pool is prepared once the page is idle
  if (!small && !touch) addEventListener('load', () => setTimeout(() => ink('#ink2', {
    paper: [.102, .204, .91], mode: 0, fade: .985, warm: 0,
    emit(t, k) {
      const a = Math.sin(t * .4), b = Math.cos(t * .33);
      return [[.8 + a * .1, .85, -.05 * b * k, -.07 * k, add(ROSE, .05 * k), .006],
        [.92, .3 + b * .15, -.06 * k, .04 * a * k, add(WHITE, .04 * k), .006], NONE];
    }
  }, () => add(LIGHT, .09), '300px'), 1200));
  let lx = null, ly = null, px = null, py = null, n = 0;
  if (!touch) {
    addEventListener('pointermove', e => { lx = e.clientX; ly = e.clientY; }, { passive: true });
    jobs.push(() => {                                 // one stir per frame, however many events the mouse sends
      if (lx === px && ly === py) return;
      if (px !== null) for (const f of inks) if (f.on && !f.dead) f.pointer(lx, ly, lx - px, ly - py, f.tint(++n >> 5));
      px = lx; py = ly;
    });
  }

  /* ---------- project names stretch open once; bands have a liquid top edge ---------- */
  if (!still) $$('.swell').forEach(el => seen(el.parentNode, v => { if (v) el.classList.add('in'); }, { rootMargin: '0px 0px -12% 0px' }));
  const edges = $$('.edge').map(el => ({ el, at: spot(el.closest('.band')), last: -1 }));
  let bulge = 0, bv = 0;
  if (!still) jobs.push(() => {
    bv += (Math.min(Math.abs(vel) * 2.2, 70) - bulge) * .09; bv *= .74; bulge += bv; vel *= .94;   // spring
    for (const o of edges) {
      const y = o.at.top - sy; if (y < -20 || y > vh + 160) continue;
      const h = clamp((mix(8, 74, clamp(y / vh)) + bulge) / 118);
      if (Math.abs(h - o.last) > .002) { o.last = h; o.el.style.transform = `scaleY(${h.toFixed(3)})`; }
    }
  });

  /* ---------- LedgerLock: 300 orders, three records each. The GPU moves all 900 dots in one draw call ---------- */
  const lc = $('#ledger-canvas'), g = lc.getContext('webgl', { antialias: false, depth: false });
  if (!g) lc.closest('figure').hidden = true;
  else {
    const N = 300, FLAG = 12, sec = spot($('.pin-wrap')), marks = $$('.dots span'), steps = $$('.steps li');
    let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const flagged = new Set(); while (flagged.size < FLAG) flagged.add(Math.floor(rnd() * N));
    const order = [...flagged], slot = []; let m = 0;
    for (let i = 0; i < N; i++) slot[i] = flagged.has(i) ? -1 - order.indexOf(i) : m++;
    const data = []; for (let j = 0; j < 3; j++) for (let i = 0; i < N; i++) data.push(rnd() * 6.283, Math.sqrt(rnd()), rnd() * .35, rnd() * 6.283, j, slot[i]);
    const VS = `attribute vec4 a; attribute vec2 b; uniform vec2 S; uniform vec4 G; uniform vec3 Z; uniform float p, t, d; varying vec4 c;
      void main(){ float j=b.x, sl=b.y, e=clamp((p*1.35-a.z)/.8,0.,1.); e=e<.5?4.*e*e*e:1.-pow(2.-2.*e,3.)/2.;
        float w=a.x+t*.12;
        vec2 h=vec2(S.x*(.17+.33*j),S.y*.42)+vec2(cos(w),sin(w))*a.y*Z.x+vec2(0.,sin(t*1.1+a.w)*2.), q;
        if(sl>-.5) q=vec2(G.y+mod(sl,24.)*G.x, G.z+floor((sl+.5)/24.)*G.x);
        else q=vec2(G.y+(-sl-1.)*G.x*1.5, G.w)+Z.z*.9*vec2(j==1.?1.:0., j==2.?1.:0.);
        float k=sin(e*3.14159)*46.*(j==1.?.5:j-1.);
        vec2 o=mix(h,q,e)+vec2(k*.5,k);
        float al=sl>-.5&&j>.5?1.-clamp((e-.82)/.18,0.,1.):1.;
        vec3 x=j<.5?vec3(.102,.204,.91):j<1.5?vec3(.49,.706,1.):vec3(.043,.063,.125);
        if(sl<-.5&&e>.5&&j<1.5) x=vec3(1.,.294,.243);
        c=vec4(x,1.)*al; gl_PointSize=(mix(Z.y,Z.z,e)*2.+1.)*d; gl_Position=vec4(o.x/S.x*2.-1.,1.-o.y/S.y*2.,0.,1.); }`;
    const FS = 'precision mediump float; varying vec4 c; void main(){ gl_FragColor=c*(1.-smoothstep(.8,1.,length(gl_PointCoord-.5)*2.)); }';
    const P = g.createProgram();
    for (const [type, src] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]]) { const x = g.createShader(type); g.shaderSource(x, src); g.compileShader(x); g.attachShader(P, x); }
    g.bindAttribLocation(P, 0, 'a'); g.bindAttribLocation(P, 1, 'b'); g.linkProgram(P); g.useProgram(P);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array(data), g.STATIC_DRAW);
    g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 4, g.FLOAT, false, 24, 0);
    g.enableVertexAttribArray(1); g.vertexAttribPointer(1, 2, g.FLOAT, false, 24, 16);
    g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    const U = {}; for (const n of ['S', 'G', 'Z', 'p', 't', 'd']) U[n] = g.getUniformLocation(P, n);
    let p = still ? 1 : 0, k = p, on = true, cur = -1, shown = '';
    const draw = t => {
      g.uniform1f(U.p, p); g.uniform1f(U.t, t / 1000); g.clear(g.COLOR_BUFFER_BIT); g.drawArrays(g.POINTS, 0, N * 3);
      const a = (1 - clamp(p * 6)).toFixed(2), b = clamp((p - .82) * 8).toFixed(2);
      if (a + b !== shown) { shown = a + b; marks.forEach((x, i) => { x.style.opacity = i < 3 ? a : b; }); }
    };
    new ResizeObserver(() => {
      const d = Math.min(devicePixelRatio || 1, 2), W = lc.clientWidth, H = lc.clientHeight; if (!W) return;
      const cr = Math.min(W * .15, H * .2), gw = Math.min(W * .94, H * 1.35), st = gw / 24, gx = (W - gw) / 2 + st / 2, gy = H * .16, low = gy + 12 * st + H * .13, r1 = st * .33;
      lc.width = W * d; lc.height = H * d; g.viewport(0, 0, lc.width, lc.height);
      g.uniform2f(U.S, W, H); g.uniform4f(U.G, st, gx, gy, low); g.uniform3f(U.Z, cr, Math.max(1.5, cr / 40), r1); g.uniform1f(U.d, d);
      marks.forEach((x, i) => { x.style.left = (i < 3 ? W * (.17 + .33 * i) : gx - r1) + 'px'; x.style.top = (i < 3 ? H * .42 + cr + 14 : (i < 4 ? gy : low) - r1 - 30) + 'px'; });
      draw(performance.now());
    }).observe(lc);
    if (!still) {
      seen(lc, v => { on = v; });
      jobs.push(t => {
        if (!on) return;
        const at = clamp((sy - sec.top) / (sec.h - vh)), was = p; if (Math.abs(at - k) > 1e-4) k += (at - k) * .2;   // glide to where the page is
        p = clamp((k - .12) / .66);
        const st = k < .2 ? 0 : k < .74 ? 1 : 2;
        if (st !== cur) { cur = st; steps.forEach((l, i) => l.classList.toggle('on', i === st)); }
        if (p < 1 || was < 1) draw(t);
      });
    }
  }

  /* ---------- RAG: slang becomes official wording ---------- */
  const ask = $('.ask');
  if (ask) {
    const b = $('#gloss'), set = v => { ask.classList.toggle('formal', v); b.setAttribute('aria-pressed', v); b.textContent = v ? 'Show the student’s words' : 'Apply the glossary'; };
    b.hidden = false; set(still);
    b.addEventListener('click', () => { clearTimeout(tm); set(!ask.classList.contains('formal')); });
    let tm = 0, once = false;
    if (!still) seen(ask, v => { if (v && !once) { once = true; tm = setTimeout(() => set(true), 1300); } }, { threshold: .8 });
  }

  /* ---------- GEMM race: same work, true ratios ---------- */
  const race = $('.race');
  if (race && !still) {
    const best = 693, SEC = 1100, lanes = $$('.lane', race).map(el => ({ time: SEC * best / el.dataset.v, f: $('.fill', el), s: $('.pct', el) }));
    let tick = 0;
    const text = () => { for (const l of lanes) { const k = l.a ? clamp(l.a.currentTime / l.time) : 0; l.s.textContent = k >= 1 ? 'Done' : (k * 100).toFixed(k < .1 ? 1 : 0) + '%'; } };
    const run = () => {
      race.classList.add('run');
      for (const l of lanes) { l.a && l.a.cancel(); l.a = l.f.animate([{ transform: 'translateX(-100%)' }, { transform: 'none' }], { duration: l.time, fill: 'both' }); }
    };
    $('#again').hidden = false; $('#again').addEventListener('click', run);
    seen(race, v => { clearInterval(tick); if (v) { if (!lanes[0].a) run(); tick = setInterval(text, 100); } }, { threshold: .45 });
  }

  /* ---------- DealMind: the lit agent follows the orbit (the motion itself is CSS) ---------- */
  const mesh = $('.mesh');
  if (mesh && !still) {
    const orbit = $('.orbit', mesh), nodes = $$('.agent', mesh); let tick = 0;
    seen(mesh, v => {
      mesh.classList.toggle('go', v); clearInterval(tick);
      if (v) tick = setInterval(() => { const a = orbit.getAnimations()[0], k = a ? Math.floor(a.currentTime / 2250 + .15) % 4 : 0; nodes.forEach((e, i) => e.classList.toggle('on', i === k)); }, 150);
    });
  }

  /* ---------- project index: filter + a preview that trails the pointer ---------- */
  const rows = $$('.row'), chips = $$('.chip'), count = $('#count');
  chips.forEach(c => c.addEventListener('click', () => {
    const f = c.dataset.f, apply = () => {
      chips.forEach(x => x.setAttribute('aria-pressed', x === c));
      let k = 0; rows.forEach(r => { const v = f === 'all' || r.dataset.t.split(' ').includes(f); r.hidden = !v; k += v; });
      count.textContent = k + (k === 1 ? ' project' : ' projects');
    };
    if (!document.startViewTransition || still) return apply();
    rows.forEach((r, i) => { r.style.viewTransitionName = 'row' + i; });   // named only while filtering
    document.startViewTransition(apply).finished.finally(() => rows.forEach(r => { r.style.viewTransitionName = ''; }));
  }));
  const pv = $('.peek');
  if (!still && matchMedia('(hover:hover) and (min-width:900px)').matches) {
    const im = $('img', pv); let x = 0, y = 0, tx = 0, ty = 0, live = false;
    rows.forEach(r => {
      const src = r.dataset.img; if (!src) return;
      const s = $('summary', r);
      s.addEventListener('pointerenter', e => { if (r.open) return; im.src = src; if (!live) { x = e.clientX; y = e.clientY; } live = true; pv.classList.add('on'); });
      s.addEventListener('pointerleave', () => { live = false; pv.classList.remove('on'); });
      s.addEventListener('click', () => { live = false; pv.classList.remove('on'); });
    });
    addEventListener('scroll', () => { if (live) { live = false; pv.classList.remove('on'); } }, { passive: true });
    jobs.push(() => {
      if (!live) return; tx = Math.min(lx + 30, innerWidth - 390); ty = clamp(ly - 120, 80, innerHeight - 270);
      x += (tx - x) * .14; y += (ty - y) * .14;
      pv.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${clamp((tx - x) * .05, -7, 7).toFixed(2)}deg)`;
    });
  }

  /* ---------- resume picker ---------- */
  const pick = $('.picker');
  if (pick) {
    const data = JSON.parse($('#roles').textContent), panel = $('.sheet', pick), links = $$('.roles a', pick);
    pick.classList.add('js');
    const show = i => {
      const d = data[i]; links.forEach((a, k) => a.setAttribute('aria-pressed', k === i));
      $('h3', panel).textContent = d.label; $('.sum', panel).textContent = d.summary;
      $('ul', panel).replaceChildren(...d.projects.map(t => { const li = document.createElement('li'); li.textContent = t; return li; }));
      const a = $('.btn', panel); a.href = links[i].href; $('span', a).textContent = 'Open this resume';
      if (!still && panel.animate) panel.animate([{ transform: 'translateY(14px) rotate(.6deg)' }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.2,.9,.2,1)' });
    };
    links.forEach((a, i) => {
      a.setAttribute('role', 'button');
      a.addEventListener('click', e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); show(i); if (innerWidth < 860) { go(panel.getBoundingClientRect().top + scrollY - 90); } });
      a.addEventListener('keydown', e => { if (e.key === ' ') { e.preventDefault(); a.click(); } });
    });
    show(0);
  }

  /* ---------- copy email, enlarge screenshots ---------- */
  $$('.copy').forEach(b => { b.hidden = false; b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.v); b.textContent = 'Copied'; } catch { b.textContent = 'Select the address to copy'; }
    setTimeout(() => { b.textContent = 'Copy address'; }, 2000);
  }); });
  const box = $('dialog');
  $$('.zoom').forEach(b => b.addEventListener('click', () => { const i = $('img', b); $('img', box).src = i.src; $('img', box).alt = i.alt; box.showModal(); root.classList.add('held'); }));
  box.addEventListener('click', () => box.close()); box.addEventListener('close', () => root.classList.remove('held'));

  measure(); new ResizeObserver(measure).observe(document.body); addEventListener('resize', measure);
  let prev = performance.now();
  const loop = t => {
    requestAnimationFrame(loop);
    const ms = t - prev; if (ms < 10) return;         // 60 to 90 updates a second is smooth; 144 only burns battery
    prev = t; const y = scrollY; if (y !== sy) { vel = y - sy; sy = y; moved = t; }
    for (const j of jobs) j(t, Math.min(ms, 100));
  };
  if (jobs.length) requestAnimationFrame(loop);
  window.__ready = { inks };
})();
