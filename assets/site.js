/* Termohabitat Charge: interacțiunile primei pagini. Fără biblioteci și fără cereri spre alte servere; fără JavaScript pagina
   rămâne completă (harta statică, ecranele aplicației sub fiecare funcție). */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const lang = document.documentElement.lang || 'en', nf = new Intl.NumberFormat(lang, { useGrouping: 'always' }), pct = new Intl.NumberFormat(lang, { style: 'percent' });
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const save = !!(navigator.connection && navigator.connection.saveData);
  document.documentElement.classList.add('js');
  let saying = 0; const say = (f) => { clearTimeout(saying); saying = setTimeout(() => { $('#say').textContent = f(); }, 900); };   // cititoarele de ecran: o propoziție pe acțiune, nu cifrele animate

  /* ---- filmele: pornesc doar când se văd; buton de oprire; cu mișcare redusă sau economie de date rămâne imaginea ---- */
  const vids = $$('video.bgv'), btns = $$('.vbtn'); let off = still || save;
  const sync = (v, on) => { if (on && !off) { v.preload = 'auto'; const p = v.play(); if (p) p.catch(() => {}); } else v.pause(); };
  const vis = new WeakMap();
  if (off) vids.forEach((v) => { v.removeAttribute('autoplay'); v.pause(); });
  const vio = new IntersectionObserver((es) => es.forEach((e) => { vis.set(e.target, e.isIntersecting); sync(e.target, e.isIntersecting); }), { threshold: .05 });
  vids.forEach((v) => vio.observe(v));
  const pio = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { pio.unobserve(e.target); e.target.poster = e.target.dataset.poster; } }), { rootMargin: '600px 0px' });
  vids.filter((v) => v.dataset.poster).forEach((v) => pio.observe(v));
  const paint = () => btns.forEach((b) => { b.hidden = false; b.classList.toggle('off', off); b.setAttribute('aria-label', off ? b.dataset.play : b.dataset.pause); });
  paint(); btns.forEach((b) => b.addEventListener('click', () => { off = !off; paint(); vids.forEach((v) => sync(v, vis.get(v))); }));

  /* ---- apariția secțiunilor ---- */
  if (!still) {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -12% 0px' });
    $$('.sec h2, .part h2, .part .cols li, .calc .btn, .t-head').forEach((x) => { x.classList.add('rise'); io.observe(x); });
  }

  const count = (el, to) => {
    const from = +el.dataset.v || 0; el.dataset.v = to;
    if (still || from === to) { el.textContent = nf.format(to); return; }
    const t0 = performance.now(), id = (el._r = (el._r || 0) + 1);
    const step = (t) => { if (el._r !== id) return; const k = Math.min(1, (t - t0) / 600), e = 1 - (1 - k) ** 3; el.textContent = nf.format(Math.round(from + (to - from) * e)); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };

  /* ---- harta: țările se pot apăsa; lista face același lucru din tastatură și pe telefon ---- */
  const box = $('.m-map');
  if (box) fetch(box.dataset.src, { priority: 'low' }).then((r) => (r.ok ? r.json() : Promise.reject())).then((M) => {
    const NS = 'http://www.w3.org/2000/svg', mk = (n, a) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
    let names = null; try { names = new Intl.DisplayNames([lang], { type: 'region' }); } catch { /* codul țării */ }
    const nm = (c) => (names && names.of(c)) || c;
    const img = $('noscript', box), sel = $('#cc'), back = $('.m-back', box), tip = $('.tip', box), ctl = $('.m-ctl'), title = $('.m-name'), all = title.textContent;
    const svg = mk('svg', { viewBox: `0 0 ${M.w} ${M.h}`, role: 'img', 'aria-label': box.dataset.alt }), g = mk('g', { class: 'z' }), land = mk('g', { class: 'land' });
    const layers = ['p', 'o', 'y'].map((k) => mk('g', { class: `dots ${k}` })), IDX = { p: 2, o: 1, y: 0 };
    const by = new Map();
    for (const c of M.c) {
      const p = mk('path', { d: c.d, class: c.n ? 'has' : '' }); land.append(p);
      if (!c.n) continue;
      c.el = p; by.set(c.c, c); p.dataset.c = c.c;
      c.dots = ['p', 'o', 'y'].map((k, i) => { const d = mk('path', { d: c.s[IDX[k]] }); layers[i].append(d); return d; });
    }
    g.append(land, ...layers); svg.append(g); img.replaceWith(svg); ctl.hidden = false;
    const tot = [0, 1, 2].map((i) => [...by.values()].reduce((s, c) => s + c.n[i], 0));
    [...by.keys()].sort((a, b) => nm(a).localeCompare(nm(b), lang)).forEach((c) => sel.append(new Option(nm(c), c)));
    const outs = ['#n-open', '#n-yes', '#n-plan'].map((s) => $(s)); let cur = '';
    const set = (n) => { count(outs[0], n[0] + n[1]); count(outs[1], n[0]); count(outs[2], n[2]); };
    outs.forEach((o) => { o.dataset.v = 0; }); outs[0].dataset.v = 0;
    const pick = (cc) => {
      cur = by.has(cc) ? cc : ''; const c = by.get(cur);
      for (const x of by.values()) x.el.classList.toggle('on', x === c);
      svg.classList.toggle('near', !!c); sel.value = cur; back.hidden = !c; title.textContent = c ? nm(cur) : all; set(c ? c.n : tot);
      say(() => `${title.textContent}. ${outs.map((o) => `${o.previousElementSibling.textContent}: ${nf.format(o.dataset.v)}`).join(', ')}`);
      if (!c) { g.style.transform = ''; return; }
      const [x, y, w, h] = c.b, k = Math.min(9, .82 * Math.min(M.w / Math.max(w, 24), M.h / Math.max(h, 24)));
      g.style.transform = `translate(${M.w / 2 - (x + w / 2) * k}px, ${M.h / 2 - (y + h / 2) * k}px) scale(${k})`;
    };
    svg.addEventListener('click', (e) => { const cc = e.target.dataset && e.target.dataset.c; if (cc) pick(cc === cur ? '' : cc); else if (cur) pick(''); });
    svg.addEventListener('pointermove', (e) => {
      const c = e.pointerType === 'mouse' && by.get(e.target.dataset && e.target.dataset.c);
      if (!c) { tip.hidden = true; return; }
      const r = box.getBoundingClientRect(); tip.hidden = false; tip.textContent = `${nm(c.c)}: ${nf.format(c.n[0] + c.n[1])}`;
      tip.style.left = `${Math.min(e.clientX - r.left + 14, r.width - tip.offsetWidth - 4)}px`; tip.style.top = `${e.clientY - r.top + 16}px`;
    });
    svg.addEventListener('pointerleave', () => { tip.hidden = true; });
    sel.addEventListener('change', () => pick(sel.value)); back.addEventListener('click', () => { pick(''); sel.focus(); });
    $$('.seg button', ctl).forEach((b) => b.addEventListener('click', () => {
      $$('.seg button', ctl).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); svg.dataset.f = b.dataset.f;
    }));
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); svg.classList.add('live'); set(tot); } }, { threshold: .2 });
    io.observe(box);
  }).catch(() => { const n = $('noscript', box); if (n) n.outerHTML = n.textContent; });

  /* ---- ecranele aplicației: telefonul fix își schimbă ecranul odată cu funcția citită ---- */
  const phone = $('.phone'), arts = $$('.s-list article');
  if (phone && arts.length) {
    const shots = arts.map((a) => { const o = $('img', a), i = new Image(780, 1688); i.alt = ''; i.loading = 'lazy'; phone.append(i); i.sizes = o.sizes; i.srcset = o.srcset; i.src = o.src; return i; });
    const show = (n) => { shots.forEach((s, i) => s.classList.toggle('on', i === n)); arts.forEach((a, i) => a.classList.toggle('on', i === n)); };
    show(0);
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) show(+e.target.dataset.s); }), { rootMargin: '-45% 0px -45% 0px' });
    arts.forEach((a) => io.observe(a));
  }

  /* ---- scena camioanelor: cel ales vine în față, i se aprind farurile și i se umple bateria ---- */
  const stage = $('.g-stage');
  if (stage) {
    const T = $$('.g-t', stage), N = T.length, soc = $('#soc'), km = $('#km'), kwh = $('#kwh'), v = $('#soc-v'), note = $('.g-note');
    const lab = $('.g-km span'), most = lab.textContent, use = $('#use'); let cur = 0, lit = still, told = '';
    const draw = () => {
      const s = +soc.value, m = $('input[name=mass]:checked').value, t = T[cur], d = t.dataset, top = m === 'max';     // valoarea producătorului sau estimarea de iarnă
      soc.style.setProperty('--p', `${(s - 5) / 95 * 100}%`); v.textContent = pct.format(s / 100);
      T.forEach((x, i) => { const [a, b] = x.dataset.x.split(',').map(Number), f = lit && i === cur ? s / 100 : 0; $('.g-bat', x).style.clipPath = `inset(0 ${(100 - (a + (b - a) * f)).toFixed(2)}% 0 0)`; });
      count(kwh, +t.dataset.kwh); const R = Math.round((top ? d.max * s / 100 : d.use * s / 100 / m) / 5) * 5; count(km, lit ? R : 0); soc.setAttribute('aria-valuetext', `${v.textContent}, ${nf.format(R)} km`); told = `${$('.g-name', t).textContent}, ${v.textContent}: ${nf.format(R)} km`;
      lab.textContent = top ? most : lab.dataset.est; use.textContent = use.dataset.t.replace('{u}', nf.format(d.use));
      note.textContent = top ? note.dataset.max.replace('{r}', d.r || nf.format(d.max)).replace('{cond}', d.cond ? ` (${d.cond})` : '') : note.dataset.note.replace('{c}', new Intl.NumberFormat(lang, { minimumFractionDigits: 2 }).format(m));
    };
    const go = (n) => {
      cur = (n + N) % N;
      T.forEach((x, i) => { let o = i - cur; if (o > N / 2) o -= N; if (o < -(N - 1) / 2) o += N; x.style.setProperty('--o', o); x.dataset.o = o; x.setAttribute('aria-pressed', String(i === cur)); x.tabIndex = i === cur ? 0 : -1; });
      draw();
    };
    T.forEach((x, i) => x.addEventListener('click', () => go(i)));
    $('.g-nav.prev').addEventListener('click', () => go(cur - 1)); $('.g-nav.next').addEventListener('click', () => go(cur + 1));
    stage.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); go(cur + d); T[cur].focus({ preventScroll: true }); say(() => told); } });
    let p0 = null; stage.addEventListener('touchstart', (e) => { p0 = e.touches.length === 1 && (!window.visualViewport || visualViewport.scale < 1.05) ? e.touches[0] : null; }, { passive: true });
    stage.addEventListener('touchend', (e) => { if (!p0) return; const q = e.changedTouches[0], d = q.clientX - p0.clientX; if (Math.abs(d) > 45 && Math.abs(d) > 1.5 * Math.abs(q.clientY - p0.clientY)) go(cur + (d < 0 ? 1 : -1)); p0 = null; }, { passive: true });
    $('.garage').addEventListener('click', (e) => { if (e.target.closest('.g-t, .g-nav, fieldset')) say(() => told); });
    // derularea pornită peste cursor nu schimbă valoarea
    let held = soc.value; soc.addEventListener('pointerdown', () => { held = soc.value; }); soc.addEventListener('pointercancel', () => { soc.value = held; stage.classList.remove('drag'); draw(); });
    soc.addEventListener('input', () => { lit = true; stage.classList.add('drag'); draw(); }); soc.addEventListener('change', () => stage.classList.remove('drag'));
    $$('input[name=mass]').forEach((r) => r.addEventListener('change', draw)); stage.classList.add('ready'); go(0);
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); stage.classList.add('lit'); lit = true; draw(); } }, { threshold: .45 }); io.observe(stage);
  }

  /* ---- stația: încărcarea pornită de vizitator (600 kWh utilizabili, 20 → 80 %, 340 kW) ---- */
  const own = $('.own');
  if (own) {
    const b = $('.o-bar .btn', own), scene = $('.o-scene', own), bat = $('.o-bat', own), out = {}; $$('[data-o]', own).forEach((x) => { out[x.dataset.o] = x; });
    const CAP = 600, KW = 340, A = 20, Z = 80; let run = 0;
    const put = (k, kw) => {
      const s = A + (Z - A) * k, e = CAP * (s - A) / 100;
      bat.style.clipPath = `inset(0 ${(100 - (57.1 + 26.5 * s / 100)).toFixed(2)}% 0 0)`;
      out.kw.textContent = nf.format(Math.round(kw)); out.soc.textContent = pct.format(Math.round(s) / 100); out.kwh.textContent = nf.format(Math.round(e)); out.min.textContent = nf.format(Math.round(e / KW * 60));
    };
    const start = (auto) => {
      const id = ++run; b.textContent = b.dataset.again;
      if (still) { put(1, 0); return; }
      scene.classList.add('on'); const t0 = performance.now(), T = auto ? 4800 : 9000;
      const step = (t) => {
        if (id !== run) return; const k = Math.min(1, (t - t0) / T), q = Math.max(0, (k - .05) / .95);
        put(q, k < 1 ? KW * Math.min(1, k / .06) : 0);
        if (k < 1) requestAnimationFrame(step); else scene.classList.remove('on');
      };
      requestAnimationFrame(step);
    };
    put(0, 0); b.addEventListener('click', () => start(false));
    if (!still) { const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); start(true); } }, { threshold: .6 }); io.observe(scene); }
  }

  /* ---- semiremorcile: stopurile se aprind la cea aleasă ---- */
  const row = $('.t-row');
  if (row) {
    const B = $$('.t-b', row), spec = $('.t-spec'), u = (n, m, d = 2) => `${new Intl.NumberFormat(lang, { minimumFractionDigits: d, maximumFractionDigits: d }).format(n)} ${m}`;
    const pick = (b) => {
      B.forEach((x) => x.setAttribute('aria-pressed', String(x === b))); const w = +b.dataset.w, own = spec.dataset.own;
      const val = w ? { l: u(16.5, 'm'), w: u(w, 'm'), h: u(4, 'm'), g: u(40, 't', 0) } : { l: own, w: own, h: own, g: own };
      $$('dd', spec).forEach((d) => { d.textContent = val[d.dataset.k]; }); spec.classList.toggle('own', !w);
    };
    B.forEach((b) => b.addEventListener('click', () => pick(b))); pick(B[0]);
  }
})();
