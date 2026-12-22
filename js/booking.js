/* Dates and guests in, one readable WhatsApp message out. No prices, no availability. */
const PHONE = '919330830527';
const DAY = 86400000;

const noon = (y, m, d) => new Date(y, m, d, 12);
const key = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const addDays = (d, n) => noon(d.getFullYear(), d.getMonth(), d.getDate() + n);
const addMonths = (d, n) => {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return noon(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last));
};
const monthIndex = (d) => d.getFullYear() * 12 + d.getMonth();
const fmt = (opts) => new Intl.DateTimeFormat('en-GB', opts);
const F = {
  month: fmt({ month: 'long', year: 'numeric' }),
  full: fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  short: fmt({ weekday: 'short', day: 'numeric', month: 'short' }),
  msg: fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
};
const clean = (s) => s.replace(/,/g, '');

export function messageFor({ start, end, guests, name }) {
  const who = `${guests} ${guests === 1 ? 'guest' : 'guests'}`;
  let text;
  if (start && end) {
    const n = Math.round((end - start) / DAY);
    text = `Hello Cozy Haven, I'd like to stay from ${clean(F.msg.format(start))} to ${clean(F.msg.format(end))} ` +
      `(${n} ${n === 1 ? 'night' : 'nights'}), ${who}.\nCould you tell me the price and whether these dates are free?`;
  } else if (start) {
    text = `Hello Cozy Haven, I'd like to stay from ${clean(F.msg.format(start))}, ${who}.\n` +
      'Could you tell me the price and whether it is free?';
  } else {
    text = `Hello Cozy Haven, I'd like to ask about a stay for ${who}.\nCould you tell me the price and which dates are free?`;
  }
  if (name) text += `\nName: ${name}`;
  return text;
}

