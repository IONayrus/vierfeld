'use strict';
/* Vierfeld – Psi-Selbsttest
 * Vier Farbfelder, genau 1000 Durchgänge pro Session.
 * Modus pro Durchgang zufällig und verdeckt (500 „vorher“ / 500 „nachher“ je Session).
 * „vorher“: Ziel vor dem Klick gezogen und per SHA-256 festgeschrieben.
 * „nachher“: Ziel erst nach dem Klick gezogen.
 * Alle Daten liegen lokal (localStorage).
 */

// ---------- Konstanten ----------
const SESSION_SIZE = 1000;
const P0 = 0.25, Q0 = 0.75;
const SD1 = Math.sqrt(SESSION_SIZE * P0 * Q0); // Standardabweichung der Treffer pro Session (≈13,69)
const COLORS = [
  { name: 'Blau', hex: '#2563eb' },
  { name: 'Gold', hex: '#eab308' },
  { name: 'Grün', hex: '#16a34a' },
  { name: 'Rot',  hex: '#dc2626' },
];
const MODE_NAMES = ['vorher', 'nachher'];
const KEY = 'vf1:';
window.__vfFeedbackMs = 700; // Dauer der Rückmeldung nach jedem Klick

// ---------- Speicher ----------
const store = {
  get(k, d = null) {
    try { const v = localStorage.getItem(KEY + k); return v == null ? d : JSON.parse(v); }
    catch (e) { return d; }
  },
  set(k, v) {
    try { localStorage.setItem(KEY + k, JSON.stringify(v)); }
    catch (e) { alert('Speichern fehlgeschlagen: ' + e.message + '\nBitte im Tab „Daten“ exportieren.'); throw e; }
  },
  del(k) { localStorage.removeItem(KEY + k); },
  keys() {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(KEY)) out.push(k.slice(KEY.length));
    }
    return out;
  },
};
const emptyState = () => ({ version: 1, series: [], currentSeriesId: null, openSessionId: null });
let state = store.get('state', emptyState());
const saveState = () => store.set('state', state);
const loadSession = (id) => store.get('session:' + id);
const saveSession = (s) => store.set('session:' + s.id, s);
function audit(ev, info = '') {
  const a = store.get('audit', []);
  a.push({ t: new Date().toISOString(), ev, info });
  store.set('audit', a);
}

