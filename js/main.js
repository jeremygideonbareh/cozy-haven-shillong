/* The story director. One damped scroll value `s` (in viewport heights) drives
   the flight, the brand, the copy, the portal and the photo
   track together; one ticker is the only thing that writes to the DOM. */
import { loadManifest, createFlight } from './fly.js?v=9';
import { initBooking } from './booking.js?v=9';
import { initUI } from './ui.js?v=9';
import { initPhotos } from './photos.js?v=9';

const root = document.documentElement;
const motion = root.classList.contains('motion');
const touch = root.classList.contains('touch');
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const sm = (a, b, x) => smooth(clamp((x - a) / (b - a)));
const out3 = (t) => 1 - Math.pow(1 - t, 3);

/* write a style only when it changes */
const memo = new WeakMap();
const css = (el, prop, val) => {
  let m = memo.get(el);
  if (!m) memo.set(el, (m = {}));
  if (m[prop] !== val) {
    m[prop] = val;
    if (prop.startsWith('--')) el.style.setProperty(prop, val);
    else el.style[prop] = val;
  }
};

window.__chReady = true;
initBooking();

/* motion off: the same story as a plain page of photographs */
const plainPage = () => initUI();

/* homography: the box (0,0,W,H) onto four corners */
const matrixFor = (W, H, [p0, p1, p2, p3]) => {
  const dx1 = p1[0] - p2[0], dy1 = p1[1] - p2[1], dx2 = p3[0] - p2[0], dy2 = p3[1] - p2[1];
  const dx3 = p0[0] - p1[0] + p2[0] - p3[0], dy3 = p0[1] - p1[1] + p2[1] - p3[1];
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den, h = (dx1 * dy3 - dx3 * dy1) / den;
  const a = p1[0] - p0[0] + g * p1[0], b = p3[0] - p0[0] + h * p3[0], c = p0[0];
  const d = p1[1] - p0[1] + g * p1[1], e = p3[1] - p0[1] + h * p3[1], f = p0[1];
  const n = (v) => +v.toFixed(8);
  return `matrix3d(${n(a / W)},${n(d / W)},0,${n(g / W)},${n(b / H)},${n(e / H)},0,${n(h / H)},0,0,1,0,${n(c)},${n(f)},0,1)`;
};
const corners = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/* --------------------------------------------------------------- full story */
async function story() {
  gsap.registerPlugin(ScrollTrigger);
  ScrollTrigger.config({ ignoreMobileResize: true });
  let lenis = null;
  if (!touch && window.Lenis) {
    lenis = new Lenis({ lerp: 0.14, wheelMultiplier: 0.95 });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  }

  const data = await loadManifest();
  if (!data) { root.classList.remove('motion', 'loading'); initUI(); return; }
  const { manifest, base } = data;

  const el = {
    story: $('#top'), stage: $('.stage'), canvas: $('#fly'), poster: $('.poster'), breath: $('.breath'),
    hero: $('.story .hero'), wash: $('.wash'), h1: $('.hero h1'),
    sky: $('.dawn-sky'), skyImg: $('.dawn-sky picture img'), cream: $('.dawn-sky .cream'), skyMist: $('.sky-mist'),
    morning: $('.morning'), portal: $('.portal'), video: $('.portal video'), tint: $('.tint'), dawn: $('.dawn'),
    mists: $$('.mist'), mcopy: $('.morning-copy'), tea: $('.tea'), teaVideo: $('.tea video'),
    moments: $('.moments'), track: $('.m-track'), card: $('.ph-terrace'), sign: $('.ph-sign .roundel'), signNote: $('.ph-sign figcaption'),
    slot: $('.roundel.slot'), traveller: $('.roundel.traveller'),
    time: $('#time'), dial: $('.clock .dial'), top: $('.top'), book: $('#book'), foot: $('#foot')
  };

  const words = (parent) => $$('.w i', parent);
  const beats = $$('.beat').map((node) => ({ node, name: node.dataset.beat, words: words(node), lede: $('.lede', node), s0: 0, s1: 0 }));
  const heroRest = [$('.tagline'), $('.hero .lede'), $('.hero-act')];
  const teaWords = words(el.mcopy), teaLede = $('.lede', el.mcopy);

  /* ---------------------------------------- scroll plan, in viewport heights.
     One flight with no stops. It slows in the middle of each room, where the line
     is read and the client's real photograph waits at the side, then drifts on. */
  const FLY = 690, LINGER = 40, PORTAL = 78, MORNING = 84, SHRINK = 74, TAIL = 6;
  const flyEnd = FLY;
  /* the film moment each room is best seen at */
  const ROOMS = [['sand', 106], ['green', 210], ['living', 386], ['kitchen', 486]];
  const rooms = ROOMS.map(([name, f]) => ({ name, f, mid: 0, s0: 0, s1: 0, card: $(`.real-card[data-room="${name}"]`) }));
  let film = [], at = [], heroEnd = 0, inside = [0, 1, 2, 3];
  const find = (list, v) => { // where v falls in a rising list, as a fractional index
    let a = 0, b = list.length - 1;
    if (v <= list[0]) return 0;
    if (v >= list[b]) return b;
    while (b - a > 1) { const m = (a + b) >> 1; if (list[m] <= v) a = m; else b = m; }
    return a + (v - list[a]) / (list[b] - list[a]);
  };
  const read = (list, i) => { const a = Math.min(list.length - 2, Math.floor(i)); return lerp(list[a], list[a + 1], i - a); };
  const flightAt = (s) => find(at, s);
  /* where in the scroll a moment of the 3D film sits */
  const sOf = (f) => read(at, find(film, f));
  /* give every frame its share of the scroll. u counts equal amounts of movement; busy moments have extra frames in between */
  const pace = (set) => {
    film = manifest[set].f;
    const u = manifest[set].u, n = u[u.length - 1], reach = n * 0.062;
    const mids = rooms.map((r) => read(u, find(film, r.f)));
    const rest = (FLY - LINGER * rooms.length) / n;
    const cost = u.slice(1).map((to, j) => {
      const i = (u[j] + to) / 2;
      let c = rest * (1 + 0.9 * (1 - sm(0, n * 0.03, i)) + 0.9 * sm(n * 0.97, n, i)); // sets off and settles gently
      for (const m of mids) { const d = (i - m) / reach; if (Math.abs(d) < 1) c += LINGER / reach * (0.5 + 0.5 * Math.cos(Math.PI * d)); }
      return c * (to - u[j]);
    });
    const k = FLY / cost.reduce((a, b) => a + b, 0);
    at = [0];
    cost.forEach((c) => at.push(at[at.length - 1] + c * k));
    rooms.forEach((r) => { r.mid = sOf(r.f); r.s0 = r.mid - 36; r.s1 = r.mid + 38; });
    /* the brand has passed the camera by here */
    heroEnd = sOf(-6) * 0.86;
    inside = [sOf(0), sOf(20), sOf(60), sOf(90)];
    /* one line at a time: each leaves as the next arrives */
    beats.forEach((b) => {
      const r = rooms.find((x) => x.name === b.name);
      [b.s0, b.s1] = r ? [r.s0, r.s1] : { door: [Math.max(heroEnd - 4, sOf(-2)), sOf(66)], stairs: [sOf(262), sOf(346)], film: [sOf(530), flyEnd - 4] }[b.name];
    });
  };

  const portal0 = flyEnd, morning0 = portal0 + PORTAL, shrink0 = morning0 + MORNING, track0 = shrink0 + SHRINK;
  let trackLen = 0, L = 0;

  /* --------------------------------------------------------------- layout */
  let vh = 1, stageW = 0, stageH = 0, flight = null, setName = '';
  let trackRun = 0, storyTop = 0, bookTop = 0, footTop = 0, items = [], portalW = 0, portalH = 0;
  let card = { x: 0, y: 0, w: 1, h: 1 }, sign = { x: 0, y: 0, w: 1 }, slot = { x: 0, y: 0, w: 1 };
  let timeKeys = [];
  const state = { s: 0, target: 0, v: 0 };
  const plan = { portal0, morning0, shrink0, track0, flyEnd };
  const M = (h, m) => h * 60 + m;
  const scrollPos = () => (lenis ? lenis.scroll : scrollY);
  const targetAt = (y) => Math.max(0, Math.min(L, (y - storyTop) / vh));
  const snap = () => { state.s = state.target = targetAt(scrollY); state.v = 0; };

  const layout = () => {
    const wasAt = state.target;
    vh = innerHeight / 100;
    stageW = el.stage.clientWidth; stageH = el.stage.clientHeight;
    const want = stageW / stageH < 1 && manifest.m ? 'm' : 'd';
    if (want !== setName) {
      if (flight) flight.destroy();
      setName = want;
      pace(setName);
      flight = createFlight(el.canvas, { manifest, base, set: setName, phone: touch });
      flight.seek(flightAt(state.s));
      el.canvas.classList.remove('on');
    } else flight.resize();

    /* the rendered screen is 16:9, so the film that takes over from it is too */
    portalW = Math.ceil(Math.max(stageW, stageH * 16 / 9)); portalH = portalW * 9 / 16;
    el.portal.style.width = `${portalW}px`; el.portal.style.height = `${portalH}px`;
    /* the sideways track, the terrace card in it, and where the sign travels to */
    const nodes = $$('.ph:not(.ph-terrace), .m-line', el.track);
    nodes.forEach((n) => css(n, 'transform', 'translate3d(0px,0px,0)'));
    css(el.track, 'transform', 'translate3d(0px,0,0)');
    const tr = el.track.getBoundingClientRect();
    const rel = (node) => { const b = node.getBoundingClientRect(); return { x: b.left - tr.left, y: b.top - tr.top, w: b.width, h: b.height }; };
    trackRun = Math.max(0, el.track.offsetWidth - stageW);
    card = rel(el.card);
    sign = rel(el.sign);
    items = nodes.map((node) => ({
      node, media: $('span:not(.roundel) > img, video', node), video: $('video', node),
      d: +node.dataset.d || 0, still: node.classList.contains('ph-sign') || node.classList.contains('m-line'), ...rel(node)
    }));

    trackLen = Math.max(60, trackRun * (stageW < 760 ? 0.9 : 0.7) / vh);
    L = track0 + trackLen + TAIL;
    el.story.style.height = `${L * vh + stageH}px`;

    const y = scrollY;
    storyTop = el.story.getBoundingClientRect().top + y;
    bookTop = el.book.getBoundingClientRect().top + y;
    footTop = el.foot.getBoundingClientRect().top + y;
    const sr = el.slot.getBoundingClientRect();
    slot = { x: sr.left, y: sr.top + y, w: sr.width };

    /* anchors for the chapter list */
    const mark = (id, s) => { const m = document.getElementById(id); if (m && m.classList.contains('mark')) m.style.top = `${s * vh}px`; };
    beats.forEach((b) => mark(b.name, (rooms.find((r) => r.name === b.name) || { mid: Math.min(b.s1 - 14, b.s0 + 20) }).mid));
    mark('morning', morning0 + MORNING * 0.6);
    mark('moments', track0 + 8);

    const from = (name) => beats.find((x) => x.name === name).s0;
    timeKeys = [[0, M(16, 40)], [heroEnd, M(18, 0)], [from('door') + 14, M(18, 40)], [from('sand'), M(19, 10)], [from('green'), M(19, 40)],
      [from('stairs'), M(20, 0)], [from('living'), M(20, 30)], [from('kitchen'), M(20, 45)], [from('film'), M(21, 30)],
      [flyEnd, M(23, 0)], [morning0, M(30, 20)], [track0, M(30, 45)], [L, M(31, 10)]];

    Object.assign(plan, { L, trackLen, trackRun, heroEnd, rooms: rooms.map((r) => [r.s0, r.s1, r.name]), beats: beats.map((b) => [b.name, b.s0, b.s1]) });
    /* keep the place in the story through a resize */
    state.target = targetAt(scrollY);
    if (Math.abs(state.target - wasAt) < 40) { state.s = state.target; state.v = 0; }
  };

  layout();
  snap();
  gsap.fromTo('.boughs .bl', { xPercent: -30, rotation: -9, transformOrigin: '0 0' }, { xPercent: 0, rotation: 2, ease: 'none', scrollTrigger: { trigger: el.book, start: 'top bottom', end: 'top top', scrub: true } });
  gsap.fromTo('.boughs .br', { xPercent: 34, rotation: 11, transformOrigin: '100% 0' }, { xPercent: 0, rotation: -2, ease: 'none', scrollTrigger: { trigger: el.book, start: 'top bottom', end: 'top top', scrub: true } });

  const ui = initUI({ lenis, onJump: () => { ScrollTrigger.update(); snap(); flight.seek(flightAt(state.s)); } });

  initPhotos({ lenis });

  let lastW = innerWidth, resizeTimer = 0;
  const relayout = () => { layout(); ScrollTrigger.refresh(); };
  addEventListener('resize', () => {
    if (touch && innerWidth === lastW) return; // the URL bar moving
    lastW = innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(relayout, 160);
  });
  document.fonts?.ready.then(relayout);
  addEventListener('load', relayout);

  /* -------------------------------------------------------------- pointer */
  let ptx = 0, pty = 0, px = 0, py = 0;
  if (!touch) addEventListener('pointermove', (e) => { ptx = e.clientX / innerWidth - 0.5; pty = e.clientY / innerHeight - 0.5; }, { passive: true });

  /* --------------------------------------------------------------- clock */
  let lastTime = '';
  const clock = (s, y) => {
    let t;
    if (y >= bookTop - innerHeight * 0.4) t = M(31, 10);
    else {
      let i = 1;
      while (i < timeKeys.length - 1 && s > timeKeys[i][0]) i++;
      const [a, ta] = timeKeys[i - 1], [b, tb] = timeKeys[i];
      t = lerp(ta, tb, clamp((s - a) / Math.max(1, b - a)));
    }
    const mins = (Math.round(t / 5) * 5) % 1440, h = Math.floor(mins / 60);
    const text = `${h % 12 || 12}:${String(mins % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
    if (text !== lastTime) { el.time.textContent = text; lastTime = text; }
    css(el.dial, '--p', clamp(y / Math.max(1, bookTop)).toFixed(2));
  };

  /* ---------------------------------------------------------------- frame */
  const intro = { t: 0 };
  let t = 0;
  const videos = new Map();
  const play = (v, on) => {
    if (videos.get(v) === on) return;
    videos.set(v, on);
    if (on) v.play().catch(() => videos.delete(v)); else v.pause();
  };

  const writeWords = (list, r, dir, x = 0) => {
    const n = list.length, d = n > 1 ? Math.min(0.13, 0.5 / (n - 1)) : 0;
    list.forEach((w, k) => {
      const q = out3(clamp((r - k * d) / (1 - (n - 1) * d)));
      let tf = '', o = '1';
      if (dir === 'up') tf = `translate3d(0,${((1 - q) * 108 - x * 108).toFixed(1)}%,0)`;
      else if (dir === 'down') tf = `translate3d(0,${((q - 1) * 108 + x * 108).toFixed(1)}%,0)`;
      else {
        const sign2 = dir === 'left' ? -1 : 1; // the side it arrives from
        tf = `translate3d(${(sign2 * ((1 - q) * 1.5 - x * 0.9)).toFixed(3)}em,0,0)`;
        o = (q * (1 - x)).toFixed(3);
      }
      css(w, 'transform', tf);
      css(w, 'opacity', o);
    });
  };
  const DIRS = { door: 'up', sand: 'right', green: 'left', stairs: 'down', living: 'up', kitchen: 'right', film: 'down' };

  /* the brand fills the view, then grows past the camera as the walk starts */
  const drawHero = (s) => {
    const q = clamp(s / heroEnd);
    css(el.hero, 'visibility', q >= 0.9 ? 'hidden' : 'visible');
    if (q >= 0.9) return;
    const come = out3(clamp(intro.t * 1.25));
    css(el.h1, 'transform', `scale(${((0.94 + 0.06 * come) * (1 + q * q * 3.2 + q * 0.12)).toFixed(4)})`);
    css(el.h1, 'opacity', (come * (1 - sm(0.3, 0.82, q))).toFixed(3));
    heroRest.forEach((n, i) => {
      const inq = out3(clamp(intro.t * 1.8 - 0.4 - i * 0.2));
      css(n, 'opacity', (inq * (1 - sm(0.04, 0.4, q))).toFixed(3));
      css(n, 'transform', `translate3d(0,${((1 - inq) * 22 - sm(0, 0.5, q) * (44 + i * 22)).toFixed(1)}px,0)`);
    });
    css(el.wash, 'opacity', (1 - sm(0.12, 0.72, q)).toFixed(3));
  };

  let posterGone = 0;
  const drawPoster = (dt) => {
    /* the first frame is the photograph itself */
    if (el.canvas.classList.contains('on')) posterGone = Math.min(1, posterGone + dt / 0.45);
    const o = 1 - posterGone;
    css(el.poster, 'opacity', o.toFixed(3));
    css(el.poster, 'visibility', o < 0.005 ? 'hidden' : 'visible');
    if (o >= 0.005) css(el.poster, 'transform', `scale(1.04)`);
  };

  const drawBeats = (s) => {
    for (const b of beats) {
      const on = s > b.s0 && s < b.s1;
      css(b.node, 'visibility', on ? 'visible' : 'hidden');
      if (!on) continue;
      const r = clamp((s - b.s0) / 16), x = smooth(clamp((s - (b.s1 - 12)) / 12));
      css(b.node, 'opacity', (clamp(r * 2.2) * (1 - x)).toFixed(3));
      writeWords(b.words, r, DIRS[b.name] || 'up', b.name === 'film' ? 0 : x);
      if (b.lede) {
        const q = out3(clamp((r - 0.35) / 0.65));
        css(b.lede, 'opacity', q.toFixed(3));
        css(b.lede, 'transform', `translate3d(0,${((1 - q) * 18 - x * 26).toFixed(1)}px,0)`);
      }
    }
  };

  /* the client's own photograph of each room, resting at the side of the flight */
  const drawCards = (s) => {
    for (const r of rooms) {
      const c = r.card, on = s > r.s0 + 4 && s < r.s1 + 2;
      css(c, 'visibility', on ? 'visible' : 'hidden');
      if (!on) continue;
      const come = out3(clamp((s - r.s0 - 4) / 24)), go = smooth(clamp((s - r.s1 + 16) / 18));
      const side = +c.dataset.x, rise = +c.dataset.y, off = 1 - come + go, d = (s - r.mid) / 38;
      const x = side * off * c.offsetWidth * 1.35, y = rise * (1 - come) * stageH * 0.7 + rise * go * stageH * 0.7 - d * stageH * 0.03;
      css(c, 'transform', `translate3d(${(x - px * 0.5).toFixed(1)}px,${(y - py * 0.5).toFixed(1)}px,0) rotate(${(+c.dataset.r + off * (side || 1) * 9).toFixed(2)}deg)`);
      css(c, 'pointerEvents', come > 0.7 && go < 0.4 ? 'auto' : 'none');
    }
  };

  /* screen becomes morning; morning becomes the first card of the track */
  const drawMorning = (s, live) => {
    const q = clamp((s - portal0) / PORTAL), m = clamp((s - morning0) / MORNING);
    const u = clamp((s - shrink0) / SHRINK), eu = lerp(u, smooth(u), 0.8);
    const p = clamp((s - track0) / trackLen), tx = p * trackRun;

    if (opened && s > portal0 - 90 && el.video.preload === 'none') { el.video.preload = 'auto'; el.teaVideo.preload = 'auto'; el.video.load(); }
    css(el.morning, 'visibility', q > 0 ? 'visible' : 'hidden');
    css(el.sky, 'visibility', u > 0 ? 'visible' : 'hidden');
    css(el.moments, 'visibility', u > 0.02 ? 'visible' : 'hidden');

    const cardX = card.x - tx;
    const shown = q > 0 && cardX + card.w > 0;
    play(el.video, live && shown);
    play(el.teaVideo, live && m > 0.15 && u < 0.5);

    if (q > 0) {
      const screen = manifest.screen?.[setName];
      const k = clamp(q / 0.9), e = lerp(k, smooth(k), 0.55);
      const full = corners((stageW - portalW) / 2, (stageH - portalH) / 2, portalW, portalH);
      let quad = full;
      if (u > 0) {
        const to = corners(cardX, card.y, card.w, card.h);
        quad = full.map(([x, y], i) => [lerp(x, to[i][0], eu), lerp(y, to[i][1], eu)]);
      } else if (screen && e < 1) {
        const r = flight.rect();
        quad = screen.map(([x, y], i) => [lerp(r.x + x * r.w, full[i][0], e), lerp(r.y + y * r.h, full[i][1], e)]);
      }
      css(el.portal, 'transform', matrixFor(portalW, portalH, quad));
      css(el.portal, 'visibility', shown ? 'inherit' : 'hidden');
      css(el.portal, 'opacity', sm(0, 0.14, q).toFixed(3));
      css(el.video, 'transform', `scale(${(1 + m * 0.06 - eu * 0.04).toFixed(4)})`);
      /* matches the rendered screen at first, dips to night, lifts into morning */
      css(el.tint, 'opacity', (0.36 * sm(0.06, 0.34, q) * (1 - sm(0.46, 0.95, q))).toFixed(3));
      css(el.dawn, 'opacity', sm(0.55, 1, q).toFixed(3));
      css(el.portal, '--scrim', (sm(0.02, 0.2, m) * (1 - sm(0, 0.45, u))).toFixed(3));
      el.mists.forEach((n, i) => {
        css(n, 'transform', `translate3d(${(Math.sin(t * 0.07 + i * 2) * 5 + (i ? -m : m) * 8).toFixed(2)}%,${(46 - m * (i ? 150 : 210) - u * 40).toFixed(1)}%,0)`);
        css(n, 'opacity', (sm(0.3, 0.9, q) * (1 - sm(0.55, 1, m) * 0.7) * (1 - sm(0, 0.5, u)) * (i ? 0.85 : 0.7)).toFixed(3));
      });

      const away = sm(0, 0.36, u);
      css(el.mcopy, 'visibility', m > 0.02 && away < 1 ? 'inherit' : 'hidden');
      css(el.mcopy, 'opacity', (1 - away).toFixed(3));
      css(el.mcopy, 'transform', `translate3d(0,${(-away * stageH * 0.16).toFixed(1)}px,0)`);
      writeWords(teaWords, clamp((m - 0.04) / 0.24), 'up');
      const lq = out3(clamp((m - 0.16) / 0.2));
      css(teaLede, 'opacity', lq.toFixed(3));
      css(teaLede, 'transform', `translate3d(0,${((1 - lq) * 18).toFixed(1)}px,0)`);
      const tq = out3(clamp((m - 0.16) / 0.42)), gone = smooth(clamp(u / 0.6));
      css(el.tea, 'transform', `translate3d(0,${((1 - tq) * stageH * 0.95 - m * stageH * 0.04 + gone * stageH * 1.05).toFixed(1)}px,0) rotate(${((1 - tq) * 4 + gone * 3).toFixed(2)}deg)`);
      css(el.tea, 'visibility', gone < 1 && tq > 0 ? 'inherit' : 'hidden');
    }

    if (u <= 0) return p;
    /* the sky pales into the booking page while the photographs pass */
    css(el.skyImg, 'transform', `translate3d(${(-p * 12).toFixed(2)}%,0,0)`);
    css(el.cream, 'opacity', sm(0.55, 0.97, p).toFixed(3));
    css(el.skyMist, 'transform', `translate3d(${(Math.sin(t * 0.05) * 4 - p * 14).toFixed(2)}%,${((1 - eu) * 30 + p * 6).toFixed(2)}%,0)`);
    css(el.track, 'transform', `translate3d(${(-tx).toFixed(1)}px,0,0)`);
    const come = sm(0.1, 0.95, u);
    for (const it of items) {
      const c = (it.x + it.w / 2 - tx - stageW / 2) / stageW; // -0.5..0.5 while in view
      const seen = Math.abs(c) < 0.5 + it.w / stageW / 2 + 0.05;
      if (it.video) play(it.video, live && seen && u > 0.5);
      if (!seen && come >= 1) continue;
      const bob = it.still ? 0 : c * it.d * 190 + Math.sin(t * 0.5 + it.x) * 3;
      css(it.node, 'transform', `translate3d(${((1 - come) * stageW * 0.42).toFixed(1)}px,${bob.toFixed(1)}px,0)`);
      css(it.node, 'opacity', come.toFixed(3));
      if (it.media) css(it.media, 'transform', `translate3d(${(-c * 6).toFixed(2)}%,0,0) scale(1.15)`);
    }
    return p;
  };

  /* the last photograph, their round sign, flies into its place by the calendar */
  const drawTraveller = (y, p) => {
    const from = bookTop - stageH;
    const k = clamp((y - from) / Math.max(1, bookTop - from));
    const flying = k > 0 && y < bookTop;
    css(el.traveller, 'visibility', flying ? 'visible' : 'hidden');
    css(el.sign, 'visibility', flying || y >= bookTop ? 'hidden' : 'inherit');
    css(el.slot, 'visibility', y >= bookTop - 1 ? 'visible' : 'hidden');
    css(el.signNote, 'opacity', (1 - sm(0, 0.1, k)).toFixed(3));
    if (!flying) return;
    const e = smooth(k);
    const x = lerp(sign.x - p * trackRun, slot.x, e);
    const top = lerp(sign.y, slot.y - y, e) - Math.sin(Math.PI * e) * stageH * 0.05;
    css(el.traveller, 'transform', `translate3d(${x.toFixed(1)}px,${top.toFixed(1)}px,0) scale(${(lerp(sign.w, slot.w, e) / 236).toFixed(4)})`);
  };

  let opened = false, rehearsal = 0;
  const stops = [heroEnd * 0.5, heroEnd * 0.8, heroEnd + 40, ...rooms.flatMap((r) => [r.s0 + 12, r.mid]), portal0 + PORTAL * 0.4, portal0 + PORTAL * 0.8, morning0 + 12, morning0 + 40, shrink0 + SHRINK * 0.15, shrink0 + SHRINK * 0.5, shrink0 + SHRINK * 0.9];
  const rehearsed = { done: null };
  let airReady = false; // the mist is the first see-through picture, so it has to be there for the rehearsal
  Promise.all([...el.mists, ...$$('.real-card img')].map((n) => n.decode?.().catch(() => {}))).then(() => { airReady = true; });
  rehearsed.wait = new Promise((r) => { rehearsed.done = r; });
  let solid = false, light = false, paper = false, pale = false;
  const wall = rooms.find((r) => r.name === 'kitchen');
  const wide = matchMedia('(min-width: 761px) and (min-aspect-ratio: 1/1) and (min-height: 521px)');
  const stiff = touch ? 13 : 5.5; // how tightly the film follows the scroll
  gsap.ticker.add((time, deltaMs) => {
    const dt = Math.min(0.05, deltaMs / 1000);
    t += dt;
    let y = scrollPos();
    /* rehearse each kind of scene once behind the loading sign, so none of them stalls on its first real frame */
    const rehearsing = !opened && airReady && rehearsal < stops.length * 2;
    if (rehearsing) {
      /* along the photo track too, once its length is known */
      if (!rehearsal) stops.push(...[0.1, 0.3, 0.5, 0.75, 0.97].map((q) => track0 + trackLen * q));
      y = storyTop + stops[rehearsal++ >> 1] * vh;
    } else if (!opened && airReady) rehearsed.done();
    if (!opened) { state.s = targetAt(y); state.v = 0; }

    /* critically damped: glides after the scroll, never overshoots, never steps */
    state.target = targetAt(y);
    /* a hard flick never leaves the film more than a screen and a half behind */
    if (Math.abs(state.s - state.target) > 150) state.s = state.target + 150 * Math.sign(state.s - state.target);
    const gap = state.s - state.target, temp = (state.v + stiff * gap) * dt, decay = Math.exp(-stiff * dt);
    state.v = (state.v - stiff * temp) * decay;
    state.s = state.target + (gap + temp) * decay;
    if (Math.abs(state.s - state.target) < 0.02 && Math.abs(state.v) < 0.1) { state.s = state.target; state.v = 0; }
    const s = state.s;

    const live = y < bookTop;
    let p = clamp((s - track0) / trackLen);
    px += (ptx * -26 + Math.sin(t * 0.21) * 5 - px) * Math.min(1, dt * 2.5);
    py += (pty * -16 + Math.cos(t * 0.17) * 3 - py) * Math.min(1, dt * 2.5);

    if (!rehearsing) flight.seek(flightAt(s));
    if (live) {
      const covered = s >= portal0 + PORTAL * 0.92;
      drawHero(s);
      drawBeats(s);
      if (!covered) {
        const drew = flight.tick({ px: px * sm(0, heroEnd, s), py: py * sm(0, heroEnd, s), shade: 0.34 * sm(inside[1], inside[3], s) });
        if (drew && !el.canvas.classList.contains('on')) el.canvas.classList.add('on');
        drawPoster(dt);
        const indoors = sm(inside[0], inside[2], s);
        css(el.breath, 'opacity', (indoors * (0.27 + Math.sin(t * 1.7) * 0.05 + Math.sin(t * 6.1) * Math.sin(t * 2.3) * 0.04)).toFixed(3));
      }
      drawCards(s);
      p = drawMorning(s, true);
    } else {
      videos.forEach((on, v) => { if (on) play(v, false); });
    }
    drawTraveller(y, p);

    const headOn = y > 20 * vh;
    if (headOn !== solid) { solid = headOn; el.top.classList.toggle('solid', solid); }
    /* the header stays out of the opening picture (and off their sign) until the brand has flown past */
    const headIn = sm(heroEnd * 0.55, heroEnd * 0.95, s);
    /* never quite nothing, so the browser keeps the header drawn and it can't stall on its way in */
    css(el.top, 'opacity', Math.max(0.002, headIn).toFixed(3));
    const shut = headIn < 0.05;
    if (el.top.inert !== shut) el.top.inert = shut;
    const onWall = wide.matches && live && s > wall.s0 + 2 && s < wall.s1 - 4;
    if (onWall !== pale) { pale = onWall; el.stage.classList.toggle('pale', pale); }
    const onPale = onWall || (s > (stageW < 761 ? shrink0 + SHRINK * 0.3 : portal0 + PORTAL * 0.85) && y + 60 < footTop); // pale up top from the morning on; on phones the copy sits up there first
    if (onPale !== light) { light = onPale; el.top.classList.toggle('light', light); }
    const onPaper = y + 40 >= bookTop && y + 60 < footTop;
    if (onPaper !== paper) { paper = onPaper; el.top.classList.toggle('paper', paper); }
    clock(s, y);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { $$('video').forEach((v) => v.pause()); videos.clear(); } });

  /* debugging and QA handle */
  window.__ch = { state, plan, sOf, at: flightAt, snap, get flight() { return flight; } };

  /* --------------------------------------------------------------- loader */
  const loader = $('#loader');
  const began = performance.now();
  const open = () => {
    if (opened) return;
    opened = true;
    layout(); ScrollTrigger.refresh();
    if (location.hash) {
      const target = document.getElementById(location.hash.slice(1));
      if (target) ui.goTo(target);
    }
    snap();
    loader.classList.add('leaving');
    root.classList.remove('loading');
    /* the sign lights, comes forward and lets the lane through */
    gsap.timeline({ onComplete: () => loader.remove() })
      .to($('.lsign', loader), { scale: 1.55, opacity: 0, duration: 0.6, ease: 'power2.in' }, 0.05)
      .to(loader, { '--bg': 0, duration: 0.65, ease: 'power2.inOut' }, 0.22)
      .to(intro, { t: 1, duration: 1.15, ease: 'none' }, 0.4);
    setTimeout(prepare, 2600);
  };
  /* while the opening is being read: fetch and decode the photographs, then let the browser paint them once unseen */
  const prepare = async () => {
    const photos = $$('.real-card img, .moments img, .dawn-sky img, .morning img');
    photos.forEach((i) => { i.loading = 'eager'; });
    for (const i of photos) await i.decode?.().catch(() => {});
    if (state.s > portal0 - 60) return;
    /* the films too: one unseen moment each, so the decoder is awake before the terrace */
    const films = $$('.morning video, .moments video');
    films.forEach((v) => { v.preload = 'auto'; });
    el.stage.classList.add('unseen');
    await Promise.race([Promise.all(films.map((v) => v.play().catch(() => {}))), new Promise((r) => setTimeout(r, 2500))]);
    await new Promise((r) => setTimeout(r, 250));
    el.stage.classList.remove('unseen');
    films.forEach((v) => { if (!videos.get(v)) v.pause(); });
  };
  Promise.all([rehearsed.wait, flight.first, el.poster.decode?.().catch(() => {}), document.fonts?.ready])
    .then(() => setTimeout(open, Math.max(0, 1150 - (performance.now() - began))));
  setTimeout(open, 3200);
}

if (motion) story().catch((err) => { console.error(err); root.classList.remove('motion', 'loading'); plainPage(); });
else plainPage();
