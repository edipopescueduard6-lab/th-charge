/* Termohabitat Charge: the arithmetic of the diesel vs electric simulator. Pure functions, no DOM, no libraries.
   Mirrored line by line in tools/tco_math.py (build-time results for the page without JavaScript);
   tests/test_tco_math.py runs the same cases through both and compares them.

   Model (one tractor, constant values every year, prices without VAT, costs not discounted):
     diesel energy   = km x l/100 km / 100 x (diesel price + AdBlue share x AdBlue price)
     electric energy = km x kWh/km / charging efficiency x (depot share x depot price + (1 - depot share) x public price)
     tolls = km x EUR/km; maintenance = km x EUR/km; other = insurance share x price + annual vehicle tax
     capital = (net price - residual) / years + interest on the truck's value at the start of each year
     cumulative cost = net price in year 0, plus each year's costs; the residual value is subtracted at the end
     break-even = the moment from which the electric truck's cumulative cost stays at or below the diesel one's */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; } else { root.THC_TCO = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EPS = 1e-6;   // euros: differences smaller than this count as equal

  /* ---------------------------------------------------------------- rounding and numbers */
  function roundTo(x, d) {
    var f = Math.pow(10, d || 0);
    var y = Math.floor(Math.abs(x) * f + 0.5 + 1e-9) / f;
    return x < 0 && y !== 0 ? -y : y;
  }

  function groupInt(s, g, m) {
    if (s.length < 3 + m) { return s; }
    var head = s.length % 3 || 3, out = s.slice(0, head);
    for (var i = head; i < s.length; i += 3) { out += g + s.slice(i, i + 3); }
    return out;
  }

  /* fmt = {g: group symbol, x: decimal symbol, m: minimum grouping digits} (build/intl.json, CLDR) */
  function formatNumber(n, dec, fmt, trim) {
    fmt = fmt || {};
    var r = roundTo(Math.abs(n), dec);
    var s = r.toFixed(dec);
    var dot = s.indexOf('.');
    var ip = dot >= 0 ? s.slice(0, dot) : s, fp = dot >= 0 ? s.slice(dot + 1) : '';
    if (trim) { fp = fp.replace(/0+$/, ''); }
    var out = groupInt(ip, typeof fmt.g === 'string' ? fmt.g : ',', fmt.m || 1) + (fp ? (fmt.x || '.') + fp : '');
    return n < 0 && r !== 0 ? '-' + out : out;
  }

  var GROUP_RE = /[    '’]/g;
  function escRe(c) { return c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /* A number typed in the page language: 116.000 / 116,000 / 116 000 / 1,07 / 1.07; NaN when it is not one.
     allowGroupDot: a lone '.' (',' in English) before exactly three digits is grouping (fields with a maximum of 1,000 or more). */
  function parseNumber(text, fmt, allowGroupDot) {
    if (allowGroupDot === undefined) { allowGroupDot = true; }
    var s = String(text).trim().replace(/%$/, '').trim().replace(GROUP_RE, '');
    if (!s) { return NaN; }
    var dec = (fmt && fmt.x) || '.', other = dec === '.' ? ',' : '.';
    if (s.indexOf(dec) >= 0) {
      s = s.split(other).join('').split(dec).join('.');
    } else if (s.indexOf(other) >= 0) {
      if (allowGroupDot && new RegExp('^\\d{1,3}(' + escRe(other) + '\\d{3})+$').test(s)) { s = s.split(other).join(''); }
      else { s = s.split(other).join('.'); }
    }
    if (!/^(\d+(\.\d+)?|\.\d+)$/.test(s)) { return NaN; }
    return parseFloat(s);
  }

  /* whole percentages that add up to `total` (largest remainder), same order as `shares` ([[key, value], ...]) */
  function largestRemainder(shares, total) {
    if (total === undefined) { total = 100; }
    var s = 0, i;
    for (i = 0; i < shares.length; i++) { s += shares[i][1]; }
    if (s <= 0) { return shares.map(function (x) { return [x[0], 0]; }); }
    var raw = shares.map(function (x) { return x[1] / s * total; });
    var out = shares.map(function (x, k) { return [x[0], Math.floor(raw[k])]; });
    var left = total;
    for (i = 0; i < out.length; i++) { left -= out[i][1]; }
    var order = raw.map(function (v, k) { return k; }).sort(function (a, b) {
      var fa = raw[a] - out[a][1], fb = raw[b] - out[b][1];
      return fb !== fa ? (fb > fa ? 1 : -1) : a - b;
    });
    for (i = 0; i < left && i < order.length; i++) { out[order[i]][1] += 1; }
    return out;
  }

  /* ---------------------------------------------------------------- the cost model */
  function capital(price, residual, rate, years) {
    var dep = (price - residual) / years, interest = [], total = 0;
    for (var y = 1; y <= years; y++) {
      var book = price - (price - residual) * (y - 1) / years;
      var v = rate * book;
      interest.push(v);
      total += v;
    }
    return { depreciation: dep, interest: interest, interest_total: total };
  }

  function side(price, residual, rate, years, energy, tolls, maint, other, km, co2Kg) {
    var cap = capital(price, residual, rate, years);
    var running = energy + tolls + maint + other;
    var cum = [price];
    for (var y = 0; y < years; y++) { cum.push(cum[y] + running + cap.interest[y]); }
    var total = cum[years] - residual;
    var capitalYear = cap.depreciation + cap.interest_total / years;
    return {
      annual: { capital: capitalYear, energy: energy, tolls: tolls, maint: maint, other: other, total: capitalYear + running },
      running: running,
      depreciation: cap.depreciation,
      interest: cap.interest,
      price: price,
      residual: residual,
      cumulative: cum,
      total: total,
      per_km: total / (years * km),
      co2_t_year: co2Kg / 1000
    };
  }

  /* diff[k] = electric minus diesel cumulative cost at the end of year k (before resale); final = after resale */
  function breakEven(diff, final) {
    var n = diff.length - 1;
    if (final > EPS) { return { t: null, year: null, at_resale: false }; }
    var last = -1;
    for (var k = 0; k <= n; k++) { if (diff[k] > EPS) { last = k; } }
    if (last === -1) { return { t: 0, year: 0, at_resale: false }; }
    if (last === n) { return { t: n, year: n, at_resale: true }; }
    var t = last + diff[last] / (diff[last] - diff[last + 1]);
    return { t: t, year: Math.max(1, Math.ceil(t - 1e-9)), at_resale: false };
  }

  /* p: the simulator inputs in internal units (shares as fractions, money in EUR without VAT) */
  function compute(p) {
    var km = p.km, n = Math.round(p.years);
    var litres = km * p.diesel_l100 / 100;
    var dEnergy = litres * p.diesel_price + litres * p.adblue_share * p.adblue_price;
    var kwh = km * p.bev_kwh_km / p.charge_eff;
    var bEnergy = kwh * (p.depot_share * p.depot_price + (1 - p.depot_share) * p.public_price);
    var d = side(p.price_d, p.resid_d * p.price_d, p.interest, n, dEnergy, km * p.toll_d, km * p.maint_d,
      p.insurance * p.price_d + p.vtax_d, km, litres * p.co2_diesel);
    var b = side(p.price_b - p.subsidy, p.resid_b * p.price_b, p.interest, n, bEnergy, km * p.toll_b,
      km * p.maint_b, p.insurance * p.price_b + p.vtax_b, km, kwh * p.co2_grid / 1000);
    var diff = [];
    for (var k = 0; k <= n; k++) { diff.push(b.cumulative[k] - d.cumulative[k]); }
    var be = breakEven(diff, b.total - d.total);
    var saved = d.co2_t_year - b.co2_t_year;
    return {
      years: n, km: km, diesel: d, bev: b,
      diff_total: b.total - d.total,
      break_even: be,
      co2_saved_t_year: saved,
      co2_saved_t_total: saved * n
    };
  }

  /* ---------------------------------------------------------------- defaults that depend on the route */
  function weighted(shares, get) {
    var num = 0, den = 0, miss = [];
    for (var i = 0; i < shares.length; i++) {
      var iso = shares[i][0], s = shares[i][1];
      if (s <= 0) { continue; }
      var v = get(iso);
      if (v === null || v === undefined) { miss.push(iso); } else { num += s * v; den += s; }
    }
    return { v: den > 0 ? num / den : null, miss: miss };
  }

  function fieldRound(blob, fid, v) {
    if (v === null || v === undefined) { return null; }
    var f = null;
    for (var i = 0; i < blob.fields.length; i++) { if (blob.fields[i].id === fid) { f = blob.fields[i]; break; } }
    if (f.pct) { return roundTo(v * 100, f.dec) / 100; }
    return roundTo(v, f.dec);
  }

  function findCorridor(blob, id) {
    for (var i = 0; i < blob.corridors.length; i++) { if (blob.corridors[i].id === id) { return blob.corridors[i]; } }
    return null;
  }

  function routeShares(blob, sel) {
    var list = sel.route === 'custom' ? sel.shares : findCorridor(blob, sel.route).shares;
    var tot = 0, i;
    for (i = 0; i < list.length; i++) { tot += list[i][1]; }
    if (!(tot > 0)) { return []; }
    return list.map(function (x) { return [x[0], x[1] / tot]; });
  }

  /* sel: route (corridor id or 'custom'), shares ([[iso, percent], ...] for custom), depot (iso), period
     ('week', 'avg_52w', 'avg_2025'), km (per year, for Sweden's annual vignette), depot_share (fraction) */
  function routeDefaults(blob, sel) {
    var cs = blob.countries, shares = routeShares(blob, sel), dep = cs[sel.depot] || null;
    var vals = {}, meta = {}, w, src, i, j;
    function put(fid, v, kind, srcs, miss) {
      vals[fid] = fieldRound(blob, fid, v);
      meta[fid] = { kind: v === null || v === undefined ? 'missing' : kind, src: srcs, miss: miss || [] };
    }
    var onRoute = shares.filter(function (x) { return x[1] > 0; }).map(function (x) { return x[0]; });
    w = weighted(shares, function (iso) { return cs[iso].diesel ? cs[iso].diesel[sel.period] : null; });
    put('diesel_price', w.v, 'source', ['wob'], w.miss);
    put('depot_price', dep ? dep.depot : null, 'source', ['eurostat_205'], dep && dep.depot !== null ? [] : [sel.depot]);
    w = weighted(shares, function (iso) { return cs[iso]['public']; });
    src = [];
    for (i = 0; i < onRoute.length; i++) {
      var ps = cs[onRoute[i]].public_src;
      for (j = 0; j < ps.length; j++) { if (src.indexOf(ps[j]) < 0) { src.push(ps[j]); } }
    }
    put('public_price', w.v, 'source', src, w.miss);

    if (sel.route === 'custom') {
      var td = 0, tb = 0, miss = [], tsrc = [];
      for (i = 0; i < shares.length; i++) {
        var iso = shares[i][0], s = shares[i][1];
        if (s <= 0) { continue; }
        var t = cs[iso].toll;
        for (j = 0; j < t.src.length; j++) { if (tsrc.indexOf(t.src[j]) < 0) { tsrc.push(t.src[j]); } }
        if (t.mw) { td += s * t.mw.d; tb += s * t.mw.b; }
        else if (t.year) { td += t.year.d / sel.km; tb += t.year.b / sel.km; }
        else { miss.push(iso); }
      }
      put('toll_d', miss.length ? null : td, 'assumption', tsrc, miss);
      put('toll_b', miss.length ? null : tb, 'assumption', tsrc, miss);
    } else {
      var c = findCorridor(blob, sel.route);
      put('toll_d', c.toll.d, 'source', c.src);
      put('toll_b', c.toll.b, 'source', c.src);
    }

    var ds = sel.depot_share, gDep = dep ? dep.grid : null;
    var gr = weighted(shares, function (iso) { return cs[iso].grid; });
    var gmiss = gr.miss.slice();
    if (ds > 0 && gDep === null && gmiss.indexOf(sel.depot) < 0) { gmiss.unshift(sel.depot); }
    if ((ds > 0 && gDep === null) || (ds < 1 && gr.v === null)) {
      put('co2_grid', null, 'source', ['eea_ener038'], gmiss);
    } else {
      var g = 0;
      if (ds > 0) { g += ds * gDep; }
      if (ds < 1) { g += (1 - ds) * gr.v; }
      put('co2_grid', g, 'source', ['eea_ener038'], gmiss);
    }

    if (dep) { put('interest', dep.interest.value, dep.interest.kind, [dep.interest.src]); }
    else { put('interest', blob.interest_fallback.value, 'assumption', [blob.interest_fallback.src]); }
    var vt = dep ? dep.vtax : null;
    put('vtax_d', vt ? vt.d : null, 'source', vt ? [vt.src] : [], vt ? [] : [sel.depot]);
    put('vtax_b', vt ? vt.b : null, 'source', vt ? [vt.src] : [], vt ? [] : [sel.depot]);
    return { values: vals, meta: meta };
  }

  /* the default inputs for a route selection: fixed defaults plus the route-dependent ones; empty optional fields are 0 */
  function inputsFor(blob, sel) {
    var p = {}, k;
    for (k in blob.defaults) { if (Object.prototype.hasOwnProperty.call(blob.defaults, k)) { p[k] = blob.defaults[k]; } }
    var rd = routeDefaults(blob, sel).values;
    for (k in rd) { if (Object.prototype.hasOwnProperty.call(rd, k)) { p[k] = rd[k]; } }
    blob.fields.forEach(function (f) { if (f.opt && (p[f.id] === null || p[f.id] === undefined)) { p[f.id] = 0; } });
    return p;
  }

  /* the route's diesel price for each of the three periods, rounded like the field (the comparison under the
     diesel price); null for a period no country on the route has */
  var PERIODS = ['week', 'avg_52w', 'avg_2025'];
  function dieselPeriods(blob, sel) {
    var cs = blob.countries, shares = routeShares(blob, sel), out = {};
    PERIODS.forEach(function (k) {
      var w = weighted(shares, function (iso) { return cs[iso].diesel ? cs[iso].diesel[k] : null; });
      out[k] = fieldRound(blob, 'diesel_price', w.v);
    });
    return out;
  }

  return {
    EPS: EPS,
    roundTo: roundTo,
    formatNumber: formatNumber,
    parseNumber: parseNumber,
    largestRemainder: largestRemainder,
    capital: capital,
    breakEven: breakEven,
    compute: compute,
    weighted: weighted,
    routeDefaults: routeDefaults,
    inputsFor: inputsFor,
    dieselPeriods: dieselPeriods
  };
});