// ---------- Zufall & Hash ----------
function randBelow(n) { // unverzerrt
  const a = new Uint32Array(1);
  const lim = Math.floor(0x100000000 / n) * n;
  let x;
  do { crypto.getRandomValues(a); x = a[0]; } while (x >= lim);
  return x % n;
}
function randInt4() { const a = new Uint8Array(1); crypto.getRandomValues(a); return a[0] & 3; } // 256 ist durch 4 teilbar → unverzerrt
function randHex(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return hex(a); }
function hex(bytes) { return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''); }
function newId() { return Date.now().toString(36) + '-' + randHex(4); }
async function sha256(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return hex(new Uint8Array(buf));
}
const commitString = (sessId, idx, target, salt) => `${sessId}|${idx}|${target}|${salt}`;
function makeSchedule() {
  const arr = [];
  for (let i = 0; i < SESSION_SIZE; i++) arr.push(i < SESSION_SIZE / 2 ? 0 : 1);
  for (let i = arr.length - 1; i > 0; i--) { const j = randBelow(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr.join('');
}

// ---------- Statistik ----------
// Durchgang: [ms_seit_sessionstart, modus, ziel, wahl, reaktionszeit_ms, hash16|null, salt16|null]
// hash16 = erste 16 Hex-Zeichen (64 Bit) von SHA-256 – spart Speicher, bleibt als Festschreibung praktisch fälschungssicher
function erfc(x) { // Numerical Recipes, rel. Fehler < 1.2e-7
  const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
    t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
const pTwo = (z) => Math.min(1, erfc(Math.abs(z) / Math.SQRT2));
function summarize(trials) {
  const n = trials.length;
  let h = 0;
  for (const t of trials) if (t[2] === t[3]) h++;
  const z = n ? (h - n * P0) / Math.sqrt(n * P0 * Q0) : 0;
  return { n, hits: h, rate: n ? h / n : 0, z, p: n ? pTwo(z) : 1 };
}
function trendTest(rates) { // Steigung der Trefferquote pro Session, Test gegen H0 mit bekannter Varianz
  const k = rates.length;
  if (k < 3) return null;
  const xbar = (k + 1) / 2, rbar = rates.reduce((a, b) => a + b, 0) / k;
  let sxx = 0, sxy = 0;
  rates.forEach((r, i) => { const dx = i + 1 - xbar; sxx += dx * dx; sxy += dx * (r - rbar); });
  const b = sxy / sxx;
  const z = b / Math.sqrt(P0 * Q0 / SESSION_SIZE / sxx);
  return { slope: b, z, p: pTwo(z) };
}
function modeCompare(trials) {
  const sa = summarize(trials.filter((t) => t[1] === 0));
  const sb = summarize(trials.filter((t) => t[1] === 1));
  const z = sa.n && sb.n ? (sa.rate - sb.rate) / Math.sqrt(P0 * Q0 * (1 / sa.n + 1 / sb.n)) : 0;
  return { sa, sb, z, p: pTwo(z) };
}
function chi2p3(x) { // Überlebensfunktion Chi² mit 3 Freiheitsgraden
  return erfc(Math.sqrt(x / 2)) + Math.sqrt(2 * x / Math.PI) * Math.exp(-x / 2);
}
let binomCdf = null;
function sampleBinom() { // Binomial(1000, 0.25) per Inversion
  if (!binomCdf) {
    const n = SESSION_SIZE, pmf = new Float64Array(n + 1);
    pmf[0] = Math.pow(Q0, n);
    for (let k = 0; k < n; k++) pmf[k + 1] = pmf[k] * (n - k) / (k + 1) * (P0 / Q0);
    binomCdf = new Float64Array(n + 1);
    let acc = 0;
    for (let k = 0; k <= n; k++) { acc += pmf[k]; binomCdf[k] = acc; }
  }
  const u = Math.random() * binomCdf[SESSION_SIZE];
  let lo = 0, hi = SESSION_SIZE;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (binomCdf[mid] >= u) hi = mid; else lo = mid + 1; }
  return lo;
}

// ---------- Formatierung ----------
const de = (x, d) => x.toFixed(d).replace('.', ',');
const fmtPct = (r, d = 2) => de(r * 100, d) + ' %';
const fmtZ = (z) => (z >= 0 ? '+' : '−') + de(Math.abs(z), 2) + ' σ';
function fmtP(p) {
  if (p >= 0.001) return de(p, 3);
  const [m, e] = p.toExponential(1).split('e');
  return m.replace('.', ',') + ' · 10^' + Number(e);
}
const zCls = (z) => (z >= 0 ? 'z-pos' : 'z-neg');
const fmtDate = (iso) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const sigmaThreshold = (series) => (series.plan.threshold === 2 ? 1.96 : 3);
const thresholdLabel = (series) => (series.plan.threshold === 2 ? '2σ (p < 0,05, zweiseitig)' : '3σ (p < 0,0027, zweiseitig)');

// ---------- Datenzugriff ----------
const currentSeries = () => state.series.find((s) => s.id === state.currentSeriesId) || null;
const seriesIndex = (series) => state.series.indexOf(series) + 1;
function seriesSessions(series) { return series.sessionIds.map(loadSession).filter(Boolean); }
function completedSessions(series) { return seriesSessions(series).filter((s) => s.completedAt); }
const sessSummary = (s) => summarize(s.trials);
function storageBytes() { let b = 0; store.keys().forEach((k) => { b += (localStorage.getItem(KEY + k) || '').length * 2; }); return b; }
const STORAGE_WARN = 4 * 1024 * 1024; // Browser erlauben meist ~5 MB (UTF-16) pro Seite
const storageWarning = () => (storageBytes() > STORAGE_WARN
  ? `<div class="warnbox">Der Speicher wird knapp (${Math.round(storageBytes() / 1048576 * 10) / 10} MB). Bitte im Tab „Daten“ eine Sicherung exportieren.</div>` : '');

// ---------- UI-Grundlagen ----------
const view = document.getElementById('view');
let tab = 'test';
const rt = { running: false, sess: null, locked: true, shownAt: 0, lastFinishedId: null, verlaufSeriesId: null, pcSim: null, mc: null, gen: null };

document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
function setTab(t) {
  tab = t;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  render();
  window.scrollTo(0, 0);
}
function render() {
  ({ test: renderTest, verlauf: renderVerlauf, kontrolle: renderKontrolle, daten: renderDaten })[tab]();
}
const $ = (sel) => view.querySelector(sel);
const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };

function statBox(lbl, val, sub = '', cls = '') {
  return `<div class="stat"><div class="lbl">${lbl}</div><div class="val ${cls}">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
}

// ---------- Tab: Test ----------
function renderTest() {
  if (!window.crypto || !crypto.subtle) {
    view.innerHTML = `<h1>Vierfeld</h1><div class="warnbox">Dieser Browser stellt keine sichere Kryptografie bereit. Bitte die App über https öffnen (z. B. über GitHub Pages).</div>`;
    return;
  }
  if (rt.running) return renderTrialView();
  const series = currentSeries();
  if (!series) return renderPlanForm();

  const done = completedSessions(series);
  const open = state.openSessionId ? loadSession(state.openSessionId) : null;
  let html = `<h1>Serie ${seriesIndex(series)}</h1>` + storageWarning();

  if (rt.lastFinishedId) {
    const s = loadSession(rt.lastFinishedId);
    if (s) html += sessionResultCard(s, series);
  }

  if (open) {
    html += `<div class="card hl"><h3>Session ${open.number} läuft</h3>
      <p>${open.trials.length} von ${SESSION_SIZE} Durchgängen erledigt.</p>
      <div class="bar"><div style="width:${open.trials.length / SESSION_SIZE * 100}%"></div></div>
      <p class="muted small">Eine begonnene Session muss vollständig abgeschlossen werden. Sie kann nicht gelöscht oder neu gestartet werden.</p>
      <button class="primary block" id="resume">Fortsetzen</button></div>`;
  } else if (done.length < series.plan.sessions) {
    html += `<div class="card hl"><h3>Session ${done.length + 1} von ${series.plan.sessions}</h3>
      <p>${SESSION_SIZE} Durchgänge. Du kannst jederzeit pausieren, die Session aber nur vollständig abschließen.</p>
      <p class="muted small">Tippe jeweils auf das Feld, das du für das richtige hältst. Danach wird kurz das richtige Feld angezeigt.</p>
      <button class="primary block" id="start">Session starten</button></div>`;
  } else {
    html += finalEvaluation(series);
    html += `<button class="block" id="newplan">Neue Serie planen</button>`;
  }

  html += planCard(series);
  view.innerHTML = html;
  on('#resume', 'click', enterTrial);
  on('#start', 'click', startSession);
  on('#newplan', 'click', () => {
    if (!confirm('Neue Serie mit neuer Vorab-Registrierung anlegen? Die bisherige Serie bleibt im Verlauf erhalten.')) return;
    state.currentSeriesId = null; saveState(); rt.lastFinishedId = null; render();
  });
  if (rt.lastFinishedId) drawSessionDev(rt.lastFinishedId);
}

function planCard(series) {
  const p = series.plan;
  return `<div class="card"><h3>Vorab-Registrierung (gesperrt)</h3>
    <p class="muted small">Registriert am ${fmtDate(series.createdAt)}</p>
    <ul class="fixed small">
      <li>${p.sessions} Sessions × ${SESSION_SIZE} Durchgänge = ${(p.sessions * SESSION_SIZE).toLocaleString('de-DE')}</li>
      <li>Modus pro Durchgang zufällig und verdeckt, je Session 500 „vorher“ / 500 „nachher“</li>
      <li>Haupttest: Gesamttrefferquote ≠ 25 %, Kriterium ${thresholdLabel(series)}</li>
      <li>Explorativ: Unterschied der Modi, Trend über die Sessions</li>
    </ul>
    <p class="small"><b>Hypothese:</b> ${esc(p.hypothesis)}</p>
    ${p.note ? `<p class="small"><b>Notiz:</b> ${esc(p.note)}</p>` : ''}</div>`;
}

function renderPlanForm() {
  const n = state.series.length + 1;
  view.innerHTML = `<h1>Serie ${n} planen</h1>
  <p class="muted">Lege vor dem ersten Durchgang fest, was du prüfen willst. Nach dem Speichern ist der Plan gesperrt.</p>
  <div class="card">
    <label for="pl-n">Anzahl Sessions</label>
    <input type="number" id="pl-n" min="1" max="100" value="10">
    <p class="muted small" id="pl-n-info"></p>

    <label>Entscheidungskriterium für den Haupttest</label>
    <label class="radio"><input type="radio" name="pl-thr" value="3" checked><span><b>3σ</b> (p &lt; 0,0027). Empfohlen, weil außergewöhnliche Behauptungen eine strenge Schwelle brauchen.</span></label>
    <label class="radio"><input type="radio" name="pl-thr" value="2"><span><b>2σ</b> (p &lt; 0,05). Übliche Schwelle in der Psychologie.</span></label>

    <label for="pl-h">Hypothese</label>
    <textarea id="pl-h">Meine Gesamttrefferquote über alle Durchgänge weicht von 25 % ab (zweiseitiger Test).</textarea>

    <label for="pl-note">Notiz (optional)</label>
    <input type="text" id="pl-note" placeholder="z. B. Bedingungen, Tageszeit, Vorgehen">

    <h3>Fest vorgegeben</h3>
    <ul class="fixed small">
      <li>Genau ${SESSION_SIZE} Durchgänge pro Session, pausierbar, nicht löschbar</li>
      <li>Modus pro Durchgang zufällig und verdeckt (500/500 je Session)</li>
      <li>„vorher“: Ziel wird vor dem Klick gezogen und per SHA-256 festgeschrieben</li>
      <li>„nachher“: Ziel wird erst nach dem Klick gezogen</li>
      <li>Explorativ (nicht Teil des Haupttests): Modusvergleich, Lerntrend</li>
    </ul>
    <button class="primary block" id="pl-save">Plan verbindlich speichern</button>
  </div>`;
  const upd = () => {
    const k = Math.max(1, Math.min(100, parseInt($('#pl-n').value) || 1));
    const N = k * SESSION_SIZE, sd = Math.sqrt(P0 * Q0 / N);
    const d = k * SESSION_SIZE / 2, sdDiff = Math.sqrt(P0 * Q0 * (2 / d));
    $('#pl-n-info').textContent = `${N.toLocaleString('de-DE')} Durchgänge gesamt · 1σ = ±${de(sd * 100, 2)} Prozentpunkte · ` +
      `Modusvergleich: 1σ = ±${de(sdDiff * 100, 2)} Prozentpunkte`;
  };
  on('#pl-n', 'input', upd); upd();
  on('#pl-save', 'click', () => {
    const k = parseInt($('#pl-n').value);
    if (!(k >= 1 && k <= 100)) { alert('Bitte 1 bis 100 Sessions angeben.'); return; }
    const thr = Number(view.querySelector('input[name=pl-thr]:checked').value);
    const hyp = $('#pl-h').value.trim();
    if (!hyp) { alert('Bitte eine Hypothese eintragen.'); return; }
    if (!confirm(`Plan verbindlich speichern?\n\n${k} Sessions, Kriterium ${thr}σ.\nDer Plan kann danach nicht mehr geändert werden.`)) return;
    const series = {
      id: newId(), createdAt: new Date().toISOString(),
      plan: { sessions: k, threshold: thr, hypothesis: hyp, note: $('#pl-note').value.trim(), sessionSize: SESSION_SIZE, design: 'Modus pro Durchgang zufällig, verdeckt, 500/500' },
      sessionIds: [],
    };
    state.series.push(series); state.currentSeriesId = series.id; saveState();
    audit('Plan registriert', `Serie ${seriesIndex(series)}: ${k} Sessions, Kriterium ${thr}σ`);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    render();
  });
}

function startSession() {
  const series = currentSeries();
  if (!series || state.openSessionId) return;
  const number = series.sessionIds.length + 1;
  const sess = { id: newId(), seriesId: series.id, number, startedAt: new Date().toISOString(), completedAt: null,
    schedule: makeSchedule(), trials: [], pending: null, verify: null };
  saveSession(sess);
  series.sessionIds.push(sess.id);
  state.openSessionId = sess.id; saveState();
  audit('Session gestartet', `Serie ${seriesIndex(series)}, Session ${number}`);
  rt.lastFinishedId = null;
  enterTrial();
}

function enterTrial() {
  rt.sess = loadSession(state.openSessionId);
  if (!rt.sess) { state.openSessionId = null; saveState(); render(); return; }
  rt.running = true; rt.locked = true;
  document.body.classList.add('running');
  renderTrialView();
  nextTrial();
}

function renderTrialView() {
  const s = rt.sess;
  view.innerHTML = `
    <div class="trial-head">
      <div><div class="muted small">Session ${s.number}</div><div class="count" id="tr-count"></div></div>
      <button id="tr-pause">Pause</button>
    </div>
    <div class="bar"><div id="tr-bar"></div></div>
    <div class="fields" id="tr-fields">
      ${COLORS.map((c, i) => `<button class="field" data-i="${i}" aria-label="${c.name}" style="background:${c.hex}"></button>`).join('')}
    </div>
    <div class="status" id="tr-status">&nbsp;</div>
    <p class="muted small" style="text-align:center">Die laufende Trefferquote bleibt bis zum Ende der Session verdeckt.</p>`;
  view.querySelectorAll('.field').forEach((b) => b.addEventListener('click', () => onFieldClick(Number(b.dataset.i))));
  on('#tr-pause', 'click', pauseSession);
  updateProgress();
}

function updateProgress() {
  const n = rt.sess.trials.length;
  const c = $('#tr-count'), b = $('#tr-bar');
  if (c) c.textContent = `${Math.min(n + 1, SESSION_SIZE)} / ${SESSION_SIZE}`;
  if (b) b.style.width = (n / SESSION_SIZE * 100) + '%';
}

async function nextTrial() {
  const s = rt.sess;
  if (!rt.running || !s) return;
  if (s.trials.length >= SESSION_SIZE) return finishSession();
  if (!s.pending) {
    const idx = s.trials.length, mode = Number(s.schedule[idx]);
    const p = { mode };
    if (mode === 0) {
      p.target = randInt4();
      p.salt = randHex(8);
      p.hash = (await sha256(commitString(s.id, idx, p.target, p.salt))).slice(0, 16);
    }
    s.pending = p;
    saveSession(s); // Ziel ist festgeschrieben, bevor geklickt werden kann (auch über einen Neustart hinweg)
  }
  const f = $('#tr-fields');
  if (!f) return;
  f.classList.remove('feedback');
  f.querySelectorAll('.field').forEach((b) => b.classList.remove('target', 'chosen'));
  const st = $('#tr-status'); st.className = 'status'; st.innerHTML = '&nbsp;';
  updateProgress();
  rt.shownAt = performance.now();
  rt.locked = false;
}

function onFieldClick(choice) {
  if (rt.locked || !rt.running) return;
  rt.locked = true;
  const s = rt.sess, p = s.pending;
  if (!p) { rt.locked = false; return; }
  const ms = Math.round(performance.now() - rt.shownAt);
  const target = p.mode === 0 ? p.target : randInt4(); // „nachher“: Ziel erst jetzt ziehen
  s.trials.push([Date.now() - Date.parse(s.startedAt), p.mode, target, choice, ms, p.hash || null, p.salt || null]);
  s.pending = null;
  saveSession(s);

  const f = $('#tr-fields');
  f.classList.add('feedback');
  f.querySelector(`[data-i="${target}"]`).classList.add('target');
  f.querySelector(`[data-i="${choice}"]`).classList.add('chosen');
  const st = $('#tr-status');
  const hit = target === choice;
  st.className = 'status ' + (hit ? 'hit' : 'miss');
  st.textContent = hit ? 'Treffer' : 'Daneben';
  const b = $('#tr-bar'); if (b) b.style.width = (s.trials.length / SESSION_SIZE * 100) + '%';
  setTimeout(nextTrial, window.__vfFeedbackMs);
}

function pauseSession() {
  rt.running = false; rt.sess = null; rt.locked = true;
  document.body.classList.remove('running');
  render();
}

async function verifySession(s) {
  let checked = 0, ok = 0;
  for (let i = 0; i < s.trials.length; i++) {
    const t = s.trials[i];
    if (t[1] !== 0) continue;
    checked++;
    if (t[5] && t[6] && (await sha256(commitString(s.id, i, t[2], t[6]))).slice(0, t[5].length) === t[5]) ok++;
  }
  return { checked, ok };
}

async function finishSession() {
  const s = rt.sess;
  s.completedAt = new Date().toISOString();
  s.pending = null;
  s.verify = await verifySession(s);
  saveSession(s);
  state.openSessionId = null; saveState();
  const sm = sessSummary(s), series = state.series.find((x) => x.id === s.seriesId);
  audit('Session abgeschlossen', `Serie ${seriesIndex(series)}, Session ${s.number}: ${sm.hits}/${SESSION_SIZE} (${fmtZ(sm.z)}), Hashes ${s.verify.ok}/${s.verify.checked}`);
  rt.running = false; rt.sess = null; rt.lastFinishedId = s.id;
  document.body.classList.remove('running');
  render();
  window.scrollTo(0, 0);
}

function sessionResultCard(s, series) {
  const sm = sessSummary(s), v = s.verify || { checked: 0, ok: 0 };
  return `<div class="card hl"><h3>Ergebnis Session ${s.number}</h3>
    <div class="grid3">
      ${statBox('Treffer', sm.hits, `von ${SESSION_SIZE}`)}
      ${statBox('Quote', fmtPct(sm.rate, 1), 'Zufall: 25 %')}
      ${statBox('Abweichung', fmtZ(sm.z), 'p = ' + fmtP(sm.p), zCls(sm.z))}
    </div>
    <h3>Verlauf innerhalb der Session</h3>
    <canvas id="dev-${s.id}" height="200"></canvas>
    <div class="legend"><span><i style="background:#38bdf8"></i>Treffer minus Erwartung</span><span><i style="background:#eab308"></i>±2σ</span><span><i style="background:#ef4444"></i>±3σ</span></div>
    <p class="small">Hash-Prüfung „vorher“: <b>${v.ok} / ${v.checked}</b> ${v.ok === v.checked ? '✓ alle Ziele standen vor dem Klick fest' : '⚠ Abweichung!'}</p>
    <p class="muted small">Eine einzelne Session schwankt durch Zufall typischerweise um ±1,37 Prozentpunkte (1σ). Aussagekraft hat erst die gesamte Serie.</p>
  </div>`;
}
function drawSessionDev(id) {
  const s = loadSession(id), c = document.getElementById('dev-' + id);
  if (s && c) drawDevChart(c, s.trials);
}

function finalEvaluation(series) {
  const sess = completedSessions(series);
  const all = sess.flatMap((s) => s.trials);
  const sm = summarize(all), thr = sigmaThreshold(series);
  const reached = Math.abs(sm.z) >= thr;
  return `<div class="card hl"><h3>Serie abgeschlossen: Haupttest</h3>
    <div class="grid3">
      ${statBox('Durchgänge', all.length.toLocaleString('de-DE'))}
      ${statBox('Quote', fmtPct(sm.rate), 'Zufall: 25 %')}
      ${statBox('Abweichung', fmtZ(sm.z), 'p = ' + fmtP(sm.p), zCls(sm.z))}
    </div>
    <div class="verdict ${reached ? 'yes' : 'no'}">${reached
      ? `<b>Kriterium erreicht</b> (|z| ≥ ${de(thr, 2)}). Die Abweichung von 25 % liegt über der vorab festgelegten Schwelle. Der nächste sinnvolle Schritt ist eine neue, unabhängig geplante Serie als Replikation.`
      : `<b>Kriterium nicht erreicht</b> (|z| &lt; ${de(thr, 2)}). Das Ergebnis ist mit reinem Zufall vereinbar.`}</div>
    <p class="muted small">Modusvergleich und Trend findest du im Tab „Verlauf“. Sie sind explorativ und nicht Teil des Haupttests.</p></div>`;
}

// ---------- Tab: Verlauf ----------
function renderVerlauf() {
  if (!state.series.length) { view.innerHTML = `<h1>Verlauf</h1><p class="muted">Noch keine Serie geplant.</p>`; return; }
  const sid = rt.verlaufSeriesId && state.series.some((s) => s.id === rt.verlaufSeriesId) ? rt.verlaufSeriesId : (state.currentSeriesId || state.series[state.series.length - 1].id);
  const series = state.series.find((s) => s.id === sid);
  const sess = completedSessions(series);
  const open = seriesSessions(series).find((s) => !s.completedAt);
  let html = `<h1>Verlauf</h1>`;
  if (state.series.length > 1) {
    html += `<select id="v-series">${state.series.map((s, i) => `<option value="${s.id}" ${s.id === sid ? 'selected' : ''}>Serie ${i + 1} (${s.sessionIds.length}/${s.plan.sessions} Sessions)</option>`).join('')}</select>`;
  }
  html += `<p class="muted small">Serie ${seriesIndex(series)} · ${sess.length} von ${series.plan.sessions} Sessions abgeschlossen${open ? ` · eine offene Session (${open.trials.length}/${SESSION_SIZE}) ist noch nicht enthalten` : ''}</p>`;

  if (!sess.length) {
    view.innerHTML = html + `<p class="muted">Noch keine abgeschlossene Session.</p>`;
    on('#v-series', 'change', (e) => { rt.verlaufSeriesId = e.target.value; render(); });
    return;
  }

  const last = sess[sess.length - 1], lastSm = sessSummary(last);
  const last10 = sess.slice(-10), l10 = summarize(last10.flatMap((s) => s.trials));
  const all = sess.flatMap((s) => s.trials), tot = summarize(all);
  const rates = sess.map((s) => sessSummary(s).rate);
  const tr = trendTest(rates), mc = modeCompare(all);

  html += `<div class="grid3">
      ${statBox('Letzte (S' + last.number + ')', fmtPct(lastSm.rate, 1), fmtZ(lastSm.z), zCls(lastSm.z))}
      ${statBox('Ø letzte ' + last10.length, fmtPct(l10.rate), fmtZ(l10.z), zCls(l10.z))}
      ${statBox('Gesamt', fmtPct(tot.rate), fmtZ(tot.z) + ' · p = ' + fmtP(tot.p), zCls(tot.z))}
    </div>
    <p class="muted small">Haupttest: Kriterium ${thresholdLabel(series)}.${sess.length < series.plan.sessions ? ' Vorläufig, ausgewertet wird erst am Ende der Serie.' : ''}</p>

    <div class="card"><h3>Abweichung pro Session</h3>
      <canvas id="v-z" height="230"></canvas>
      <div class="legend"><span><i style="background:#38bdf8"></i>Session (z)</span><span><i style="background:#f8fafc"></i>kumuliert (z über alle bisherigen Durchgänge)</span></div>
      <p class="muted small">Bänder: grün ±1σ, gelb ±2σ, rot ±3σ. Unter reinem Zufall liegen ~68 % der Punkte im grünen und ~95 % im gelben Bereich.</p>
    </div>

    <div class="card"><h3>Innerhalb einer Session</h3>
      <select id="v-sess">${sess.map((s) => `<option value="${s.id}" ${s.id === last.id ? 'selected' : ''}>Session ${s.number}</option>`).join('')}</select>
      <canvas id="v-dev" height="200" style="margin-top:8px"></canvas>
    </div>

    <div class="card"><h3>Explorativ: Modus „vorher“ vs. „nachher“</h3>
      <div class="grid2">
        ${statBox('vorher', fmtPct(mc.sa.rate), `${mc.sa.hits}/${mc.sa.n} · ${fmtZ(mc.sa.z)}`)}
        ${statBox('nachher', fmtPct(mc.sb.rate), `${mc.sb.hits}/${mc.sb.n} · ${fmtZ(mc.sb.z)}`)}
      </div>
      <p class="small">Unterschied: ${de((mc.sa.rate - mc.sb.rate) * 100, 2)} Prozentpunkte · ${fmtZ(mc.z)} · p = ${fmtP(mc.p)}</p>
    </div>

    <div class="card"><h3>Explorativ: Lerntrend</h3>
      ${tr ? `<p class="small">Steigung: ${tr.slope >= 0 ? '+' : '−'}${de(Math.abs(tr.slope) * 100, 3)} Prozentpunkte pro Session · ${fmtZ(tr.z)} · p = ${fmtP(tr.p)}</p>
      <p class="muted small">Getestet wird, ob die Trefferquote über die Sessions systematisch steigt oder fällt.</p>` : `<p class="muted small">Ab 3 abgeschlossenen Sessions verfügbar.</p>`}
    </div>

    <div class="card"><h3>Verteilung (nur Info, kein Test)</h3>
      ${distTable(all)}
      <p class="muted small">Bevorzugte Farben sind normal und verfälschen das Ergebnis nicht, solange die Ziele zufällig gezogen werden.</p>
    </div>

    <div class="card"><h3>Alle Sessions</h3>
      <table><tr><th>#</th><th>Datum</th><th>Treffer</th><th>Quote</th><th>z</th><th>Hash</th></tr>
      ${sess.map((s) => { const m = sessSummary(s), v = s.verify || { ok: 0, checked: 0 };
        return `<tr><td>${s.number}</td><td>${fmtDate(s.completedAt)}</td><td>${m.hits}</td><td>${fmtPct(m.rate, 1)}</td><td class="${zCls(m.z)}">${fmtZ(m.z)}</td><td>${v.ok === v.checked ? '✓' : '⚠'}</td></tr>`; }).join('')}
      </table>
    </div>`;
  view.innerHTML = html;

  on('#v-series', 'change', (e) => { rt.verlaufSeriesId = e.target.value; render(); });
  drawZChart($('#v-z'), { xmax: series.plan.sessions, sets: userZSets(sess) });
  const drawDev = () => drawDevChart($('#v-dev'), loadSession($('#v-sess').value).trials);
  on('#v-sess', 'change', drawDev); drawDev();
}

function userZSets(sess, color = '#38bdf8') {
  const pts = sess.map((s, i) => [i + 1, sessSummary(s).z]);
  let acc = 0;
  const cum = sess.map((s, i) => { acc += sessSummary(s).hits; return [i + 1, (acc - (i + 1) * SESSION_SIZE * P0) / (SD1 * Math.sqrt(i + 1))]; });
  return [{ pts, color, kind: 'dots' }, { pts: cum, color: '#f8fafc', kind: 'line' }];
}

function distTable(trials) {
  const ch = [0, 0, 0, 0], tg = [0, 0, 0, 0];
  trials.forEach((t) => { tg[t[2]]++; ch[t[3]]++; });
  const n = trials.length || 1;
  return `<table><tr><th>Farbe</th><th>deine Wahl</th><th>Ziel</th></tr>
    ${COLORS.map((c, i) => `<tr><td><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${c.hex};margin-right:6px"></i>${c.name}</td><td>${fmtPct(ch[i] / n, 1)}</td><td>${fmtPct(tg[i] / n, 1)}</td></tr>`).join('')}</table>`;
}

// ---------- Tab: Kontrolle ----------
function renderKontrolle() {
  const series = currentSeries() || state.series[state.series.length - 1] || null;
  const N = series ? series.plan.sessions : 10;
  const mine = series ? completedSessions(series) : [];
  view.innerHTML = `<h1>Kontrolle</h1>
  <p class="muted">Hier spielt der Computer mit demselben Zufallsgenerator und derselben Statistik. So siehst du, wie reiner Zufall aussieht.</p>

  <div class="card"><h3>1 · Der PC spielt ${N} Sessions</h3>
    <p class="muted small">Der PC wählt jedes Mal ein zufälliges Feld. Seine Kurven können genauso nach „Trend“ oder „Glückssträhne“ aussehen wie deine.</p>
    <button class="primary" id="k-pc">PC spielen lassen</button>
    <div id="k-pc-out"></div>
  </div>

  <div class="card"><h3>2 · Wie oft schafft der Zufall das?</h3>
    <p class="muted small">Simuliert sehr viele Serien mit je ${mine.length || N} Sessions und zählt, wie oft reiner Zufall bestimmte Ergebnisse erreicht${mine.length ? ', auch deine eigenen' : ''}.</p>
    <div class="row"><select id="k-runs" style="width:auto"><option value="10000">10.000 Serien</option><option value="50000" selected>50.000 Serien</option><option value="200000">200.000 Serien</option></select>
    <button class="primary" id="k-mc">Simulieren</button></div>
    <div id="k-mc-out"></div>
  </div>

  <div class="card"><h3>3 · Generator-Check</h3>
    <p class="muted small">Zieht 100.000 Ziele und prüft, ob alle vier Farben gleich häufig vorkommen (Chi²-Test).</p>
    <button class="primary" id="k-gen">Prüfen</button>
    <div id="k-gen-out"></div>
  </div>`;

  on('#k-pc', 'click', () => { rt.pcSim = simulatePc(N); showPc(series, mine); });
  on('#k-mc', 'click', () => {
    $('#k-mc-out').innerHTML = '<p class="muted small">Rechne …</p>';
    setTimeout(() => { rt.mc = monteCarlo(Number($('#k-runs').value), mine.length || N, mine); showMc(); }, 30);
  });
  on('#k-gen', 'click', () => { rt.gen = genCheck(); showGen(); });
  if (rt.pcSim) showPc(series, mine);
  if (rt.mc) showMc();
  if (rt.gen) showGen();
}

function simulatePc(N) {
  const sessions = [];
  const buf = new Uint8Array(SESSION_SIZE * 2);
  for (let k = 0; k < N; k++) {
    crypto.getRandomValues(buf);
    const trials = [];
    for (let i = 0; i < SESSION_SIZE; i++) trials.push([0, i & 1, buf[2 * i] & 3, buf[2 * i + 1] & 3, 0, null, null]);
    sessions.push({ number: k + 1, trials });
  }
  return sessions;
}
function showPc(series, mine) {
  const pc = rt.pcSim, out = $('#k-pc-out');
  if (!pc || !out) return;
  const tot = summarize(pc.flatMap((s) => s.trials));
  out.innerHTML = `<canvas id="k-pc-c" height="230" style="margin-top:10px"></canvas>
    <div class="legend"><span><i style="background:#94a3b8"></i>PC (Session)</span><span><i style="background:#cbd5e1"></i>PC kumuliert</span>${mine.length ? '<span><i style="background:#38bdf8"></i>du (Session)</span><span><i style="background:#f8fafc"></i>du kumuliert</span>' : ''}</div>
    <p class="small">PC gesamt: ${fmtPct(tot.rate)} · ${fmtZ(tot.z)} · p = ${fmtP(tot.p)} · beste Session ${fmtZ(Math.max(...pc.map((s) => sessSummary(s).z)))}</p>`;
  const pcSets = userZSets(pc, '#94a3b8');
  pcSets[1].color = '#cbd5e1'; pcSets[1].dash = [5, 4];
  const sets = mine.length ? [...pcSets, ...userZSets(mine)] : pcSets;
  drawZChart($('#k-pc-c'), { xmax: Math.max(pc.length, series ? series.plan.sessions : 0), sets });
}

function monteCarlo(runs, k, mine) {
  const hits = new Float64Array(k);
  let any2 = 0, any3 = 0, tot2 = 0, tot3 = 0, geBest = 0, geTot = 0, geTrend = 0;
  let my = null;
  if (mine.length) {
    const t = summarize(mine.flatMap((s) => s.trials));
    const tr = trendTest(mine.map((s) => sessSummary(s).rate));
    my = { best: Math.max(...mine.map((s) => sessSummary(s).z)), tot: Math.abs(t.z), trend: tr ? Math.abs(tr.z) : null };
  }
  const xbar = (k + 1) / 2;
  let sxx = 0; for (let i = 1; i <= k; i++) sxx += (i - xbar) ** 2;
  const seSlope = k >= 3 ? Math.sqrt(P0 * Q0 / SESSION_SIZE / sxx) : 1;
  for (let r = 0; r < runs; r++) {
    let sum = 0, best = -Infinity, sxy = 0;
    for (let i = 0; i < k; i++) { const h = sampleBinom(); hits[i] = h; sum += h; const z = (h - SESSION_SIZE * P0) / SD1; if (z > best) best = z; }
    const totZ = (sum - k * SESSION_SIZE * P0) / (SD1 * Math.sqrt(k));
    if (best >= 2) any2++;
    if (best >= 3) any3++;
    if (Math.abs(totZ) >= 1.96) tot2++;
    if (Math.abs(totZ) >= 3) tot3++;
    if (my) {
      if (best >= my.best) geBest++;
      if (Math.abs(totZ) >= my.tot) geTot++;
      if (my.trend != null && k >= 3) {
        const rbar = sum / k / SESSION_SIZE;
        sxy = 0; for (let i = 0; i < k; i++) sxy += (i + 1 - xbar) * (hits[i] / SESSION_SIZE - rbar);
        if (Math.abs(sxy / sxx / seSlope) >= my.trend) geTrend++;
      }
    }
  }
  return { runs, k, any2: any2 / runs, any3: any3 / runs, tot2: tot2 / runs, tot3: tot3 / runs, my,
    geBest: geBest / runs, geTot: geTot / runs, geTrend: geTrend / runs };
}
function showMc() {
  const m = rt.mc, out = $('#k-mc-out');
  if (!m || !out) return;
  const pc = (x) => fmtPct(x, x < 0.01 ? 2 : 1);
  out.innerHTML = `<p class="small" style="margin-top:10px"><b>${m.runs.toLocaleString('de-DE')} Zufallsserien mit je ${m.k} Sessions:</b></p>
    <table>
      <tr><td>mindestens eine Session ≥ +2σ</td><td>${pc(m.any2)}</td></tr>
      <tr><td>mindestens eine Session ≥ +3σ</td><td>${pc(m.any3)}</td></tr>
      <tr><td>Gesamt |z| ≥ 2σ</td><td>${pc(m.tot2)}</td></tr>
      <tr><td>Gesamt |z| ≥ 3σ</td><td>${pc(m.tot3)}</td></tr>
      ${m.my ? `
      <tr><td>beste Session ≥ deiner besten (${fmtZ(m.my.best)})</td><td>${pc(m.geBest)}</td></tr>
      <tr><td>Gesamt |z| ≥ deinem (${de(m.my.tot, 2)} σ)</td><td>${pc(m.geTot)}</td></tr>
      ${m.my.trend != null ? `<tr><td>Trend |z| ≥ deinem (${de(m.my.trend, 2)} σ)</td><td>${pc(m.geTrend)}</td></tr>` : ''}` : ''}
    </table>
    <p class="muted small">Ein Wert wie „beste Session ≥ +2σ in ${pc(m.any2)} der Fälle“ zeigt, wie häufig auffällige Einzelsessions schon durch Zufall entstehen.</p>`;
}

function genCheck() {
  const n = 100000, buf = new Uint8Array(n);
  for (let o = 0; o < n; o += 65536) crypto.getRandomValues(buf.subarray(o, Math.min(n, o + 65536))); // max. 64 KB pro Aufruf; derselbe Weg wie randInt4: Byte & 3
  const c = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) c[buf[i] & 3]++;
  const e = n / 4;
  const chi = c.reduce((a, x) => a + (x - e) ** 2 / e, 0);
  return { n, c, chi, p: chi2p3(chi) };
}
function showGen() {
  const g = rt.gen, out = $('#k-gen-out');
  if (!g || !out) return;
  out.innerHTML = `<table style="margin-top:10px"><tr><th>Farbe</th><th>Anzahl</th><th>Anteil</th></tr>
    ${COLORS.map((c, i) => `<tr><td>${c.name}</td><td>${g.c[i].toLocaleString('de-DE')}</td><td>${fmtPct(g.c[i] / g.n)}</td></tr>`).join('')}</table>
    <p class="small">Chi² = ${de(g.chi, 2)} (3 Freiheitsgrade), p = ${fmtP(g.p)} · ${g.p > 0.001 ? '✓ unauffällig' : '⚠ auffällig, bitte wiederholen'}</p>
    <p class="muted small">Bei einem fairen Generator ist p gleichverteilt. Werte unter 0,05 kommen also in 5 % der Prüfungen vor.</p>`;
}

// ---------- Tab: Daten ----------
function renderDaten() {
  const sessKeys = store.keys().filter((k) => k.startsWith('session:'));
  let trials = 0, bytes = 0;
  sessKeys.forEach((k) => { const raw = localStorage.getItem(KEY + k) || ''; bytes += raw.length; const s = JSON.parse(raw || '{}'); trials += (s.trials || []).length; });
  const log = store.get('audit', []).slice().reverse().slice(0, 300);
  view.innerHTML = `<h1>Daten</h1>${storageWarning()}
  <div class="card"><h3>Gespeichert auf diesem Gerät</h3>
    <p class="small">${state.series.length} Serie(n) · ${sessKeys.length} Session(s) · ${trials.toLocaleString('de-DE')} Durchgänge · ca. ${Math.round(storageBytes() / 1024)} KB von ~5.000 KB</p>
    <p class="small" id="d-persist">Dauerhafter Speicher: wird geprüft …</p>
    <p class="muted small">Die Daten liegen nur hier im Browser. Exportiere regelmäßig eine Sicherung.</p>
  </div>
  <div class="card"><h3>Export</h3>
    <div class="row"><button class="primary" id="d-json">Sicherung (JSON)</button><button id="d-csv">Tabelle (CSV)</button></div>
    <p class="muted small">JSON enthält alles und lässt sich wieder importieren. CSV enthält jeden Durchgang als Zeile (für Excel und Statistikprogramme).</p>
  </div>
  <div class="card"><h3>Import</h3>
    <input type="file" id="d-file" accept=".json,application/json">
    <p class="muted small">Ersetzt alle Daten auf diesem Gerät durch die Sicherung.</p>
  </div>
  <div class="card"><h3>Protokoll</h3>
    <div class="log">${log.length ? log.map((a) => `<div><span class="muted">${fmtDate(a.t)}</span> · <b>${esc(a.ev)}</b>${a.info ? ' · ' + esc(a.info) : ''}</div>`).join('') : '<div class="muted">leer</div>'}</div>
    <p class="muted small">Das Protokoll bleibt auch beim Zurücksetzen erhalten.</p>
  </div>
  <div class="card"><h3>Alles zurücksetzen</h3>
    <p class="muted small">Löscht alle Serien und Sessions auf diesem Gerät. Das widerspricht dem Studienprotokoll und wird im Protokoll vermerkt.</p>
    <button class="danger" id="d-reset">Alle Daten löschen</button>
  </div>`;
  if (navigator.storage && navigator.storage.persisted) {
    navigator.storage.persisted().then((p) => { const el = $('#d-persist'); if (el) el.textContent = 'Dauerhafter Speicher: ' + (p ? 'ja ✓' : 'nicht garantiert (Browser darf bei Platzmangel löschen)'); });
  } else { $('#d-persist').textContent = 'Dauerhafter Speicher: unbekannt'; }

  on('#d-json', 'click', exportJson);
  on('#d-csv', 'click', exportCsv);
  on('#d-file', 'change', importJson);
  on('#d-reset', 'click', () => {
    const t = prompt('Wirklich alle Daten löschen? Zum Bestätigen LÖSCHEN eingeben.');
    if (t !== 'LÖSCHEN') return;
    store.keys().filter((k) => k !== 'audit').forEach((k) => store.del(k));
    state = emptyState(); saveState();
    Object.assign(rt, { lastFinishedId: null, verlaufSeriesId: null, pcSim: null, mc: null });
    audit('Alle Daten zurückgesetzt');
    render();
  });
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
function exportJson() {
  const sessions = {};
  store.keys().filter((k) => k.startsWith('session:')).forEach((k) => { sessions[k.slice(8)] = store.get(k); });
  const data = { app: 'vierfeld', format: 1, exportedAt: new Date().toISOString(), state, sessions, audit: store.get('audit', []) };
  download(`vierfeld-sicherung-${stamp()}.json`, JSON.stringify(data), 'application/json');
  audit('Export JSON');
}
function exportCsv() {
  const rows = ['serie;session;durchgang;zeit;modus;ziel;wahl;treffer;reaktionszeit_ms;hash;salt;session_abgeschlossen'];
  state.series.forEach((series, si) => {
    seriesSessions(series).forEach((s) => {
      s.trials.forEach((t, i) => rows.push([si + 1, s.number, i + 1, new Date(Date.parse(s.startedAt) + t[0]).toISOString(), MODE_NAMES[t[1]], COLORS[t[2]].name, COLORS[t[3]].name,
        t[2] === t[3] ? 1 : 0, t[4], t[5] || '', t[6] || '', s.completedAt ? 1 : 0].join(';')));
    });
  });
  download(`vierfeld-daten-${stamp()}.csv`, '﻿' + rows.join('\r\n'), 'text/csv');
  audit('Export CSV');
}
function importJson(e) {
  const f = e.target.files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    let data;
    try { data = JSON.parse(reader.result); } catch (err) { alert('Datei ist kein gültiges JSON.'); return; }
    if (!data || data.app !== 'vierfeld' || !data.state || !data.sessions) { alert('Das ist keine Vierfeld-Sicherung.'); return; }
    const n = Object.keys(data.sessions).length;
    if (!confirm(`Sicherung vom ${fmtDate(data.exportedAt)} mit ${n} Session(s) importieren?\nAlle aktuellen Daten auf diesem Gerät werden ersetzt.`)) return;
    store.keys().forEach((k) => store.del(k));
    Object.entries(data.sessions).forEach(([id, s]) => store.set('session:' + id, s));
    store.set('audit', Array.isArray(data.audit) ? data.audit : []);
    state = data.state; saveState();
    Object.assign(rt, { running: false, sess: null, lastFinishedId: null, verlaufSeriesId: null, pcSim: null, mc: null });
    audit('Import', `${f.name} (${n} Sessions)`);
    render();
  };
  reader.readAsText(f);
}
async function download(name, text, mime) {
  const blob = new Blob([text], { type: mime });
  try {
    const file = new File([blob], name, { type: mime });
    if (/iPhone|iPad|Android/i.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      return;
    }
  } catch (err) { if (err && err.name === 'AbortError') return; }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ---------- Diagramme ----------
function prepCanvas(c) {
  const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = Number(c.getAttribute('height'));
  c.style.height = h + 'px';
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, W: w, H: h };
}
function drawZChart(c, { xmax, sets }) {
  if (!c) return;
  c.setAttribute('height', c.getAttribute('height') || 230);
  const { ctx, W, H } = prepCanvas(c);
  const L = 34, R = 10, T = 10, B = 24;
  let ymax = 3.5;
  sets.forEach((s) => s.pts.forEach(([, z]) => { ymax = Math.max(ymax, Math.abs(z) + 0.5); }));
  ymax = Math.ceil(ymax);
  xmax = Math.max(1, xmax);
  const X = (x) => (xmax === 1 ? (L + W - R) / 2 : L + (x - 1) / (xmax - 1) * (W - L - R));
  const Y = (z) => T + (ymax - z) / (2 * ymax) * (H - T - B);
  [[3, 'rgba(239,68,68,.13)'], [2, 'rgba(234,179,8,.13)'], [1, 'rgba(34,197,94,.16)']].forEach(([s, col]) => {
    ctx.fillStyle = col; ctx.fillRect(L, Y(s), W - L - R, Y(-s) - Y(s));
  });
  ctx.font = '11px system-ui, sans-serif'; ctx.fillStyle = '#94a3b8'; ctx.strokeStyle = '#334155'; ctx.lineWidth = 1;
  const step = ymax > 8 ? 2 : 1;
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let z = -ymax; z <= ymax; z += step) {
    ctx.beginPath(); ctx.moveTo(L, Y(z)); ctx.lineTo(W - R, Y(z));
    ctx.strokeStyle = z === 0 ? '#64748b' : '#1e293b'; ctx.stroke();
    ctx.fillText((z > 0 ? '+' : '') + z, L - 6, Y(z));
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const xstep = Math.ceil(xmax / 10);
  for (let x = 1; x <= xmax; x += xstep) ctx.fillText(String(x), X(x), H - B + 6);
  sets.forEach((s) => {
    ctx.strokeStyle = s.color; ctx.fillStyle = s.color;
    if (s.kind === 'line' && s.pts.length) {
      ctx.lineWidth = 2; ctx.setLineDash(s.dash || []);
      ctx.beginPath(); s.pts.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Y(z)) : ctx.moveTo(X(x), Y(z)))); ctx.stroke();
      ctx.setLineDash([]);
      s.pts.forEach(([x, z]) => { ctx.beginPath(); ctx.arc(X(x), Y(z), 2.5, 0, 7); ctx.fill(); });
    } else {
      s.pts.forEach(([x, z]) => { ctx.beginPath(); ctx.arc(X(x), Y(z), 4.5, 0, 7); ctx.fill(); });
    }
  });
}
function drawDevChart(c, trials) {
  if (!c) return;
  const { ctx, W, H } = prepCanvas(c);
  const L = 38, R = 20, T = 10, B = 22, n = SESSION_SIZE;
  const dev = [0];
  let h = 0;
  trials.forEach((t, i) => { if (t[2] === t[3]) h++; dev.push(h - (i + 1) * P0); });
  let ymax = 3 * Math.sqrt(n * P0 * Q0) + 4;
  dev.forEach((d) => { ymax = Math.max(ymax, Math.abs(d) + 4); });
  ymax = Math.ceil(ymax / 10) * 10;
  const X = (k) => L + k / n * (W - L - R);
  const Y = (d) => T + (ymax - d) / (2 * ymax) * (H - T - B);
  ctx.font = '11px system-ui, sans-serif'; ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let d = -ymax; d <= ymax; d += ymax / 2) {
    ctx.strokeStyle = d === 0 ? '#64748b' : '#1e293b'; ctx.beginPath(); ctx.moveTo(L, Y(d)); ctx.lineTo(W - R, Y(d)); ctx.stroke();
    ctx.fillText((d > 0 ? '+' : '') + Math.round(d), L - 6, Y(d));
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  [0, 250, 500, 750, 1000].forEach((k) => ctx.fillText(String(k), X(k), H - B + 5));
  [[2, '#eab308'], [3, '#ef4444']].forEach(([s, col]) => {
    ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
    [1, -1].forEach((sg) => {
      ctx.beginPath();
      for (let k = 0; k <= n; k += 10) { const y = Y(sg * s * Math.sqrt(k * P0 * Q0)); k ? ctx.lineTo(X(k), y) : ctx.moveTo(X(k), y); }
      ctx.stroke();
    });
  });
  ctx.setLineDash([]); ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
  ctx.beginPath(); dev.forEach((d, k) => (k ? ctx.lineTo(X(k), Y(d)) : ctx.moveTo(X(k), Y(d)))); ctx.stroke();
}

// ---------- Start ----------
let lastW = window.innerWidth, resizeT = null;
window.addEventListener('resize', () => { // nur bei Breitenänderung neu zeichnen (Tastatur/Adressleiste ignorieren)
  if (window.innerWidth === lastW) return;
  lastW = window.innerWidth;
  clearTimeout(resizeT);
  resizeT = setTimeout(() => { if (!rt.running && !(tab === 'test' && !currentSeries())) render(); }, 200);
});
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
render();