export function initBooking() {
  const root = document.getElementById('cal');
  const out = document.getElementById('guests');
  const nameEl = document.getElementById('name');
  const summary = document.getElementById('summary');
  const wa = document.getElementById('wa');
  const form = document.getElementById('ask');
  if (!root || !wa) return;

  const now = new Date();
  const today = noon(now.getFullYear(), now.getMonth(), now.getDate());
  const lastDay = addMonths(today, 12);
  const st = { start: null, end: null, guests: 2, view: noon(today.getFullYear(), today.getMonth(), 1), focus: today, months: 0 };

  const bar = document.createElement('div');
  bar.className = 'cal-bar';
  bar.innerHTML = '<button type="button" data-nav="-1" aria-label="Previous month">&#8249;</button>' +
    '<button type="button" data-nav="1" aria-label="Next month">&#8250;</button>';
  const months = document.createElement('div');
  months.className = 'months';
  const clear = document.createElement('button');
  clear.type = 'button'; clear.className = 'cal-clear'; clear.textContent = 'Clear dates';
  root.replaceChildren(bar, months, clear);
  const [prev, next] = bar.querySelectorAll('button');

  const visible = (d) => {
    const i = monthIndex(d) - monthIndex(st.view);
    return i >= 0 && i < st.months;
  };

  function table(first) {
    const t = document.createElement('table');
    t.setAttribute('role', 'grid');
    const cap = t.createCaption(); cap.textContent = F.month.format(first);
    const head = t.createTHead().insertRow();
    ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].forEach((d) => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = d; head.appendChild(th); });
    const body = t.createTBody();
    const lead = (first.getDay() + 6) % 7;
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    let n = 1 - lead;
    for (let r = 0; r < 6; r++) {
      const row = body.insertRow();
      for (let c = 0; c < 7; c++, n++) {
        const cell = row.insertCell();
        if (n < 1 || n > days) { cell.innerHTML = '<span class="day" aria-hidden="true"></span>'; continue; }
        const d = noon(first.getFullYear(), first.getMonth(), n);
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'day'; b.textContent = n; b.dataset.date = d.getTime();
        b.disabled = d < today || d > lastDay;
        cell.appendChild(b);
      }
    }
    return t;
  }

  function mark() {
    const s = st.start && st.start.getTime(), e = st.end && st.end.getTime();
    months.querySelectorAll('button.day').forEach((b) => {
      const t = +b.dataset.date, d = new Date(t);
      const isS = t === s, isE = t === e, within = s && e && t > s && t < e;
      b.classList.toggle('today', key(d) === key(today));
      b.classList.toggle('start', isS);
      b.classList.toggle('has-end', isS && !!e);
      b.classList.toggle('end', isE);
      b.classList.toggle('in', !!within);
      b.setAttribute('aria-pressed', String(isS || isE));
      b.setAttribute('aria-label', F.full.format(d) + (isS ? ', arrival' : isE ? ', departure' : within ? ', part of your stay' : ''));
      b.tabIndex = key(d) === key(st.focus) ? 0 : -1;
    });
  }

  function draw() {
    months.replaceChildren(...Array.from({ length: st.months }, (_, i) => table(noon(st.view.getFullYear(), st.view.getMonth() + i, 1))));
    prev.disabled = monthIndex(st.view) <= monthIndex(today);
    next.disabled = monthIndex(st.view) + st.months - 1 >= monthIndex(lastDay);
    mark();
  }

  function update() {
    const { start, end, guests } = st;
    const who = `${guests} ${guests === 1 ? 'guest' : 'guests'}`;
    if (start && end) {
      const n = Math.round((end - start) / DAY);
      summary.textContent = `${n} ${n === 1 ? 'night' : 'nights'}, ${clean(F.short.format(start))} to ${clean(F.short.format(end))}, ${who}.`;
    } else if (start) {
      summary.textContent = `Arriving ${clean(F.short.format(start))}. Now pick the day you leave.`;
    } else {
      summary.textContent = 'Choose your first night on the calendar.';
    }
    wa.href = `https://wa.me/${PHONE}?text=${encodeURIComponent(messageFor({ ...st, name: nameEl.value.trim() }))}`;
    out.textContent = guests;
    form.querySelectorAll('[data-step]').forEach((b) => { b.disabled = (+b.dataset.step < 0 && guests <= 1) || (+b.dataset.step > 0 && guests >= 4); });
    clear.style.visibility = start ? 'visible' : 'hidden';
  }

  function pick(d) {
    if (!st.start || st.end || d <= st.start) { st.start = d; st.end = null; } else st.end = d;
    st.focus = d;
    mark(); update();
  }

  function moveFocus(d) {
    if (d < today) d = today;
    if (d > lastDay) d = lastDay;
    st.focus = d;
    if (!visible(d)) {
      st.view = noon(d.getFullYear(), d.getMonth() - (d > st.view ? st.months - 1 : 0), 1);
      draw();
    } else mark();
    months.querySelector(`[data-date="${d.getTime()}"]`)?.focus();
  }

  months.addEventListener('click', (e) => {
    const b = e.target.closest('button.day');
    if (b && !b.disabled) pick(new Date(+b.dataset.date));
  });
  months.addEventListener('keydown', (e) => {
    const b = e.target.closest('button.day');
    if (!b) return;
    const d = new Date(+b.dataset.date), dow = (d.getDay() + 6) % 7;
    const to = {
      ArrowLeft: () => addDays(d, -1), ArrowRight: () => addDays(d, 1), ArrowUp: () => addDays(d, -7), ArrowDown: () => addDays(d, 7),
      Home: () => addDays(d, -dow), End: () => addDays(d, 6 - dow), PageUp: () => addMonths(d, -1), PageDown: () => addMonths(d, 1)
    }[e.key];
    if (!to) return;
    e.preventDefault();
    moveFocus(to());
  });
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-nav]');
    if (!b) return;
    st.view = noon(st.view.getFullYear(), st.view.getMonth() + +b.dataset.nav, 1);
    st.focus = st.view < today ? today : st.view;
    draw();
  });
  clear.addEventListener('click', () => {
    st.start = st.end = null; mark(); update();
    months.querySelector('button.day[tabindex="0"]')?.focus();
  });
  form.addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    st.guests = Math.max(1, Math.min(4, st.guests + +b.dataset.step));
    update();
  });
  form.addEventListener('submit', (e) => e.preventDefault());
  nameEl.addEventListener('input', update);

  const fit = () => {
    const n = root.clientWidth >= 600 ? 2 : 1;
    if (n === st.months) return;
    st.months = n;
    if (!visible(st.focus)) st.view = noon(st.focus.getFullYear(), st.focus.getMonth(), 1);
    draw();
  };
  new ResizeObserver(fit).observe(root);
  fit();
  update();
}
