/* Trip Companion · beta
   Where to go next, the quickest way there, and whether you are on time.
   Everything runs on this phone: location is never sent anywhere. */
'use strict';
(() => {
const VERSION = '0.9.0';
const H = 3600000, MIN = 60000;
const TRIP_URL = 'trips/spain.enc.json';
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LS = {
 get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
 set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
 del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

let SET = Object.assign({maps: isIOS ? 'apple' : 'google', pace: 4.2, loc: true}, LS.get('tc.settings', {}));
const saveSet = () => LS.set('tc.settings', SET);

let TRIP = null, DAYS = [], R = [], PL = {}, TODO = [], ROW = {};
let S = blank();
let GPS = null, gpsState = 'off', watchId = null;
let PV = null, P = null;            // test drive: moment, and a scratch copy of the ticks
let sel = null, open = null, ready = false, pendingEnc = null, X = null, lastRefresh = 0;
let alerted = new Set(LS.get('tc.alerts', []));

function blank() { return {status: {}, todo: {}, delay: null, pos: null, target: null, manual: null}; }
const stKey = () => 'tc.s.' + ((TRIP && TRIP.id) || 'trip');
function loadState() { S = Object.assign(blank(), LS.get(stKey(), {}) || {}); }
function save() { if (!PV) LS.set(stKey(), S); }
const st = () => (PV ? P : S);
const now = () => (PV ? PV.at + (Date.now() - PV.base) : Date.now());

/* ---------- formatting ---------- */
const hm = (ms, o) => new Date(ms + o * H).toISOString().slice(11, 16);
function dur(min) {
 min = Math.max(0, Math.round(min));
 if (min < 60) return min + ' min';
 const d = Math.floor(min / 1440), h = Math.floor(min % 1440 / 60), m = min % 60;
 if (d) return d + (d > 1 ? ' days ' : ' day ') + h + ' h';
 return h + ' h' + (m ? ' ' + m + ' min' : '');
}
function dist2txt(m) {
 if (m < 950) return Math.max(10, Math.round(m / 10) * 10) + ' m';
 if (m < 100000) return (m / 1000).toFixed(m < 10000 ? 1 : 0) + ' km';
 return Math.round(m / 1000).toLocaleString('en') + ' km';
}
const zl = z => ((TRIP && TRIP.zones) || {})[z || ''] || z || 'local';
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateLabel = (ms, o) => { const d = new Date(ms + o * H); return WD[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MO[d.getUTCMonth()]; };
const flex = r => (r.f || r.tr || r.l ? 0 : Math.round(r.m * (r.n ? 0.33 : r.p === 1 ? 0.25 : 0)));
const cap = s => s.charAt(0) + s.slice(1).toLowerCase();
const badge = p => '<span class="pb p' + p + '">P' + p + '</span>';
const tag = r => (r.g ? '<span class="tg">' + esc(cap(r.g)) + '</span>' : '');
const short = r => { const m = r.x.match(/^(.*?[a-z0-9)’])\. /); let s = (m ? m[1] : r.x).replace(/\.$/, ''); if (s.length > 70) s = s.slice(0, 67).replace(/\s\S*$/, '') + '…'; return s; };
const nm = r => { let s = r.x.split(/[.,;:] /)[0].replace(/\.$/, ''); if (s.length > 48) s = s.slice(0, 45).replace(/\s\S*$/, '') + '…'; return s; };
const nb = r => { let s = nm(r); if (s.length > 28) s = s.slice(0, 26).replace(/\s\S*$/, '') + '…'; return s; };
const stat = r => (st().status[r.id] || {}).s || '';
const pend = r => !stat(r);
const plc = r => (r && r.pl ? PL[r.pl] || null : null);
const hasXY = p => !!p && typeof p.lat === 'number' && typeof p.lng === 'number';
const pname = r => { const p = plc(r); return p ? p.n : nm(r); };
const ICON = {
 walk: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13" cy="4" r="2"/><path d="M11 21l2-6-3-3 1-4 3 3 3 1M9 12l-2 3M13 15l3 6"/></svg>',
 taxi: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17h14v-5l-2-5H7l-2 5z"/><path d="M5 12h14"/><circle cx="8" cy="17" r="1.6"/><circle cx="16" cy="17" r="1.6"/></svg>',
 transit: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="3" width="12" height="14" rx="3"/><path d="M6 11h12M9 21l1.5-4M15 21l-1.5-4"/><circle cx="9.5" cy="14" r=".6"/><circle cx="14.5" cy="14" r=".6"/></svg>',
 pin: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/></svg>'
};
ICON.car = ICON.taxi;

/* ---------- geometry and travel estimates ---------- */
function dist(a, b) {
 const k = Math.PI / 180, dLat = (b.lat - a.lat) * k, dLng = (b.lng - a.lng) * k;
 const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(dLng / 2) ** 2;
 return 12742000 * Math.asin(Math.min(1, Math.sqrt(s)));
}
const FAR = 120000;
function options(d, p, flags) {
 const o = [];
 const hill = p.hill && d > 400 ? 1.4 : 1;
 if (d <= 6000) o.push({m: 'walk', min: Math.max(1, Math.round(d * 1.3 / 1000 / SET.pace * 60 * hill))});
 if (d > 350 || flags.car) {
  const km = d * 1.35 / 1000, v = km < 5 ? 17 : km < 15 ? 25 : km < 40 ? 50 : 85;
  o.push({m: flags.car ? 'car' : 'taxi', min: Math.max(2, Math.round((flags.car ? 0 : 6) + km / v * 60))});
 }
 const tl = ((TRIP && TRIP.transit) || {})[p.c];
 if (tl && d > 1500 && d < 25000 && !flags.car) o.push({m: 'transit', min: Math.round(12 + d * 1.3 / 1000 / 24 * 60), approx: true});
 return o;
}
function pick(o, target, t, flags) {
 if (!o.length) return null;
 const by = m => o.find(q => q.m === m);
 const fastest = o.reduce((a, b) => (b.min < a.min ? b : a));
 const walk = by('walk'), taxi = by('taxi');
 const onTime = q => t + q.min * MIN <= target;
 if (by('car')) return Object.assign(by('car'), {why: 'Your booked driver'});
 if (flags.bags && taxi) return Object.assign(taxi, {why: 'You have luggage'});
 if (walk && (walk.min <= 15 || o.length === 1)) return Object.assign(walk, {why: 'Short walk'});
 if (walk && walk.min - fastest.min <= 8 && walk.min <= 25 && onTime(walk)) return Object.assign(walk, {why: 'Nearly as quick, and on time'});
 if (fastest.m === 'transit' && taxi && taxi.min - fastest.min < 5) return Object.assign(taxi, {why: 'About as quick, and easier with kids'});
 return Object.assign(fastest, {why: 'Quickest'});
}
function modeName(m, p) {
 if (m === 'walk') return 'Walk';
 if (m === 'car') return 'Your driver';
 if (m === 'transit') return (((TRIP && TRIP.transit) || {})[p && p.c] || 'Public transport');
 return (((TRIP && TRIP.drive) || {})[p && p.c] || 'Taxi');
}
function mapsUrl(p, mode) {
 const q = p.q || p.n;
 if (SET.maps === 'apple') {
  const f = {walk: 'w', transit: 'r'}[mode] || 'd';
  return 'https://maps.apple.com/?daddr=' + encodeURIComponent(q) + (hasXY(p) ? '&sll=' + p.lat + ',' + p.lng : '') + '&dirflg=' + f;
 }
 const tm = {walk: 'walking', transit: 'transit'}[mode] || 'driving';
 return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(q) + '&travelmode=' + tm;
}
function buffer(r) {
 if (!r.f) return 0;
 if (r.leg && r.g === 'FLIGHT') return 60;
 if (r.leg && r.g === 'TRAIN') return 30;
 if (r.g === 'FLIGHT' || r.g === 'TARGET') return 0;
 return 5;
}
const targetAt = r => r.at - buffer(r) * MIN;   // for "set off" rows (r.go) the plan time is when to leave

/* ---------- where are we ---------- */
function position(t) {
 if (PV && PV.place && PV.place !== 'gps' && PV.place !== 'none') {
  const p = PL[PV.place];
  if (hasXY(p)) return {lat: p.lat, lng: p.lng, acc: 10, src: 'preview', key: PV.place};
 }
 const m = st().manual;
 if (m && t - m.t < 40 * MIN && t >= m.t - 5 * MIN) {
  const p = PL[m.k];
  if (hasXY(p)) return {lat: p.lat, lng: p.lng, acc: 10, src: 'manual', key: m.k};
 }
 if (PV && PV.place === 'none') return null;
 if (SET.loc && GPS && Date.now() - GPS.t < 3 * MIN) return {lat: GPS.lat, lng: GPS.lng, acc: GPS.acc, src: 'gps'};
 return null;
}
function matchPlace(pos, t) {
 if (!pos) return null;
 if (pos.key) return {k: pos.key, d: 0};
 let best = null;
 const keys = new Set();
 for (const r of R) if (r.pl && Math.abs(r.at - t) < 16 * H) keys.add(r.pl);
 for (const k of keys) {
  const p = PL[k];
  if (!hasXY(p)) continue;
  const d = dist(pos, p), rad = p.r || 150;
  if (d > rad + Math.min(pos.acc || 0, 80)) continue;
  const score = d / rad;
  if (!best || score < best.score) best = {k, d, score};
 }
 return best;
}
function base(t) {
 const p = st().pos;
 return p && t - p.t < 20 * H && t >= p.t - 2 * H && R[p.i] ? p.i : -1;
}
function findAnchor(t, near, b) {
 if (!near) return {i: -1, sc: Infinity};
 let best = -1, bs = Infinity;
 for (const r of R) {
  if (r.pl !== near.k || Math.abs(r.at - t) > 16 * H) continue;
  const s0 = r.at - H, e0 = r.at + (r.m + 60) * MIN;
  let sc = t < s0 ? s0 - t : t > e0 ? t - e0 : 0;
  if (r.i < b) sc += 6 * H;
  if (sc < bs || (sc === 0 && bs === 0 && r.at <= t)) { best = r.i; bs = sc; }
 }
 return bs <= 3 * H ? {i: best, sc: bs} : {i: -1, sc: Infinity};
}
function rowAtOrBefore(t) { let c = null; for (const r of R) { if (r.at <= t) c = r; else break; } return c; }
function dayEnd(di) { const rows = DAYS[di].rows, l = rows[rows.length - 1]; return l.at + (l.m || 60) * MIN; }

/* manual "running late" when there is no location */
function effDelay(t) {
 const d = st().delay;
 if (!d || t >= d.until || t < d.setAt - 6 * H) return 0;
 let m = d.min;
 for (const r of R) { const s = st().status[r.id]; if (s && s.s === 'skip' && s.t >= d.setAt && r.at >= d.from && r.at < d.until) m -= (r.s || 0); }
 return m;
}
function setDelay(min) {
 const t = now();
 min = Math.round(min);
 if (Math.abs(min) < 3) { put('delay', null); return; }
 const prev = rowAtOrBefore(t) || R[0];
 const nf = R.find(r => r.f && r.at > t);
 const until = Math.min(nf ? nf.at : Infinity, dayEnd(prev.di));
 if (until <= t) { put('delay', null); return; }
 put('delay', {min, from: t - min * MIN, until, setAt: t});
}

/* ---------- the model ---------- */
function travelTo(x, r) {
 const p = plc(r), out = {p};
 if (x.pos && hasXY(p)) {
  out.d = dist(x.pos, p);
  if (out.d > FAR) out.far = true;
  else {
   out.opts = options(out.d, p, x.flags);
   const fastest = out.opts.length ? Math.min(...out.opts.map(q => q.min)) : 0;
   out.target = r.go ? r.at + fastest * MIN : targetAt(r);
   out.rec = pick(out.opts, out.target, x.t, x.flags);
   if (out.rec) {
    out.eta = x.t + out.rec.min * MIN;
    if (r.go) { out.target = r.at + out.rec.min * MIN; out.leaveBy = r.at; out.D = (x.t - r.at) / MIN; }
    else { out.leaveBy = out.target - out.rec.min * MIN; out.D = (out.eta - out.target) / MIN; }
   }
  }
 }
 return out;
}
function compute(t) {
 const x = {t, kind: 'go', mode: 'ok', upHere: [], between: [], picks: [], skips: [], shorten: []};
 const first = R[0], last = R[R.length - 1];
 x.pos = position(t);
 if (t > last.at + (last.m + 120) * MIN) { x.kind = 'end'; return x; }
 if (t < first.at - 18 * H) { x.kind = 'pre'; return x; }
 const b = base(t);
 x.b = b;
 x.near = matchPlace(x.pos, t);
 const a = findAnchor(t, x.near, b);
 x.ai = a.i; x.asc = a.sc;
 x.anchor = a.i >= 0 ? R[a.i] : null;
 x.src = x.pos ? 'loc' : 'plan';
 x.manualD = x.pos ? 0 : effDelay(t);
 const tp = t - x.manualD * MIN;
 x.prev = rowAtOrBefore(t);
 let c = -1;
 for (const r of R) { if (r.at <= tp) c = r.i; else break; }
 let start;
 if (x.anchor) start = x.ai + 1;
 else if (x.pos) start = Math.max(b + 1, c >= 0 && R[c].leg && t >= R[c].at ? c + 1 : c);
 else {
  let cur = c >= 0 ? R[c] : null;
  if (cur && tp - cur.at > (Math.max(cur.m, 60) + 60) * MIN) cur = null;
  x.cur = cur && pend(cur) && cur.i > b ? cur : null;
  start = Math.max(b + 1, c + 1);
 }
 const grace = x.pos ? 30 : 0;
 let n1 = null;
 for (let i = Math.max(0, start); i < R.length; i++) {
  const r = R[i];
  if (!pend(r)) continue;
  const missed = tp > r.at + (r.m + grace) * MIN && !(x.pos && i === start && !x.anchor);
  if (x.anchor && r.pl === x.anchor.pl) { if (!missed) x.upHere.push(r); continue; }
  if (!r.pl || !PL[r.pl]) { if (!missed) x.between.push(r); continue; }
  if (missed) continue;
  n1 = r; break;
 }
 const tg = st().target ? ROW[st().target] : null;
 if (tg && pend(tg)) {
  if (x.anchor && x.anchor.pl === tg.pl) x.reached = true;
  else if (plc(tg)) { n1 = tg; x.manualTarget = true; }
 }
 x.n1 = n1;
 const seg = [x.anchor, ...x.upHere, ...x.between].filter(Boolean);
 const riding = x.prev && x.prev.leg && x.prev.car && stat(x.prev) !== 'skip' && t - x.prev.at < 4 * H && !(x.anchor && x.anchor.i > x.prev.i);
 x.flags = {car: riding || seg.some(r => r.car && stat(r) !== 'skip'), bags: seg.some(r => r.bags && stat(r) !== 'skip')};
 x.trRow = x.between.find(r => r.tr) || null;
 const lv = [...x.upHere, ...x.between].filter(r => r.l && r.at >= t - 10 * MIN);
 x.leaveRow = lv.length ? lv[lv.length - 1] : null;
 x.fixNP = x.between.find(r => r.f && r.at > t - 15 * MIN) || null;

 // on a booked flight, train or drive
 const leg = x.prev && x.prev.leg && pend(x.prev) ? x.prev : null;
 if (leg && !(x.anchor && x.anchor.i > leg.i)) {
  const nx = R[leg.i + 1];
  const close = n1 && x.pos && hasXY(plc(n1)) && dist(x.pos, plc(n1)) < 3000;
  if (t < (nx ? nx.at + 45 * MIN : leg.at + 4 * H) && !close) { x.kind = 'transit'; x.leg = leg; x.legNext = nx; return x; }
 }
 if (!n1) { x.hereFix = x.anchor ? [x.anchor, ...x.upHere].find(r => pend(r) && r.f && r.at > t - 5 * MIN) || null : null; x.kind = x.hereFix ? 'herewait' : 'free'; return x; }
 if (x.prev && n1.di > x.prev.di && t > dayEnd(x.prev.di) && DAYS[n1.di].rows[0].at - t > 2 * H) { x.kind = 'rest'; x.dayFirst = DAYS[n1.di].rows[0]; }
 x.hereFix = x.anchor ? [x.anchor, ...x.upHere].find(r => pend(r) && r.f && r.at > t - 5 * MIN) || null : null;
 if (x.hereFix && x.kind === 'go') x.kind = 'herewait';

 x.dest = n1;
 Object.assign(x, travelTo(x, n1));
 if (x.kind !== 'go') return x;
 if (x.fixNP && (x.far || !x.rec)) { x.kind = 'fixnp'; return x; }

 const D = x.src === 'loc' ? (x.rec ? x.D : 0) : x.manualD;
 x.D = D;
 const nf = R.find(r => r.i >= n1.i && r.f && pend(r) && r.di === n1.di) || null;
 const win = R.filter(r => r.i >= n1.i && (!nf || r.i < nf.i) && r.di === n1.di && pend(r));
 x.nf = nf;
 x.skips = win.filter(r => r.p > 1 && !r.n && !r.f).sort((p, q) => q.p - p.p || p.at - q.at);
 x.slack = x.skips.reduce((s, r) => s + (r.s || 0), 0);
 x.shorten = win.filter(r => r.p === 1 && !r.n && !r.f);
 let acc = 0;
 if (D > 5) for (const r of x.skips) { if (acc >= D) break; x.picks.push(r); acc += r.s || 0; }
 x.acc = acc;
 x.flexRows = [];
 x.flex = 0;
 if (D > 5 && acc + 5 < D) {
  x.flexRows = win.filter(r => flex(r) > 0);
  x.flex = x.flexRows.reduce((s, r) => s + flex(r), 0);
 }
 if (D > 5) x.mode = acc + 5 >= D || x.slack + x.flex + 5 >= D ? 'late' : 'risk';
 else if (D > 0) x.mode = 'tight';
 else x.mode = x.src === 'plan' && D < -5 ? 'ahead' : 'ok';
 if ((x.mode === 'late' || x.mode === 'risk') && x.src === 'loc' && x.rec) {
  const drop = new Set(x.mode === 'risk' ? x.skips : x.picks);
  if (drop.has(n1)) {
   const alt = R.find(r => r.i > n1.i && plc(r) && pend(r) && !drop.has(r) && r.di === n1.di && (!nf || r.i <= nf.i));
   if (alt) { x.go = alt; x.g = travelTo(x, alt); }
  }
 }
 return x;
}

/* ---------- saving ---------- */
function put(path, val, quiet) {
 const s = st(), [a, b] = path.split('/');
 if (b !== undefined) { if (val == null) delete s[a][b]; else s[a][b] = val; }
 else s[a] = val;
 save();
 if (!quiet) render();
}
function markRow(r, s) {
 const t = now();
 put('status/' + r.id, {s, t}, true);
 if (s === 'done') { const p = st().pos; if (!p || r.i > p.i || t - p.t > 20 * H) put('pos', {i: r.i, t}, true); }
 if (st().target === r.id) put('target', null, true);
 render();
}
function weAreHere(r) {
 const t = now();
 put('pos', {i: r.i, t}, true);
 if (r.pl && hasXY(PL[r.pl])) put('manual', {k: r.pl, t}, true);
 if (st().target === r.id) put('target', null, true);
 put('delay', null, true);
 render();
}
function trackVisit(x) {
 if (!x || !x.anchor || x.asc !== 0 || !x.pos) return;
 if (x.pos.src === 'gps' && (x.pos.acc || 0) > 100) return;
 const p = st().pos;
 if (!p || x.ai > p.i || x.t - p.t > 20 * H) put('pos', {i: x.ai, t: x.t}, true);
 if (x.reached) put('target', null, true);
}

/* ---------- rendering ---------- */
function refRow(x) { return x.anchor || x.cur || x.prev || x.dest || R[0]; }
function curDay(x) {
 if (x.kind === 'pre') return 0;
 if (x.kind === 'end') return DAYS.length - 1;
 if (x.kind === 'rest' && x.dest) return x.dest.di;
 const r = x.anchor || x.cur || x.dest || x.prev || R[0];
 return r.di;
}
function render() {
 if (!ready) return;
 const t = now();
 const x = compute(t);
 X = x;
 if (!PV || PV.place) trackVisit(x);
 renderTop(x);
 $('hero').dataset.m = heroMode(x);
 $('hero').innerHTML = heroHTML(x);
 renderSug(x);
 renderNow(x);
 $('nloc').hidden = !(x.src === 'plan' && (x.kind === 'go' || x.kind === 'herewait'));
 const D = x.manualD || 0;
 document.querySelectorAll('#chips .chip').forEach(b => { const v = +b.dataset.d; b.setAttribute('aria-pressed', String(v === 0 ? Math.abs(D) < 3 : Math.abs(D - v) < 3)); });
 renderDays(x); renderPlan(x); renderTodo(t);
 checkAlerts(x);
 document.title = (x.kind === 'go' && (x.mode === 'late' || x.mode === 'risk') ? 'Late · ' : '') + 'Trip Companion';
}
function renderTop(x) {
 $('tname').textContent = TRIP.name || 'Trip';
 const r = refRow(x);
 $('tclock').textContent = hm(x.t, r.o) + ' ' + zl(r.z) + (PV ? ' (test)' : '');
 const b = $('gpsbtn');
 let s = gpsState, txt = {off: 'Location off', asking: 'Finding you…', searching: 'Finding you…', denied: 'Location blocked', unavailable: 'No location'}[gpsState] || 'Location off';
 if (x.pos && x.pos.src === 'preview') { s = 'preview'; txt = 'Test spot'; }
 else if (x.pos && x.pos.src === 'manual') { s = 'manual'; txt = 'Set: ' + (PL[x.pos.key] ? PL[x.pos.key].n.split(/[,(]/)[0].trim().slice(0, 18) : 'stop'); }
 else if (x.pos && x.pos.src === 'gps') { s = 'on'; txt = (x.pos.acc > 150 ? 'Rough' : 'Live') + ' ±' + dist2txt(x.pos.acc || 0); }
 else if (gpsState === 'on') { s = 'searching'; txt = 'Finding you…'; }
 if (PV && PV.place === 'none') { s = 'off'; txt = 'No location (test)'; }
 b.dataset.s = s;
 $('gpst').textContent = txt;
 $('pvbar').hidden = !PV;
 if (PV) $('pvwhen').textContent = dateLabel(x.t, r.o) + ', ' + hm(x.t, r.o) + ' ' + zl(r.z) + (PV.place && PL[PV.place] ? ' · at ' + PL[PV.place].n.split(/[,(]/)[0].trim() : PV.place === 'none' ? ' · no location' : '');
}
function heroMode(x) {
 if (['pre', 'end', 'transit', 'rest', 'free', 'fixnp'].includes(x.kind)) return 'neutral';
 if (x.kind === 'herewait') return 'ok';
 if (x.src === 'loc' && !x.rec && !x.far) return 'neutral';
 return x.mode;
}
function pillText(x) {
 switch (x.kind) {
  case 'pre': return 'Before the trip';
  case 'end': return 'Trip complete';
  case 'transit': return 'On the way';
  case 'rest': return 'Nothing until ' + x.dayFirst.t;
  case 'free': return 'Free time';
  case 'fixnp': return 'Coming up';
  case 'herewait': return 'On time';
 }
 if (x.src === 'loc' && !x.rec) return x.far ? 'Far away' : 'Next';
 const D = x.D || 0;
 return {ok: 'On time', tight: 'Leave now', ahead: 'Ahead ' + dur(-D), late: 'Behind ' + dur(D), risk: 'Late ' + dur(D)}[x.mode] || 'On time';
}
function locLine(x) {
 if (!x.pos) {
  const why = {denied: 'Location is blocked for this app.', unavailable: 'Location is not available.', off: 'Location is off.', asking: 'Finding your location…', searching: 'Finding your location…'}[gpsState] || 'Location is off.';
  return '<p class="hloc">' + ICON.pin + '<span>' + esc(why) + ' <button type="button" class="link" data-act="where">Set where you are</button></span></p>';
 }
 if (x.anchor) {
  const early = x.anchor.at - x.t > 10 * MIN ? ' · early for ' + x.anchor.t : '';
  return '<p class="hloc">' + ICON.pin + '<span>You’re at <b>' + esc(PL[x.anchor.pl].n) + '</b>' + esc(early) + '</span></p>';
 }
 if (x.near && PL[x.near.k]) return '<p class="hloc">' + ICON.pin + '<span>Near ' + esc(PL[x.near.k].n) + '</span></p>';
 return '';
}
function modesHTML(x, tr, r) {
 if (!tr.opts || !tr.opts.length) return '';
 const o = r.o, list = tr.opts.slice().sort((a, b) => (tr.rec && a.m === tr.rec.m ? -1 : tr.rec && b.m === tr.rec.m ? 1 : a.min - b.min));
 const tgt = tr.target || targetAt(r), recOk = tr.rec && x.t + tr.rec.min * MIN <= tgt;
 const items = list.map(q => {
  const rec = tr.rec && q.m === tr.rec.m;
  const arr = hm(x.t + q.min * MIN, o);
  const late = recOk && x.t + q.min * MIN > tgt;
  const sm = (rec ? esc(tr.rec.why) + ' · ' : '') + 'arrive ' + arr + (q.approx ? ' · approx.' : '') + (late && !rec ? ' · too late' : '');
  return '<li><a class="mode' + (rec ? ' rec' : '') + '" href="' + esc(mapsUrl(tr.p, q.m)) + '" target="_blank" rel="noopener" data-mode="' + q.m + '"><span class="mi">' + (ICON[q.m] || '') + '</span><span class="ml">' + esc(modeName(q.m, tr.p)) + '<small>' + sm + '</small></span><span class="mt">' + (q.approx ? '~' : '') + q.min + ' min</span><span class="mg">Go ›</span></a></li>';
 }).join('');
 return '<ul class="modes">' + items + '</ul><p class="small">Estimates from distance. Directions open with live times.</p>';
}
function heroHTML(x) {
 const t = x.t;
 const pill = '<span class="pill">' + esc(pillText(x)) + '</span>';
 const r0 = refRow(x);
 const when = '<span class="hwhen">' + esc(dateLabel(t, r0.o)) + ' · ' + hm(t, r0.o) + ' ' + esc(zl(r0.z)) + '</span>';
 let h = '<div class="hrow">' + pill + when + '</div>';
 const head = (k, title, meta) => '<div class="dest"><p class="dk">' + esc(k) + '</p><h1>' + esc(title) + '</h1>' + (meta ? '<p class="dm">' + meta + '</p>' : '') + '</div>';
 const meta = (r, extra) => esc(r.t) + (r.z ? ' ' + esc(r.z) : '') + ' · ' + tag(r) + badge(r.p) + (extra ? ' · ' + esc(extra) : '');
 if (x.kind === 'end') return h + head('Trip complete', 'Welcome home', '') + '<p class="hsub">Every stop is behind you. Safe travels.</p>';
 if (x.kind === 'pre') {
  const f = R[0], due = TODO.filter(d => !st().todo[d.id]).length;
  return h + head('Trip starts in ' + dur((f.at - t) / MIN), DAYS[0].title, meta(f, DAYS[0].label)) +
   '<p class="hx">' + esc(f.x) + '</p>' +
   '<p class="hsub">' + (due ? due + (due > 1 ? ' things' : ' thing') + ' to settle first<small>They are under Before you go.</small>' : 'Everything on the before-you-go list is done.') + '</p>';
 }
 h += locLine(x);
 if (x.kind === 'transit') {
  const nx = x.legNext, dst = x.n1, lg = x.leg;
  const to = dst ? pname(dst) : nx ? pname(nx) : 'your next stop';
  const how = lg.car ? 'With your driver to' : lg.g === 'FLIGHT' ? 'Flying to' : lg.g === 'TRAIN' ? 'On the train to' : 'On the way to';
  return h + head(how, to, esc(lg.t) + (lg.z ? ' ' + esc(lg.z) : '') + ' · ' + tag(lg) + badge(lg.p)) +
   '<p class="hx">' + esc(lg.x) + '</p>' +
   (nx ? '<p class="then">Next in the plan: <b>' + esc(nx.t) + (nx.z ? ' ' + esc(nx.z) : '') + '</b> ' + esc(short(nx)) + '</p>' : '') +
   '<div class="hact"><button type="button" data-act="done" data-id="' + lg.id + '">We’ve arrived</button></div>';
 }
 if (x.kind === 'free') return h + head('Nothing else planned', 'Free time', '') + '<p class="hsub">Enjoy it. The plan picks up again with the next stop.</p>';
 if (x.kind === 'herewait') {
  const r = x.hereFix, mins = (r.at - t) / MIN;
  let out = h + head('Next here', nm(r), meta(r, mins > 0 ? 'in ' + dur(mins) : 'now')) +
   '<p class="hsub">You’re already here.' + (r.f && buffer(r) ? '<small>Be ready by ' + hm(targetAt(r), r.o) + '.</small>' : '') + '</p>' +
   '<p class="hx">' + esc(r.x) + '</p>';
  const viaLeg = x.dest && [r, ...x.upHere, ...x.between].some(q => q.leg && q.i < x.dest.i);
  if (x.dest) out += '<p class="then">After that: <b>' + esc(x.dest.t) + '</b> ' + esc(pname(x.dest)) + (x.rec && !viaLeg ? ' · ' + esc(modeName(x.rec.m, x.p)).toLowerCase() + ' ' + x.rec.min + ' min' : '') + '</p>';
  return out + '<div class="hact"><button type="button" data-act="done" data-id="' + r.id + '">Done</button><button type="button" data-act="skip" data-id="' + r.id + '">Skip</button>' + (x.manualTarget ? '<button type="button" data-act="untarget">Back to plan</button>' : '') + '</div>';
 }
 if (x.kind === 'fixnp') {
  const r = x.fixNP, mins = (r.at - t) / MIN;
  return h + head('Coming up', nm(r), meta(r, mins > 0 ? 'in ' + dur(mins) : 'now')) +
   '<p class="hx">' + esc(r.x) + '</p>' +
   (x.dest ? '<p class="then">Then <b>' + esc(x.dest.t) + '</b> ' + esc(pname(x.dest)) + (x.d ? ' · ' + dist2txt(x.d) + ' away' : '') + '</p>' : '') +
   '<div class="hact"><button type="button" data-act="done" data-id="' + r.id + '">Done</button></div>';
 }
 // go and rest
 const r = x.dest, go = x.go || r, tr = x.go ? x.g : x;
 let k = x.kind === 'rest' ? 'First stop ' + DAYS[r.di].label.slice(0, 3) : x.manualTarget ? 'Going to (your pick)' : x.go ? 'Go straight to' : 'Next stop';
 const away = tr.d != null ? dist2txt(tr.d) + ' away' : '';
 h += head(k, pname(go), meta(go, away));
 let sub = '', small = '';
 const o = go.o;
 if (x.kind === 'rest') {
  const f = x.dayFirst;
  sub = 'Tomorrow starts at ' + f.t + '.';
  small = short(f) + (tr.rec ? '. For ' + pname(r) + ', leave by ' + hm(tr.leaveBy, o) + ' (' + modeName(tr.rec.m, tr.p).toLowerCase() + ' ' + tr.rec.min + ' min).' : '.');
 } else if (x.src === 'loc' && tr.far) {
  sub = 'It’s ' + dist2txt(tr.d) + ' away.';
  small = 'Use your booked transport. The app picks up again when you are close.';
 } else if (x.src === 'loc' && tr.rec) {
  const tgt = tr.target || targetAt(go), buf = go.go ? 0 : buffer(go);
  const by = go.go ? 'to be there around ' + hm(tgt, o) : 'to be there by ' + hm(tgt, o) + (buf ? ', ' + buf + ' min before ' + go.t : '');
  const D = x.D;
  if (x.mode === 'ok') {
   if (tr.leaveBy - t > 2 * MIN) { sub = 'Leave by ' + hm(tr.leaveBy, o); small = 'That’s in ' + dur((tr.leaveBy - t) / MIN) + ', ' + by + '.'; }
   else { sub = 'Leave now'; small = by.charAt(0).toUpperCase() + by.slice(1) + '.'; }
  } else if (x.mode === 'tight') { sub = 'Leave now'; small = 'You’ll be about ' + dur(D) + ' behind plan.'; }
  else if (x.go) {
   const dropped = x.picks.length ? x.picks : x.skips;
   const names = dropped.filter(q => q.i < go.i).map(q => pname(q));
   const gd = tr.D;
   sub = 'About ' + dur(D) + ' behind plan';
   small = (names.length ? 'Skip ' + names.join(', ') + ' and go straight here. ' : 'Go straight here. ') + (gd <= 0 ? 'You’d arrive around ' + hm(tr.eta, o) + ', on time.' : 'You’d arrive around ' + hm(tr.eta, o) + ', about ' + dur(gd) + ' late.');
  } else {
   sub = 'About ' + dur(D) + ' behind plan';
   small = lateAdvice(x, go, hm(tr.eta, o));
  }
 } else {
  const mins = (go.at + (x.manualD || 0) * MIN - t) / MIN;
  sub = mins > 0 ? 'In ' + dur(mins) : 'Now';
  small = x.src === 'plan' ? 'Turn on location for walking, taxi and metro times.' : 'No map position for this stop.';
  if (x.mode === 'late' || x.mode === 'risk') { sub = 'About ' + dur(x.D) + ' behind plan'; small = lateAdvice(x, go, hm(go.at + x.D * MIN, o)); }
 }
 h += '<p class="hsub">' + esc(sub) + (small ? '<small>' + esc(small) + '</small>' : '') + '</p>';
 if (x.src === 'loc' && !tr.far && x.kind !== 'rest') h += modesHTML(x, tr, go);
 const plan = [];
 if (x.trRow && !x.go) plan.push('Your plan: <b>' + esc(short(x.trRow)) + '.</b>');
 if (x.leaveRow && x.kind === 'go' && x.mode === 'ok' && !x.go) plan.push('Plan says leave at ' + esc(x.leaveRow.t) + '.');
 if (plan.length) h += '<p class="hplan">' + plan.join(' ') + '</p>';
 h += '<p class="hx">' + esc(go.x) + '</p>';
 const acts = [];
 if (tr.p && !tr.far) acts.push('<button type="button" class="primary" data-act="nav" data-id="' + go.id + '">Directions</button>');
 if (x.kind !== 'rest') {
  acts.push('<button type="button" data-act="here" data-id="' + go.id + '">We’re here</button>');
  acts.push('<button type="button" data-act="skip" data-id="' + go.id + '">Skip</button>');
 }
 if (tr.p) acts.push('<button type="button" data-act="driver" data-id="' + go.id + '">Show taxi driver</button>');
 if (x.manualTarget) acts.push('<button type="button" data-act="untarget">Back to plan</button>');
 if (!x.pos && gpsState !== 'denied') acts.push('<button type="button" data-act="locon">Turn on location</button>');
 return h + '<div class="hact">' + acts.join('') + '</div>';
}
function lateAdvice(x, go, arrive) {
 const D = x.D, nf = x.nf, fx = nf ? nf.t + ' ' + nm(nf) : '';
 if (go.f && (!nf || nf === go)) return 'Go straight there. You’d arrive around ' + arrive + '.' + (go.g === 'TRAIN' || go.g === 'FLIGHT' ? '' : ' Call ahead if you can.');
 if (x.mode === 'late') {
  if (x.flexRows.length) return (x.skips.length ? 'Skip the optional stops and keep the others short' : 'Keep the stops below a little shorter') + ' to be on time' + (fx ? ' for ' + fx : '') + '.';
  return 'Skip the optional ' + (x.picks.length > 1 ? 'stops' : 'stop') + ' below to catch up' + (fx ? ' for ' + fx : '') + '.';
 }
 if (!nf) return 'There are no more bookings today, so take it easy.';
 return 'Even skipping and cutting stops short leaves you about ' + dur(D - x.slack - x.flex) + ' late for ' + fx + '. Go straight there.';
}
function renderSug(x) {
 const sg = $('sug');
 if (x.kind !== 'go' || !(x.mode === 'late' || x.mode === 'risk')) { sg.hidden = true; return; }
 sg.hidden = false; sg.dataset.m = x.mode;
 const list = x.mode === 'late' && !x.flexRows.length ? x.picks : x.skips;
 const fx = x.nf ? x.nf.t + ' ' + nm(x.nf) : 'the next booking';
 $('sugh').textContent = list.length ? (x.mode === 'late' && !x.flexRows.length ? 'Skip these to catch up' : 'Skip these') : x.flexRows.length ? 'Keep these short' : 'Nothing optional is left before ' + fx;
 let h = list.map(r => '<li>' + badge(r.p) + '<span>' + esc(short(r)) + '<small>' + esc(r.t) + ' · saves about ' + esc(dur(r.s || 0)) + '</small></span><button type="button" data-skip="' + esc(r.id) + '">Skip</button></li>').join('');
 if (x.flexRows.length) h += (list.length ? '<li class="sep"><span><b>Then keep these short</b></span></li>' : '') + x.flexRows.map(r => '<li>' + badge(r.p) + '<span>' + esc(short(r)) + '<small>' + esc(r.t) + ' · can give back about ' + esc(dur(flex(r))) + '</small></span></li>').join('');
 $('sugl').innerHTML = h;
 $('sugl').hidden = !h;
 $('sugx').textContent = !h ? '' : x.nf ? 'Next booking: ' + fx + '.' : 'No more bookings today.';
 const d = DAYS[(x.dest || x.anchor || R[0]).di];
 $('cuts').textContent = d.cuts || '';
 sg.querySelector('.cuts').hidden = !d.cuts;
}
function renderNow(x) {
 const c = $('nowc');
 const a = x.anchor && !['transit', 'end', 'pre'].includes(x.kind) && !(x.kind === 'herewait' && x.hereFix === x.anchor) ? x.anchor : null;
 const cur = a || (x.src === 'plan' && x.kind === 'go' ? x.cur : null);
 if (!cur) { c.hidden = true; return; }
 c.hidden = false;
 const s0 = stat(cur), p = plc(cur);
 const lbl = a ? 'You’re at' : 'Now, by the plan';
 const nextHere = x.upHere.filter(r => r !== x.hereFix).slice(0, 3);
 let h = '<p class="lbl">' + lbl + '</p><h2>' + esc(p ? p.n : nm(cur)) + '</h2>' +
  '<p class="nx"><b>' + esc(cur.t) + '</b> ' + badge(cur.p) + ' ' + tag(cur) + esc(cur.x) + '</p>';
 if (nextHere.length) h += '<ul>' + nextHere.map(r => '<li><b>' + esc(r.t) + '</b> ' + esc(short(r)) + '</li>').join('') + '</ul>';
 h += '<div class="hact">' + (s0 ? '<span class="small">Marked ' + (s0 === 'done' ? 'done' : 'skipped') + '.</span> <button type="button" data-act="undo" data-id="' + cur.id + '">Undo</button>' :
  '<button type="button" data-act="done" data-id="' + cur.id + '">Done here</button><button type="button" data-act="skip" data-id="' + cur.id + '">Skip</button>') + '</div>';
 c.innerHTML = h;
}
function renderDays(x) {
 const today = curDay(x), s = sel == null ? today : sel;
 $('days').innerHTML = DAYS.map((d, i) => '<button type="button" role="tab" data-day="' + i + '" aria-current="' + (i === s) + '"' + (i === today && !['pre', 'end'].includes(x.kind) ? ' class="today"' : '') + '><b>' + esc(d.short || d.d.slice(8)) + '</b><span>' + esc(d.label.slice(0, 3)) + '</span></button>').join('');
 $('todaybtn').hidden = sel == null || sel === today;
}
function rowActions(r, s0, x) {
 const p = plc(r), a = [];
 if (s0) a.push('<button type="button" data-act="undo" data-id="' + r.id + '">Undo</button>');
 else {
  a.push('<button type="button" data-act="done" data-id="' + r.id + '">Done</button>', '<button type="button" data-act="skip" data-id="' + r.id + '">Skip</button>');
  if (p) a.push('<button type="button" data-act="target" data-id="' + r.id + '">Go here next</button>', '<button type="button" data-act="here" data-id="' + r.id + '">We’re here</button>');
 }
 if (p) {
  let m = 'walk';
  if (x.pos && hasXY(p)) { const d = dist(x.pos, p); const q = d > FAR ? null : pick(options(d, p, {}), targetAt(r), x.t, {}); if (q) m = q.m; }
  a.push('<a href="' + esc(mapsUrl(p, m)) + '" target="_blank" rel="noopener">Directions</a>');
 }
 return '<div class="ra">' + a.join('') + '</div>';
}
function renderPlan(x) {
 const s = sel == null ? curDay(x) : sel, d = DAYS[s];
 $('dtitle').textContent = d.label + ' · ' + d.title;
 $('dsub').textContent = d.sub || '';
 const late = x.kind === 'go' && (x.mode === 'late' || x.mode === 'risk');
 const sugg = new Set(late ? (x.mode === 'late' ? x.picks : x.skips) : []);
 const b = x.b == null ? -1 : x.b;
 const nowId = x.anchor ? x.anchor.id : x.cur ? x.cur.id : null;
 const nextId = (x.go || x.dest || {}).id;
 $('plan').innerHTML = d.rows.map(r => {
  const s0 = stat(r), isNow = nowId === r.id && !['pre', 'end', 'transit'].includes(x.kind), isNext = nextId === r.id && !isNow;
  const behind = !s0 && r.i <= b && !isNow;
  const lab = s0 === 'done' ? '<span class="st" style="color:var(--ok)">Done</span>' : s0 === 'skip' ? '<span class="st" style="color:var(--mute)">Skipped</span>' : '';
  const fl = isNow ? '<span class="flag">' + (x.anchor ? 'Here' : 'Now') + '</span>' : isNext ? '<span class="flag">Next</span>' : '';
  return '<li data-s="' + s0 + '"' + (isNow ? ' data-now' : '') + (isNext ? ' data-next' : '') + (behind ? ' data-behind' : '') + '>' +
   '<button class="r" type="button" data-row="' + r.id + '" aria-expanded="' + (open === r.id) + '"><span class="tm">' + esc(r.t) + (r.z ? '<small>' + esc(r.z) + '</small>' : '') + (sugg.has(r) ? '<span class="ex">Skip?</span>' : '') + '</span>' + badge(r.p) +
   '<span class="tx">' + fl + lab + tag(r) + esc(r.x) + '</span></button>' + (open === r.id ? rowActions(r, s0, x) : '') + '</li>';
 }).join('');
 const nb2 = $('dnote');
 if (d.note) { nb2.hidden = false; nb2.innerHTML = '<b>' + esc(d.note.h) + '</b>' + esc(d.note.b); } else nb2.hidden = true;
}
function dueLabel(d) {
 const m = /([+-])(\d\d):(\d\d)$/.exec(d.due || '');
 const o = m ? (m[1] === '-' ? -1 : 1) * (+m[2] + m[3] / 60) : 0;
 const dd = new Date(d.dueMs + o * H);
 const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], mons = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
 const zone = ((TRIP && TRIP.tz) || {})[String(o)];
 return 'by ' + days[dd.getUTCDay()] + ' ' + dd.getUTCDate() + ' ' + mons[dd.getUTCMonth()] + ', ' + dd.toISOString().slice(11, 16) + (zone ? ' ' + zone + ' time' : '');
}
function renderTodo(t) {
 $('todo').innerHTML = TODO.map(d => {
  const done = !!st().todo[d.id], over = !done && t > d.dueMs, soon = !done && !over && d.dueMs - t < 36 * H;
  return '<li><label class="' + (done ? 'done' : '') + '" for="td-' + d.id + '"><input type="checkbox" id="td-' + d.id + '" data-todo="' + d.id + '"' + (done ? ' checked' : '') + '><span>' + esc(d.x) + '<small class="' + (over || soon ? 'due' : '') + '">' + (over ? 'Overdue · ' : '') + esc(dueLabel(d)) + '</small></span></label></li>';
 }).join('') || '<li class="small">Nothing to settle.</li>';
}

/* ---------- alerts while the app is open ---------- */
let toastFn = null;
function toast(text, label, fn) {
 $('toastt').textContent = text;
 $('toastx').textContent = label || 'OK';
 toastFn = fn || null;
 $('toast').hidden = false;
}
function notify(id, msg) {
 alerted.add(id);
 LS.set('tc.alerts', [...alerted].slice(-400));
 toast(msg);
 try { if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate([120, 80, 120]); } catch (e) {}
 try {
  if ('Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) {
   navigator.serviceWorker.ready.then(reg => reg.showNotification(TRIP.name || 'Trip', {body: msg, tag: id, icon: 'icons/icon-192.png'})).catch(() => {});
  }
 } catch (e) {}
}
function checkAlerts(x) {
 if (PV) return;
 const t = x.t;
 for (const r of R) {
  if (!(r.f || r.l) || stat(r)) continue;
  const lead = r.leg && (r.g === 'FLIGHT' || r.g === 'TRAIN') ? 60 : r.f ? 30 : 10;
  if (t >= r.at - lead * MIN && t < r.at && !alerted.has(r.id)) {
   notify(r.id, 'In ' + dur((r.at - t) / MIN) + ': ' + r.t + ' ' + nm(r) + (r.l ? '. Time to set off.' : '.'));
   return;
  }
 }
 if (x.kind !== 'go' || x.src !== 'loc') return;
 const go = x.go || x.dest, tr = x.go ? x.g : x;
 if (!go || !tr.rec) return;
 if ((x.mode === 'ok' || x.mode === 'tight') && t >= tr.leaveBy - 5 * MIN && t <= tr.leaveBy + 10 * MIN && !alerted.has('leave-' + go.id)) {
  notify('leave-' + go.id, 'Time to leave for ' + pname(go) + ': ' + modeName(tr.rec.m, tr.p).toLowerCase() + ' about ' + tr.rec.min + ' min.');
 } else if ((x.mode === 'late' || x.mode === 'risk') && x.D >= 10 && !alerted.has('late-' + go.id)) {
  notify('late-' + go.id, 'Running about ' + dur(x.D) + ' behind for ' + pname(x.dest) + '. Open the app to see what to skip.');
 }
}

/* ---------- location ---------- */
function startGPS() {
 if (!SET.loc) return;
 if (!('geolocation' in navigator)) { gpsState = 'unavailable'; render(); return; }
 if (watchId != null) return;
 gpsState = GPS ? 'on' : 'asking';
 try {
  watchId = navigator.geolocation.watchPosition(p => {
   GPS = {lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, t: Date.now()};
   gpsState = 'on';
   schedule();
  }, e => {
   if (e.code === 1) { gpsState = 'denied'; stopGPS(); }
   else gpsState = GPS ? 'on' : 'searching';
   schedule();
  }, {enableHighAccuracy: true, maximumAge: 15000, timeout: 30000});
 } catch (e) { gpsState = 'unavailable'; }
 schedule();
}
function stopGPS() { if (watchId != null) { try { navigator.geolocation.clearWatch(watchId); } catch (e) {} } watchId = null; }
let pend2 = false;
function schedule() { if (pend2) return; pend2 = true; requestAnimationFrame(() => { pend2 = false; render(); }); }

/* ---------- trip loading ---------- */
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const normCode = c => String(c).replace(/[\s-]/g, '').toUpperCase();
async function decrypt(enc, code) {
 if (!(window.crypto && crypto.subtle)) throw new Error('This browser cannot open locked trips.');
 const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(normCode(code)), 'PBKDF2', false, ['deriveKey']);
 const key = await crypto.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt: b64(enc.salt), iterations: enc.it || 250000}, raw, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
 const pt = await crypto.subtle.decrypt({name: 'AES-GCM', iv: b64(enc.iv)}, key, b64(enc.ct));
 return JSON.parse(new TextDecoder().decode(pt));
}
const isEnc = o => o && typeof o.ct === 'string' && typeof o.iv === 'string' && typeof o.salt === 'string';
function validTrip(t) {
 return t && Array.isArray(t.days) && t.days.length > 0 && t.days.every(d => d && Array.isArray(d.rows) && d.rows.length && d.rows.every(r => r && typeof r.at === 'number' && r.t && r.x));
}
function useTrip(t) {
 TRIP = t; DAYS = t.days; PL = t.places || {}; TODO = t.todos || [];
 R = []; ROW = {};
 DAYS.forEach((d, di) => {
  d.label = d.label || d.d; d.title = d.title || '';
  d.rows.forEach(r => {
   r.di = di; r.i = R.length; r.m = r.m || 30; r.o = typeof r.o === 'number' ? r.o : 0; r.p = r.p || 2; r.g = r.g || '';
   if (!r.id) r.id = 'r' + r.at + '-' + R.length;
   R.push(r); ROW[r.id] = r;
  });
 });
 TRIP.id = TRIP.id || ('trip-' + R[0].at);
 loadState();
 sel = null; open = null;
}
async function fetchEnc() {
 const res = await fetch(TRIP_URL, {cache: 'no-store'});
 if (!res.ok) throw new Error('fetch');
 return res.json();
}
async function unlock(code) {
 const enc = pendingEnc || await fetchEnc();
 const trip = await decrypt(enc, code);
 if (!validTrip(trip)) throw new Error('bad trip');
 LS.set('tc.trip', trip);
 if (!pendingEnc) { LS.set('tc.code', normCode(code)); LS.set('tc.iv', enc.iv); } else { LS.del('tc.code'); LS.del('tc.iv'); }
 pendingEnc = null;
 useTrip(trip);
 showApp();
}
async function refreshTrip(manual) {
 const code = LS.get('tc.code', null);
 if (!code) { if (manual) toast('This trip was opened from a file, so there is nothing to check online.'); return; }
 lastRefresh = Date.now();
 try {
  const enc = await fetchEnc();
  if (enc.iv === LS.get('tc.iv', null)) { if (manual) toast('You have the latest version of the trip.'); return; }
  const trip = await decrypt(enc, code);
  if (!validTrip(trip)) return;
  LS.set('tc.trip', trip); LS.set('tc.iv', enc.iv);
  useTrip(trip); render();
  toast('The trip was updated.');
 } catch (e) { if (manual) toast('Could not check right now. Try again with a connection.'); }
}
function showLock(msg) {
 ready = false;
 $('app').hidden = true; $('lock').hidden = false;
 $('uerr').textContent = msg || '';
 $('codel').textContent = pendingEnc ? 'Passcode for this trip file' : 'Trip passcode';
}
function showApp() {
 $('lock').hidden = true; $('app').hidden = false;
 ready = true;
 $('ver').textContent = VERSION; $('ver2').textContent = VERSION;
 $('install').hidden = !(isIOS && !standalone() && !LS.get('tc.installx', false));
 fillPreview();
 if (SET.loc) startGPS();
 render();
}

/* ---------- events ---------- */
$('unlock').addEventListener('submit', async e => {
 e.preventDefault();
 const code = $('code').value.trim();
 if (!code) return;
 $('ubtn').disabled = true; $('ubtn').textContent = 'Unlocking…'; $('uerr').textContent = '';
 try { await unlock(code); $('code').value = ''; }
 catch (err) {
  $('uerr').textContent = err && err.name === 'OperationError' ? 'That passcode didn’t work. Check it and try again.' :
   (err && err.message === 'fetch') ? 'Could not load the trip. Check your connection and try again.' : 'That didn’t work: ' + ((err && err.message) || 'unknown problem') + '.';
 }
 $('ubtn').disabled = false; $('ubtn').textContent = 'Unlock trip';
});
$('tfile').addEventListener('change', async e => {
 const f = e.target.files && e.target.files[0];
 e.target.value = '';
 if (!f) return;
 try {
  const o = JSON.parse(await f.text());
  if (isEnc(o)) { pendingEnc = o; showLock('This trip file is locked. Enter its passcode.'); $('code').focus(); return; }
  if (!validTrip(o)) throw new Error('not a trip');
  LS.set('tc.trip', o); LS.del('tc.code'); LS.del('tc.iv');
  useTrip(o); showApp();
 } catch (err) { $('uerr').textContent = 'That file is not a trip this app can open.'; }
});
$('toastx').addEventListener('click', () => { $('toast').hidden = true; const f = toastFn; toastFn = null; if (f) f(); });
$('installx').addEventListener('click', () => { LS.set('tc.installx', true); $('install').hidden = true; });
$('gpsbtn').addEventListener('click', () => {
 if (gpsState === 'denied') { openSettings(); return; }
 if (!SET.loc || watchId == null) { SET.loc = true; saveSet(); startGPS(); return; }
 openWhere();
});
$('setbtn').addEventListener('click', openSettings);
$('todaybtn').addEventListener('click', () => { sel = null; open = null; render(); });

function rowById(id) { return ROW[id] || null; }
function act(a, id, el) {
 const r = id ? rowById(id) : null;
 const t = now();
 switch (a) {
  case 'done': if (r) markRow(r, 'done'); break;
  case 'skip': if (r) markRow(r, 'skip'); break;
  case 'undo': if (r) { put('status/' + r.id, null); } break;
  case 'here': if (r) weAreHere(r); break;
  case 'target': if (r) { put('target', r.id, true); open = null; render(); window.scrollTo({top: 0, behavior: 'smooth'}); } break;
  case 'untarget': put('target', null); break;
  case 'nav': if (r) { const x = X || compute(t); const tr = x.go && x.go.id === r.id ? x.g : x; const p = plc(r); const m = (tr.rec && tr.rec.m) || 'walk'; if (p) window.open(mapsUrl(p, m), '_blank', 'noopener'); } break;
  case 'driver': if (r) openDriver(plc(r)); break;
  case 'where': openWhere(); break;
  case 'locon': SET.loc = true; saveSet(); startGPS(); break;
 }
}
document.addEventListener('click', e => {
 const b = e.target.closest('[data-act]');
 if (b && !b.closest('#plan') && !b.closest('dialog')) { e.preventDefault(); act(b.dataset.act, b.dataset.id, b); }
});
$('sugl').addEventListener('click', e => { const b = e.target.closest('[data-skip]'); if (!b) return; const r = rowById(b.dataset.skip); if (r) markRow(r, 'skip'); });
$('chips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (!b) return; setDelay(+b.dataset.d); });
$('days').addEventListener('click', e => { const b = e.target.closest('[data-day]'); if (!b) return; const i = +b.dataset.day; sel = X && i === curDay(X) ? null : i; open = null; render(); });
$('plan').addEventListener('click', e => {
 const a = e.target.closest('[data-act]');
 if (a) { e.preventDefault(); act(a.dataset.act, a.dataset.id, a); open = null; render(); return; }
 if (e.target.closest('a')) return;
 const b = e.target.closest('[data-row]');
 if (!b) return;
 open = open === b.dataset.row ? null : b.dataset.row;
 render();
});
$('todo').addEventListener('change', e => { const c = e.target.closest('[data-todo]'); if (!c) return; put('todo/' + c.dataset.todo, c.checked ? {d: 1, t: now()} : null); });

/* dialogs */
function openDialog(d) { try { d.showModal(); } catch (e) { d.setAttribute('open', ''); } }
function openDriver(p) {
 if (!p) return;
 $('drvn').textContent = p.n.replace(/\s*\(.*\)\s*$/, '');
 $('drva').textContent = p.q || '';
 openDialog($('drvd'));
}
$('drvcopy').addEventListener('click', async () => {
 const txt = $('drva').textContent;
 try { await navigator.clipboard.writeText(txt); $('drvcopy').textContent = 'Copied'; } catch (e) { $('drvcopy').textContent = 'Copy not allowed'; }
 setTimeout(() => { $('drvcopy').textContent = 'Copy address'; }, 1600);
});
function openWhere() {
 const x = X || compute(now());
 const di = curDay(x);
 const seen = new Set(), items = [];
 for (const r of R) {
  if (Math.abs(r.di - di) > 0 || !r.pl || seen.has(r.pl) || !hasXY(PL[r.pl])) continue;
  seen.add(r.pl); items.push(r);
 }
 $('wherel').innerHTML = items.map(r => '<li><button type="button" data-where="' + esc(r.id) + '">' + esc(PL[r.pl].n) + '<small>' + esc(r.t) + ' · ' + esc(short(r)) + '</small></button></li>').join('');
 $('whereclr').hidden = !st().manual;
 openDialog($('whered'));
}
$('wherel').addEventListener('click', e => {
 const b = e.target.closest('[data-where]'); if (!b) return;
 const r = rowById(b.dataset.where); if (!r) return;
 put('manual', {k: r.pl, t: now()});
 $('whered').close();
});
$('whereclr').addEventListener('click', () => { put('manual', null); $('whered').close(); if (SET.loc) startGPS(); });

function openSettings() {
 document.querySelectorAll('input[name=maps]').forEach(i => { i.checked = i.value === SET.maps; });
 document.querySelectorAll('input[name=pace]').forEach(i => { i.checked = +i.value === +SET.pace; });
 $('locnote').textContent = {on: 'Location is on. It is used only on this phone.', asking: 'Waiting for permission…', searching: 'Looking for a GPS fix…',
  denied: isIOS ? 'Location is blocked. On iPhone: Settings › Privacy & Security › Location Services › Safari Websites (or this app) › While Using. Then reopen the app.' : 'Location is blocked. Allow it for this site in your browser settings, then reopen the app.',
  unavailable: 'This device did not provide a location.', off: 'Location is off. The app then works from the plan times only.'}[gpsState] || '';
 $('locon').hidden = SET.loc && watchId != null;
 $('locoff').hidden = !SET.loc;
 const np = 'Notification' in window ? Notification.permission : 'unsupported';
 $('notif').hidden = np !== 'default';
 $('alnote').textContent = np === 'granted' ? 'Phone alerts are on while the app is open.' : np === 'denied' ? 'Phone alerts are blocked, so the app shows a banner instead.' :
  np === 'unsupported' ? (isIOS && !standalone() ? 'Add the app to your Home Screen to allow phone alerts. Until then a banner appears while it is open.' : 'This browser cannot show phone alerts. A banner appears while the app is open.') : 'The app shows a banner when it is time to leave. Allow phone alerts too:';
 $('tripnote').textContent = (TRIP.name || 'Trip') + ' · ' + DAYS.length + ' days · ' + R.length + ' stops.' + (LS.get('tc.code', null) ? ' Updates arrive automatically when online.' : '');
 fillPreview();
 openDialog($('setd'));
}
document.querySelectorAll('input[name=maps]').forEach(i => i.addEventListener('change', () => { SET.maps = i.value; saveSet(); render(); }));
document.querySelectorAll('input[name=pace]').forEach(i => i.addEventListener('change', () => { SET.pace = +i.value; saveSet(); render(); }));
$('locon').addEventListener('click', () => { SET.loc = true; saveSet(); startGPS(); openSettings(); });
$('locoff').addEventListener('click', () => { SET.loc = false; saveSet(); stopGPS(); GPS = null; gpsState = 'off'; render(); openSettings(); });
$('whereb').addEventListener('click', () => { $('setd').close(); openWhere(); });
$('notif').addEventListener('click', async () => { try { await Notification.requestPermission(); } catch (e) {} openSettings(); });
$('tupd').addEventListener('click', () => refreshTrip(true));
$('tforget').addEventListener('click', () => {
 if (!confirm('Remove this trip and its ticks from this phone? You can unlock it again with the passcode.')) return;
 LS.del('tc.trip'); LS.del('tc.code'); LS.del('tc.iv'); LS.del(stKey());
 $('setd').close(); stopGPS(); TRIP = null; PV = null; showLock();
});

/* test drive */
function fillPreview() {
 if (!TRIP) return;
 const ds = $('pvday');
 ds.innerHTML = DAYS.map((d, i) => '<option value="' + i + '">' + esc(d.label) + ' · ' + esc(d.title) + '</option>').join('');
 ds.value = String(X ? curDay(X) : 0);
 fillPlaces();
}
function fillPlaces() {
 const di = +$('pvday').value || 0, seen = new Set();
 const opts = ['<option value="gps">My real location</option>', '<option value="none">No location</option>'];
 for (const r of DAYS[di].rows) {
  if (!r.pl || seen.has(r.pl) || !hasXY(PL[r.pl])) continue;
  seen.add(r.pl); opts.push('<option value="' + esc(r.pl) + '">' + esc(r.t + ' · ' + PL[r.pl].n) + '</option>');
 }
 $('pvplace').innerHTML = opts.join('');
 const first = DAYS[di].rows.find(r => r.pl && hasXY(PL[r.pl]));
 if (first) $('pvplace').value = first.pl;
}
$('pvday').addEventListener('change', fillPlaces);
$('pvgo').addEventListener('click', () => {
 const d = DAYS[+$('pvday').value || 0], tm = $('pvtime').value || '12:00';
 let ref = d.rows[0];
 for (const r of d.rows) if (r.t <= tm) ref = r;
 const [y, m, dd] = d.d.split('-').map(Number), [hh, mi] = tm.split(':').map(Number);
 const at = Date.UTC(y, m - 1, dd, hh, mi) - ref.o * H;
 P = JSON.parse(JSON.stringify(S));
 P.manual = null;
 PV = {at, base: Date.now(), place: $('pvplace').value};
 sel = null; open = null;
 $('setd').close();
 render();
 window.scrollTo({top: 0, behavior: 'smooth'});
});
$('pvplus').addEventListener('click', () => { if (PV) { PV.at += 15 * MIN; render(); } });
$('pvexit').addEventListener('click', () => { PV = null; P = null; sel = null; open = null; render(); });

document.addEventListener('visibilitychange', () => {
 if (document.hidden) { stopGPS(); return; }
 if (!ready) return;
 if (SET.loc) startGPS();
 if (Date.now() - lastRefresh > 30 * MIN) refreshTrip(false);
 render();
});
setInterval(() => { if (ready && !document.hidden) render(); }, 15000);

/* ---------- start ---------- */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
 navigator.serviceWorker.register('sw.js').catch(() => {});
 let reloaded = false;
 navigator.serviceWorker.addEventListener('controllerchange', () => {
  if (reloaded || !navigator.serviceWorker.controller) return;
  reloaded = true;
  if (ready) toast('A new version of the app is ready.', 'Reload', () => location.reload());
 });
}
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
const saved = LS.get('tc.trip', null);
if (validTrip(saved)) { useTrip(saved); showApp(); refreshTrip(false); }
else showLock();
window.__tc = {compute: t => compute(t), now, get X() { return X; }, rows: () => R, places: () => PL};
})();
