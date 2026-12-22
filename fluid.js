/* Ink in water: a small stable-fluids solver on the GPU, written for this site.
   Each frame: advect velocity -> add curl -> project to divergence-free -> advect ink.
   Ink is stored as absorbance, so colours mix like real pigment on paper. */
(() => {
  const VERT = `#version 300 es
in vec2 p; out vec2 v; void main(){ v = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;
  const HEAD = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 v; out vec4 o;
uniform sampler2D a, b; uniform vec2 px; uniform float dt, k, asp; uniform vec2 pt; uniform vec3 c;
`;
  const FRAG = {
    splat: `void main(){ vec2 d=v-pt; d.x*=asp; o=texture(a,v)+vec4(c*exp(-dot(d,d)/k),0.); }`,
    advect: `void main(){ vec2 q=v-dt*texture(b,v).xy*vec2(1./asp,1.); o=texture(a,q)*k; }`,
    curl: `void main(){ float l=texture(a,v-vec2(px.x,0.)).y,r=texture(a,v+vec2(px.x,0.)).y,
      d=texture(a,v-vec2(0.,px.y)).x,u=texture(a,v+vec2(0.,px.y)).x; o=vec4((r-l)-(u-d)); }`,
    vort: `void main(){ float l=texture(b,v-vec2(px.x,0.)).x,r=texture(b,v+vec2(px.x,0.)).x,
      d=texture(b,v-vec2(0.,px.y)).x,u=texture(b,v+vec2(0.,px.y)).x,m=texture(b,v).x;
      vec2 g=vec2(abs(u)-abs(d),abs(l)-abs(r)); g/=length(g)+1e-4;
      vec2 w=texture(a,v).xy+g*m*k*dt; o=vec4(clamp(w,-4.,4.),0.,1.); }`,
    div: `void main(){ float l=texture(a,v-vec2(px.x,0.)).x,r=texture(a,v+vec2(px.x,0.)).x,
      d=texture(a,v-vec2(0.,px.y)).y,u=texture(a,v+vec2(0.,px.y)).y; o=vec4(.5*(r-l+u-d)); }`,
    press: `void main(){ float l=texture(a,v-vec2(px.x,0.)).x,r=texture(a,v+vec2(px.x,0.)).x,
      d=texture(a,v-vec2(0.,px.y)).x,u=texture(a,v+vec2(0.,px.y)).x; o=vec4((l+r+d+u-texture(b,v).x)*.25); }`,
    grad: `void main(){ float l=texture(b,v-vec2(px.x,0.)).x,r=texture(b,v+vec2(px.x,0.)).x,
      d=texture(b,v-vec2(0.,px.y)).x,u=texture(b,v+vec2(0.,px.y)).x;
      vec2 e=smoothstep(vec2(0.),px*3.,v)*smoothstep(vec2(0.),px*3.,1.-v);
      o=vec4((texture(a,v).xy-.5*vec2(r-l,u-d))*e.x*e.y,0.,1.); }`,
    /* c = paper colour, k = 1 for dark ink on light paper, 0 for light ink on dark paper */
    show: `float h(vec2 q){ return dot(texture(a,q).rgb,vec3(.34)); }
      void main(){ vec3 d=max(texture(a,v).rgb,0.); if(k<.5) d*=smoothstep(.36,.82,v.x); vec2 e=px*1.5;
      vec2 n=vec2(h(v+vec2(e.x,0.))-h(v-vec2(e.x,0.)),h(v+vec2(0.,e.y))-h(v-vec2(0.,e.y)));
      vec3 ink = k>.5 ? c*exp(-d) : 1.-(1.-c)*exp(-d);
      float s = clamp(dot(n,normalize(vec2(-.6,.8)))*1.6,-.12,.22);
      o=vec4(clamp(ink+s*smoothstep(0.,.5,dot(d,vec3(.34))),0.,1.),1.); }`
  };

  class Fluid {
    constructor(canvas, opt) {
      this.c = canvas; this.o = opt; this.t = 0; this.on = false; this.q = 1; this.slow = 0;
      const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
      if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('no webgl2 float targets');
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      const vs = sh(gl.VERTEX_SHADER, VERT);
      this.p = {};
      for (const n in FRAG) {
        const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, HEAD + FRAG[n]));
        gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
        const u = {}; for (const k of ['a', 'b', 'px', 'dt', 'k', 'asp', 'pt', 'c']) u[k] = gl.getUniformLocation(p, k);
        this.p[n] = { p, u };
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.size();
      canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.dead = true; canvas.style.opacity = 0; });
      for (let i = 0; i < (opt.warm ?? 70); i++) this.step(1 / 60);   // start mid-pour, never blank
      this.draw();
    }
    tex(w, h) {
      const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x);
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      return { t, f, w, h };
    }
    pair(w, h) { return { r: this.tex(w, h), w: this.tex(w, h), swap() { [this.r, this.w] = [this.w, this.r]; } }; }
    size() {
      const r = this.c.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 1.5);
      const W = Math.max(2, Math.round(r.width * d)), H = Math.max(2, Math.round(r.height * d));
      if (W === this.W && H === this.H) return;
      this.W = this.c.width = W; this.H = this.c.height = H; this.asp = W / H;
      if (this.vel) { this.draw(); return; }     // keep the ink; only the output size changed
      const dim = n => this.asp > 1 ? [Math.round(n * this.asp), n] : [n, Math.round(n / this.asp)];
      const [sw, sh] = dim(112), [dw, dh] = dim(420);
      this.vel = this.pair(sw, sh); this.pre = this.pair(sw, sh);
      this.cur = this.tex(sw, sh); this.dv = this.tex(sw, sh); this.dye = this.pair(dw, dh);
    }
    run(name, out, tex, u = {}) {
      const gl = this.gl, { p, u: L } = this.p[name]; gl.useProgram(p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.f : null);
      gl.viewport(0, 0, out ? out.w : this.W, out ? out.h : this.H);
      tex.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.uniform1i(i ? L.b : L.a, i); });
      gl.uniform2f(L.px, 1 / tex[0].w, 1 / tex[0].h); gl.uniform1f(L.asp, this.asp);
      if (u.dt !== undefined) gl.uniform1f(L.dt, u.dt);
      if (u.k !== undefined) gl.uniform1f(L.k, u.k);
      if (u.pt) gl.uniform2f(L.pt, u.pt[0], u.pt[1]);
      if (u.c) gl.uniform3f(L.c, u.c[0], u.c[1], u.c[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    splat(x, y, vx, vy, ink, r) {
      this.run('splat', this.vel.w, [this.vel.r], { pt: [x, y], c: [vx, vy, 0], k: r }); this.vel.swap();
      if (ink) { this.run('splat', this.dye.w, [this.dye.r], { pt: [x, y], c: ink, k: r * .8 }); this.dye.swap(); }
    }
    step(dt) {
      this.t += dt; this.o.emit(this, this.t, dt);
      const V = this.vel, P = this.pre;
      this.run('curl', this.cur, [V.r]);
      this.run('vort', V.w, [V.r, this.cur], { k: 9, dt }); V.swap();
      this.run('div', this.dv, [V.r]);
      for (let i = 0; i < (this.q < 1 ? 8 : 14); i++) { this.run('press', P.w, [P.r, this.dv]); P.swap(); }
      this.run('grad', V.w, [V.r, P.r]); V.swap();
      this.run('advect', V.w, [V.r, V.r], { dt, k: .996 }); V.swap();
      this.run('advect', this.dye.w, [this.dye.r, V.r], { dt, k: this.o.fade || .9955 }); this.dye.swap();
    }
    draw() { this.run('show', null, [this.dye.r], { c: this.o.paper, k: this.o.dark ? 0 : 1 }); }
    frame(ms) {
      if (this.dead || !this.on) return;
      this.slow = ms > 26 ? this.slow + 1 : Math.max(0, this.slow - 1);   // step down on slow GPUs
      if (this.slow > 50) { this.slow = 0; this.q *= .5; }
      if (this.q < 1 && (this.odd = !this.odd)) return;
      this.step(Math.min(ms * (this.q < 1 ? 2 : 1), 32) / 1000); this.draw();
    }
    pointer(cx, cy, dx, dy, ink) {
      const r = this.c.getBoundingClientRect(), x = (cx - r.left) / r.width, y = 1 - (cy - r.top) / r.height;
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      const s = 7 / r.height, m = v => Math.max(-1.6, Math.min(1.6, v * s));
      this.splat(x, y, m(dx), -m(dy), ink, .0022);
    }
  }
  window.Fluid = Fluid;
})();
