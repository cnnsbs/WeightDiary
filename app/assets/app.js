'use strict';
/* 체중일기 — 광고 없는 체중 기록 앱 */

var HAS_NATIVE = typeof window.Native !== 'undefined';
var KG_PER_LB = 0.45359237, CM_PER_IN = 2.54;
function WD(i) { return t('wd')[i]; }
function monthName(m) { return t('months')[m - 1]; }
function locale() { return t('_locale'); }
function fmtInt(n) { return Number(n).toLocaleString(locale()); }

/* ---------------- 기본 유틸 ---------------- */
function $(id) { return document.getElementById(id); }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function dn(s) { return Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5); }
function ds(n) { var d = new Date(n * 864e5); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
function wday(n) { return (n + 4) % 7; } // 1970-01-01 = 목(4)
function todayStr() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function todayN() { return dn(todayStr()); }
function md(n) { var s = ds(n); return (+s.slice(5, 7)) + '/' + (+s.slice(8, 10)); }
function dotDate(n) { return ds(n).replace(/-/g, '.'); }
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function num(v) { if (v === null || v === undefined) return null; var x = parseFloat(String(v).replace(',', '.')); return isFinite(x) ? x : null; }
function round(x, d) { var p = Math.pow(10, d); return Math.round(x * p) / p; }

/* ---------------- 상태 ---------------- */
var DB = null;
function blankDB() {
  return {
    v: 1,
    profile: { heightCm: null, age: null, sex: 'M', targetKg: null },
    settings: { lang: 'ko', wUnit: 'kg', hUnit: 'cm', autoBackup: true, lastBackup: null, linkedKey: null, snapshotOn: true, lastSnapshot: null, snapAsked: null },
    entries: {}
  };
}
var IDX = { dates: [], wdays: [], wmap: {} }; // 정렬된 날짜, 체중 있는 날(day number), day→kg

function reindex() {
  var dates = Object.keys(DB.entries).sort();
  var wdays = [], wmap = {};
  dates.forEach(function (d) {
    var e = DB.entries[d];
    if (e.w != null) { var n = dn(d); wdays.push(n); wmap[n] = e.w; }
  });
  IDX = { dates: dates, wdays: wdays, wmap: wmap };
}

/* ---------------- 단위 ---------------- */
function wu() { return DB.settings.wUnit; }
function toW(kg) { return wu() === 'lb' ? kg / KG_PER_LB : kg; }
function fromW(v) { return wu() === 'lb' ? v * KG_PER_LB : v; }
function fmtW(kg, forceDec) {
  if (kg == null) return '–';
  var v = toW(kg);
  if (wu() === 'lb') return v.toFixed(1);
  var r = round(v, 2);
  return (forceDec || Math.abs(r * 10 - Math.round(r * 10)) < 1e-9) ? r.toFixed(1) : r.toFixed(2);
}
function fmtDiff(kgDiff, digits) {
  if (kgDiff == null || !isFinite(kgDiff)) return '<span class="flat">–</span>';
  var v = toW(kgDiff), r = round(v, digits || 1);
  if (Math.abs(r) < 1e-9) return '<span class="flat">0.0</span>';
  return '<span class="' + (r > 0 ? 'up' : 'down') + '">' + (r > 0 ? '▲' : '▼') + Math.abs(r).toFixed(digits || 1) + '</span>';
}
function toH(cm) { return DB.settings.hUnit === 'in' ? cm / CM_PER_IN : cm; }
function fromH(v) { return DB.settings.hUnit === 'in' ? v * CM_PER_IN : v; }

/* ---------------- 저장 ---------------- */
function loadDB() {
  var raw = '';
  try { raw = HAS_NATIVE ? Native.load() : (localStorage.getItem('weightdiary') || ''); } catch (e) { raw = ''; }
  if (raw) {
    try {
      var o = JSON.parse(raw), b = blankDB();
      DB = { v: 1, profile: Object.assign(b.profile, o.profile), settings: Object.assign(b.settings, o.settings), entries: o.entries || {} };
      return false;
    } catch (e) { /* fallthrough */ }
  }
  DB = blankDB();
  return true;
}
function persist() {
  var json = JSON.stringify(DB), ok = true;
  try {
    if (HAS_NATIVE) ok = Native.save(json);
    else localStorage.setItem('weightdiary', json);
  } catch (e) { ok = false; }
  if (!ok) toast(t('saveFail'));
}
function commit(dataChanged) {
  persist();
  if (dataChanged) { reindex(); scheduleAutoBackup(); }
  dirty = { entry: true, graph: true, stats: true, info: true, settings: true };
  renderActive();
}

/* ---------------- 네이티브 콜백 ---------------- */
var cbs = {}, cbSeq = 0;
window.__nativeCb = function (id, ok, data) { var f = cbs[id]; delete cbs[id]; if (f) f(ok, data); };
function ncall(method) {
  var args = Array.prototype.slice.call(arguments, 1);
  return new Promise(function (res) {
    var id = 'c' + (++cbSeq);
    cbs[id] = function (ok, data) { res({ ok: ok, data: data }); };
    var a = args.concat([id]);
    if (a.length === 1) Native[method](a[0]);
    else if (a.length === 2) Native[method](a[0], a[1]);
    else if (a.length === 3) Native[method](a[0], a[1], a[2]);
    else Native[method](a[0], a[1], a[2], a[3]);
  });
}

/* ---------------- 토스트 / 모달 ---------------- */
var toastTimer;
function toast(msg) {
  var t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2400);
}
var modalResolve = null;
function ask(title, body, buttons) {
  // buttons: [{label, value, cls}]
  return new Promise(function (res) {
    $('modal-title').textContent = title;
    $('modal-body').textContent = body || '';
    var box = $('modal-btns'); box.innerHTML = '';
    buttons.forEach(function (b) {
      var el = document.createElement('button');
      el.className = 'btn ' + (b.cls || ''); el.textContent = b.label;
      el.onclick = function () { closeModal(b.value); };
      box.appendChild(el);
    });
    modalResolve = res;
    $('modal').hidden = false;
  });
}
function closeModal(v) { $('modal').hidden = true; var r = modalResolve; modalResolve = null; if (r) r(v); }
$('modal').addEventListener('click', function (e) { if (e.target.id === 'modal') closeModal(null); });

