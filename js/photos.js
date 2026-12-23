/* The real photographs: press a print and it grows out of its place to fill the
   screen; close it and it goes back. The flight waits underneath. */
export function initPhotos({ lenis } = {}) {
  const box = document.getElementById('photo');
  const img = box.querySelector('img'), rest = [box.querySelector('figcaption'), box.querySelector('.shut')];
  const cards = [...document.querySelectorAll('.real-card')];
  let card = null, busy = false, place = 0;

  /* how far the big picture is from lying exactly over the print */
  const over = () => {
    const a = card.querySelector('img'), r = a.getBoundingClientRect(), to = img.getBoundingClientRect();
    return { x: r.left + r.width / 2 - to.left - to.width / 2, y: r.top + r.height / 2 - to.top - to.height / 2, scale: a.offsetWidth / to.width, rotation: +card.dataset.r };
  };
  const keep = () => {
    if (Math.abs(scrollY - place) < 2) return;
    if (lenis) lenis.scrollTo(place, { immediate: true, force: true });
    else window.scrollTo({ top: place, behavior: 'instant' });
  };
  const open = (c) => {
    if (box.open) return;
    card = c;
    const small = c.querySelector('img');
    img.width = small.width; img.height = small.height;
    img.style.aspectRatio = `${small.getAttribute('width')} / ${small.getAttribute('height')}`;
    img.style.width = `min(92vw, calc(78dvh * ${small.getAttribute('width') / small.getAttribute('height')}))`;
    img.src = small.currentSrc || small.src;
    img.alt = c.dataset.alt;
    const big = new Image();
    big.src = c.dataset.full;
    big.decode().then(() => { if (card === c) img.src = big.src; }).catch(() => {});
    place = scrollY;
    box.showModal();
    if (lenis) lenis.stop();
    gsap.set(img, { clearProps: 'transform' });
    const from = over();
    small.style.opacity = '0';
    gsap.killTweensOf([img, box, ...rest]);
    gsap.fromTo(box, { '--veil': 0 }, { '--veil': 1, duration: 0.5, ease: 'power2.out' });
    gsap.fromTo(img, from, { x: 0, y: 0, scale: 1, rotation: 0, duration: 0.7, ease: 'expo.out' });
    gsap.fromTo(rest, { opacity: 0 }, { opacity: 1, duration: 0.35, delay: 0.25 });
  };
  const close = () => {
    if (!box.open || busy) return;
    busy = true;
    gsap.killTweensOf([img, box, ...rest]);
    gsap.set(img, { x: 0, y: 0, scale: 1, rotation: 0 });
    gsap.to(rest, { opacity: 0, duration: 0.15 });
    gsap.to(box, { '--veil': 0, duration: 0.42, ease: 'power2.inOut' });
    gsap.to(img, {
      ...over(), duration: 0.46, ease: 'power3.inOut',
      onComplete: () => { card.querySelector('img').style.opacity = ''; box.close(); if (lenis) lenis.start(); card.focus({ preventScroll: true }); keep(); card = null; busy = false; }
    });
  };

  cards.forEach((c) => c.addEventListener('click', () => open(c)));
  box.addEventListener('click', (e) => { if (e.target !== img) close(); });
  box.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  /* the page underneath keeps its place */
  box.addEventListener('wheel', (e) => { if (!e.ctrlKey) e.preventDefault(); }, { passive: false });
  box.addEventListener('touchmove', (e) => { if (e.touches.length < 2) e.preventDefault(); }, { passive: false });
  box.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key) || (e.key === ' ' && e.target.tagName !== 'BUTTON')) e.preventDefault();
  });
}
