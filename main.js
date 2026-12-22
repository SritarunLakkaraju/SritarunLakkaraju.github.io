(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, out = t => 1 - Math.pow(1 - t, 3);
  const jobs = [];                                   // everything that moves shares one rAF loop
  const seen = (el, fn, opt) => new IntersectionObserver(es => es.forEach(e => fn(e.isIntersecting, e)), opt).observe(el);

  /* ---------- smooth scroll ---------- */
  let lenis = null, vel = 0;
  if (!still && window.Lenis) {
    lenis = new Lenis({ lerp: .11, anchors: false });
    lenis.on('scroll', e => { vel = e.velocity; });
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]'); if (!a) return;
    const t = a.getAttribute('href') === '#top' ? document.body : $(a.getAttribute('href')); if (!t) return;
    e.preventDefault();
    const y = t === document.body ? 0 : t.getBoundingClientRect().top + scrollY - (t.matches('.band') ? 0 : 90);
    lenis ? lenis.scrollTo(y, { duration: 1.3 }) : scrollTo(0, y);
    if (t !== document.body) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
    history.replaceState(null, '', a.getAttribute('href'));
  });

  /* ---------- ink ---------- */
  const COBALT = [2.3, 1.55, .09], CORAL = [.0, 1.15, 1.3], SKY = [.75, .28, .0];
  const WHITE = [.55, .5, .2], ROSE = [1.5, .35, .2], LIGHT = [.25, .7, .35];
  const add = (c, k) => c.map(v => v * k);
  const inks = [];
  function ink(sel, opt, tint, ahead = '80px') {
    const c = $(sel); if (!c || still) return;
    try {
      const f = new Fluid(c, opt); c.classList.add('live'); inks.push(f); f.tint = tint;
      seen(c, v => { f.on = v; }, { rootMargin: ahead });
      new ResizeObserver(() => f.size()).observe(c);
      jobs.push((t, ms) => f.frame(ms));
    } catch (e) { /* the CSS gradient underneath stays */ }
  }
  ink('#ink', {
    paper: [1, 1, 1], fade: .9962, warm: 150,
    emit(f, t, dt) {
      const wide = f.asp > 1, k = dt * 60, a = Math.sin(t * .37), b = Math.cos(t * .29);
      const cx = wide ? .76 : .55, cy = wide ? .5 : .72;
      f.splat(cx + a * .1, cy + .3 + b * .05, -.05 * b * k, -.085 * k, add(COBALT, .062 * k), .006);
      f.splat(cx + .05 + .12 * b, cy - .26 + a * .08, .07 * a * k, .06 * k, add(CORAL, .07 * k), .0045);
      f.splat(cx - .1 + .06 * Math.sin(t * .6), cy + .02, .05 * Math.cos(t * .8) * k, .05 * a * k, add(SKY, .036 * k), .008);
    }
  }, n => add(n % 3 ? COBALT : CORAL, .11));
  // built up front so scrolling never waits for it; it starts pouring just before it is seen
  ink('#ink2', {
    paper: [.102, .204, .91], dark: true, fade: .994, warm: 0,
    emit(f, t, dt) {
      const k = dt * 60, a = Math.sin(t * .4), b = Math.cos(t * .33);
      f.splat(.8 + a * .1, .85, -.05 * b * k, -.07 * k, add(ROSE, .05 * k), .006);
      f.splat(.92, .3 + b * .15, -.06 * k, .04 * a * k, add(WHITE, .04 * k), .006);
    }
  }, () => add(LIGHT, .09), '700px');
  let lx = null, ly = null, n = 0;
  addEventListener('pointermove', e => {
    if (lx !== null) for (const f of inks) if (f.on && !f.dead) {
      const d = Math.hypot(e.clientX - lx, e.clientY - ly);
      if (d > 1) f.pointer(e.clientX, e.clientY, e.clientX - lx, e.clientY - ly, f.tint(++n >> 5));
    }
    lx = e.clientX; ly = e.clientY;
  }, { passive: true });

  /* ---------- the name: letters widen near the pointer ---------- */
  const letters = $$('.name i').map(el => ({ el, w: 78, x: 0, y: 0, last: 0 }));
  if (!still && letters.length) {
    let on = true, t0 = performance.now();
    seen($('.name'), v => { on = v; });
    const place = () => letters.forEach(l => { const r = l.el.getBoundingClientRect(); l.x = r.left + r.width / 2; l.y = r.top + r.height / 2 + scrollY; });
    place(); addEventListener('resize', place);
    if (document.fonts) document.fonts.ready.then(place);
    jobs.push(t => {
      if (!on) return;
      const R = innerWidth * .17, y = ly === null ? -1e4 : ly + scrollY;
      letters.forEach((l, i) => {
        const near = lx === null ? 0 : Math.exp(-(((lx - l.x) ** 2 + (y - l.y) ** 2) / (R * R)));
        const intro = clamp((t - t0 - i * 28) / 200);
        l.w += (mix(78, mix(103, 125, near), intro) - l.w) * .085;
        if (Math.abs(l.w - l.last) > .15) { l.last = l.w; l.el.style.fontVariationSettings = `"wdth" ${l.w.toFixed(1)}`; }
      });
    });
  }

  /* ---------- project names widen as they arrive; bands have a liquid top edge ---------- */
  const names = $$('.swell').map(el => ({ el, last: 0 }));
  const edges = $$('.edge path').map(el => ({ el, band: el.closest('.band'), last: -1 }));
  let bulge = 0, bv = 0;
  if (!still) jobs.push(() => {
    bv += (Math.min(Math.abs(vel) * 2.2, 70) - bulge) * .09; bv *= .74; bulge += bv; vel *= .94;   // spring
    const H = innerHeight;
    const a = names.map(o => o.el.getBoundingClientRect().top), b = edges.map(o => o.band.getBoundingClientRect().top);
    names.forEach((o, i) => {
      if (a[i] < -300 || a[i] > H + 200) return;
      const w = mix(75, 118, out(clamp((H - a[i]) / (H * .62))));
      if (Math.abs(w - o.last) > .15) { o.last = w; o.el.style.fontVariationSettings = `"wdth" ${w.toFixed(1)}`; }
    });
    edges.forEach((o, i) => {
      if (b[i] < -20 || b[i] > H + 160) return;
      const h = clamp(mix(8, 74, clamp(b[i] / H)) + bulge, 0, 118);
      if (Math.abs(h - o.last) > .3) { o.last = h; o.el.setAttribute('d', `M0 121 Q50 ${(121 - h * 2).toFixed(1)} 100 121Z`); }
    });
  });

  /* ---------- LedgerLock: 300 orders, three records each ---------- */
  const lc = $('#ledger-canvas');
  if (lc) {
    const g = lc.getContext('2d'), N = 300, FLAG = 12, sec = $('.pin-wrap');
    let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const flagged = new Set(); while (flagged.size < FLAG) flagged.add(Math.floor(rnd() * N));
    const pts = []; for (let j = 0; j < 3; j++) for (let i = 0; i < N; i++) {
      const a = rnd() * 6.283, r = Math.sqrt(rnd()); pts.push({ i, j, a, r, d: rnd() * .35, ph: rnd() * 6.283 });
    }
    const slot = [], order = [...flagged]; let m = 0;
    for (let i = 0; i < N; i++) slot[i] = flagged.has(i) ? -1 - order.indexOf(i) : m++;
    let W = 0, H = 0, p = still ? 1 : 0, on = true, drawn = -1;
    const fit = () => { const r = lc.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2); W = r.width; H = r.height; lc.width = W * d; lc.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); drawn = -1; draw(0); };
    const COL = ['#1a34e8', '#7db4ff', '#0b1020'], LAB = ['Orders', 'Razorpay payouts', 'Bank statement'];
    function draw(t) {
      if (!W) return; g.clearRect(0, 0, W, H);
      const narrow = W < 520, cr = Math.min(W * .15, H * .2), fs = narrow ? 13 : 15;
      const cols = 24, rows = 12, gw = Math.min(W * .94, H * 1.35), step = gw / cols, gx = (W - gw) / 2 + step / 2, gy = H * .16, r0 = Math.max(1.5, cr / 40), r1 = step * .33;
      for (const q of pts) {
        const e = ease(clamp((p * 1.35 - q.d) / .8)), sl = slot[q.i];
        const cx = W * (.17 + .33 * q.j), cy = H * .42;
        const x0 = cx + Math.cos(q.a + t * .00012) * q.r * cr, y0 = cy + Math.sin(q.a + t * .00012) * q.r * cr + Math.sin(t * .0011 + q.ph) * 2;
        let x1, y1;
        if (sl >= 0) { x1 = gx + (sl % cols) * step; y1 = gy + Math.floor(sl / cols) * step; }
        else { x1 = gx + (-sl - 1) * step * 1.5; y1 = gy + rows * step + H * .13; if (q.j === 1) x1 += r1 * .9; if (q.j === 2) y1 += r1 * .9; }
        const bend = Math.sin(e * Math.PI) * 46 * (q.j - 1 || .5);
        g.globalAlpha = sl >= 0 && q.j ? 1 - clamp((e - .82) / .18) : 1;
        g.fillStyle = sl < 0 && e > .5 ? (q.j === 2 ? '#0b1020' : '#ff4b3e') : COL[q.j];
        g.beginPath(); g.arc(mix(x0, x1, e) + bend * .5, mix(y0, y1, e) + bend, mix(r0, r1, e), 0, 6.283); g.fill();
      }
      g.textAlign = 'center'; g.font = `600 ${fs}px "Mona Sans",sans-serif`; g.fillStyle = '#0b1020';
      const la = 1 - clamp(p * 6); g.globalAlpha = la;
      if (la > 0) LAB.forEach((l, j) => { const x = W * (.17 + .33 * j), y = H * .42 + cr + 30; narrow && j === 1 ? (g.fillText('Razorpay', x, y), g.fillText('payouts', x, y + 17)) : g.fillText(l, x, y); });
      g.textAlign = 'left'; g.globalAlpha = clamp((p - .82) * 8);
      if (p > .82) { g.fillText('Matched automatically', gx - r1, gy - r1 - 12); g.fillText('12 flagged for a person', gx - r1, gy + rows * step + H * .13 - r1 - 12); }
      g.globalAlpha = 1;
    }
    new ResizeObserver(fit).observe(lc); if (document.fonts) document.fonts.ready.then(() => draw(0));
    if (!still) {
      seen(lc, v => { on = v; });
      const steps = $$('.steps li'); let cur = -1;
      jobs.push(t => {
        if (!on) return;
        const r = sec.getBoundingClientRect(), span = r.height - innerHeight, k = clamp((-r.top) / span);
        p = clamp((k - .12) / .66);
        const st = k < .2 ? 0 : k < .74 ? 1 : 2;
        if (st !== cur) { cur = st; steps.forEach((l, i) => l.classList.toggle('on', i === st)); }
        if (p < 1 || drawn !== 1) { draw(t); drawn = p; }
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
    const lanes = $$('.lane', race).map(el => ({ el, v: +el.dataset.v, f: $('.fill', el), s: $('.pct', el) }));
    const best = 693, SEC = 1100; let t0 = 0, on = false, started = false;
    const go = () => { t0 = performance.now(); started = true; race.classList.add('run'); };
    $('#again').hidden = false; $('#again').addEventListener('click', go);
    seen(race, v => { on = v; if (v && !started) go(); }, { threshold: .45 });
    jobs.push(t => {
      if (!started || !on) return;
      for (const l of lanes) {
        const k = clamp((t - t0) / (SEC * best / l.v)); l.f.style.transform = `translateX(${((k - 1) * 100).toFixed(2)}%)`;
        const s = k >= 1 ? 'Done' : (k * 100).toFixed(k < .1 ? 1 : 0) + '%'; if (l.s.textContent !== s) l.s.textContent = s;
      }
    });
  }

  /* ---------- DealMind: a memory that keeps growing ---------- */
  const blob = $('#blob');
  if (blob) {
    const orb = $$('.orb'), nodes = $$('.agent'), C = 300, R = 205; let on = false, phase = 0, active = -1;
    const shape = (t, r, wob) => {
      const P = []; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, q = r + Math.sin(t * .0011 + i * 2.1) * wob + Math.sin(t * .0007 + i * 1.3) * wob * .7; P.push([C + Math.cos(a) * q, C + Math.sin(a) * q]); }
      let d = ''; for (let i = 0; i < 8; i++) {   // closed Catmull-Rom as cubic curves
        const [a, b, c, e] = [P[(i + 7) % 8], P[i], P[(i + 1) % 8], P[(i + 2) % 8]];
        if (!i) d = `M${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
        d += `C${(b[0] + (c[0] - a[0]) / 6).toFixed(1)} ${(b[1] + (c[1] - a[1]) / 6).toFixed(1)} ${(c[0] - (e[0] - b[0]) / 6).toFixed(1)} ${(c[1] - (e[1] - b[1]) / 6).toFixed(1)} ${c[0].toFixed(1)} ${c[1].toFixed(1)}`;
      } return d + 'Z';
    };
    blob.setAttribute('d', shape(0, 96, 7));
    if (!still) {
      seen(blob, v => { on = v; });
      jobs.push((t, ms) => {
        if (!on) return; phase += ms / 9000;
        blob.setAttribute('d', shape(t, 88 + 16 * (phase % 1), 9));
        orb.forEach((o, i) => { const a = (phase - i * .022) * 6.283 - 2.356; o.setAttribute('cx', C + Math.cos(a) * R); o.setAttribute('cy', C + Math.sin(a) * R); });
        const k = Math.floor((phase % 1) * 4 + .15) % 4; if (k !== active) { active = k; nodes.forEach((e, i) => e.classList.toggle('on', i === k)); }
      });
    }
  }

  /* ---------- project index: filter + a preview that trails the pointer ---------- */
  const rows = $$('.row'), chips = $$('.chip'), count = $('#count');
  rows.forEach((r, i) => { r.style.viewTransitionName = 'row' + i; });
  chips.forEach(c => c.addEventListener('click', () => {
    const f = c.dataset.f, go = () => {
      chips.forEach(x => x.setAttribute('aria-pressed', x === c));
      let k = 0; rows.forEach(r => { const v = f === 'all' || r.dataset.t.split(' ').includes(f); r.hidden = !v; k += v; });
      count.textContent = k + (k === 1 ? ' project' : ' projects');
    };
    document.startViewTransition && !still ? document.startViewTransition(go) : go();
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
      a.addEventListener('click', e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); show(i); if (innerWidth < 860) { const y = panel.getBoundingClientRect().top + scrollY - 90; lenis ? lenis.scrollTo(y) : scrollTo(0, y); } });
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
  $$('.zoom').forEach(b => b.addEventListener('click', () => { const i = $('img', b); $('img', box).src = i.src; $('img', box).alt = i.alt; box.showModal(); lenis && lenis.stop(); }));
  box.addEventListener('click', () => box.close()); box.addEventListener('close', () => lenis && lenis.start());

  let prev = performance.now();
  const loop = t => { const ms = Math.min(t - prev, 100); prev = t; lenis && lenis.raf(t); for (const j of jobs) j(t, ms); requestAnimationFrame(loop); };
  if (jobs.length || lenis) requestAnimationFrame(loop);
  window.__ready = { inks, jobs: jobs.length };
})();
