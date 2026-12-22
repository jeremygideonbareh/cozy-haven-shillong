/* Page chrome that does not depend on the story: header, chapters, the jump to
   booking, the motion switch, the phone bar and offscreen video. */
const root = document.documentElement;
const motion = () => root.classList.contains('motion');

export function initUI({ lenis, onJump } = {}) {
  const top = document.querySelector('.top');
  const book = document.getElementById('book');
  const bar = document.querySelector('.phonebar');
  const curtain = document.getElementById('curtain');
  const clock = document.querySelector('.clock');
  const list = document.getElementById('chapters');

  /* ---- the jump: a short fade, so nothing flies through the whole story ---- */
  const goTo = (target, focus) => {
    const y = target.getBoundingClientRect().top + scrollY;
    const land = () => {
      if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
      else window.scrollTo({ top: y, behavior: 'instant' });
      onJump && onJump();
      if (focus) { focus.tabIndex = -1; focus.focus({ preventScroll: true }); }
    };
    if (!motion() || !window.gsap || Math.abs(y - scrollY) < innerHeight * 1.2) {
      if (lenis) lenis.scrollTo(y, { duration: 1.1 });
      else window.scrollTo({ top: y, behavior: motion() ? 'smooth' : 'auto' });
      if (focus) { focus.tabIndex = -1; focus.focus({ preventScroll: true }); }
      return;
    }
    gsap.timeline()
      .set(curtain, { visibility: 'visible' })
      .to(curtain, { opacity: 1, duration: 0.24, ease: 'power2.in' })
      .add(land)
      .to(curtain, { opacity: 0, duration: 0.45, ease: 'power2.out', delay: 0.08 })
      .set(curtain, { visibility: 'hidden' });
  };

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href').slice(1);
    const target = id && document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    closeList();
    goTo(target, id === 'book' ? target.querySelector('h2') : null);
    history.replaceState(null, '', id === 'top' ? location.pathname + location.search : '#' + id);
  });

  /* ---- chapters ---- */
  const closeList = () => { list.hidden = true; clock.setAttribute('aria-expanded', 'false'); };
  clock.addEventListener('click', () => {
    const open = list.hidden;
    list.hidden = !open; clock.setAttribute('aria-expanded', String(open));
    if (open) list.querySelector('a').focus();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !list.hidden) { closeList(); clock.focus(); } });
  document.addEventListener('pointerdown', (e) => { if (!list.hidden && !e.target.closest('.clockwrap')) closeList(); });

  /* ---- header and phone bar react to the booking field ---- */
  new IntersectionObserver(([en]) => {
    bar.classList.toggle('away', en.isIntersecting);
    top.classList.toggle('booking', en.isIntersecting);
  }, { rootMargin: '0px 0px -30% 0px' }).observe(book);
  /* the footer carries its own sign and name */
  new IntersectionObserver(([en]) => top.classList.toggle('done', en.isIntersecting), { rootMargin: '0px 0px -70% 0px' }).observe(document.querySelector('.foot'));
  /* the story sets the header colour itself; the plain page only needs the pale booking field */
  if (!motion()) {
    new IntersectionObserver(([en]) => top.classList.toggle('light', en.isIntersecting),
      { rootMargin: '0px 0px -92% 0px' }).observe(book.querySelector('.book-in'));
  }

  /* ---- motion switch ---- */
  const sw = document.getElementById('motion-btn');
  const on = motion();
  sw.setAttribute('aria-checked', String(on));
  sw.querySelector('em').textContent = on ? 'On' : 'Off';
  if (root.classList.contains('no-webgl')) sw.closest('.motion').hidden = true;
  sw.addEventListener('click', () => {
    try {
      if (on) localStorage.setItem('ch-motion', 'off');
      else localStorage.removeItem('ch-motion');
      sessionStorage.setItem('ch-foot', '1');
    } catch (e) { /* private mode: nothing to remember */ }
    location.reload();
  });
  try {
    if (sessionStorage.getItem('ch-foot')) {
      sessionStorage.removeItem('ch-foot');
      history.scrollRestoration = 'manual';
      addEventListener('load', () => setTimeout(() => { sw.scrollIntoView({ block: 'center' }); sw.focus({ preventScroll: true }); }, 80));
    }
  } catch (e) { /* ignore */ }

  /* motion off: the films stay still until someone asks for them */
  if (!motion()) document.querySelectorAll('video').forEach((v) => { v.controls = true; });

  return { goTo };
}
