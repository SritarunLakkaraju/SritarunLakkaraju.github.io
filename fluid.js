/* Ink in water: a small stable-fluids solver on the GPU, written for this site.
   Each step: add curl -> project to divergence-free -> advect velocity and ink, pouring new ink in the same pass.
   Ink is stored as absorbance, so colours mix like real pigment on paper. */
(() => {
  const VERT = `#version 300 es
in vec2 p; out vec2 v; void main(){ v = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;
  const HEAD = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 v; out vec4 o;
uniform sampler2D a, b; uniform vec2 px; uniform float dt, k, asp; uniform vec3 c, e[3], f[3];
#define L(s) texture(s,v-vec2(px.x,0.))
#define R(s) texture(s,v+vec2(px.x,0.))
#define D(s) texture(s,v-vec2(0.,px.y))
#define U(s) texture(s,v+vec2(0.,px.y))
`;
  const FRAG = {
    splat: `void main(){ vec2 d=v-e[0].xy; d.x*=asp; o=texture(a,v)+vec4(c*exp(-dot(d,d)/k),0.); }`,
    advect: `void main(){ vec3 s=texture(a,v-dt*texture(b,v).xy*vec2(1./asp,1.)).rgb*k;
      for(int i=0;i<3;i++){ vec2 d=v-e[i].xy; d.x*=asp; s+=f[i]*exp(-dot(d,d)/max(e[i].z,1e-5)); } o=vec4(s,1.); }`,
    curl: `void main(){ o=vec4((R(a).y-L(a).y)-(U(a).x-D(a).x)); }`,
    vort: `void main(){ vec2 g=vec2(abs(U(b).x)-abs(D(b).x),abs(L(b).x)-abs(R(b).x)); g/=length(g)+1e-4;
      o=vec4(clamp(texture(a,v).xy+g*texture(b,v).x*k*dt,-4.,4.),0.,1.); }`,
    div: `void main(){ o=vec4(.5*(R(a).x-L(a).x+U(a).y-D(a).y)); }`,
    press: `void main(){ o=vec4((L(a).x+R(a).x+D(a).x+U(a).x-texture(b,v).x)*.25); }`,
    grad: `void main(){ vec2 w=smoothstep(vec2(0.),px*3.,v)*smoothstep(vec2(0.),px*3.,1.-v);
      o=vec4((texture(a,v).xy-.5*vec2(R(b).x-L(b).x,U(b).x-D(b).x))*w.x*w.y,0.,1.); }`,
    /* c = paper colour. k = 0: light ink on dark paper, 1: fades out to the left, 2: fades out downwards */
    show: `float h(vec4 q){ return dot(q.rgb,vec3(.34)); }
      void main(){ vec3 d=max(texture(a,v).rgb,0.); if(k<.5) d*=smoothstep(.36,.82,v.x);
      vec2 n=vec2(h(R(a))-h(L(a)),h(U(a))-h(D(a)))*1.4;
      vec3 ink = k>.5 ? c*exp(-d) : 1.-(1.-c)*exp(-d);
      ink += clamp(dot(n,vec2(-.6,.8))*1.6,-.12,.22)*smoothstep(0.,.5,dot(d,vec3(.34)));
      float x=v.x*1.14-.07, y=1.07-v.y*1.14, m=1.;
      if(k>1.5) m=(1.-.87*clamp((y-.43)/.35,0.,1.))*(1.-clamp((y-.78)/.19,0.,1.));
      else if(k>.5) m=.13*clamp((x-.24)/.18,0.,1.)+.87*clamp((x-.42)/.24,0.,1.);
      o=vec4(mix(c,clamp(ink,0.,1.),m),1.); }`
  };
  const NAMES = ['a', 'b', 'px', 'dt', 'k', 'asp', 'c', 'e', 'f'];

  class Fluid {
    /* opt: paper, mode, fade, warm (seconds poured before it is shown), lite (phones), emit(t, k) -> [x, y, vx, vy, ink, radius] x3 */
    constructor(canvas, opt) {
      this.c = canvas; this.o = opt; this.t = 0; this.on = false; this.warm = opt.warm; this.avg = 16; this.n = 0; this.low = false;
      this.iter = opt.lite ? 6 : 9;
      const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
      if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) throw new Error('no webgl2 float targets');
      this.par = gl.getExtension('KHR_parallel_shader_compile');
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
      const vs = sh(gl.VERTEX_SHADER, VERT);
      this.p = {};
      for (const n in FRAG) {
        const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, HEAD + FRAG[n]));
        gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); this.p[n] = { p };
      }
      canvas.addEventListener('webglcontextlost', () => this.stop());
    }
    stop() { this.dead = true; this.c.classList.remove('live'); }   // the CSS gradient underneath takes over
    /* shaders compile in the background; the first frames only ask whether they are done */
    ready() {
      if (this.vel) return true;
      const gl = this.gl, all = Object.values(this.p);
      if (this.par && !all.every(x => gl.getProgramParameter(x.p, this.par.COMPLETION_STATUS_KHR))) return false;
      for (const x of all) {
        if (!gl.getProgramParameter(x.p, gl.LINK_STATUS)) { this.stop(); return false; }
        x.u = {}; for (const n of NAMES) x.u[n] = gl.getUniformLocation(x.p, n);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.size(); return true;
    }
    tex(w, h, n) {
      const gl = this.gl, t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, [0, gl.R16F, gl.RG16F, 0, gl.RGBA16F][n], w, h);
      for (const [k, x] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], gl[x]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { t, f, w, h };
    }
    pair(w, h, n) { return { r: this.tex(w, h, n), w: this.tex(w, h, n), swap() { [this.r, this.w] = [this.w, this.r]; } }; }
    dim(n) { return this.asp > 1 ? [Math.round(n * this.asp), n] : [n, Math.round(n / this.asp)]; }
    size() {
      if (this.dead || !this.p.show.u) return;
      const s = this.low ? .6 : 1, W = Math.max(2, Math.round(this.c.clientWidth * s)), H = Math.max(2, Math.round(this.c.clientHeight * s));
      if (W === this.W && H === this.H) return;
      this.W = this.c.width = W; this.H = this.c.height = H; this.asp = W / H;   // one pixel per CSS pixel is plenty for something this soft
      if (!this.vel) {
        const v = this.dim(this.o.lite ? 72 : 104);
        this.vel = this.pair(...v, 2); this.pre = this.pair(...v, 1); this.cur = this.tex(...v, 1); this.dv = this.tex(...v, 1);
        this.dye = this.pair(...this.dim(this.o.lite ? 240 : 360), 4);
      }
      this.draw();                               // keep the ink; only the output size changed
    }
    run(name, out, tex, u = {}) {
      const gl = this.gl, { p, u: L } = this.p[name]; gl.useProgram(p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.f : null);
      gl.viewport(0, 0, out ? out.w : this.W, out ? out.h : this.H);
      if (out) gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.COLOR_ATTACHMENT0]);   // phones: do not reload the old tile
      tex.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.uniform1i(i ? L.b : L.a, i); });
      gl.uniform2f(L.px, 1 / tex[0].w, 1 / tex[0].h); gl.uniform1f(L.asp, this.asp);
      if (u.dt !== undefined) gl.uniform1f(L.dt, u.dt);
      if (u.k !== undefined) gl.uniform1f(L.k, u.k);
      if (u.c) gl.uniform3fv(L.c, u.c);
      if (u.e) gl.uniform3fv(L.e, u.e);
      if (u.f) gl.uniform3fv(L.f, u.f);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    step(dt) {
      this.t += dt;
      const V = this.vel, P = this.pre, Y = this.dye, k = dt * 60, src = this.o.emit(this.t, k);
      this.run('curl', this.cur, [V.r]);
      this.run('vort', V.w, [V.r, this.cur], { k: 9, dt }); V.swap();
      this.run('div', this.dv, [V.r]);
      for (let i = 0; i < this.iter; i++) { this.run('press', P.w, [P.r, this.dv]); P.swap(); }
      this.run('grad', V.w, [V.r, P.r]); V.swap();
      this.run('advect', Y.w, [Y.r, V.r], { dt, k: this.o.fade ** k, e: src.flatMap(s => [s[0], s[1], s[5] * .8]), f: src.flatMap(s => s[4]) }); Y.swap();
      this.run('advect', V.w, [V.r, V.r], { dt, k: .99 ** k, e: src.flatMap(s => [s[0], s[1], s[5]]), f: src.flatMap(s => [s[2], s[3], 0]) }); V.swap();
    }
    draw() { this.run('show', null, [this.dye.r], { c: this.o.paper, k: this.o.mode }); }
    frame(ms) {
      if (this.dead || !this.on || this.frozen || !this.ready()) return;
      if (this.warm > 0) {                       // pour a little per frame, then fade in: never blank, never a long pause
        for (let i = 0; i < 3; i++) this.step(1 / 30);
        this.warm -= .1; if (this.warm > 0) return;
      }
      this.step(Math.min(ms, 32) / 1000); this.draw(); this.c.classList.add('live');
      this.avg += (ms - this.avg) * .04;         // still slow after a second or so: fewer pixels first, then hold the picture still
      if (++this.n > 60 && this.avg > 24) {
        if (this.low) this.frozen = true; else { this.low = true; this.iter = 5; this.size(); }
        this.n = 0; this.avg = 16;
      }
    }
    pointer(cx, cy, dx, dy, ink) {
      if (this.frozen || !this.c.classList.contains('live')) return;
      const r = this.c.getBoundingClientRect(), x = (cx - r.left) / r.width, y = 1 - (cy - r.top) / r.height;
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      const m = v => Math.max(-1.6, Math.min(1.6, v * 7 / r.height)), e = [x, y, 0, 0, 0, 0, 0, 0, 0];
      this.run('splat', this.vel.w, [this.vel.r], { e, c: [m(dx), -m(dy), 0], k: .0022 }); this.vel.swap();
      this.run('splat', this.dye.w, [this.dye.r], { e, c: ink, k: .0018 }); this.dye.swap();
    }
  }
  window.Fluid = Fluid;
})();
