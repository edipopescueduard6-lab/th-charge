/* Termohabitat Charge: calculatorul de cost diesel / electric. Aritmetica e în tco.js (THC_TCO); textele, formatele de numere
   și valorile implicite vin din pagină (#tco-data, scris de calc/build_calc.py). Fără biblioteci, fără cereri la alte servere. */
(() => {
  'use strict';
  const T = window.THC_TCO, dataEl = document.getElementById('tco-data');
  if (!T || !dataEl) return;
  const P = JSON.parse(dataEl.textContent), t = P.t;
  const F = Object.fromEntries(P.fields.map(f => [f.id, f]));
  const $ = id => document.getElementById('tco-' + id);
  const all = sel => Array.from(document.querySelectorAll(sel));
  const CATS = ['capital', 'energy', 'tolls', 'maint', 'other'];
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const empty = v => v === null || v === undefined;

  const fmt = (n, dec = 0, trim = false) => T.formatNumber(n, dec, P.num, trim);
  const put = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
  const eur = n => put(t.u_eur, { n: fmt(n) });
  const country = iso => P.countries[iso].name;
  const corridor = id => P.corridors.find(c => c.id === id);
  const text = (id, s) => { const e = $(id); if (e.textContent !== s) e.textContent = s; };
  const note = (id, s) => { text(id, s); $(id).hidden = !s; };

  /* ------------------------------------------------------------------ starea */
  const firstSel = () => {
    const c = corridor(P.default_route);
    return { route: c.id, shares: [], depot: c.depot, period: P.default_period, km: P.defaults.km, depot_share: P.defaults.depot_share };
  };
  const st = { sel: firstSel(), v: {}, bad: {}, dirty: {}, rd: null, shares: {}, sharesOk: true, res: null, shown: null, anim: 0 };
  // v: valorile în unități interne (procentele ca fracții), null = gol; bad: greșeli {code, shown}; dirty: câmpuri schimbate de vizitator

  const defaultOf = id => (F[id].route ? st.rd.values[id] : P.defaults[id]);
  function metaOf(id) {
    const m = (F[id].route ? st.rd.meta[id] : P.meta[id]) || { kind: 'missing', src: [] };
    if ((id === 'resid_d' || id === 'resid_b') && st.v.years !== P.resid_years) return { ...m, kind: 'assumption' };  // 35% e cifra T&E pentru 5 ani
    return m;
  }
  const display = (id, v) => (empty(v) ? '' : fmt(F[id].pct ? v * 100 : v, F[id].dec, true));

  /* ------------------------------------------------------------------ câmpurile */
  function dynText(id) {
    if (!F[id].route || st.dirty[id]) return '';
    const miss = st.rd.meta[id].miss || [];
    if (empty(st.v[id])) {
      if (id === 'vtax_d') return put(t.n_vtax_none, { country: country(st.sel.depot) });
      return id === 'vtax_b' ? '' : put(t.missing, { country: (miss.length ? miss : [st.sel.depot]).map(country).join(', ') });
    }
    return miss.length && !id.startsWith('vtax') ? put(t.missing_route, { countries: miss.map(country).join(', ') }) : '';
  }
  function errText(id, err) {
    if (err.code === 'required') return t.err_required;
    const k = F[id].pct ? 100 : 1;
    return put(t.err_range, { min: fmt(F[id].min * k, F[id].dec, true), max: fmt(F[id].max * k, F[id].dec, true) });
  }
  function renderField(id, keep) {
    const i = $(id), r = $(id + '-range'), err = st.bad[id], show = !!(err && err.shown);
    const wrong = show || (!F[id].opt && empty(st.v[id]) && !err);
    if (!keep) i.value = display(id, st.v[id]);
    if (r && !empty(st.v[id])) {
      r.value = String(st.v[id]);
      r.style.setProperty('--p', Math.max(0, Math.min(1, (st.v[id] - r.min) / (r.max - r.min))));
    }
    note(id + '-err', show ? errText(id, err) : '');
    note(id + '-dyn', dynText(id));
    i.parentNode.classList.toggle('is-bad', wrong);
    if (wrong) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid');
  }

  const same = (a, b) => a === b || (!empty(a) && !empty(b) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)));
  function check(id, n) {
    const f = F[id], v = f.pct ? n / 100 : n;
    return isNaN(n) || v < f.min - 1e-12 || v > f.max + 1e-12 || (id === 'years' && Math.round(v) !== v) ? { code: 'range' } : null;
  }
  /* n: numărul din câmp (procentele ca 80), NaN dacă nu e număr, null dacă e gol */
  function set(id, n, keep) {
    const f = F[id], err = n === null ? (f.opt ? null : { code: 'required' }) : check(id, n);
    if (err) st.bad[id] = { ...err, shown: !!(st.bad[id] && st.bad[id].shown) };
    else {
      delete st.bad[id];
      st.v[id] = n === null ? null : f.pct ? T.roundTo(n, 6) / 100 : n;
      if (same(st.v[id], defaultOf(id))) delete st.dirty[id]; else st.dirty[id] = true;
    }
    renderField(id, keep);
    if (err) return schedule(false);
    // valori care depind de altele: vigneta Suediei de km, CO2 al energiei de partea de la depou
    if (id === 'km') { st.sel.km = st.v.km; if (st.sel.route === 'custom') refill(); }
    if (id === 'depot_share') { st.sel.depot_share = st.v.depot_share; refill(); }
    schedule(keep);
  }
  const typed = (id, s) => (s.trim() ? T.parseNumber(s, P.num, F[id].max >= 1000) : null);

  function step(id, ev) {                                           // săgețile sus / jos schimbă valoarea cu pasul glisorului
    const k = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[ev.key];
    if (!k || ev.altKey || ev.ctrlKey || ev.metaKey || empty(st.v[id])) return;
    ev.preventDefault();
    const f = F[id];
    set(id, T.roundTo(Math.min(f.max, Math.max(f.min, st.v[id] + k * P.sliders[id])), f.dec));
  }

  /* ------------------------------------------------------------------ traseul, depoul, perioada */
  function refill() {
    const c = st.sel.route === 'custom' ? null : corridor(st.sel.route);
    if (!c && !st.sharesOk) return;
    st.rd = T.routeDefaults(P, st.sel);
    P.fields.forEach(f => {
      if (!f.route) return;
      if (!st.dirty[f.id]) { st.v[f.id] = st.rd.values[f.id]; delete st.bad[f.id]; }
      renderField(f.id);
    });
    const on = new Set((c ? c.shares : st.sel.shares).filter(x => x[1] > 0).map(x => x[0]));
    all('[data-crosses]').forEach(s => { s.hidden = !on.has(s.dataset.crosses); });
    all('[data-depot]').forEach(p => { p.hidden = p.dataset.depot !== st.sel.depot; });
    note('route-info', c ? `${fmt(c.km)} km (${T.largestRemainder(c.shares, 100).map(x => country(x[0]) + ' ' + put(P.pct, { n: fmt(x[1]) })).join(', ')})` : '');
    const per = T.dieselPeriods(P, st.sel);
    note('diesel-cmp', Object.values(per).some(empty) ? '' : put(t.n_diesel_cmp, { week: fmt(per.week, 3), date: P.week_text, avg52: fmt(per.avg_52w, 3), avg2025: fmt(per.avg_2025, 3) }));
  }
  function readShares() {
    let sum = 0, bad = false;
    st.sel.shares = [];
    all('[data-share]').forEach(i => {
      const n = i.value.trim() ? T.parseNumber(i.value, P.num, false) : 0, ok = n >= 0 && n <= 100;
      i.parentNode.classList.toggle('is-bad', !ok);
      if (ok) i.removeAttribute('aria-invalid'); else { i.setAttribute('aria-invalid', 'true'); bad = true; return; }
      if (n > 0) st.sel.shares.push([i.dataset.share, n]);
      sum += n;
    });
    st.sharesOk = !bad && Math.abs(sum - 100) < 0.05;
    text('sum', put(t.f_shares_sum, { n: fmt(sum, 1, true) }));
    note('sum-err', st.sharesOk ? '' : t.err_sum);
  }
  function onRoute(id) {
    const c = corridor(id), prev = corridor(st.sel.route);
    st.sel.route = id;
    $('shares').hidden = !!c;
    if (c) { st.sharesOk = true; st.sel.depot = c.depot; $('depot').value = c.depot; }   // traseul pornește de la depoul lui
    else {                                                          // traseu propriu: pornește de la împărțirea celui de dinainte
      const was = new Map(prev ? T.largestRemainder(prev.shares, 100) : []);
      if (prev) all('[data-share]').forEach(i => { i.value = fmt(was.get(i.dataset.share) || 0); });
      readShares();
    }
    refill();
    schedule();
  }

  /* ------------------------------------------------------------------ sursele, grupate (aceeași regulă ca sources() din build_calc.py) */
  function renderSources() {
    const groups = new Map();
    const add = (label, m) => {
      if (m.kind === 'missing') return;
      const k = [m.kind, ...m.src].join('|');
      if (!groups.has(k)) groups.set(k, { m, labels: [], pages: new Set() });
      groups.get(k).labels.push(label);
      if (m.page) groups.get(k).pages.add(m.page);
    };
    if (st.sel.route !== 'custom') add(t.f_route, { kind: 'source', src: ['routing'] });
    P.fields.forEach(f => add(P.labels[f.id], st.dirty[f.id] ? { kind: 'yours', src: [] } : metaOf(f.id)));
    const el = (name, s, parent) => { const e = document.createElement(name); if (s) e.textContent = s; parent.appendChild(e); return e; };
    const list = $('src-list');
    list.textContent = '';
    groups.forEach(g => {
      const row = el('div', '', list);
      el('dt', g.labels.join('; '), row);
      const dd = el('dd', '', row);
      if (g.m.kind !== 'source') el('span', t[g.m.kind], dd).className = 'tco-mark';
      if (!g.m.src.length) return;
      const ul = el('ul', '', dd);
      g.m.src.forEach(id => {
        const s = P.sources[id], li = el('li', '', ul), a = el('a', s.t, li);
        a.href = s.u; a.target = '_blank'; a.rel = 'noopener';
        const pages = Array.from(g.pages).sort((x, y) => x - y);
        li.append([s.p, s.d, pages.length ? 'p. ' + pages.join(', ') : ''].filter(Boolean).map(x => ', ' + x).join(''));
      });
    });
  }

  /* ------------------------------------------------------------------ rezultatele */
  let queued = 0, glide = true;
  function schedule(smooth = true) {
    glide = smooth !== false;
    if (!queued) queued = requestAnimationFrame(() => { queued = 0; recompute(true); });
  }
  function recompute(changed) {
    const lack = P.fields.filter(f => !f.opt && empty(st.v[f.id])).map(f => f.id);
    const blocked = lack.length > 0 || Object.values(st.bad).some(b => b.shown) || !st.sharesOk;
    $('results').classList.toggle('is-blocked', blocked);
    note('block', blocked ? t.err_fix : '');
    if (lack.some(id => $('adv').contains($(id)))) $('adv').open = true;    // valoarea care lipsește stă în setările avansate
    renderSources();
    if (blocked) return;
    st.res = T.compute(Object.fromEntries(P.fields.map(f => [f.id, empty(st.v[f.id]) ? 0 : st.v[f.id]])));
    render(changed);
  }

  function beText(b) {
    if (b.t === null) return t.be_none;
    if (b.at_resale) return t.be_resale;
    return b.t === 0 ? t.be_start : put(t.be_year, { n: fmt(b.year) });
  }
  function diffText(x) {
    const r = T.roundTo(x, 0);
    return r === 0 ? t.o_same : put(r < 0 ? t.o_less : t.o_more, { eur: eur(Math.abs(r)) });
  }
  const series = r => ({ n: r.years, pd: r.diesel.per_km, pb: r.bev.per_km, ed: r.diesel.total, eb: r.bev.total, cd: r.diesel.cumulative, cb: r.bev.cumulative });
  const mix = (a, b, k) => {
    const m = (x, y) => x + (y - x) * k, arr = (x, y) => (a.n === b.n ? y.map((v, i) => m(x[i], v)) : y);
    return { n: b.n, pd: m(a.pd, b.pd), pb: m(a.pb, b.pb), ed: m(a.ed, b.ed), eb: m(a.eb, b.eb), cd: arr(a.cd, b.cd), cb: arr(a.cb, b.cb) };
  };
  function paint(x, r) {
    text('pkm-d', fmt(x.pd, 3)); text('pkm-b', fmt(x.pb, 3));
    text('tot-d', eur(x.ed)); text('tot-b', eur(x.eb));
    drawChart(x, r);
  }

  function render(changed) {
    const r = st.res, saved = r.co2_saved_t_year, to = series(r);
    text('diff', diffText(r.diff_total));
    text('be', beText(r.break_even));
    text('co2-label', saved >= 0 ? t.o_co2 : t.o_co2_more);
    text('co2-y', put(t.co2_year, { t: fmt(Math.abs(saved), 1) }));
    text('co2-t', put(t.co2_total, { t: fmt(Math.abs(r.co2_saved_t_total)) }));
    const top = Math.max(...CATS.map(k => Math.max(r.diesel.annual[k], r.bev.annual[k]))) || 1;
    for (const [s, x] of [['d', r.diesel], ['b', r.bev]]) {
      CATS.forEach(k => { text(`v-${k}-${s}`, fmt(x.annual[k])); $(`bar-${k}-${s}`).style.setProperty('--v', Math.max(0, x.annual[k]) / top); });
      text('v-total-' + s, fmt(x.annual.total));
      text('mini-' + s, fmt(x.per_km, 3));
    }
    const body = $('cum-rows');
    body.textContent = '';
    for (let y = 0; y <= r.years; y++) {                            // ultimul rând: după vânzare
      const row = body.insertRow(), th = document.createElement('th');
      th.scope = 'row'; th.textContent = y; row.appendChild(th);
      for (const x of [r.diesel, r.bev]) row.insertCell().textContent = fmt(y === r.years ? x.total : x.cumulative[y]);
    }
    cancelAnimationFrame(st.anim);
    if (changed) announce();
    if (!changed || !glide || still.matches || !st.shown) { st.shown = to; paint(to, r); return; }
    const from = st.shown, t0 = performance.now();                  // cifrele și liniile trec la valorile noi în 300 ms
    const frame = now => {
      const k = Math.min(1, Math.max(0, (now - t0) / 300)), x = k < 1 ? mix(from, to, 1 - Math.pow(1 - k, 3)) : to;
      st.shown = x;
      paint(x, k < 1 ? null : r);
      if (k < 1) st.anim = requestAnimationFrame(frame);
    };
    st.anim = requestAnimationFrame(frame);
  }

  let saying = 0;
  function announce() {                                             // pentru cititoarele de ecran, după ce vizitatorul se oprește
    clearTimeout(saying);
    saying = setTimeout(() => {
      const r = st.res;
      text('live', `${diffText(r.diff_total)} ${t.o_per_km}: ${t.diesel} ${fmt(r.diesel.per_km, 3)} EUR/km, ${t.bev} ${fmt(r.bev.per_km, 3)} EUR/km.`);
    }, 900);
  }

  /* ------------------------------------------------------------------ graficul */
  let chart = null;
  function svgEl(name, attrs, parent, s) {
    const e = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (s !== undefined) e.textContent = s;
    parent.appendChild(e);
    return e;
  }
  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
  }
  /* x: seriile de pe ecran; r: rezultatul final (pentru punctul de egalitate) sau null în timpul tranziției */
  function drawChart(x, r) {
    const svg = $('svg'), W = Math.max(260, Math.round($('plot').clientWidth || 600)), narrow = W < 480, H = narrow ? 230 : 260, N = x.n;
    const m = { l: 44, r: narrow ? 12 : 82, t: 20, b: 28 }, pw = W - m.l - m.r, ph = H - m.t - m.b;
    const vals = x.cd.concat(x.cb, x.ed, x.eb), top = Math.max(1, ...vals), low = Math.min(0, ...vals);
    const st1 = niceStep((top - low) / 4), y0 = Math.floor(low / st1) * st1, y1 = Math.ceil(top / st1) * st1;
    const X = k => m.l + k / N * pw, Y = v => m.t + (1 - (v - y0) / (y1 - y0)) * ph;
    chart = { x, X, m, W, H };
    $('tip').hidden = true;
    svg.textContent = '';
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    const ax = svgEl('g', { class: 'ax' }, svg);
    for (let v = y0; v <= y1 + st1 / 2; v += st1) {
      svgEl('line', { class: Math.abs(v) < 1 ? 'base' : 'grid', x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }, ax);
      svgEl('text', { x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, ax, fmt(v / 1000, 0));
    }
    const every = N <= 8 ? 1 : narrow ? 3 : 2;
    for (let k = 0; k <= N; k++) if (k === N || (k % every === 0 && N - k >= every * 0.6)) svgEl('text', { x: X(k), y: H - 6, 'text-anchor': 'middle' }, ax, k);
    svgEl('text', { x: m.l - 8, y: H - 6, 'text-anchor': 'end' }, ax, t.c_x);

    const path = (c, end) => 'M' + c.map((v, k) => `${X(k).toFixed(1)} ${Y(v).toFixed(1)}`).join('L') + `L${X(N).toFixed(1)} ${Y(end).toFixed(1)}`;
    svgEl('path', { class: 'tco-line tco-line-d', d: path(x.cd, x.ed) }, svg);
    svgEl('path', { class: 'tco-line tco-line-b', d: path(x.cb, x.eb) }, svg);
    for (const [s, end, name, other] of [['d', x.ed, t.diesel, x.eb], ['b', x.eb, t.bev, x.ed]]) {
      svgEl('circle', { class: 'tco-end tco-end-' + s, cx: X(N), cy: Y(end), r: 5 }, svg);
      const gap = Y(end) - Y(other);                                // numele lângă capăt; când capetele sunt aproape, unul urcă și unul coboară
      const shift = Math.abs(gap) >= 18 ? 0 : (gap > 0 || (gap === 0 && s === 'd') ? 1 : -1) * (18 - Math.abs(gap)) / 2;
      if (!narrow) svgEl('text', { class: 'tco-endl', x: X(N) + 11, y: Y(end) + 4.5 + shift }, svg, name);
    }
    if (r && r.break_even.t !== null) {
      const b = r.break_even, k0 = Math.min(N - 1, Math.floor(b.t));
      const cx = X(b.t), cy = b.at_resale ? Y(x.eb) : Y(x.cd[k0] + (x.cd[k0 + 1] - x.cd[k0]) * (b.t - k0));
      svgEl('circle', { class: 'tco-cross', cx, cy, r: b.at_resale ? 8 : 6 }, svg);
      if (b.t > 0 && !b.at_resale) {                                // la stânga, deasupra: acolo liniile sunt mai jos
        const l = svgEl('text', { class: 'tco-cross-l', x: cx - 12, y: Math.max(14, cy - 10), 'text-anchor': 'end' }, svg, beText(b));
        l.setAttribute('x', Math.max(cx - 12, m.l + 4 + l.getComputedTextLength()));
      }
    }
    const hair = svgEl('line', { class: 'tco-hair', y1: m.t, y2: H - m.b, visibility: 'hidden' }, svg);
    const hit = svgEl('rect', { class: 'tco-hit', x: m.l - 10, y: m.t, width: pw + 20, height: ph }, svg);
    const off = () => { hair.setAttribute('visibility', 'hidden'); $('tip').hidden = true; };
    hit.addEventListener('pointerdown', ev => hover(ev, hair));
    hit.addEventListener('pointermove', ev => hover(ev, hair));
    hit.addEventListener('pointerleave', ev => (ev.pointerType === 'touch' ? setTimeout(off, 2500) : off()));
  }
  function hover(ev, hair) {
    const { x, X, m, W, H } = chart, rect = $('svg').getBoundingClientRect(), tip = $('tip');
    const px = (ev.clientX - rect.left) * W / rect.width, k = Math.max(0, Math.min(x.n, Math.round((px - m.l) / (W - m.l - m.r) * x.n)));
    hair.setAttribute('x1', X(k)); hair.setAttribute('x2', X(k)); hair.setAttribute('visibility', 'visible');
    tip.textContent = '';
    const line = cls => { const p = document.createElement('p'); p.className = cls; tip.appendChild(p); return p; };
    line('tco-tip-h').textContent = `${t.c_x} ${k}`;
    for (const [s, name, v] of [['d', t.diesel, k === x.n ? x.ed : x.cd[k]], ['b', t.bev, k === x.n ? x.eb : x.cb[k]]]) {
      const p = line(''), key = document.createElement('span'), val = document.createElement('b');
      key.className = 'tco-key tco-key-' + s;
      val.textContent = eur(v);
      p.append(key, val, ' ' + name);
    }
    tip.hidden = false;
    const w = tip.offsetWidth;
    tip.style.left = Math.max(0, X(k) + 12 + w > W ? X(k) - 12 - w : X(k) + 12) + 'px';
    tip.style.top = H - m.b - tip.offsetHeight - 6 + 'px';           // jos, unde liniile nu trec
  }

  /* ------------------------------------------------------------------ pornirea */
  function reset(changed) {
    Object.assign(st, { sel: firstSel(), bad: {}, dirty: {}, sharesOk: true });
    $('route').value = st.sel.route; $('depot').value = st.sel.depot; $('period').value = st.sel.period;
    $('shares').hidden = true;
    st.rd = T.routeDefaults(P, st.sel);
    P.fields.forEach(f => { st.v[f.id] = defaultOf(f.id); });
    refill();
    P.fields.forEach(f => { if (!f.route) renderField(f.id); });
    if (changed) schedule(); else recompute(false);
  }
  P.fields.forEach(f => {
    const i = $(f.id), r = $(f.id + '-range');
    i.addEventListener('input', () => set(f.id, typed(f.id, i.value), true));
    i.addEventListener('blur', () => {
      if (st.bad[f.id]) { st.bad[f.id].shown = true; renderField(f.id, true); schedule(); } else renderField(f.id);
    });
    if (!r) return;
    i.addEventListener('keydown', ev => step(f.id, ev));
    let held = null; r.addEventListener('pointerdown', () => { held = st.v[f.id]; });
      r.addEventListener('pointercancel', () => { if (!empty(held)) set(f.id, T.roundTo(f.pct ? held * 100 : held, f.pct ? 2 : f.dec)); });
      r.addEventListener('input', () => { set(f.id, T.roundTo(+r.value, f.dec)); glide = false; });
  });
  $('route').addEventListener('change', () => onRoute($('route').value));
  $('depot').addEventListener('change', () => { st.sel.depot = $('depot').value; refill(); schedule(); });
  $('period').addEventListener('change', () => { st.sel.period = $('period').value; refill(); schedule(); });
  all('[data-share]').forEach(i => i.addEventListener('input', () => { readShares(); refill(); schedule(); }));
  $('reset').addEventListener('click', () => reset(true));
  let width = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === width || !st.res) return;
    width = window.innerWidth;
    cancelAnimationFrame(st.anim);
    st.shown = series(st.res);
    paint(st.shown, st.res);
  });
  reset(false);
})();