/* ---------------- 탭 ---------------- */
var TITLES = { entry: 'titleEntry', graph: 'titleGraph', stats: 'titleStats', info: 'titleInfo', settings: 'titleSettings' };
var curTab = 'entry';
var dirty = { entry: true, graph: true, stats: true, info: true, settings: true };
function showTab(t) {
  curTab = t;
  document.querySelectorAll('.tab').forEach(function (s) { s.classList.toggle('active', s.id === 'tab-' + t); });
  document.querySelectorAll('#tabbar button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === t); });
  $('title').textContent = window.t(TITLES[t]);
  document.querySelector('main').scrollTop = 0;
  renderActive(true);
}
function renderActive(force) {
  if (!dirty[curTab] && !force) return;
  dirty[curTab] = false;
  ({ entry: renderEntry, graph: renderGraph, stats: renderStats, info: renderInfo, settings: renderSettings })[curTab]();
  renderSubtitle();
}
function renderSubtitle() {
  var last = latestWeight();
  $('subtitle').textContent = last ? t('recentSub', { w: fmtW(last.w) + wu(), d: md(last.n) }) : '';
}
document.querySelectorAll('#tabbar button').forEach(function (b) { b.onclick = function () { showTab(b.dataset.tab); }; });

window.onAndroidBack = function () {
  if (!$('modal').hidden) { closeModal(null); return true; }
  if (curTab !== 'entry') { showTab('entry'); return true; }
  return false;
};
window.onAndroidPause = function () { if (backupTimer) { clearTimeout(backupTimer); backupTimer = null; doAutoBackup(); } };

/* ---------------- 계산 ---------------- */
function latestWeight() {
  var n = IDX.wdays.length; if (!n) return null;
  var d = IDX.wdays[n - 1]; return { n: d, w: IDX.wmap[d] };
}
function maAt(day, len) {
  var s = 0, c = 0;
  for (var k = day - len + 1; k <= day; k++) { var w = IDX.wmap[k]; if (w != null) { s += w; c++; } }
  return c ? s / c : null;
}
function bmiOf(kg, cm) { return kg / Math.pow(cm / 100, 2); }
function bmiClass(b) {
  if (b < 18.5) return { t: t('bmi0'), c: '#2F80ED' };
  if (b < 23) return { t: t('bmi1'), c: '#2EAD5B' };
  if (b < 25) return { t: t('bmi2'), c: '#D9A400' };
  if (b < 30) return { t: t('bmi3'), c: '#F08A24' };
  if (b < 35) return { t: t('bmi4'), c: '#E5484D' };
  return { t: t('bmi5'), c: '#B42318' };
}
function bmrOf(kg, cm, age, sex) { return 10 * kg + 6.25 * cm - 5 * age + (sex === 'F' ? -161 : 5); }

/* ================= 입력 탭 ================= */
var editDay = todayN();
var formFlags = { ex: false, al: false };

function loadEditor() {
  var s = ds(editDay), e = DB.entries[s];
  $('d-text').textContent = dotDate(editDay) + ' (' + WD(wday(editDay)) + ')' + (editDay === todayN() ? ' · ' + t('today') : '');
  $('d-input').value = s;
  $('d-next').disabled = editDay >= todayN();
  $('w-unit').textContent = wu();
  if (e) {
    $('w-input').value = e.w != null ? fmtW(e.w) : '';
    formFlags = { ex: !!e.ex, al: !!e.al };
    $('m-input').value = e.m || '';
    $('e-save').textContent = t('update');
    $('e-del').hidden = false;
  } else {
    $('w-input').value = '';
    formFlags = { ex: false, al: false };
    $('m-input').value = '';
    $('e-save').textContent = t('save');
    $('e-del').hidden = true;
  }
  var prev = prevWeightBefore(editDay);
  $('w-input').placeholder = prev ? fmtW(prev.w) : '0.0';
  renderToggles();
  updateHint();
}
function prevWeightBefore(day) {
  var a = IDX.wdays, lo = 0, hi = a.length - 1, r = -1;
  while (lo <= hi) { var m = (lo + hi) >> 1; if (a[m] < day) { r = m; lo = m + 1; } else hi = m - 1; }
  return r < 0 ? null : { n: a[r], w: IDX.wmap[a[r]] };
}
function updateHint() {
  var v = num($('w-input').value), prev = prevWeightBefore(editDay), h = '';
  if (v != null && prev) {
    h = t('hintVs', { d: md(prev.n), diff: fmtDiff(fromW(v) - prev.w, wu() === 'kg' ? 2 : 1).replace(/(\d)0<\/span>$/, '$1</span>') });
  } else if (prev) {
    h = t('hintPrev', { d: md(prev.n), w: fmtW(prev.w) + wu() });
  }
  $('entry-hint').innerHTML = h;
}
function renderToggles() {
  $('t-ex').classList.toggle('on', formFlags.ex);
  $('t-al').classList.toggle('on', formFlags.al);
}
function stepWeight(delta) {
  var v = num($('w-input').value);
  if (v == null) { var p = prevWeightBefore(editDay + 1); v = p ? num(fmtW(p.w)) : (wu() === 'kg' ? 65 : 145); delta = 0; }
  $('w-input').value = round(v + delta, 1).toFixed(1);
  updateHint();
}
function saveEntry() {
  var raw = $('w-input').value.trim(), v = num(raw), s = ds(editDay);
  if (raw && (v == null || v <= 0)) { toast(t('errNumber')); return; }
  var kg = v == null ? null : round(fromW(v), 2);
  if (kg != null && (kg < 20 || kg > 300)) { toast(t('errRange')); return; }
  var memo = $('m-input').value.trim();
  if (kg == null && !formFlags.ex && !formFlags.al && !memo) {
    if (DB.entries[s]) { delete DB.entries[s]; commit(true); toast(t('deletedRec')); } else toast(t('errEmpty'));
    return;
  }
  var e = { w: kg, ex: formFlags.ex ? 1 : 0, al: formFlags.al ? 1 : 0 };
  if (memo) e.m = memo;
  DB.entries[s] = e;
  commit(true);
  if (document.activeElement) document.activeElement.blur();
  toast(t('savedRec', { d: md(editDay) }));
}
function deleteEntry() {
  var s = ds(editDay);
  ask(t('delTitle'), t('delBody', { d: dotDate(editDay) }), [{ label: t('del'), value: 1, cls: 'primary' }, { label: t('cancel'), value: 0, cls: 'ghost' }])
    .then(function (v) { if (v) { delete DB.entries[s]; commit(true); toast(t('deleted')); } });
}

var recentShown = 0, RECENT_PAGE = 40;
function renderBackupBanner() {
  var el = $('backup-banner');
  if (linkBroken()) {
    el.hidden = false;
    $('bb-text').innerHTML = '<b>' + t('brokenBannerTitle') + '</b><br>' + t('brokenBannerBody', { n: esc(backupName()) });
    $('bb-make').textContent = t('relink');
    return;
  }
  $('bb-make').textContent = t('makeMain');
  if (!needNewFile()) { el.hidden = true; return; }
  el.hidden = false;
  $('bb-text').innerHTML = '<b>' + esc(needText()) + '</b><br>' + t('needMainBody', { n: esc(backupName()) });
}
function renderEntry() {
  renderBackupBanner();
  loadEditor();
  recentShown = 0;
  $('recent').innerHTML = '';
  if (!IDX.dates.length) { $('recent').innerHTML = '<div class="empty">' + t('noRecords') + '</div>'; return; }
  moreRecent();
}
function moreRecent() {
  var dates = IDX.dates, html = '';
  var end = dates.length - 1 - recentShown, start = Math.max(0, end - RECENT_PAGE + 1);
  for (var i = end; i >= start; i--) {
    var d = dates[i], n = dn(d), e = DB.entries[d], prev = prevWeightBefore(n);
    var diff = (e.w != null && prev) ? fmtDiff(e.w - prev.w) : '';
    html += '<div class="row" data-d="' + d + '"><div class="d"><b>' + md(n) + ' (' + WD(wday(n)) + ')</b><small>' + d.slice(0, 4) + '</small></div>' +
      '<div class="w' + (e.w == null ? ' none' : '') + '">' + (e.w == null ? '–' : fmtW(e.w)) + '</div><div class="diff">' + diff + '</div><div class="tags">' +
      (e.ex ? '<span class="tag ex">' + t('exercise') + '</span>' : '') + (e.al ? '<span class="tag al">' + t('alcohol') + '</span>' : '') +
      (e.m ? '<span class="tag memo">' + esc(e.m) + '</span>' : '') + '</div></div>';
  }
  recentShown += (end - start + 1);
  $('recent').insertAdjacentHTML('beforeend', html);
}
$('recent').addEventListener('click', function (ev) {
  var r = ev.target.closest('.row'); if (!r) return;
  editDay = dn(r.dataset.d); loadEditor();
  document.querySelector('main').scrollTo({ top: 0, behavior: 'smooth' });
});
$('d-prev').onclick = function () { editDay--; loadEditor(); };
$('d-next').onclick = function () { if (editDay < todayN()) { editDay++; loadEditor(); } };
$('d-input').onchange = function () { if (this.value) { editDay = Math.min(dn(this.value), todayN()); loadEditor(); } };
$('w-minus').onclick = function () { stepWeight(-0.1); };
$('w-plus').onclick = function () { stepWeight(0.1); };
$('w-input').oninput = updateHint;
$('w-input').onkeydown = function (e) { if (e.key === 'Enter') saveEntry(); };
$('t-ex').onclick = function () { formFlags.ex = !formFlags.ex; renderToggles(); };
$('t-al').onclick = function () { formFlags.al = !formFlags.al; renderToggles(); };
$('e-save').onclick = saveEntry;
$('bb-make').onclick = function () { if (linkBroken()) relinkFile(); else createBackupFile(); };
$('e-del').onclick = deleteEntry;

/* ================= 그래프 탭 ================= */
var G = { end: null, span: 31, sel: null };
var SVGNS = 'http://www.w3.org/2000/svg';

function niceStep(range, target) {
  var raw = range / target, steps = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 50];
  for (var i = 0; i < steps.length; i++) if (steps[i] >= raw) return steps[i];
  return 100;
}
function renderGraph() {
  if (G.end == null) G.end = todayN();
  var span = G.span, end = G.end, start = end - span + 1;
  $('g-range').textContent = dotDate(start) + ' – ' + (ds(start).slice(0, 4) === ds(end).slice(0, 4) ? ds(end).slice(5).replace('-', '.') : dotDate(end));
  $('g-next').disabled = end >= todayN();

  var box = $('chart'), W = Math.max(280, box.clientWidth || 340), H = 250;
  var L = 40, R = 10, T = 10, B = 24, pw = W - L - R, ph = H - T - B, dayW = pw / span;
  var X = function (n) { return L + (n - start + 0.5) * dayW; };
  var target = DB.profile.targetKg;

  // 화면에 보일 값들 (앞뒤 하루씩 여유)
  var pts = [], ma7 = [], ma30 = [], vals = [];
  for (var n = start - 1; n <= end + 1; n++) {
    var w = IDX.wmap[n];
    if (w != null) { pts.push([n, w]); if (n >= start && n <= end) vals.push(w); }
    var a = maAt(n, 7), b = maAt(n, 30);
    ma7.push(a == null ? null : [n, a]); ma30.push(b == null ? null : [n, b]);
    if (n >= start && n <= end) { if (a != null) vals.push(a); if (b != null) vals.push(b); }
  }
  // 창 밖 직전/직후 기록을 이어서 선이 끊기지 않게
  var before = prevWeightBefore(start - 1), after = null;
  for (var i = 0; i < IDX.wdays.length; i++) if (IDX.wdays[i] > end + 1) { after = { n: IDX.wdays[i], w: IDX.wmap[IDX.wdays[i]] }; break; }
  if (before) pts.unshift([before.n, before.w]);
  if (after) pts.push([after.n, after.w]);

  var hasData = vals.length > 0;
  var lo, hi;
  if (hasData) {
    lo = Math.min.apply(null, vals); hi = Math.max.apply(null, vals);
    if (target != null && target > lo - 3 && target < hi + 3) { lo = Math.min(lo, target); hi = Math.max(hi, target); }
  } else { var lw = latestWeight(); lo = (lw ? lw.w : 65) - 1; hi = lo + 2; }
  lo = toW(lo); hi = toW(hi);
  if (hi - lo < 1) { var mid = (hi + lo) / 2; lo = mid - 0.5; hi = mid + 0.5; }
  var step = niceStep(hi - lo, 4);
  var ymin = Math.floor((lo - step * 0.3) / step) * step, ymax = Math.ceil((hi + step * 0.3) / step) * step;
  var Y = function (kg) { return T + (1 - (toW(kg) - ymin) / (ymax - ymin)) * ph; };
  var Yu = function (v) { return T + (1 - (v - ymin) / (ymax - ymin)) * ph; };

  var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" height="' + H + '"><defs><clipPath id="clip"><rect x="' + L + '" y="0" width="' + pw + '" height="' + H + '"/></clipPath></defs>';
  // 가로 격자 + y 라벨
  var dec = step < 1 ? 1 : 0;
  for (var v = ymin; v <= ymax + 1e-9; v += step) {
    var yy = Yu(v).toFixed(1);
    s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="#E9EEEC"/>';
    s += '<text x="' + (L - 6) + '" y="' + (+yy + 4) + '" text-anchor="end" font-size="11" fill="#93A09B">' + v.toFixed(dec) + '</text>';
  }
  // x 라벨
  var every = span <= 31 ? 5 : span <= 92 ? 14 : 0;
  for (n = start; n <= end; n++) {
    var dd = ds(n), lbl = null;
    if (every) { if ((n - start) % every === 0 || n === end && false) lbl = md(n); }
    else if (dd.slice(8) === '01') lbl = t('monthShort', { m: +dd.slice(5, 7), mn: monthName(+dd.slice(5, 7)) });
    if (lbl) {
      s += '<line x1="' + X(n).toFixed(1) + '" x2="' + X(n).toFixed(1) + '" y1="' + T + '" y2="' + (T + ph) + '" stroke="#F1F4F3"/>';
      s += '<text x="' + X(n).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="11" fill="#93A09B">' + lbl + '</text>';
    }
  }
  s += '<g clip-path="url(#clip)">';
  // 오늘 표시
  var tn = todayN();
  if (tn >= start && tn <= end) s += '<rect x="' + (X(tn) - dayW / 2).toFixed(1) + '" y="' + T + '" width="' + dayW.toFixed(1) + '" height="' + ph + '" fill="#1E8E7E" opacity=".06"/>';
  // 목표선
  if (target != null) {
    var ty = Y(target);
    if (ty >= T && ty <= T + ph) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + ty.toFixed(1) + '" y2="' + ty.toFixed(1) + '" stroke="#E5484D" stroke-width="1.6" stroke-dasharray="6 5"/>';
  }
  function poly(arr, color, width) {
    var out = '', seg = [];
    function flush() { if (seg.length > 1) out += '<polyline fill="none" stroke="' + color + '" stroke-width="' + width + '" stroke-linejoin="round" stroke-linecap="round" points="' + seg.join(' ') + '"/>'; seg = []; }
    arr.forEach(function (p) { if (!p) { flush(); return; } seg.push(X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)); });
    flush(); return out;
  }
  s += poly(ma30, '#9B51E0', 2);
  s += poly(ma7, '#2F80ED', 2);
  s += poly(pts, '#37474F', 1.5);
  var r = span <= 31 ? 3.5 : span <= 92 ? 2.4 : 1.6;
  if (span <= 92) pts.forEach(function (p) { s += '<circle cx="' + X(p[0]).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="' + r + '" fill="#fff" stroke="#37474F" stroke-width="1.6"/>'; });
  if (G.sel != null && G.sel >= start && G.sel <= end) {
    s += '<line x1="' + X(G.sel).toFixed(1) + '" x2="' + X(G.sel).toFixed(1) + '" y1="' + T + '" y2="' + (T + ph) + '" stroke="#1B2421" stroke-width="1" stroke-dasharray="2 3"/>';
    if (IDX.wmap[G.sel] != null) s += '<circle cx="' + X(G.sel).toFixed(1) + '" cy="' + Y(IDX.wmap[G.sel]).toFixed(1) + '" r="5" fill="#1E8E7E"/>';
  }
  s += '</g>';
  if (!hasData) s += '<text x="' + (L + pw / 2) + '" y="' + (T + ph / 2) + '" text-anchor="middle" font-size="13" fill="#93A09B">' + t('noDataPeriod') + '</text>';
  if (target != null) {
    var ty2 = Y(target);
    if (ty2 < T) s += '<text x="' + (W - R) + '" y="' + (T + 10) + '" text-anchor="end" font-size="10" fill="#E5484D">' + t('targetLbl', { w: fmtW(target) }) + ' ▲</text>';
    else if (ty2 > T + ph) s += '<text x="' + (W - R) + '" y="' + (T + ph - 4) + '" text-anchor="end" font-size="10" fill="#E5484D">' + t('targetLbl', { w: fmtW(target) }) + ' ▼</text>';
  }
  s += '</svg>';
  box.innerHTML = s;

  // 운동/음주 막대
  var BH = 66, laneH = 22, b = '<svg viewBox="0 0 ' + W + ' ' + BH + '" height="' + BH + '">';
  var lanes = [[t('laneEx'), 'ex', '#2EAD5B', '#E4F6EA'], [t('laneAl'), 'al', '#F08A24', '#FDF0E2']];
  var bw = Math.max(1, dayW * (span <= 31 ? 0.62 : 0.8));
  lanes.forEach(function (ln, li) {
    var y0 = 4 + li * (laneH + 8);
    b += '<text x="' + (L - 6) + '" y="' + (y0 + laneH / 2 + 4) + '" text-anchor="end" font-size="11" font-weight="600" fill="' + ln[2] + '">' + ln[0] + '</text>';
    b += '<rect x="' + L + '" y="' + y0 + '" width="' + pw + '" height="' + laneH + '" rx="4" fill="' + ln[3] + '" opacity=".55"/>';
    for (var k = start; k <= end; k++) {
      var e = DB.entries[ds(k)];
      if (e && e[ln[1]]) b += '<rect x="' + (X(k) - bw / 2).toFixed(1) + '" y="' + (y0 + 2) + '" width="' + bw.toFixed(1) + '" height="' + (laneH - 4) + '" rx="' + Math.min(3, bw / 2) + '" fill="' + ln[2] + '"/>';
    }
  });
  if (G.sel != null && G.sel >= start && G.sel <= end) b += '<line x1="' + X(G.sel).toFixed(1) + '" x2="' + X(G.sel).toFixed(1) + '" y1="0" y2="' + BH + '" stroke="#1B2421" stroke-width="1" stroke-dasharray="2 3"/>';
  b += '</svg>';
  $('bars').innerHTML = b;

  // 요약
  var ws = [], ex = 0, al = 0, rec = 0, first = null, last = null;
  for (n = start; n <= end; n++) {
    var e2 = DB.entries[ds(n)]; if (!e2) continue;
    rec++; if (e2.ex) ex++; if (e2.al) al++;
    if (e2.w != null) { ws.push(e2.w); if (first == null) first = e2.w; last = e2.w; }
  }
  var avg = ws.length ? ws.reduce(function (x, y) { return x + y; }, 0) / ws.length : null;
  $('g-summary').innerHTML =
    '<div><small>' + t('avg') + '</small><b>' + (avg == null ? '–' : fmtW(avg, true)) + '</b></div>' +
    '<div><small>' + t('change') + '</small><b>' + (ws.length > 1 ? fmtDiff(last - first) : '–') + '</b></div>' +
    '<div><small>' + t('exercise') + '</small><b>' + ex + t('daysUnit') + '</b></div>' +
    '<div><small>' + t('alcohol') + '</small><b>' + al + t('daysUnit') + '</b></div>';

  // 선택한 날 정보
  if (G.sel != null && G.sel >= start && G.sel <= end) {
    var se = DB.entries[ds(G.sel)], a7 = maAt(G.sel, 7), a30 = maAt(G.sel, 30);
    $('g-tip').innerHTML = '<span><b>' + md(G.sel) + '(' + WD(wday(G.sel)) + ')</b> ' +
      (se && se.w != null ? '<b>' + fmtW(se.w) + wu() + '</b>' : t('noEntry')) +
      (a7 != null ? ' · ' + t('ma7short', { w: fmtW(a7, true) }) : '') + (a30 != null ? ' · ' + t('ma30short', { w: fmtW(a30, true) }) : '') +
      (se && se.ex ? ' · <span style="color:#2EAD5B">' + t('exercise') + '</span>' : '') + (se && se.al ? ' · <span style="color:#F08A24">' + t('alcohol') + '</span>' : '') +
      (se && se.m ? '<br>' + esc(se.m) : '') + '</span>';
  } else {
    $('g-tip').textContent = t('graphTip');
  }
}
function shiftGraph(days) {
  var t = todayN();
  G.end = Math.min(t, G.end + days);
  var minEnd = IDX.dates.length ? dn(IDX.dates[0]) + Math.min(G.span - 1, 7) : t;
  if (G.end < minEnd) G.end = minEnd;
  renderGraph();
}
$('g-prev').onclick = function () { shiftGraph(-G.span + (G.span > 31 ? 0 : 1)); };
$('g-next').onclick = function () { shiftGraph(G.span - (G.span > 31 ? 0 : 1)); };
$('g-range').onclick = function () { G.end = todayN(); G.sel = null; renderGraph(); };
document.querySelectorAll('#g-span button').forEach(function (bt) {
  bt.onclick = function () {
    document.querySelectorAll('#g-span button').forEach(function (x) { x.classList.toggle('on', x === bt); });
    G.span = +bt.dataset.span; G.sel = null; renderGraph();
  };
});
// 드래그(스와이프)로 이동, 탭으로 선택
(function () {
  var startX = null, startY = null, startEnd = 0, moved = false, lock = null, lastTouch = 0;
  function dayW() { var W = $('chart').clientWidth || 340; return (W - 50) / G.span; }
  function onDown(x, y) { startX = x; startY = y; startEnd = G.end; moved = false; lock = null; }
  function onMove(x, y, ev) {
    if (startX == null) return;
    var dx = x - startX, dy = y - startY;
    if (!lock) { if (Math.abs(dx) > 8 || Math.abs(dy) > 8) lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; else return; }
    if (lock !== 'x') return;
    if (ev && ev.cancelable) ev.preventDefault();
    moved = true;
    var dd = Math.round(dx / dayW());
    var ne = startEnd - dd, t = todayN();
    var minEnd = IDX.dates.length ? dn(IDX.dates[0]) + Math.min(G.span - 1, 7) : t;
    ne = Math.max(minEnd, Math.min(t, ne));
    if (ne !== G.end) { G.end = ne; renderGraph(); }
  }
  function onUp(x, target) {
    if (startX == null) return;
    if (!moved && lock !== 'y') {
      var rect = target.getBoundingClientRect(), W = rect.width;
      var px = (x - rect.left) * ((target.querySelector('svg') ? (target.querySelector('svg').viewBox.baseVal.width) : W) / W);
      var dW = ((target.querySelector('svg').viewBox.baseVal.width) - 50) / G.span;
      var n = G.end - G.span + 1 + Math.floor((px - 40) / dW);
      if (px >= 40 && n <= G.end) { G.sel = (G.sel === n) ? null : n; renderGraph(); }
    }
    startX = null;
  }
  ['chart', 'bars'].forEach(function (id) {
    var el = $(id);
    el.addEventListener('touchstart', function (e) { var t = e.touches[0]; onDown(t.clientX, t.clientY); }, { passive: true });
    el.addEventListener('touchmove', function (e) { var t = e.touches[0]; onMove(t.clientX, t.clientY, e); }, { passive: false });
    el.addEventListener('touchend', function (e) { lastTouch = Date.now(); var t = e.changedTouches[0]; onUp(t.clientX, el); });
    el.addEventListener('mousedown', function (e) { if (Date.now() - lastTouch < 800) return; onDown(e.clientX, e.clientY); });
    window.addEventListener('mousemove', function (e) { if (startX != null && e.buttons && Date.now() - lastTouch > 800) onMove(e.clientX, e.clientY, e); });
    el.addEventListener('mouseup', function (e) { if (Date.now() - lastTouch < 800) return; onUp(e.clientX, el); });
  });
})();
window.addEventListener('resize', function () { if (curTab === 'graph') renderGraph(); else dirty.graph = true; });

/* ================= 통계 탭 ================= */
var S = { period: 'week', rows: [], shown: 0 };
function periodKey(n, p) {
  var s = ds(n);
  if (p === 'week') return n - ((wday(n) + 6) % 7); // 월요일 시작
  if (p === 'month') return s.slice(0, 7);
  return s.slice(0, 4);
}
function buildStats(p) {
  var groups = {}, order = [];
  IDX.dates.forEach(function (d) {
    var n = dn(d), k = periodKey(n, p), e = DB.entries[d];
    var g = groups[k];
    if (!g) { g = groups[k] = { k: k, ws: [], ex: 0, al: 0, rec: 0, first: n }; order.push(k); }
    g.rec++; if (e.ex) g.ex++; if (e.al) g.al++;
    if (e.w != null) g.ws.push(e.w);
  });
  var rows = order.map(function (k) {
    var g = groups[k], ws = g.ws;
    g.avg = ws.length ? ws.reduce(function (a, b) { return a + b; }, 0) / ws.length : null;
    g.min = ws.length ? Math.min.apply(null, ws) : null;
    g.max = ws.length ? Math.max.apply(null, ws) : null;
    return g;
  });
  var prevAvg = null;
  rows.forEach(function (g) { g.chg = (g.avg != null && prevAvg != null) ? g.avg - prevAvg : null; if (g.avg != null) prevAvg = g.avg; });
  return rows.reverse();
}
function periodLabel(g, p) {
  if (p === 'week') { var e = g.k + 6; return '<b>' + md(g.k) + '–' + md(e) + '</b>'; }
  if (p === 'month') return '<b>' + t('monthShort', { m: +g.k.slice(5), mn: monthName(+g.k.slice(5)) }) + '</b><small>' + g.k.slice(0, 4) + '</small>';
  return '<b>' + t('yearLabel', { y: g.k }) + '</b>';
}
function renderStats() {
  S.rows = buildStats(S.period); S.shown = 0; S.lastYear = null;
  $('s-body').innerHTML = S.rows.length ? '' : '<tr><td colspan="5" class="empty">' + t('noRecordsShort') + '</td></tr>';
  moreStats();
}
function moreStats() {
  var p = S.period, html = '', end = Math.min(S.rows.length, S.shown + 40);
  for (var i = S.shown; i < end; i++) {
    var g = S.rows[i];
    if (p === 'week') {
      var y = ds(g.k + 6).slice(0, 4);
      if (y !== S.lastYear) { html += '<tr class="yr"><td colspan="5">' + t('yearLabel', { y: y }) + '</td></tr>'; S.lastYear = y; }
    }
    html += '<tr><td>' + periodLabel(g, p) + '</td>' +
      '<td><b>' + (g.avg == null ? '–' : fmtW(g.avg, true)) + '</b>' + (g.min != null && g.max !== g.min ? '<small>' + fmtW(g.min, true) + '~' + fmtW(g.max, true) + '</small>' : '') + '</td>' +
      '<td>' + fmtDiff(g.chg) + '</td>' +
      '<td>' + g.ex + '<small>/' + g.rec + t('daysUnit') + '</small></td>' +
      '<td>' + g.al + '<small>/' + g.rec + t('daysUnit') + '</small></td></tr>';
  }
  S.shown = end;
  $('s-body').insertAdjacentHTML('beforeend', html);
}
document.querySelectorAll('#s-period button').forEach(function (bt) {
  bt.onclick = function () {
    document.querySelectorAll('#s-period button').forEach(function (x) { x.classList.toggle('on', x === bt); });
    S.period = bt.dataset.p; renderStats(); document.querySelector('main').scrollTop = 0;
  };
});
// 무한 스크롤
var io = new IntersectionObserver(function (ents) {
  ents.forEach(function (en) {
    if (!en.isIntersecting) return;
    if (en.target.id === 's-more' && curTab === 'stats' && S.shown < S.rows.length) moreStats();
    if (en.target.id === 'recent-more' && curTab === 'entry' && recentShown < IDX.dates.length) moreRecent();
  });
}, { root: document.querySelector('main'), rootMargin: '400px' });
io.observe($('s-more')); io.observe($('recent-more'));

/* ================= 내 정보 탭 ================= */
function renderInfo() {
  var p = DB.profile;
  $('p-hunit').textContent = DB.settings.hUnit === 'in' ? 'inch' : 'cm';
  document.querySelectorAll('#tab-info .wu').forEach(function (x) { x.textContent = wu(); });
  if (document.activeElement !== $('p-height')) $('p-height').value = p.heightCm != null ? round(toH(p.heightCm), 1) : '';
  if (document.activeElement !== $('p-age')) $('p-age').value = p.age != null ? p.age : '';
  if (document.activeElement !== $('p-target')) $('p-target').value = p.targetKg != null ? fmtW(p.targetKg) : '';
  document.querySelectorAll('#p-sex button').forEach(function (b) { b.classList.toggle('on', b.dataset.s === p.sex); });
  renderInfoCards();
}
function renderInfoCards() {
  var p = DB.profile, lw = latestWeight(), h = '';
  var need = [];
  if (!lw) need.push(t('needWeight'));
  if (p.heightCm == null) need.push(t('needHeight'));
  if (lw) {
    h += '<div class="card"><div class="metric"><div><div class="k">' + t('latestWeight') + '</div><div class="v">' + fmtW(lw.w) + '<small>' + wu() + '</small></div></div>' +
      '<div class="side">' + dotDate(lw.n) + '<br>' + t('avg7', { w: fmtW(maAt(lw.n, 7), true) + wu() }) + '</div></div>';
    if (p.targetKg != null) {
      var left = lw.w - p.targetKg;
      h += '<div class="side" style="text-align:left;margin-top:10px">' + t('toGoal', { t: fmtW(p.targetKg) + wu(), rest:
        (Math.abs(left) < 0.05 ? '<b style="color:var(--accent)">' + t('achieved') + '</b>' : (left > 0 ? t('remaining', { w: fmtW(left) + wu() }) : '<b style="color:var(--accent)">' + t('exceeded', { w: fmtW(-left) + wu() }) + '</b>')) }) + '</div>';
    }
    h += '</div>';
  }
  if (lw && p.heightCm) {
    var bmi = bmiOf(lw.w, p.heightCm), c = bmiClass(bmi);
    var lo = 15, hi = 35, pos = Math.max(0, Math.min(100, (bmi - lo) / (hi - lo) * 100));
    var segs = [[15, 18.5, '#9CC3F5'], [18.5, 23, '#8FD6A8'], [23, 25, '#F2D774'], [25, 30, '#F6B26B'], [30, 35, '#EE8A8D']];
    var gauge = segs.map(function (sg) { return '<span style="width:' + ((sg[1] - sg[0]) / (hi - lo) * 100) + '%;background:' + sg[2] + '"></span>'; }).join('');
    var labels = [18.5, 23, 25, 30].map(function (v) { return '<span style="left:' + ((v - lo) / (hi - lo) * 100) + '%">' + v + '</span>'; }).join('');
    h += '<div class="card"><div class="metric"><div><div class="k">' + t('bmiTitle') + '</div><div class="v">' + bmi.toFixed(1) + '</div></div>' +
      '<div class="side"><span class="pill" style="background:' + c.c + '22;color:' + c.c + '">' + c.t + '</span></div></div>' +
      '<div class="gauge-wrap"><div class="gauge">' + gauge + '</div><div class="gauge-mark" style="left:' + pos + '%"></div></div><div class="gauge-labels">' + labels + '</div></div>';

    h += '<div class="grid2">';
    if (p.age != null) {
      var bmr = bmrOf(lw.w, p.heightCm, p.age, p.sex);
      h += '<div class="card"><div class="k" style="font-size:13px;color:var(--ink2);font-weight:600">' + t('bmrTitle') + '</div><div class="v" style="font-size:24px;font-weight:700;margin-top:2px">' + fmtInt(Math.round(bmr)) + '<small style="font-size:13px;color:var(--ink2);margin-left:3px">kcal</small></div>' +
        '<div style="font-size:12px;color:var(--ink3);margin-top:4px">' + t('bmrDaily', { a: fmtInt(Math.round(bmr * 1.2)), b: fmtInt(Math.round(bmr * 1.55)) }) + '</div></div>';
    } else {
      h += '<div class="card"><div class="k" style="font-size:13px;color:var(--ink2);font-weight:600">' + t('bmrTitle') + '</div><div style="font-size:13px;color:var(--ink3);margin-top:8px">' + t('bmrNeedAge') + '</div></div>';
    }
    var m2 = Math.pow(p.heightCm / 100, 2), std = m2 * (p.sex === 'F' ? 21 : 22);
    h += '<div class="card"><div class="k" style="font-size:13px;color:var(--ink2);font-weight:600">' + t('recTarget') + '</div><div class="v" style="font-size:24px;font-weight:700;margin-top:2px">' + fmtW(std, true) + '<small style="font-size:13px;color:var(--ink2);margin-left:3px">' + wu() + '</small></div>' +
      '<div style="font-size:12px;color:var(--ink3);margin-top:4px">' + t('healthyRange', { a: fmtW(18.5 * m2, true), b: fmtW(22.9 * m2, true), u: wu() }) + '</div></div>';
    h += '</div>';
    if (p.targetKg != null) {
      var tb = bmiOf(p.targetKg, p.heightCm);
      var dd2 = fmtW(Math.abs(p.targetKg - std), true) + wu();
      h += '<div class="card" style="font-size:13px;color:var(--ink2);line-height:1.6">' + t('myTargetNote', { t: fmtW(p.targetKg) + wu(), bmi: tb.toFixed(1), cls: bmiClass(tb).t,
        cmp: Math.abs(p.targetKg - std) < 0.05 ? t('cmpSame') : t(p.targetKg > std ? 'cmpHigher' : 'cmpLower', { d: dd2 }) }) + '</div>';
    }
  }
  if (need.length) h += '<div class="card" style="color:var(--ink2);font-size:14px">' + t('needInput', { items: need.join(', ') }) + '</div>';
  $('info-cards').innerHTML = h;
}
function profileInput(id, fn) {
  $(id).addEventListener('change', function () { fn(this.value.trim()); persist(); scheduleAutoBackup(); dirty.graph = dirty.entry = true; renderInfo(); renderSubtitle(); });
}
profileInput('p-height', function (v) { var x = num(v); DB.profile.heightCm = (x && x > 0) ? round(fromH(x), 1) : null; });
profileInput('p-age', function (v) { var x = num(v); DB.profile.age = (x && x > 0 && x < 130) ? Math.round(x) : null; });
profileInput('p-target', function (v) { var x = num(v); DB.profile.targetKg = (x && x > 0) ? round(fromW(x), 2) : null; });
document.querySelectorAll('#p-sex button').forEach(function (b) {
  b.onclick = function () { DB.profile.sex = b.dataset.s; persist(); scheduleAutoBackup(); renderInfo(); };
});

/* ================= 설정 탭 ================= */
function renderSettings() {
  document.querySelectorAll('#lang-seg button').forEach(function (b) { b.classList.toggle('on', b.dataset.lang === LANG); });
  document.querySelectorAll('#u-w button').forEach(function (b) { b.classList.toggle('on', b.dataset.u === DB.settings.wUnit); });
  document.querySelectorAll('#u-h button').forEach(function (b) { b.classList.toggle('on', b.dataset.u === DB.settings.hUnit); });
  var linked = HAS_NATIVE ? provLabel(Native.linkedName()) : '';
  $('drive-linked').hidden = !linked; $('drive-unlinked').hidden = !!linked;
  $('auto-backup').checked = !!DB.settings.autoBackup;
  var lb = DB.settings.lastBackup;
  var broken = linkBroken(), need = !broken && needNewFile();
  $('drive-status').innerHTML = linked
    ? t('linkedFile') + '<br><b>' + esc(linked) + '</b><br><span class="muted">' + t('lastBackup', { t: lb ? new Date(lb).toLocaleString(locale()) : t('none') }) + '</span>' +
      (broken ? '<div class="warn">' + t('brokenWarn') + '</div>' : '') +
      (need ? '<div class="warn">' + esc(needText()) + '</div>' : '')
    : (HAS_NATIVE ? t('noLinked') : t('browserNoDrive'));
  $('b-backup').textContent = broken ? t('relink') : need ? t('makeMainNamed', { n: backupName() }) : t('backupNow');
  // 월별 백업
  $('snap-on').checked = !!DB.settings.snapshotOn;
  $('snap-help').innerHTML = t('snapHelp', { n: esc(snapName()), p: esc(prevMonthLabel()) });
  var ls = DB.settings.lastSnapshot;
  $('snap-status').innerHTML = t('lastSnap', { n: ls ? '<b>' + esc(snapFileName(ls)) + '</b>' : t('none') }) +
    (needSnapshot() ? '<div class="muted">' + esc(snapNeedText()) + '</div>' : '');
  $('snap-make').textContent = t('snapMakeNow', { n: snapName() });
  if (!HAS_NATIVE) { $('drive-unlinked').hidden = true; }
  var n = IDX.dates.length;
  $('data-status').innerHTML = n ? t('dataStatus', { n: fmtInt(n), a: dotDate(dn(IDX.dates[0])), b: dotDate(dn(IDX.dates[n - 1])) }) : t('noRecordsShort');
  $('app-version').textContent = (HAS_NATIVE && Native.appVersion) ? 'v' + Native.appVersion() : '';
}
document.querySelectorAll('#u-w button').forEach(function (b) { b.onclick = function () { DB.settings.wUnit = b.dataset.u; commit(false); }; });
document.querySelectorAll('#u-h button').forEach(function (b) { b.onclick = function () { DB.settings.hUnit = b.dataset.u; commit(false); }; });
document.querySelectorAll('#lang-seg button').forEach(function (b) { b.onclick = function () { setLang(b.dataset.lang); }; });
$('auto-backup').onchange = function () { DB.settings.autoBackup = this.checked; persist(); };
$('snap-on').onchange = function () { DB.settings.snapshotOn = this.checked; persist(); renderSettings(); };
$('snap-make').onclick = function () { makeSnapshot(); };

/* ---------- CSV 직렬화 ---------- */
function csvCell(v) { v = v == null ? '' : String(v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
function toCSV(before) {
  var p = DB.profile, st = DB.settings, L = [];
  L.push([t('csvTitle'), 'v1']);
  L.push([t('csvHeight'), p.heightCm == null ? '' : p.heightCm]);
  L.push([t('csvAge'), p.age == null ? '' : p.age]);
  L.push([t('csvSex'), p.sex]);
  L.push([t('csvTarget'), p.targetKg == null ? '' : p.targetKg]);
  L.push([t('csvWUnit'), st.wUnit]);
  L.push([t('csvHUnit'), st.hUnit]);
  L.push(t('csvCols').slice());
  IDX.dates.forEach(function (d) { if (before && d >= before) return; var e = DB.entries[d]; L.push([d, e.w == null ? '' : e.w, e.ex ? 1 : 0, e.al ? 1 : 0, e.m || '']); });
  return '﻿' + L.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
}
function parseCSVRows(text) {
  var rows = [], row = [], cell = '', q = false;
  for (var i = 0; i < text.length; i++) {
    var c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
function truthy(v) { v = String(v || '').trim().toLowerCase(); return ['1', 'true', 'y', 'yes', 'o', 'v', '✓', '✔', '예', 'checked'].indexOf(v) >= 0; }
function normDate(s) {
  s = String(s || '').trim();
  var m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  return m ? m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]) : null;
}
function parseBackup(text) {
  text = String(text || '').replace(/^﻿/, '');
  var tx = text.trim();
  if (tx[0] === '{') {
    var o = JSON.parse(tx);
    if (o.entries) { var b = blankDB(); return { profile: Object.assign(b.profile, o.profile || {}), settings: o.settings || null, entries: o.entries }; }
    throw new Error(t('errUnknownJson'));
  }
  var rows = parseCSVRows(text), prof = {}, settings = {}, entries = {}, hdr = null, ci = null, lb = false;
  rows.forEach(function (r) {
    if (!r.length || (r.length === 1 && !r[0].trim())) return;
    var a = (r[0] || '').trim();
    if (a[0] === '#') {
      var k = a.slice(1), v = (r[1] || '').trim();
      if (/^(키단위|height unit)/i.test(k)) settings.hUnit = v === 'in' ? 'in' : 'cm';
      else if (/^(체중단위|weight unit)/i.test(k)) settings.wUnit = v === 'lb' ? 'lb' : 'kg';
      else if (/^(키|height)/i.test(k)) prof.heightCm = num(v);
      else if (/^(나이|age)/i.test(k)) prof.age = num(v);
      else if (/^(성별|sex|gender)/i.test(k)) prof.sex = /^(f|여)/i.test(v) ? 'F' : 'M';
      else if (/^(목표|target|goal)/i.test(k)) prof.targetKg = num(v);
      return;
    }
    if (!hdr && /^(날짜|date|일자)$/i.test(a)) {
      hdr = r.map(function (x) { return x.trim().toLowerCase(); });
      var find = function (re) { for (var i = 0; i < hdr.length; i++) if (re.test(hdr[i])) return i; return -1; };
      ci = { w: find(/체중|몸무게|weight/), ex: find(/운동|exercise/), al: find(/음주|술|alcohol|drink/), m: find(/메모|memo|note/) };
      lb = ci.w >= 0 && /lb/.test(hdr[ci.w]);
      return;
    }
    var d = normDate(a); if (!d) return;
    if (!ci) ci = { w: 1, ex: 2, al: 3, m: 4 };
    var w = ci.w >= 0 ? num(r[ci.w]) : null;
    if (w != null && lb) w = round(w * KG_PER_LB, 2);
    var e = { w: (w != null && w > 0) ? w : null, ex: ci.ex >= 0 && truthy(r[ci.ex]) ? 1 : 0, al: ci.al >= 0 && truthy(r[ci.al]) ? 1 : 0 };
    var m = ci.m >= 0 ? (r[ci.m] || '').trim() : '';
    if (m) e.m = m;
    if (e.w == null && !e.ex && !e.al && !e.m) return;
    entries[d] = e;
  });
  if (!Object.keys(entries).length && !Object.keys(prof).length) throw new Error(t('errNoRecords'));
  return { profile: Object.keys(prof).length ? prof : null, settings: Object.keys(settings).length ? settings : null, entries: entries };
}
function applyImport(text, sourceLabel) {
  var data;
  try { data = parseBackup(text); } catch (e) { toast(t('importFail', { e: e.message })); return Promise.resolve(false); }
  var n = Object.keys(data.entries).length;
  var have = IDX.dates.length;
  var btns = have ? [{ label: t('importMerge'), value: 'merge', cls: 'primary' }, { label: t('importReplace'), value: 'replace' }, { label: t('cancel'), value: null, cls: 'ghost' }]
                  : [{ label: t('importLoad'), value: 'replace', cls: 'primary' }, { label: t('cancel'), value: null, cls: 'ghost' }];
  return ask(t('importTitle'), (sourceLabel ? sourceLabel + '\n' : '') + t('importFound', { n: fmtInt(n), p: data.profile ? t('importFoundProfile') : '' }) + (have ? t('importHave', { n: fmtInt(have) }) : ''), btns)
    .then(function (mode) {
      if (!mode) return false;
      if (mode === 'replace') DB.entries = data.entries;
      else Object.keys(data.entries).forEach(function (d) { DB.entries[d] = data.entries[d]; });
      if (data.profile) Object.keys(data.profile).forEach(function (k) { if (data.profile[k] != null) DB.profile[k] = data.profile[k]; });
      if (data.settings) { if (data.settings.wUnit) DB.settings.wUnit = data.settings.wUnit; if (data.settings.hUnit) DB.settings.hUnit = data.settings.hUnit; }
      G.end = null;
      commit(true);
      toast(t('imported', { n: fmtInt(n) }));
      return true;
    });
}
function curMonth() { return todayStr().slice(0, 7); }
function backupKey() { return 'single'; }
function backupName() { return t('fileBase') + '.csv'; }
function keyFromName(name) { var m = String(name || '').match(/(\d{4}-\d{2})-(체중일기|WeightDiary)/i); return m ? m[1] : 'single'; }
/* 네이티브가 주는 저장소 이름 토큰(@downloads 등)을 현재 언어로 */
function provLabel(s) { return String(s || '').replace('@downloads', t('provDownloads')).replace('@storage', t('provStorage')); }
/* 연결된 메인 파일이 월별 백업 파일이면 메인 파일을 새로 만들어야 함 */
function needNewFile() {
  if (!HAS_NATIVE || !Native.linkedName()) return false;
  return (DB.settings.linkedKey || 'single') !== 'single';
}
function linkBroken() {
  if (!HAS_NATIVE || !Native.linkedName()) return false;
  if (Native.linkStatus && Native.linkStatus() === 'broken') return true;
  return !!DB.settings.linkBroken;
}
function onPermissionLost() {
  DB.settings.linkBroken = true; persist();
  dirty.entry = dirty.settings = true; renderActive(true);
  toast(t('permLost'));
}
function relinkFile() {
  ncall('linkExisting').then(function (r) {
    if (!r.ok) { if (r.data !== 'CANCELLED') toast(t('linkFail')); return; }
    var name = provLabel(Native.linkedName());
    var go = keyFromName(name) === 'single' ? Promise.resolve(1)
      : ask(t('relinkAskTitle'), t('relinkAskBody', { f: name, n: backupName() }),
          [{ label: t('relinkBtn'), value: 1, cls: 'primary' }, { label: t('cancel'), value: 0, cls: 'ghost' }]);
    go.then(function (v) {
      if (!v) { DB.settings.linkBroken = true; persist(); renderActive(true); return; }
      DB.settings.linkedKey = keyFromName(name); DB.settings.linkBroken = false; persist();
      ncall('writeLinked', toCSV()).then(function (w) {
        if (w.ok) { DB.settings.lastBackup = Date.now(); persist(); toast(t('relinked')); }
        else if (w.data === 'PERMISSION') { onPermissionLost(); return; }
        else toast(t('backupFail'));
        dirty.entry = dirty.settings = true; renderActive(true);
      });
    });
  });
}
function needText() { return t('needMainText', { n: backupName() }); }

/* ---------- 월별 백업 (스냅샷) ---------- */
function snapFileName(month) { return month + '-' + t('fileBase') + '.csv'; }
function snapName() { return snapFileName(curMonth()); }
function snapCutoff() { return curMonth() + '-01'; }
function monthLabel(y, m) { return t('monthLong', { y: y, m: m, mn: monthName(m) }); }
function curMonthShort() { var m = +curMonth().slice(5); return t('monthShort', { m: m, mn: monthName(m) }); }
function prevMonthLabel() { var y = +curMonth().slice(0, 4), m = +curMonth().slice(5) - 1; if (!m) { m = 12; y--; } return monthLabel(y, m); }
function snapCount() { var c = 0, cut = snapCutoff(); for (var i = 0; i < IDX.dates.length && IDX.dates[i] < cut; i++) c++; return c; }
function needSnapshot() { return !!DB.settings.snapshotOn && DB.settings.lastSnapshot !== curMonth() && snapCount() > 0; }
function snapNeedText() { return t('snapNeed', { m: curMonthShort() }); }
function markSnapshot() {
  DB.settings.lastSnapshot = curMonth(); persist();
  dirty.entry = dirty.settings = true; renderActive(true);
}
function makeSnapshot() {
  var name = snapName(), csv = toCSV(snapCutoff()), n = snapCount();
  if (!n) { toast(t('snapNoData', { p: prevMonthLabel() })); return; }
  if (!HAS_NATIVE) { browserDownload(name, csv); markSnapshot(); return; }
  ncall('saveAs', name, 'text/csv', csv).then(function (r) {
    if (r.ok) { markSnapshot(); toast(t('snapSaved', { n: name, c: fmtInt(n) })); }
    else if (r.data !== 'CANCELLED') toast(t('saveFailMsg', { e: r.data }));
  });
}
function promptSnapshot() {
  if (!snapCount()) return;
  ask(t('snapAskTitle', { m: curMonthShort() }), t('snapAskBody', { p: prevMonthLabel(), c: fmtInt(snapCount()), n: snapName() }),
    [{ label: t('snapYes'), value: 1, cls: 'primary' }, { label: t('snapSkip'), value: 0, cls: 'ghost' }])
    .then(function (v) { if (v) makeSnapshot(); });
}
/* 새 달에 처음 앱을 켰을 때 한 번만 묻기 */
function checkMonthlyPrompt() {
  if (!DB.settings.snapshotOn || !needSnapshot() || DB.settings.snapAsked === curMonth()) return;
  if (!$('modal').hidden) return;
  DB.settings.snapAsked = curMonth(); persist();
  promptSnapshot();
}
window.onAndroidResume = function () {
  dirty = { entry: true, graph: true, stats: true, info: true, settings: true }; renderActive(true);
  setTimeout(checkMonthlyPrompt, 300);
};
function createBackupFile() {
  var name = backupName(), key = backupKey();
  return ncall('linkNew', name, 'text/csv', toCSV()).then(function (r) {
    if (r.ok) {
      DB.settings.linkedKey = key; DB.settings.linkBroken = false; DB.settings.lastBackup = Date.now(); persist();
      dirty.entry = dirty.settings = true; renderActive(true);
      toast(t('backedUpFile', { n: name }));
    } else if (r.data !== 'CANCELLED') toast(t('createFail', { e: r.data }));
    return r.ok;
  });
}

/* ---------- 자동 백업 ---------- */
var backupTimer = null;
function scheduleAutoBackup() {
  if (!HAS_NATIVE || !DB.settings.autoBackup) return;
  clearTimeout(backupTimer);
  backupTimer = setTimeout(function () { backupTimer = null; doAutoBackup(); }, 2500);
}
function doAutoBackup() {
  if (!HAS_NATIVE || !DB.settings.autoBackup || !Native.linkedName()) return;
  if (linkBroken()) { dirty.entry = dirty.settings = true; if (curTab === 'entry') renderBackupBanner(); return; }
  if (needNewFile()) { dirty.entry = dirty.settings = true; if (curTab === 'entry') renderBackupBanner(); return; }
  ncall('writeLinked', toCSV()).then(function (r) {
    if (r.ok) { DB.settings.lastBackup = Date.now(); persist(); dirty.settings = true; if (curTab === 'settings') renderSettings(); }
    else if (r.data === 'PERMISSION') onPermissionLost();
    else toast(t('autoFail'));
  });
}

/* ---------- 버튼 ---------- */
$('b-link-new').onclick = function () {
  DB.settings.autoBackup = true;
  createBackupFile();
};
$('b-link-existing').onclick = function () {
  ncall('linkExisting').then(function (r) {
    if (!r.ok) { if (r.data !== 'CANCELLED') toast(t('openFail', { e: r.data })); return; }
    DB.settings.linkedKey = keyFromName(Native.linkedName()); DB.settings.linkBroken = false;
    persist(); renderSettings();
    applyImport(r.data, t('linkedFrom', { f: provLabel(Native.linkedName()) })).then(function () { renderSettings(); });
  });
};
$('b-backup').onclick = function () {
  if (linkBroken()) { relinkFile(); return; }
  if (needNewFile()) { createBackupFile(); return; }
  ncall('writeLinked', toCSV()).then(function (r) {
    if (r.ok) { DB.settings.lastBackup = Date.now(); persist(); renderSettings(); toast(t('backedUp')); }
    else if (r.data === 'PERMISSION') onPermissionLost();
    else toast(t('backupFailMsg', { e: r.data }));
  });
};
$('b-restore-linked').onclick = function () {
  ncall('readLinked').then(function (r) {
    if (!r.ok) { if (r.data === 'PERMISSION') onPermissionLost(); else toast(t('readFail', { e: r.data })); return; }
    applyImport(r.data, provLabel(Native.linkedName()));
  });
};
$('b-unlink').onclick = function () {
  ask(t('unlinkTitle'), t('unlinkBody'), [{ label: t('unlinkBtn'), value: 1, cls: 'primary' }, { label: t('cancel'), value: 0, cls: 'ghost' }])
    .then(function (v) { if (v) { Native.unlink(); renderSettings(); } });
};
function browserDownload(name, text) {
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
$('b-download').onclick = function () {
  var name = todayStr() + '-' + t('fileBase') + '.csv', csv = toCSV();
  if (!HAS_NATIVE) { browserDownload(name, csv); return; }
  var r = Native.download(name, 'text/csv', csv);
  if (r === 'picker') $('b-saveas').onclick();
  else if (r.indexOf('ok:') === 0) toast(t('savedDownload', { n: r.slice(3) }));
  else toast(t('saveFailMsg', { e: r.slice(6) }));
};
$('b-saveas').onclick = function () {
  var name = todayStr() + '-' + t('fileBase') + '.csv', csv = toCSV();
  if (!HAS_NATIVE) { browserDownload(name, csv); return; }
  ncall('saveAs', name, 'text/csv', csv).then(function (r) {
    if (r.ok) toast(t('savedAs', { n: provLabel(r.data) })); else if (r.data !== 'CANCELLED') toast(t('saveFailMsg', { e: r.data }));
  });
};
$('b-import').onclick = function () {
  if (HAS_NATIVE) {
    ncall('openFile').then(function (r) { if (r.ok) applyImport(r.data); else if (r.data !== 'CANCELLED') toast(t('openFail', { e: r.data })); });
  } else $('file-input').click();
};
$('file-input').onchange = function () {
  var f = this.files[0]; if (!f) return;
  f.arrayBuffer().then(function (buf) {
    return new TextDecoder('utf-8').decode(buf);
  }).then(function (t) { applyImport(t, f.name); });
  this.value = '';
};
$('b-wipe').onclick = function () {
  ask(t('wipeTitle'), t('wipeBody'), [{ label: t('wipeBtn'), value: 1, cls: 'primary' }, { label: t('cancel'), value: 0, cls: 'ghost' }])
    .then(function (v) {
      if (!v) return;
      var keep = DB.settings; DB = blankDB(); DB.settings = keep;
      commit(true); toast(t('deleted'));
    });
};

/* ================= 시작 ================= */
/* 언어 바꾸기: 화면 전체를 다시 그림 */
function setLang(l) {
  if (!I18N[l]) l = 'ko';
  LANG = l; DB.settings.lang = l; persist();
  applyStaticI18n();
  dirty = { entry: true, graph: true, stats: true, info: true, settings: true };
  showTab(curTab);
}
(function init() {
  loadDB();
  LANG = I18N[DB.settings.lang] ? DB.settings.lang : 'ko';
  applyStaticI18n();
  reindex();
  showTab('entry');
  setTimeout(checkMonthlyPrompt, 500);
})();
