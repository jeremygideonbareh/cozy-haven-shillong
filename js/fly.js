/* The flight. Rendered frames, each with an exact map of how far every part of
   the picture moves to the next one, so the player glides between frames
   instead of cross-fading them. The client's real photographs sit on the same
   tape: the room you fly through slides onto the real one, and off again.
   WebGL2 does the gliding; without it the nearest frame is shown. */

export async function loadManifest() {
  const base = 'assets/fly/';
  try {
    const res = await fetch(base + 'manifest.json', { cache: 'no-cache' });
    if (!res.ok) return null;
    return { manifest: await res.json(), base };
  } catch (e) { return null; }
}

export const frameURL = (manifest, base, set, i) =>
  `${base}${manifest[set].dir}/${String(i + 1).padStart(4, '0')}.${manifest.ext || 'webp'}?v=${manifest.version}`;

const OVERSCAN = 1.04;

const VERT = `#version 300 es
in vec2 p; out vec2 v; uniform vec4 r;
void main(){ v=p; vec2 q=r.xy+p*r.zw; gl_Position=vec4(q.x*2.-1.,1.-q.y*2.,0.,1.); }`;
const FRAG = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D A,B,F,G; uniform vec4 ca,cb; uniform vec2 g; uniform float t,mixed,morph,vig;
vec2 at(sampler2D s, vec2 u){ return texture(s,(clamp(u,0.,1.)*(g-1.)+.5)/g).xy; }
float inside(vec2 u, float e){ vec2 q=min(u,1.-u); return smoothstep(-e,0.,min(q.x,q.y)); }
float soft(vec2 u, float e){ vec2 q=min(u,1.-u); return smoothstep(-.002,e+.002,min(q.x,q.y)); }
void main(){
  vec3 c;
  if(mixed<.5) c=texture(A,ca.xy+v*ca.zw).rgb;
  else {
    vec2 a=v,b=v;
    for(int i=0;i<4;i++){ a=v-t*at(F,a); b=v-(1.-t)*at(G,b); }
    float k=mix(t,smoothstep(.12,.88,t),morph);
    /* where a picture runs out, the other one takes over; softly on the way to a photograph */
    float wa=(1.-k)*mix(inside(a,.004),soft(a,.16*t),morph)+1e-4, wb=k*mix(inside(b,.004),soft(b,.16*(1.-t)),morph)+1e-4;
    vec2 ua=ca.xy+clamp(a,0.,1.)*ca.zw, ub=cb.xy+clamp(b,0.,1.)*cb.zw;
    c=(texture(A,ua).rgb*wa+texture(B,ub).rgb*wb)/(wa+wb);
  }
  vec2 q=v-.5; c*=1.-vig*clamp(dot(q,q)*1.25-.1,0.,1.);
  o=vec4(c,1.);
}`;

export function createFlight(canvas, { manifest, base, set, phone }) {
  const S = manifest[set];
  const N = S.count;
  const first0 = S.n.map((_, k) => S.n.slice(0, k).reduce((a, b) => a + b, 0));
  const WINDOW = phone ? 26 : 48;
  const LANES = 6;
  const blobs = new Array(N);
  const bitmaps = new Map();
  const fetching = new Set(), decoding = new Set(), failed = new Uint8Array(N);
  const anchors = [];
  for (let i = 0; i < N; i += Math.max(12, Math.ceil(N / (phone ? 7 : 12)))) anchors.push(i);
  anchors.push(N - 1);

  let pos = 0, travel = 1;
  let place = { k: 0, q: 0 };
  let cw = 1, ch = 1, scale = 1, dw = 1, dh = 1;
  let shiftX = 0, shiftY = 0, vig = 0, drawn = '', dead = false;
  let wanted = [], wantedSet = new Set(), wantedFor = -1;
  let onFirst;
  const first = new Promise((r) => { onFirst = r; });

  /* ---- graphics ---- */
  const gl = canvas.__gl || (canvas.__gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }));
  const ctx = gl ? null : canvas.getContext('2d', { alpha: false });
  let U = null, prog = null, flow = null, slots = [], fields = new Map();
  const photos = S.photos.map(() => null);
  const setup = () => {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog); gl.useProgram(prog);
    U = {}; for (const n of ['r', 'A', 'B', 'F', 'G', 'ca', 'cb', 'g', 't', 'mixed', 'morph', 'vig']) U[n] = gl.getUniformLocation(prog, n);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1i(U.A, 0); gl.uniform1i(U.B, 1); gl.uniform1i(U.F, 2); gl.uniform1i(U.G, 3); gl.uniform2f(U.g, S.gx, S.gy);
    slots = [0, 1, 2, 3].map(() => ({ tex: texture(), i: -1, used: 0 }));
    fields = new Map();
  };
  const texture = (mip) => {
    const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return x;
  };
  let clockN = 0;
  /* a frame on the graphics card: four are kept, the oldest gives way */
  const frameTex = (i) => {
    let s = slots.find((x) => x.i === i);
    if (!s) {
      s = slots.reduce((a, b) => (a.used < b.used ? a : b));
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, s.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmaps.get(i));
      s.i = i;
    }
    s.used = ++clockN;
    return s.tex;
  };
  const fieldTex = (n) => {
    let x = fields.get(n);
    if (!x) {
      const len = S.gx * S.gy * 2, src = flow.subarray(n * len, (n + 1) * len), data = new Float32Array(len);
      for (let i = 0; i < len; i++) data[i] = src[i] / 16384;
      gl.activeTexture(gl.TEXTURE4); x = texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, S.gx, S.gy, 0, gl.RG, gl.FLOAT, data);
      fields.set(n, x);
      if (fields.size > 40) { const k = fields.keys().next().value; gl.deleteTexture(fields.get(k)); fields.delete(k); }
    }
    return x;
  };
  const bind = (unit, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };
  if (gl) {
    setup();
    if (!canvas.__lost) {
      canvas.__lost = true;
      canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
      canvas.addEventListener('webglcontextrestored', () => canvas.__again && canvas.__again());
    }
    canvas.__again = () => { setup(); photos.fill(null); asked.clear(); drawn = ''; };
    fetch(`${base}${set}.flow?v=${manifest.version}`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => { if (b) { flow = new Int16Array(b); drawn = ''; } }).catch(() => {});
  }

  /* ---- the real photographs ---- */
  const asked = new Map();
  const loadPhoto = (w) => {
    if (asked.has(w)) return asked.get(w);
    const job = fetch(`assets/img/${S.photos[w].photo}.webp`).then((r) => r.blob()).then(createImageBitmap).then((bmp) => {
      if (dead) { bmp.close(); return; }
      if (gl) {
        gl.activeTexture(gl.TEXTURE4); const x = texture(true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp); gl.generateMipmap(gl.TEXTURE_2D);
        photos[w] = x; bmp.close();
      } else photos[w] = bmp;
      drawn = '';
    }).catch(() => { asked.delete(w); });
    asked.set(w, job);
    return job;
  };

  /* ---- loading: the frames by the playhead, then every 16th, 8th, 4th, 2nd, all ---- */
  const tries = [];
  const need = (i) => i >= 0 && i < N && !blobs[i] && !fetching.has(i) && !failed[i];
  const nextFetch = () => {
    const t = Math.round(pos);
    if (need(0)) return 0;
    for (let d = 0; d <= 3; d++) {
      if (need(t + d * travel)) return t + d * travel;
      if (need(t - d * travel)) return t - d * travel;
    }
    for (const step of [16, 8, 4, 2, 1]) {
      let best = -1, bestD = Infinity;
      for (let i = 0; i < N; i += step) {
        if (need(i) && Math.abs(i - t) < bestD) { best = i; bestD = Math.abs(i - t); }
      }
      if (need(N - 1) && step === 16) return N - 1;
      if (best >= 0) return best;
    }
    return -1;
  };
  const pumpFetch = () => {
    while (!dead && fetching.size < LANES) {
      const i = nextFetch();
      if (i < 0) return;
      fetching.add(i);
      fetch(frameURL(manifest, base, set, i))
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); })
        .then((b) => { blobs[i] = b; })
        /* a dropped connection gets two more goes, a moment apart */
        .catch(() => { failed[i] = 1; tries[i] = (tries[i] || 0) + 1; if (tries[i] < 3) setTimeout(() => { failed[i] = 0; pumpFetch(); }, 1500 * tries[i]); })
        .finally(() => { fetching.delete(i); pumpFetch(); pumpDecode(); });
    }
  };
  const plan = () => {
    const t = Math.round(pos);
    if (t === wantedFor) return;
    wantedFor = t;
    const list = [], seen = new Set();
    const add = (i) => { if (i >= 0 && i < N && !seen.has(i) && list.length < WINDOW) { seen.add(i); list.push(i); } };
    add(t); add(t + 1); add(t - 1); add(t + 2 * travel);
    anchors.forEach(add);
    for (let d = 1; list.length < WINDOW && d < N; d++) {
      add(t + d * travel);
      if (d % 2 === 0) add(t - (d / 2) * travel);
    }
    wanted = list; wantedSet = seen;
  };
  const pumpDecode = () => {
    if (dead) return;
    plan();
    for (const i of wanted) {
      if (decoding.size >= 3) break;
      if (bitmaps.has(i) || decoding.has(i) || !blobs[i]) continue;
      decoding.add(i);
      createImageBitmap(blobs[i]).then((bmp) => {
        if (dead) { bmp.close(); return; }
        bitmaps.set(i, bmp);
        if (bitmaps.size > WINDOW) {
          const far = [...bitmaps.keys()].filter((k) => !wantedSet.has(k)).sort((a, b) => Math.abs(b - pos) - Math.abs(a - pos));
          for (const k of far.slice(0, bitmaps.size - WINDOW)) { bitmaps.get(k).close(); bitmaps.delete(k); }
        }
        drawn = '';
        if (onFirst) { onFirst(); onFirst = null; }
      }).catch(() => { failed[i] = 1; blobs[i] = undefined; })
        .finally(() => { decoding.delete(i); pumpDecode(); });
    }
  };
  const nearest = (i) => {
    for (let d = 0; d < N; d++) {
      if (bitmaps.has(i - d)) return i - d;
      if (bitmaps.has(i + d)) return i + d;
    }
    return -1;
  };

  /* ---- geometry: cover-fit with a little overscan for parallax ---- */
  const resize = () => {
    cw = canvas.clientWidth; ch = canvas.clientHeight;
    const s = Math.max(cw / S.w, ch / S.h) * OVERSCAN;
    dw = S.w * s; dh = S.h * s;
    scale = Math.max(0.6, Math.min(devicePixelRatio || 1, 2, 1.25 / s * OVERSCAN));
    canvas.width = Math.round(cw * scale); canvas.height = Math.round(ch * scale);
    if (gl) gl.viewport(0, 0, canvas.width, canvas.height);
    drawn = '';
  };
  /* the parallax shift never goes past the spare pixels, so an edge can't show */
  const within = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rect = () => ({
    x: (cw - dw) / 2 + within(shiftX, -(dw - cw) / 2, (dw - cw) / 2),
    y: (ch - dh) / 2 + within(shiftY, -(dh - ch) / 2, (dh - ch) / 2),
    w: dw, h: dh
  });

  /* ---- what the playhead stands on ---- */
  const WHOLE = [0, 0, 1, 1];
  const mix4 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const scene = () => {
    const frame = (i) => ({ frame: i, crop: WHOLE });
    if (place.w === undefined) {
      const at = first0[place.k] + place.q * (S.n[place.k] - 1), i = Math.min(N - 1, Math.floor(at)), t = at - i;
      if (t < 0.004) return { a: frame(i) };
      if (t > 0.996) return { a: frame(i + 1) };
      return { a: frame(i), b: frame(i + 1), t, fa: 2 * i, fb: 2 * (i + 1) + 1 };
    }
    const w = place.w, P = S.photos[w], last = first0[w + 1] - 1, extra = 2 * N + 4 * w;
    const photo = (c) => ({ photo: w, crop: c });
    if (place.part === 'in') return { a: frame(last), b: photo(P.crop[0]), t: place.q, fa: extra, fb: extra + 1, morph: 1 };
    if (place.part === 'out') return { a: photo(P.crop[1]), b: frame(last + 1), t: place.q, fa: extra + 2, fb: extra + 3, morph: 1 };
    return { a: photo(mix4(P.crop[0], P.crop[1], place.q)) };
  };
  const ready = (n) => (n.photo !== undefined ? !!photos[n.photo] : bitmaps.has(n.frame));

  const draw = () => {
    let c = scene();
    if (c.b && (!ready(c.a) || !ready(c.b) || !flow || !gl)) c = { a: c.t < 0.5 ? c.a : c.b };
    if (!ready(c.a)) {
      const i = nearest(c.a.frame !== undefined ? c.a.frame : first0[c.a.photo + 1]);
      if (i < 0) return false;
      c = { a: { frame: i, crop: WHOLE } };
    }
    const id = (n) => (n.photo !== undefined ? 'p' + n.photo + n.crop.map((v) => v.toFixed(5)) : n.frame);
    const key = `${id(c.a)}|${c.b ? id(c.b) + '@' + c.t.toFixed(4) : ''}|${shiftX.toFixed(1)}|${shiftY.toFixed(1)}|${vig.toFixed(2)}`;
    if (key === drawn) return true;
    drawn = key;
    const r = rect();
    if (!gl) {
      const src = c.a.photo !== undefined ? photos[c.a.photo] : bitmaps.get(c.a.frame), k = c.a.crop;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.drawImage(src, k[0] * src.width, k[1] * src.height, k[2] * src.width, k[3] * src.height, r.x, r.y, r.w, r.h);
      return true;
    }
    const tex = (n) => (n.photo !== undefined ? photos[n.photo] : frameTex(n.frame));
    const ta = tex(c.a), tb = c.b ? tex(c.b) : ta, fa = c.b ? fieldTex(c.fa) : null, fb = c.b ? fieldTex(c.fb) : null;
    bind(0, ta); bind(1, tb);
    if (c.b) { bind(2, fa); bind(3, fb); }
    gl.uniform4f(U.r, r.x / cw, r.y / ch, r.w / cw, r.h / ch);
    gl.uniform4fv(U.ca, c.a.crop); gl.uniform4fv(U.cb, c.b ? c.b.crop : WHOLE);
    gl.uniform1f(U.t, c.t || 0); gl.uniform1f(U.mixed, c.b ? 1 : 0); gl.uniform1f(U.morph, c.morph || 0); gl.uniform1f(U.vig, vig);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  };

  const tick = ({ px = 0, py = 0, shade = 0 } = {}) => {
    shiftX = px; shiftY = py; vig = shade;
    pumpDecode();
    return draw();
  };

  resize();
  pumpFetch();

  return {
    first, resize, tick, rect, loadPhoto,
    get frame() { return pos; },
    get count() { return N; },
    get place() { return place; },
    stats: () => ({ fetched: blobs.filter(Boolean).length, decoded: bitmaps.size, gl: !!gl, flow: !!flow, photos: photos.filter(Boolean).length }),
    /* {k, q}: along flight k. {w, part, q}: arriving on, resting on or leaving photograph w */
    seek(to) {
      place = to;
      const t = to.w === undefined ? first0[to.k] + to.q * (S.n[to.k] - 1) : first0[to.w + 1] - (to.part === 'in' || (to.part === 'hold' && to.q < 0.5) ? 1 : 0);
      if (Math.abs(t - pos) > 0.01) travel = t > pos ? 1 : -1;
      pos = t;
      pumpFetch();
    },
    destroy() {
      dead = true; bitmaps.forEach((b) => b.close()); bitmaps.clear();
      if (gl) { slots.forEach((s) => gl.deleteTexture(s.tex)); fields.forEach((x) => gl.deleteTexture(x)); photos.forEach((x) => x && gl.deleteTexture(x)); }
    }
  };
}
