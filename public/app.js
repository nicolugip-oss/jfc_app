// Jesus First Camp App – Frontend (ohne Build-Schritt, läuft direkt im Browser)

/* =========================================================
   Helfer
   ========================================================= */
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Raw(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const out = (v) => (v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : esc(v));
function html(strings, ...vals) {
  let s = strings[0];
  vals.forEach((v, i) => { s += out(v) + strings[i + 1]; });
  return raw(s);
}
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const set = (el, content) => { if (el) el.innerHTML = out(content); };
const go = (path) => { if (location.hash !== '#' + path) location.hash = path; else route(); };

const S = { me: null, config: null, game: null, offset: 0, socket: null, view: null, routeId: 0, demo: null };
// Demo-Version (GitHub Pages): Server läuft im Browser, siehe demo/main.js
const DEMO = !!window.JFC_DEMO;
const now = () => Date.now() + S.offset;
const isAdmin = () => S.me?.user.role === 'admin';

async function api(method, url, body, { onProgress } = {}) {
  if (S.demo) {
    try {
      onProgress?.(1);
      return await S.demo.api(method, url, body);
    } catch (e) {
      if (e.status === 401 && S.me && !url.endsWith('/login')) { S.me = null; go('/login'); }
      throw e;
    }
  }
  if (onProgress && body instanceof FormData) return xhrUpload(method, url, body, onProgress);
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(url, opts); } catch { throw new Error('Keine Verbindung – bist du online?'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && S.me && !url.endsWith('/login')) { S.me = null; go('/login'); }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Fehler'), { code: data.code, status: res.status });
  return data;
}

// Upload mit Fortschritt (für Videos) – fetch kann das nicht
function xhrUpload(method, url, body, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(method, url);
    x.withCredentials = true;
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onerror = () => reject(new Error('Verbindung unterbrochen – bitte nochmals versuchen'));
    x.ontimeout = x.onerror;
    x.onload = () => {
      let data = {};
      try { data = JSON.parse(x.responseText); } catch {}
      if (x.status === 401 && S.me) { S.me = null; go('/login'); }
      if (x.status >= 200 && x.status < 300) resolve(data);
      else reject(Object.assign(new Error(data.error || (x.status === 413 ? 'Datei ist zu gross' : 'Fehler')), { code: data.code, status: x.status }));
    };
    x.send(body);
  });
}

function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), type === 'error' ? 4200 : 2800);
}
const fail = (e) => toast(e.message || String(e), 'error');

// Formular-Button während Request sperren
async function busy(btn, fn) {
  if (btn?.disabled) return;
  if (btn) btn.disabled = true;
  try { return await fn(); } catch (e) { fail(e); } finally { if (btn) btn.disabled = false; }
}

const fmtDate = (ts) => new Date(ts).toLocaleString('de-CH', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const toLocalInput = (ts) => { if (!ts) return ''; const d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const medal = (i) => ['🥇', '🥈', '🥉'][i] || String(i + 1);
const vibrate = (p) => { try { navigator.vibrate?.(p); } catch {} };

// Bilder vor dem Upload verkleinern (spart Datenvolumen im Camp-WLAN)
async function shrinkImage(file, max = 1600, quality = 0.85) {
  try {
    if (file.type === 'image/gif') return file;
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

const isVideoFile = (f) => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm)$/i.test(f.name || '');
const mb = (bytes) => `${Math.round(bytes / 1024 / 1024)} MB`;

// Vorschaubild für ein Video (erstes Bild nach ~1 s); klappt das nicht, ein schlichtes ▶-Bild
async function videoPoster(file, max = 480) {
  const draw = (src) => {
    const c = document.createElement('canvas');
    const w = src?.videoWidth || 16, h = src?.videoHeight || 9;
    const scale = Math.min(1, max / Math.max(w, h));
    c.width = Math.max(1, Math.round((src ? w : max) * (src ? scale : 1)));
    c.height = Math.max(1, Math.round((src ? h : max * 9 / 16) * (src ? scale : 1)));
    const g = c.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, c.width, c.height);
    if (src) g.drawImage(src, 0, 0, c.width, c.height);
    else {
      g.fillStyle = '#fff';
      g.beginPath();
      const cx = c.width / 2, cy = c.height / 2, r = c.height * 0.18;
      g.moveTo(cx - r * 0.7, cy - r); g.lineTo(cx + r, cy); g.lineTo(cx - r * 0.7, cy + r);
      g.fill();
    }
    return new Promise((r) => c.toBlob((b) => r(new File([b], 'video-vorschau.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.78));
  };
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;
    await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = no; setTimeout(no, 8000); });
    v.currentTime = Math.min(1, (v.duration || 2) / 2);
    await new Promise((ok, no) => { v.onseeked = ok; v.onerror = no; setTimeout(no, 8000); });
    return await draw(v);
  } catch {
    return draw(null);
  } finally { URL.revokeObjectURL(url); }
}

// Fotos verkleinern, Videos unverändert + Vorschaubild → FormData (photos[i] gehört zu thumbs[i])
async function addMedia(fd, files, status) {
  const max = (S.config?.maxUploadMb || 200) * 1024 * 1024;
  for (const f of files) {
    if (isVideoFile(f)) {
      if (f.size > max) throw new Error(`Das Video ist ${mb(f.size)} gross (max. ${mb(max)}). Tipp: kürzer oder in 1080p statt 4K filmen.`);
      if (status) status.textContent = 'Bereite Video vor …';
      fd.append('photos', f);
      fd.append('thumbs', await videoPoster(f));
    } else {
      fd.append('photos', await shrinkImage(f));
      fd.append('thumbs', await shrinkImage(f, 480, 0.75));
    }
  }
}
const progressText = (files) => (p) => {
  const big = [...files].some(isVideoFile);
  return `Lade hoch … ${big || p < 1 ? `${Math.round(p * 100)} %` : ''}${big && p < 1 ? ' – App bitte offen lassen' : ''}`;
};

// Bild gross anzeigen – mit Blättern (Wischen / Pfeiltasten) innerhalb eines [data-lb]-Bereichs
document.addEventListener('click', (e) => {
  const img = e.target.closest('img[data-full]');
  if (!img) return;
  const group = img.closest('[data-lb]');
  const imgs = group ? $$('img[data-full]', group) : [img];
  openLightbox(imgs.map((i) => ({
    full: i.dataset.full, cap: i.dataset.cap || '', sub: i.dataset.sub || '', id: i.dataset.photoId, kind: i.dataset.kind || 'photo', mine: i.dataset.mine === '1',
    video: i.dataset.video === '1', poster: i.getAttribute('src'),
  })), imgs.indexOf(img));
});

// opts.footer(item) → HTML unter dem Bild, opts.onFooter(event, item, redraw) → Klicks darin
function openLightbox(items, index, opts = {}) {
  let i = index;
  const box = document.createElement('div');
  box.className = 'lightbox';
  const show = () => {
    const it = items[i];
    box.classList.toggle('is-video', !!it.video);
    box.innerHTML = out(html`
      <div class="lb-img">${it.video
        ? html`<video src="${it.full}" poster="${it.poster}" controls playsinline preload="metadata"></video>`
        : html`<img src="${it.full}" alt="">`}</div>
      ${items.length > 1 ? html`<button class="lb-nav lb-prev" data-nav="-1" aria-label="Zurück">‹</button><button class="lb-nav lb-next" data-nav="1" aria-label="Weiter">›</button>` : ''}
      ${opts.footer ? html`<div class="lb-foot">${opts.footer(it)}</div>` : ''}
      <div class="lb-bar">
        <div class="lb-cap">${it.cap ? html`<b>${it.cap}</b>` : ''}${it.sub ? html`<span class="muted small">${it.sub}</span>` : ''}${items.length > 1 ? html`<div class="muted small">${i + 1} / ${items.length}</div>` : ''}</div>
        ${(isAdmin() || it.mine) && it.id ? html`<button class="btn sm danger" data-lbdel>Löschen</button>` : ''}
        <button class="btn sm" data-lbclose>Schliessen</button>
      </div>`);
  };
  const move = (d) => { if (items.length > 1) { i = (i + d + items.length) % items.length; show(); } };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') move(-1);
    if (e.key === 'ArrowRight') move(1);
  };
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey); S.view?.onLightboxClosed?.(); };
  box.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-nav]');
    if (nav) return move(Number(nav.dataset.nav));
    if (opts.onFooter && e.target.closest('.lb-foot')) {
      return opts.onFooter(e, items[i], () => { const f = $('.lb-foot', box); if (f) set(f, opts.footer(items[i])); });
    }
    const del = e.target.closest('[data-lbdel]');
    if (del) {
      const what = items[i].video ? 'Video' : 'Foto';
      if (!confirm(isAdmin() ? `Dieses ${what} für alle löschen?` : `Dein ${what} löschen?`)) return;
      return busy(del, async () => {
        // Challenge-Fotos → /api/photos, Fotos ohne Challenge (ICF Youth, Schnappschüsse) → /api/gallery
        await api('DELETE', items[i].kind === 'photo' ? `/api/photos/${items[i].id}` : `/api/gallery/${items[i].id}`);
        toast(`${what} gelöscht`);
        items.splice(i, 1);
        if (!items.length) return close();
        i = Math.min(i, items.length - 1);
        show();
      });
    }
    if (e.target.closest('[data-lbclose]') || e.target.classList.contains('lb-img')) close();
  });
  let x0 = null;
  // Wischen zum Blättern – nicht auf dem Video (dort wird gespult)
  box.addEventListener('touchstart', (e) => { x0 = e.target.closest('video') ? null : e.touches[0].clientX; }, { passive: true });
  box.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 50) move(dx < 0 ? 1 : -1);
  });
  document.addEventListener('keydown', onKey);
  show();
  document.body.append(box);
}

function modal(content) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal card">${out(content)}</div>`;
  bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-close]')) bg.remove(); });
  document.body.append(bg);
  return bg;
}

/* =========================================================
   Router & Layout
   ========================================================= */
const routes = [
  { path: '/login', view: viewLogin, public: true, bare: true },
  { path: '/registrieren', view: viewRegister, public: true, bare: true },
  { path: '/passwort-vergessen', view: viewForgot, public: true, bare: true },
  { path: '/bestaetigen', view: viewVerify, any: true, bare: true },
  { path: '/passwort-neu', view: viewReset, any: true, bare: true },
  { path: '/', view: viewHome, tab: 'home' },
  { path: '/challenges', view: viewChallenges, tab: 'challenges' },
  { path: '/galerie', view: viewGallery, tab: 'challenges' },
  { path: '/ankuendigungen', view: viewAnnouncements, tab: 'home' },
  { path: '/admin/ankuendigungen', view: viewAnnouncementsAdmin, admin: true, tab: 'admin' },
  { path: '/challenges/:id', view: viewChallenge, tab: 'challenges' },
  { path: '/spiel', view: viewGame, tab: 'spiel' },
  { path: '/rangliste', view: viewLeaderboard, tab: 'rangliste' },
  { path: '/admin', view: viewAdmin, admin: true, tab: 'admin' },
  { path: '/admin/challenge/neu', view: viewChallengeEdit, admin: true, tab: 'admin' },
  { path: '/admin/challenge/:id', view: viewChallengeEdit, admin: true, tab: 'admin' },
  { path: '/admin/bewerten', view: viewReview, admin: true, tab: 'admin' },
  { path: '/admin/punkte', view: viewPoints, admin: true, tab: 'admin' },
  { path: '/admin/gruppen', view: viewGroups, admin: true, tab: 'admin' },
  { path: '/beamer', view: viewBeamer, bare: true, wide: true },
  { path: '/admin/qr', view: viewQrAdmin, admin: true, tab: 'admin' },
  { path: '/qr', view: viewQrScreen, bare: true, wide: true },
];

function matchPath(pattern, path) {
  const a = pattern.split('/'), b = path.split('?')[0].split('/');
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

async function route() {
  const path = location.hash.slice(1) || '/';
  let r, params;
  for (const x of routes) { params = matchPath(x.path, path); if (params) { r = x; break; } }
  if (!r) return go('/');
  params.query = new URLSearchParams(path.split('?')[1] || '');
  if (!r.public && !r.any && !S.me) return go('/login');
  if (r.public && S.me) return go('/');
  if (r.admin && !isAdmin()) return go('/');
  S.view?.destroy?.();
  S.view = null;
  const id = ++S.routeId;
  const main = shell(r);
  window.scrollTo(0, 0);
  try {
    const ctl = (await r.view(main, params)) || {};
    if (id === S.routeId) S.view = ctl; else ctl.destroy?.();
  } catch (e) {
    if (id === S.routeId) set(main, html`<div class="empty"><div class="big">😕</div>${e.message}</div>`);
  }
}

function shell(r) {
  const app = $('#app');
  if (r.bare) {
    app.innerHTML = `<main id="main" class="bare ${r.wide ? 'wide' : ''}"></main>`;
    return $('#main');
  }
  const tabs = [
    ['home', '/', '🏠', 'Home'],
    ['challenges', '/challenges', '📸', 'Challenges'],
    ['spiel', '/spiel', '🔤', isAdmin() ? 'Spiel' : 'Stadt Land Youth'],
    ['rangliste', '/rangliste', '🏆', 'Rangliste'],
    ...(isAdmin() ? [['admin', '/admin', '🛠️', 'Admin']] : []),
  ];
  app.innerHTML = out(html`
    <header class="topbar">
      <a class="logo" href="#/"><img src="logo-96.png" alt="JFC"><span>Jesus First Camp</span></a>
      <div class="grow"></div>
      <span class="group-chip">${isAdmin() ? '🛠️ Admin' : S.me.group ? `👥 ${S.me.group.name}` : 'Keine Smallgroup'}</span>
      ${DEMO ? html`<button class="demo-chip" data-demo-menu>DEMO</button>` : html`<span class="conn ${S.socket?.connected ? '' : 'off'}" id="conn" title="Live-Verbindung"></span>`}
    </header>
    <main id="main"></main>
    <nav class="tabbar">
      ${tabs.map(([key, href, ic, label]) => html`<a href="#${href}" class="${r.tab === key ? 'active' : ''}" data-tab="${key}"><span class="ic">${ic}</span>${label}</a>`)}
    </nav>`);
  updateLiveDot();
  return $('#main');
}

function updateLiveDot() {
  const a = $('.tabbar a[data-tab="spiel"]');
  if (!a) return;
  const live = !!S.game?.game;
  let dot = $('.live', a);
  if (live && !dot) { dot = document.createElement('i'); dot.className = 'live'; a.append(dot); }
  if (!live && dot) dot.remove();
}

/* =========================================================
   Echtzeit-Verbindung
   ========================================================= */
function connectSocket() {
  if (S.socket) return;
  S.socket = S.demo ? S.demo.socket() : io({ transports: ['websocket', 'polling'] });
  const conn = (on) => $('#conn')?.classList.toggle('off', !on);
  let wasConnected = false;
  S.socket.on('connect', () => {
    conn(true);
    // Nach Funkloch/Standby: alles nachladen, was in der Zwischenzeit passiert ist
    if (wasConnected) queueRefresh(REFRESH_TOPICS);
    wasConnected = true;
  });
  S.socket.on('disconnect', () => conn(false));
  S.socket.on('game:state', (s) => {
    S.offset = s.serverNow - Date.now();
    S.game = s;
    updateLiveDot();
    S.view?.onGame?.(s);
  });
  S.socket.on('game:answer', (p) => S.view?.onAnswer?.(p));
  S.socket.on('game:stopped', (p) => {
    vibrate([200, 80, 200]);
    S.view?.onStopped?.(p);
    if (!S.view?.onStopped && S.game?.joined) toast(`🛑 STOPP! ${p.by ? p.by + ' war am schnellsten' : 'Runde vorbei'}`);
  });
  S.socket.on('refresh', (topic) => queueRefresh([topic]));
  S.socket.on('submission:rated', (p) => {
    vibrate(120);
    toast(`✅ ${p.title}: ${signed(p.points)} Punkte für eure Smallgroup`, 'ok');
  });
  // Jemand aus der eigenen Smallgroup hat Antworten gespeichert → offene Challenge-Seite aktualisieren
  S.socket.on('answers:saved', (p) => {
    if (p.userId === S.me?.user.id) return;
    if (location.hash === `#/challenges/${p.challengeId}`) {
      toast(`✍️ ${p.by} hat eure Antworten gespeichert`);
      S.view?.onRefresh?.('answers');
    }
  });
  S.socket.on('vote:saved', (p) => S.view?.onVote?.(p));
  S.socket.on('announcement:new', (p) => {
    if (p.userId === S.me?.user.id) return;
    toast(`${p.kind === 'event' ? '⚡ Quick-Event' : p.kind === 'challenge' ? '📸' : '📢'}: ${p.title}`);
  });
  S.socket.on('photo:new', (p) => {
    if (!p?.groupName || p.userId === S.me?.user.id) return;
    // "Foto", "Video" oder gemischt "Dateien"
    const word = p.videos === p.count ? (p.count > 1 ? 'Videos' : 'Video') : p.videos ? 'Fotos/Videos' : (p.count > 1 ? 'Fotos' : 'Foto');
    const neu = p.count > 1 ? `${p.count} neue ${word}` : `${word === 'Video' ? 'neues Video' : 'neues Foto'}`;
    if (p.official) toast(`⭐ ${neu[0].toUpperCase() + neu.slice(1)} vom ICF Youth${p.caption ? `: ${p.caption}` : ''}`);
    else if (p.snapshot) toast(`📸 ${p.by}${p.groupName !== p.by ? ` (${p.groupName})` : ''} hat ${p.count > 1 ? `${p.count} ${word}` : word === 'Video' ? 'ein Video' : 'ein Foto'} geteilt${p.caption ? `: ${p.caption}` : ''}`);
    else toast(`${p.videos ? '🎬' : '📷'} ${p.groupName}: ${neu} bei «${p.challengeTitle}»`);
  });
}
// Neu laden bündeln: kurz zufällig warten (damit nicht alle 170 Handys in derselben Millisekunde anfragen),
// und solange die App im Hintergrund ist, gar nicht – erst beim Zurückkommen.
const REFRESH_TOPICS = ['announcements', 'challenges', 'submissions', 'gallery', 'points', 'groups'];
const refreshQueue = new Set();
let refreshTimer = null;
function queueRefresh(topics) {
  topics.forEach((t) => refreshQueue.add(t));
  if (document.hidden || refreshTimer) return;
  refreshTimer = setTimeout(flushRefresh, 150 + Math.random() * 1200);
}
function flushRefresh() {
  refreshTimer = null;
  if (document.hidden) return;
  const topics = [...refreshQueue];
  refreshQueue.clear();
  // Pro Ansicht reicht ein Neuladen: aufhören, sobald die Ansicht auf ein Thema reagiert hat
  for (const t of topics) { if (S.view?.onRefresh?.(t)) break; }
}
let hiddenSince = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenSince = Date.now(); return; }
  // Länger weg gewesen (Handy gesperrt)? Dann sicherheitshalber alles nachladen
  if (hiddenSince && Date.now() - hiddenSince > 60_000) REFRESH_TOPICS.forEach((t) => refreshQueue.add(t));
  if (refreshQueue.size && !refreshTimer) refreshTimer = setTimeout(flushRefresh, 100);
});

function disconnectSocket() {
  S.socket?.disconnect();
  S.socket = null;
  S.game = null;
}

/* =========================================================
   Login & Registrierung
   ========================================================= */
const brandHtml = () => html`
  <div class="brand"><img src="logo.png" alt="JFC Logo"><div><b>Jesus<br>First Camp</b><small>ICF Youth Zürich · 26/27</small></div></div>`;
const authPage = (content) => html`<div class="auth-wrap"><div class="auth">${brandHtml()}${content}${installHint()}</div></div>`;

// App installieren: Android/Chrome bietet einen Knopf an, beim iPhone geht es über «Teilen»
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installEvt = e; $$('[data-install]').forEach((b) => b.hidden = false); });
window.addEventListener('appinstalled', () => { S.installEvt = null; $$('.install-hint').forEach((el) => el.remove()); });
function installHint() {
  if (isStandalone()) return '';
  if (!isIOS() && !S.installEvt && !/Android/i.test(navigator.userAgent)) return ''; // Computer: kein Hinweis
  if (isIOS()) return html`<div class="card install-hint small"><span>📲 <b>Als App installieren:</b> In Safari unten auf <b>Teilen</b> ⬆︎ tippen → <b>«Zum Home-Bildschirm»</b>. Nur so bekommst du Push-Benachrichtigungen.</span></div>`;
  return html`<div class="card install-hint small"><span>📲 Installiere die App auf deinem Startbildschirm (Chrome-Menü ⋮ → «App installieren») – mit Push-Benachrichtigungen.</span>
    <button class="btn sm primary" data-install ${S.installEvt ? '' : 'hidden'}>Installieren</button></div>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-install]');
  if (!b || !S.installEvt) return;
  S.installEvt.prompt();
  const { outcome } = await S.installEvt.userChoice.catch(() => ({}));
  if (outcome === 'accepted') { S.installEvt = null; b.closest('.install-hint')?.remove(); }
});

async function refreshMe() {
  const me = await api('GET', '/api/me');
  S.me = me.user ? me : null;
  return S.me;
}

async function viewLogin(main) {
  set(main, authPage(html`
    <form class="card" id="f">
      <h2>Einloggen</h2>
      <label class="field"><span>E-Mail</span><input class="input" name="email" type="text" inputmode="email" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
      <label class="field"><span>Passwort</span><input class="input" name="password" type="password" autocomplete="current-password" required></label>
      <div data-msg></div>
      <button class="btn primary block big">Los geht's</button>
      <p class="center small" style="margin:14px 0 0"><a href="#/passwort-vergessen">Passwort vergessen?</a></p>
    </form>
    <p class="center muted" style="margin-top:18px">Noch kein Konto? <a href="#/registrieren">Jetzt registrieren</a></p>
    ${DEMO ? html`
      <div class="card demo-card section">
        <h3>🧪 Demo-Version</h3>
        <p class="small muted">Alles läuft nur auf diesem Handy – keine echten Daten, keine Mails. Zwei Bot-Smallgroups spielen mit.</p>
        <div class="row"><button class="btn primary grow" data-demo-as="user">Als Teilnehmer:in</button><button class="btn grow" data-demo-as="admin">Als Admin</button></div>
        <p class="small muted" style="margin:10px 0 0">Logins: <b>lea@demo.ch</b> / demo1234 · Admin: <b>admin</b> / admin. Oder oben neu registrieren (ohne Mail-Bestätigung).</p>
      </div>` : ''}`));
  $$('[data-demo-as]', main).forEach((b) => (b.onclick = () => demoSwitch(b.dataset.demoAs)));
  const form = $('#f', main);
  form.onsubmit = (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const msg = $('[data-msg]', main);
    set(msg, '');
    busy(e.submitter, async () => {
      try {
        await api('POST', '/api/login', f);
      } catch (err) {
        if (err.code === 'unverified') return showResend(msg, f.email, err.message);
        throw err;
      }
      await afterLogin();
    });
  };
}

function showResend(el, email, message) {
  set(el, html`<div class="notice" style="margin-bottom:12px">${message}
    <div style="margin-top:10px"><button type="button" class="btn sm" data-resend>Bestätigungs-Mail nochmals senden</button></div></div>`);
  const b = $('[data-resend]', el);
  b.onclick = () => busy(b, async () => {
    await api('POST', '/api/resend', { email });
    toast('Mail ist unterwegs – schau auch im Spam-Ordner nach.', 'ok');
  });
}

async function afterLogin() {
  await refreshMe();
  disconnectSocket();
  connectSocket();
  syncPush();
  go('/');
}

// none: auch «Ohne Smallgroup» anbieten (Registrierung)
function groupPicker(mode = 'join', { none = false } = {}) {
  return html`
    <div class="seg" data-seg>
      <button type="button" data-mode="join" class="${mode === 'join' ? 'on' : ''}">${none ? 'Beitreten' : 'Smallgroup beitreten'}</button>
      <button type="button" data-mode="create" class="${mode === 'create' ? 'on' : ''}">Neue erstellen</button>
      ${none ? html`<button type="button" data-mode="none" class="${mode === 'none' ? 'on' : ''}">Ohne</button>` : ''}
    </div>
    <input type="hidden" name="groupMode" value="${mode}">
    <label class="field" data-for="join"><span>Code deiner Smallgroup</span>
      <input class="input code-input" name="groupCode" maxlength="5" placeholder="K7P2Q" autocomplete="off" autocapitalize="characters"></label>
    <label class="field hidden" data-for="create"><span>Name eurer Smallgroup</span>
      <input class="input" name="groupName" maxlength="40" placeholder="z.B. Die Löwen von Juda"></label>
    <p class="small muted" data-hint></p>`;
}
function bindGroupPicker(root) {
  const apply = (mode) => {
    $$('[data-seg] button', root).forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    $('[name=groupMode]', root).value = mode;
    $('[data-for=join]', root).classList.toggle('hidden', mode !== 'join');
    $('[data-for=create]', root).classList.toggle('hidden', mode !== 'create');
    $('[data-hint]', root).textContent = mode === 'join'
      ? 'Am einfachsten: Lass dir von deiner Smallgroup den Einladungslink schicken. Oder gib hier den Code ein.'
      : mode === 'none' ? 'Du spielst ohne Smallgroup, z.B. in der Open Lobby von Stadt Land Youth. Beitreten kannst du später auf der Startseite.'
      : 'Nur EINE Person pro Smallgroup erstellt die Gruppe und lädt danach alle anderen mit einem Link ein.';
  };
  $$('[data-seg] button', root).forEach((b) => (b.onclick = () => apply(b.dataset.mode)));
  apply($('[name=groupMode]', root).value);
}

async function viewRegister(main, { query }) {
  // Einladungslink: /einladung/CODE → #/registrieren?code=CODE
  const code = (query.get('code') || '').trim().toUpperCase();
  const inviteName = code ? await api('GET', `/api/invite/${encodeURIComponent(code)}`).then((r) => r.name).catch(() => null) : null;
  set(main, authPage(html`
    <form class="card" id="f">
      <h2>Registrieren</h2>
      ${inviteName ? html`<div class="notice invite"><span class="ic">👥</span><div>Du wurdest in die Smallgroup <b>${inviteName}</b> eingeladen.</div></div>`
        : code ? html`<div class="notice error" style="margin-bottom:14px">Dieser Einladungslink ist ungültig. Frag deine Smallgroup nach einem neuen.</div>` : ''}
      ${S.config.registrationCode ? html`<label class="field"><span>Camp-Code (bekommst du vor Ort)</span><input class="input" name="regCode" required autocomplete="off"></label>` : ''}
      <label class="field"><span>Dein Name</span><input class="input" name="displayName" maxlength="40" required placeholder="Vorname + Initial, z.B. Lea M." autocomplete="name"></label>
      <label class="field"><span>E-Mail</span><input class="input" name="email" type="email" maxlength="120" required autocapitalize="none" spellcheck="false" autocomplete="email"></label>
      <label class="field"><span>Passwort (mind. 8 Zeichen)</span><input class="input" name="password" type="password" minlength="8" required autocomplete="new-password"></label>
      ${inviteName ? html`<input type="hidden" name="groupMode" value="join"><input type="hidden" name="groupCode" value="${code}">`
        : html`<h3 style="margin-top:18px">Deine Smallgroup</h3>${groupPicker('join', { none: true })}`}
      <div data-msg></div>
      <button class="btn primary block big">Konto erstellen</button>
    </form>
    <p class="center muted" style="margin-top:18px">Schon ein Konto? <a href="#/login">Einloggen</a></p>`));
  const form = $('#f', main);
  if (!inviteName) bindGroupPicker(form);
  form.onsubmit = (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const msg = $('[data-msg]', main);
    set(msg, '');
    busy(e.submitter, async () => {
      let res;
      try {
        res = await api('POST', '/api/register', f);
      } catch (err) {
        if (err.code === 'unverified') return showResend(msg, f.email, err.message);
        throw err;
      }
      if (!res.verify) {
        await afterLogin();
        if (f.groupMode === 'create') showGroupCode();
        return;
      }
      showCheckMail(main, res.email, res.mailError);
    });
  };
}

function showCheckMail(main, email, mailError) {
  set(main, authPage(html`
    <div class="card center">
      <div style="font-size:46px">📬</div>
      <h2>Check deine Mails!</h2>
      ${mailError ? html`<div class="notice error" style="margin-bottom:12px">Die Mail konnte gerade nicht gesendet werden. Versuch es mit dem Button unten nochmals.</div>` : ''}
      <p>Wir haben eine Mail an <b>${email}</b> geschickt. Klick auf den Link darin, dann ist dein Konto aktiv.</p>
      <p class="small muted">Nichts bekommen? Schau im Spam-Ordner nach.</p>
      <button class="btn block" data-resend>Mail nochmals senden</button>
    </div>
    <p class="center muted" style="margin-top:18px"><a href="#/login">Zum Login</a></p>`));
  window.scrollTo(0, 0);
  const b = $('[data-resend]', main);
  b.onclick = () => busy(b, async () => {
    await api('POST', '/api/resend', { email });
    toast('Mail ist unterwegs ✔', 'ok');
  });
}

async function viewVerify(main, { query }) {
  set(main, authPage(html`<div class="card center" data-box><p>Einen Moment …</p></div>`));
  try {
    await api('POST', '/api/verify', { token: query.get('token') || '' });
    await afterLogin();
    toast('E-Mail bestätigt – willkommen! 🎉', 'ok');
    if (S.me?.group?.isCreator && S.me.group.members.length <= 1) showGroupCode();
  } catch (e) {
    set($('[data-box]', main), html`<div style="font-size:40px">😕</div><p>${e.message}</p><a class="btn primary block" href="#/login">Zum Login</a>`);
  }
}

async function viewForgot(main) {
  set(main, authPage(html`
    <form class="card" id="f">
      <h2>Passwort vergessen</h2>
      <p class="small muted">Gib deine E-Mail ein. Wir schicken dir einen Link, mit dem du ein neues Passwort festlegen kannst.</p>
      <label class="field"><span>E-Mail</span><input class="input" name="email" type="email" required autocapitalize="none" spellcheck="false" autocomplete="email"></label>
      <button class="btn primary block big">Link senden</button>
    </form>
    <p class="center muted" style="margin-top:18px"><a href="#/login">Zurück zum Login</a></p>`));
  const form = $('#f', main);
  form.onsubmit = (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    busy(e.submitter, async () => {
      await api('POST', '/api/forgot', f);
      set(form, html`<div class="center"><div style="font-size:46px">📬</div><h2>Check deine Mails!</h2>
        <p>Falls es ein Konto mit <b>${f.email}</b> gibt, ist jetzt ein Link unterwegs. Er ist 2 Stunden gültig.</p>
        <p class="small muted" style="margin:0">Nichts bekommen? Schau im Spam-Ordner nach.</p></div>`);
    });
  };
}

async function viewReset(main, { query }) {
  set(main, authPage(html`
    <form class="card" id="f">
      <h2>Neues Passwort</h2>
      <label class="field"><span>Neues Passwort (mind. 8 Zeichen)</span><input class="input" name="password" type="password" minlength="8" required autocomplete="new-password"></label>
      <label class="check small" style="margin:-4px 0 14px"><input type="checkbox" data-show> Passwort anzeigen</label>
      <button class="btn primary block big">Speichern</button>
    </form>`));
  const form = $('#f', main);
  const pw = form.elements.namedItem('password');
  $('[data-show]', main).onchange = (e) => { pw.type = e.target.checked ? 'text' : 'password'; };
  form.onsubmit = (e) => {
    e.preventDefault();
    busy(e.submitter, async () => {
      await api('POST', '/api/reset', { token: query.get('token') || '', password: pw.value });
      await afterLogin();
      toast('Passwort geändert ✔', 'ok');
    });
  };
}

const inviteLink = (g) => (DEMO ? `${location.href.split('#')[0]}#/registrieren?code=${g.code}` : `${location.origin}/einladung/${g.code}`);

function showGroupCode() {
  const g = S.me?.group;
  if (!g) return;
  const m = modal(html`
    <h2>Smallgroup «${g.name}» ist bereit 🎉</h2>
    <p>Lade jetzt deine Smallgroup ein: Wer den Link öffnet und sich registriert, landet direkt in eurer Gruppe.</p>
    <div class="card center" style="margin:12px 0"><div class="small muted">Code (falls jemand ihn eintippen will)</div><div class="join-code">${g.code}</div></div>
    <div class="row"><button class="btn primary grow" data-share>📨 Einladen</button><button class="btn grow" data-invite-qr>▦ QR-Code</button><button class="btn grow" data-close>Später</button></div>`);
  $('[data-share]', m).onclick = () => shareCode(g);
  $('[data-invite-qr]', m).onclick = () => { m.remove(); inviteQr(g); };
}
// QR-Code zum Einladen: Handy hinhalten, die anderen scannen und landen direkt in der Smallgroup
async function inviteQr(g) {
  const m = modal(html`
    <h2 class="center">👥 ${g.name}</h2>
    <p class="small muted center" style="margin-top:-4px">Mit der Handykamera scannen → registrieren → ihr seid in derselben Smallgroup.</p>
    <div class="qr-box" data-qr></div>
    <div class="center"><div class="small muted">oder Code eingeben</div><div class="join-code">${g.code}</div></div>
    <div class="row" style="margin-top:14px"><button class="btn primary grow" data-share>📨 Link teilen</button><button class="btn grow" data-close>Schliessen</button></div>`);
  $('[data-share]', m).onclick = () => shareCode(g);
  set($('[data-qr]', m), raw(await qrSvg(inviteLink(g))));
}

/* ---------- QR-Codes ---------- */
// Adresse der App (ohne #…): in der echten App APP_URL/DOMAIN aus der .env, sonst die aktuelle Seite
const appLink = () => (S.config?.appUrl || location.href.split('#')[0].replace(/index\.html$/, ''));
let qrLib = null;
function loadQrLib() {
  qrLib ||= new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = 'vendor/qrcode.js';
    sc.onload = () => resolve(window.qrcode);
    sc.onerror = () => { qrLib = null; reject(new Error('QR-Code konnte nicht geladen werden')); };
    document.head.append(sc);
  });
  return qrLib;
}
/** QR-Code als SVG (schwarz auf weiss, skaliert mit dem Container). */
async function qrSvg(text, { margin = 2, level = 'M' } = {}) {
  const qrcode = await loadQrLib();
  const q = qrcode(0, level);
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + margin},${r + margin}h1v1h-1z`;
  const size = n + margin * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR-Code: ${esc(text)}"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
const installSteps = () => html`
  <div class="steps">
    <div><b>📱 iPhone</b><ol><li>Code mit der Kamera scannen, in <b>Safari</b> öffnen</li><li><b>Teilen</b> ⬆︎ → <b>«Zum Home-Bildschirm»</b></li><li>App vom Home-Bildschirm öffnen, registrieren, Mitteilungen erlauben</li></ol></div>
    <div><b>🤖 Android</b><ol><li>Code scannen, in <b>Chrome</b> öffnen</li><li><b>«App installieren»</b> (oder Menü ⋮ → «Zum Startbildschirm hinzufügen»)</li><li>App öffnen, registrieren, Benachrichtigungen erlauben</li></ol></div>
  </div>`;

// Admin: Plakat zum Ausdrucken (A4) + Beamer-Ansicht
async function viewQrAdmin(main) {
  const link = appLink();
  set(main, html`
    <a href="#/admin" class="small no-print">← Admin</a>
    <h1 class="no-print" style="margin-top:12px">QR-Code & Plakat</h1>
    <p class="small muted no-print">Wer den Code scannt, landet auf der App und kann sie zum Home-Bildschirm hinzufügen. Hänge das Plakat beim Eingang und am Info-Point auf oder zeig den Code am ersten Abend auf der Leinwand.</p>
    ${!S.config?.appUrl && !DEMO ? html`<div class="notice error no-print" style="margin-bottom:12px">⚠️ APP_URL ist in der .env nicht gesetzt – der Code zeigt auf <b>${link}</b>.</div>` : ''}
    <div class="row no-print" style="gap:8px;margin-bottom:14px;flex-wrap:wrap">
      <button class="btn primary" data-print>🖨️ Plakat drucken</button>
      <a class="btn" href="#/qr" target="_blank">📽️ Auf den Beamer</a>
      <button class="btn" data-png>⬇️ QR als Bild</button>
      <button class="btn" data-copy>🔗 Link kopieren</button>
    </div>
    <div class="poster">
      <div class="poster-head"><img src="logo.png" alt=""><div><b>JESUS FIRST CAMP</b><span>ICF Youth Zürich · 29.12.–01.01.</span></div></div>
      <h2 class="poster-title">Hol dir die<br>Camp-App</h2>
      <p class="poster-sub">Challenges · Stadt Land Youth · Galerie · News</p>
      <div class="qr-box poster-qr" data-qr></div>
      <div class="poster-url">${link.replace(/^https?:\/\//, '').replace(/\/$/, '')}</div>
      ${installSteps()}
    </div>`);
  const svg = await qrSvg(link, { level: 'Q' });
  set($('[data-qr]', main), raw(svg));
  $('[data-print]', main).onclick = () => window.print();
  $('[data-copy]', main).onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('Link kopiert ✔', 'ok'); } catch { prompt('Link kopieren:', link); }
  };
  $('[data-png]', main).onclick = () => busy($('[data-png]', main), async () => {
    const img = new Image();
    img.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 1200;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(img, 0, 0, 1200, 1200);
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = 'jfc-app-qr-code.png';
    a.click();
  });
  return {};
}

// Vollbild für Leinwand/Handy: nur der Code + kurze Anleitung
async function viewQrScreen(main) {
  const link = appLink();
  set(main, html`
    <div class="qr-screen">
      <div class="qr-screen-text">
        <img src="logo.png" alt="JFC" class="qr-logo">
        <h1>Hol dir die<br>Camp-App</h1>
        <p class="qr-url">${link.replace(/^https?:\/\//, '').replace(/\/$/, '')}</p>
        ${installSteps()}
      </div>
      <div class="qr-box qr-screen-code" data-qr></div>
    </div>`);
  set($('[data-qr]', main), raw(await qrSvg(link, { level: 'Q' })));
  return {};
}
async function shareCode(g) {
  const link = inviteLink(g);
  const text = `Tritt unserer Smallgroup «${g.name}» in der Jesus First Camp App bei 🙌`;
  try {
    if (navigator.share) await navigator.share({ title: 'Jesus First Camp', text, url: link });
    else { await navigator.clipboard.writeText(`${text}\n${link}`); toast('Einladungslink kopiert ✔', 'ok'); }
  } catch (e) {
    if (e?.name !== 'AbortError') prompt('Einladungslink kopieren:', link);
  }
}

/* =========================================================
   Home
   ========================================================= */
/* ---------- Ankündigungen ---------- */
function timeAgo(ts) {
  const min = Math.round((Date.now() - ts) / 60_000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  if (min < 24 * 60) return `vor ${Math.round(min / 60)} Std.`;
  return fmtDate(ts);
}
function fmtEventTime(ts) {
  const d = new Date(ts);
  const day = (offset) => { const x = new Date(); x.setDate(x.getDate() + offset); return x.toDateString(); };
  const time = d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === day(0)) return `Heute, ${time}`;
  if (d.toDateString() === day(1)) return `Morgen, ${time}`;
  return fmtDate(ts);
}
const ANN_KIND = { event: '⚡ Quick-Event', challenge: '📸 Neue Challenge', info: '📢 Ankündigung' };
// Rückmeldung nach dem Versand: wie viele Geräte die Push-Nachricht bekommen haben
const pushInfo = (p) => (!p ? '' : p.total ? ` · Push an ${plural(p.sent, 'Gerät', 'Geräte')}` : ' · (noch niemand hat Push aktiviert)');
function announcementCard(a, { admin = false } = {}) {
  const event = a.kind === 'event';
  const past = event && a.eventAt && Date.now() > a.eventAt + 3 * 3_600_000;
  const inner = html`
    <div class="ann-top"><span class="ann-kind">${ANN_KIND[a.kind] || ANN_KIND.info}${past ? ' · vorbei' : ''}</span><span class="ann-ago">${timeAgo(a.createdAt)}</span></div>
    <h3>${a.title}</h3>
    ${a.eventAt || a.location ? html`<div class="ann-meta">${a.eventAt ? html`<span>🕒 ${fmtEventTime(a.eventAt)}</span>` : ''}${a.location ? html`<span>📍 ${a.location}</span>` : ''}</div>` : ''}
    ${a.body ? html`<p class="ann-body">${a.body}</p>` : ''}
    ${admin ? html`<div class="ann-admin small"><span class="muted">${a.pushed ? '🔔 mit Push gesendet' : 'ohne Push'}</span><button class="btn sm danger" data-del-ann="${a.id}">Löschen</button></div>` : ''}`;
  const cls = `card ann ${event && !past ? 'event' : ''} ${past ? 'past' : ''}`;
  return a.link && !admin ? html`<a class="${cls}" href="${a.link}">${inner}</a>` : html`<div class="${cls}">${inner}</div>`;
}
function announcementsSection(news) {
  if (!news.items.length && !isAdmin()) return '';
  return html`
    <div class="section">
      <div class="row between" style="margin-bottom:10px"><h3 style="margin:0">📢 Ankündigungen</h3>
        ${isAdmin() ? html`<a class="btn sm primary" href="#/admin/ankuendigungen">+ Neu</a>` : news.total > news.items.length ? html`<a href="#/ankuendigungen" class="small">Alle (${news.total}) →</a>` : ''}</div>
      ${news.items.length ? html`<div class="ann-list">${news.items.map((a) => announcementCard(a))}</div>`
        : html`<div class="card empty" style="padding:20px">Noch keine Ankündigungen. Erstelle die erste – z.B. ein Quick-Event.</div>`}
    </div>`;
}

async function viewAnnouncements(main) {
  async function load() {
    const news = await api('GET', '/api/announcements?limit=50');
    set(main, html`<h1>Ankündigungen</h1>
      ${news.items.length ? html`<div class="ann-list">${news.items.map((a) => announcementCard(a))}</div>` : html`<div class="card empty">Noch keine Ankündigungen.</div>`}`);
  }
  await load();
  return { onRefresh: (t) => t === 'announcements' && load().catch(() => {}) };
}

async function viewAnnouncementsAdmin(main) {
  let kind = 'event';
  async function load() {
    const [news, stats] = await Promise.all([api('GET', '/api/announcements?limit=50'), api('GET', '/api/admin/push/stats')]);
    const soon = new Date(Date.now() + 30 * 60_000);
    soon.setMinutes(Math.ceil(soon.getMinutes() / 15) * 15, 0, 0);
    set(main, html`
      <a href="#/admin" class="small">← Admin</a>
      <h1 style="margin-top:12px">Ankündigungen</h1>
      <form class="card" id="af">
        <div class="seg"><button type="button" data-kind="event" class="${kind === 'event' ? 'on' : ''}">⚡ Quick-Event</button><button type="button" data-kind="info" class="${kind === 'info' ? 'on' : ''}">📢 Ankündigung</button></div>
        <label class="field"><span>Titel</span><input class="input" name="title" required maxlength="100" placeholder="${kind === 'event' ? 'z.B. Ping Pong Battle gegen ICF München' : 'z.B. Morgen-Programm startet 30 Min. später'}"></label>
        <label class="field"><span>Text (optional)</span><textarea class="input" name="body" maxlength="1000" rows="3" placeholder="Was, wer, was mitbringen …"></textarea></label>
        ${kind === 'event' ? html`<div class="two-col">
          <label class="field"><span>Wann</span><input class="input" name="eventAt" type="datetime-local" value="${toLocalInput(soon.getTime())}" required></label>
          <label class="field"><span>Wo</span><input class="input" name="location" maxlength="80" placeholder="z.B. Foyer The Hall"></label></div>` : ''}
        <label class="check" style="margin:4px 0 6px"><input type="checkbox" name="push" checked> <span>🔔 Push-Benachrichtigung an alle senden</span></label>
        <p class="small muted" style="margin:0 0 14px">${stats.devices ? `${plural(stats.devices, 'Gerät hat', 'Geräte haben')} Push aktiviert (${plural(stats.people, 'Person', 'Personen')}).` : 'Noch hat niemand Push aktiviert – die Ankündigung erscheint trotzdem bei allen in der App.'}</p>
        <button class="btn primary block big">Veröffentlichen</button>
      </form>
      <div class="section"><h3>Bisher</h3>
        ${news.items.length ? html`<div class="ann-list">${news.items.map((a) => announcementCard(a, { admin: true }))}</div>` : html`<div class="card empty">Noch keine Ankündigungen.</div>`}
      </div>`);
    $$('[data-kind]', main).forEach((b) => (b.onclick = () => { kind = b.dataset.kind; load().catch(fail); }));
    const form = $('#af', main);
    form.onsubmit = (e) => {
      e.preventDefault();
      const el = form.elements;
      busy(e.submitter, async () => {
        const at = el.namedItem('eventAt')?.value;
        const res = await api('POST', '/api/admin/announcements', {
          kind,
          title: el.namedItem('title').value,
          body: el.namedItem('body').value,
          eventAt: at ? new Date(at).toISOString() : null,
          location: el.namedItem('location')?.value || '',
          push: el.namedItem('push').checked,
        });
        toast(`Veröffentlicht ✔${pushInfo(res.push)}`, 'ok');
        await load();
      });
    };
    $$('[data-del-ann]', main).forEach((b) => (b.onclick = () => {
      if (confirm('Diese Ankündigung löschen?')) busy(b, async () => { await api('DELETE', `/api/admin/announcements/${b.dataset.delAnn}`); await load(); });
    }));
  }
  await load();
  return {};
}

/* ---------- Push-Benachrichtigungen ---------- */
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};
const b64ToBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

async function pushStatus() {
  const supported = 'Notification' in window && 'serviceWorker' in navigator && (DEMO || 'PushManager' in window);
  if (!supported) return { supported: false };
  const permission = Notification.permission;
  let subscribed = false;
  if (permission === 'granted') {
    if (DEMO) subscribed = store.get('jfc-demo-push') === '1';
    else {
      const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
      subscribed = !!(await reg?.pushManager.getSubscription().catch(() => null));
    }
  }
  return { supported, permission, subscribed };
}

async function pushPromptHtml() {
  if (store.get('jfc-push-later') && Number(store.get('jfc-push-later')) > Date.now()) return '';
  const st = await pushStatus();
  if (st.supported && st.permission === 'granted' && st.subscribed) return '';
  const later = html`<button class="btn sm ghost" data-push-later>Später</button>`;
  if (!st.supported) {
    if (!isIOS() || isStandalone()) return '';
    return html`<div class="card section push-card"><span class="ic">🔔</span><div class="grow">
      <b>Benachrichtigungen auf dem iPhone</b>
      <p class="small muted" style="margin:4px 0 8px">Damit du Quick-Events nicht verpasst: Tippe in Safari auf <b>Teilen</b> → <b>«Zum Home-Bildschirm»</b>, öffne die App von dort und aktiviere hier die Benachrichtigungen.</p>${later}</div></div>`;
  }
  if (st.permission === 'denied') {
    return html`<div class="card section push-card"><span class="ic">🔕</span><div class="grow"><b>Benachrichtigungen sind blockiert</b>
      <p class="small muted" style="margin:4px 0 8px">Du kannst sie in den Einstellungen deines Handys bzw. Browsers für diese App wieder erlauben.</p>${later}</div></div>`;
  }
  return html`<div class="card section push-card"><span class="ic">🔔</span><div class="grow">
    <b>Push-Benachrichtigungen aktivieren</b>
    <p class="small muted" style="margin:4px 0 10px">Damit du neue Challenges und spontane Quick-Events sofort mitbekommst – auch wenn die App zu ist.</p>
    <div class="row"><button class="btn primary sm" data-push-enable>Aktivieren</button>${later}</div></div></div>`;
}

function bindPushPrompt(root, rerender) {
  $('[data-push-later]', root)?.addEventListener('click', () => { store.set('jfc-push-later', String(Date.now() + 3 * 24 * 3_600_000)); rerender(); });
  const b = $('[data-push-enable]', root);
  if (b) b.onclick = () => busy(b, async () => { if (await enablePush()) rerender(); });
}

async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Ohne Erlaubnis gibt es leider keine Push-Benachrichtigungen.', 'error'); return false; }
  await subscribePush();
  toast('🔔 Push-Benachrichtigungen sind aktiv', 'ok');
  return true;
}

// Abo beim Server (neu) anmelden – auch nach jedem Login, damit es zum richtigen Konto gehört
async function subscribePush() {
  if (DEMO) {
    await api('POST', '/api/push/subscribe', { endpoint: 'demo-local', keys: { p256dh: 'demo', auth: 'demo' } });
    store.set('jfc-demo-push', '1');
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const { publicKey } = await api('GET', '/api/push/key');
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
  }
  await api('POST', '/api/push/subscribe', sub.toJSON());
}
async function syncPush() {
  try {
    const st = await pushStatus();
    if (st.supported && st.permission === 'granted' && (st.subscribed || DEMO)) await subscribePush();
  } catch {}
}

// Stadt Land Youth: Runden und Punkte – für Startseite, Spiel-Tab und Admin
const roundsText = (n) => (n ? (n === 1 ? '1 Runde' : `${n} Runden`) : 'beliebig viele Runden');
const SCORING_FALLBACK = { only: 5, unique: 2, dup: 1 };
const allPlayed = (n) => (n === 1 ? 'Die Runde ist gespielt' : `Alle ${n} Runden sind gespielt`);
const lastRoundDone = (s) => !!(s?.game?.rounds && s.round?.phase === 'scored' && s.round.no >= s.game.rounds);
// rules.solo = Open Lobby: jede Person spielt für sich, Punkte zählen nur in diesem Spiel
function gameRulesList(rules) {
  const p = rules?.scoring || SCORING_FALLBACK;
  const solo = rules?.solo;
  return html`<ul class="rules">
    <li><b>${p.only}</b><span>${solo ? 'Nur du hast' : 'Nur ihr habt'} in der Kategorie etwas Gültiges</span></li>
    <li><b>${p.unique}</b><span>${solo ? 'Dein' : 'Euer'} Wort hat sonst niemand</span></li>
    <li><b>${p.dup}</b><span>${solo ? 'Jemand anderes' : 'Eine andere Smallgroup'} hat dasselbe Wort</span></li>
    <li><b>0</b><span>Leer, falscher Buchstabe oder nur der Anfangsbuchstabe</span></li>
  </ul>`;
}
// Endstand der letzten Open Lobby (zählt nicht in der Rangliste, darum hier)
function lastResultCard(s) {
  const l = s?.last;
  if (!l) return '';
  return html`<div class="card section"><h3>🏁 Endstand ${l.title}</h3>
    <div class="small muted">Letzte Open Lobby · ${roundsText(l.rounds)} · ohne Rangliste</div>
    <ul class="ledger" style="margin:8px 0 0">${l.ranking.map((x, i) => html`<li><span>${medal(i)} ${x.id === S.me?.user.id ? html`<b>${x.name}</b>` : x.name}</span><span class="amt">${x.total}</span></li>`)}</ul></div>`;
}
function gameInfoCard(s) {
  const rules = s?.rules;
  if (!rules) return '';
  const g = s.game;
  const r = s.round;
  const n = g ? g.rounds : rules.rounds;
  const of = n ? ` von ${n}` : '';
  const solo = rules.solo;
  const status = !g ? (solo ? 'Open Lobby: Jede Person spielt für sich. Gerade läuft kein Spiel.'
    : `Vor jeder Session spielen alle Smallgroups gegeneinander: <b>${roundsText(n)}</b> pro Spiel.`)
    : !r ? (solo ? 'Die Open Lobby ist offen: Jede Person spielt für sich. Tritt jetzt bei!' : `Das Spiel ist offen: <b>${roundsText(n)}</b>. Tretet jetzt bei!`)
      : lastRoundDone(s) ? `${allPlayed(n)} 🏁`
        : r.phase === 'scored' ? `Runde ${r.no}${of} ist ausgewertet, gleich geht's weiter.`
          : `<b>Runde ${r.no}${of} läuft!</b>`;
  return html`<a class="card link section game-info" href="#/spiel">
    <h3>🔤 Stadt Land Youth</h3>
    <p class="small" style="margin:6px 0 10px">${raw(status)}</p>
    <div class="small muted">Punkte pro Kategorie (${rules.categories} Kategorien):</div>
    ${gameRulesList(rules)}
    <p class="small muted" style="margin:0">Pro Runde gibt es also bis ${rules.categories * (rules.scoring?.only || 5)} Punkte. ${solo ? 'Sie zählen nur in diesem Spiel, nicht in der Rangliste.' : 'Sie zählen in der Rangliste unter «Spiel».'}</p>
  </a>`;
}

async function viewHome(main) {
  async function load() {
    const [me, lb, challenges, news, pushCard] = await Promise.all([refreshMe(), api('GET', '/api/leaderboard'), api('GET', '/api/challenges'),
      api('GET', '/api/announcements?limit=3'), pushPromptHtml()]);
    if (!me) return go('/login');
    const g = me.group;
    const rankIdx = g ? lb.groups.findIndex((x) => x.id === g.id) : -1;
    const myRow = rankIdx >= 0 ? lb.groups[rankIdx] : null;
    const todo = (c) => c.published && c.myPoints === null && !c.myPhotos && !c.myAnswers;
    const open = challenges.filter((c) => todo(c) && !isTask(c));
    const openTasks = challenges.filter((c) => todo(c) && isTask(c));
    const toVote = g ? challenges.filter((c) => c.published && c.vote && c.toRate) : [];
    const startCh = challenges.find((c) => c.published && c.groupPhoto);
    const game = S.game?.game;

    set(main, html`
      <div class="hello">Hey ${me.user.name.split(' ')[0]} 👋</div>
      ${game ? html`<a class="card accent live-banner" href="#/spiel"><span class="pulse"></span><div class="grow"><b>${game.title} läuft!</b><div class="small muted">${S.game.joined || isAdmin() ? 'Zum Spiel →' : game.solo ? 'Open Lobby – jetzt mitspielen →' : 'Jetzt mit deiner Smallgroup beitreten →'}</div></div></a>` : ''}

      ${announcementsSection(news)}
      ${pushCard}

      ${isAdmin() ? html`
        <div class="section"><a class="card link" href="#/admin"><h3>🛠️ Admin-Bereich</h3><p class="muted small" style="margin:0">Challenges erstellen, bewerten, Punkte & Bonus vergeben, Spiel steuern.</p></a></div>`
      : g ? html`
        <div class="section stats">
          <div class="stat"><div class="n">${lb.hidden ? '?' : myRow?.total ?? 0}</div><div class="l">Punkte</div></div>
          <div class="stat"><div class="n">${lb.hidden ? '?' : rankIdx >= 0 ? `${rankIdx + 1}.` : '–'}</div><div class="l">Rang von ${lb.hidden ? '?' : lb.groups.length}</div></div>
        </div>
        <div class="card section">
          <div class="row between"><div class="row" style="gap:10px">${g.image ? html`<button type="button" class="gav-btn" data-mypic aria-label="Gruppenbild gross anzeigen">${groupAvatar(g)}</button>` : groupAvatar(g)}<h3 style="margin:0">${g.name}</h3></div><button class="btn sm ghost" data-switch>Wechseln</button></div>
          ${!g.image && startCh ? html`<a class="small" href="#/challenges/${startCh.id}" style="display:block;margin-top:8px">🖼️ Noch kein Gruppenbild – ladet bei der Start-Challenge euer Foto hoch →</a>` : ''}
          <div class="chips" style="margin:12px 0">${g.members.map((m) => html`<span class="chip ${m.id === me.user.id ? 'me' : ''}">${m.name}</span>`)}</div>
          ${g.members.length <= 1 ? html`<p class="small muted">Noch bist du allein – lade deine Smallgroup ein!</p>` : ''}
          <div class="row between"><div><div class="small muted">Code</div><div class="join-code">${g.code}</div></div>
            <div class="row" style="gap:6px"><button class="btn" data-invite-qr aria-label="Einladungs-QR-Code zeigen">▦ QR</button>
            <button class="btn ${g.members.length <= 1 ? 'primary' : ''}" data-share>📨 Einladen</button></div></div>
        </div>`
      : html`
        <form class="card section" id="gf">
          <h3>Du bist in keiner Smallgroup</h3>
          <p class="muted small">Tritt deiner Smallgroup bei oder erstelle eine neue.</p>
          ${groupPicker('join')}
          <button class="btn primary block">Speichern</button>
        </form>`}

      ${!isAdmin() ? html`
        <div class="section">
          <div class="row between"><h3 style="margin:0">📸 Offene Challenges</h3><a href="#/challenges" class="small">Alle →</a></div>
          <div class="ch-list" style="margin-top:10px">
            ${open.length ? open.slice(0, 3).map(challengeItem) : html`<div class="card empty">Alles erledigt – stark! 💪</div>`}
          </div>
          ${toVote.map((c) => html`<a class="card link section tasks-link" href="#/challenges/${c.id}">⭐ <span class="grow"><b>${plural(c.toRate, 'Video', 'Videos')} bewerten</b><br><span class="small muted">«${c.title}» – gebt jedem Video 1 bis 10 Punkte</span></span> →</a>`)}
          ${openTasks.length ? html`<a class="card link section tasks-link" href="#/challenges">⚡ <span class="grow"><b>${plural(openTasks.length, 'Task', 'Tasks')} für Bonuspunkte</b><br><span class="small muted">Das ganze Camp lang – z.B. «${openTasks[0].title}»</span></span> →</a>` : ''}
        </div>
        <div data-gameinfo></div>` : ''}

      <button class="btn ghost block section" data-logout>Ausloggen</button>`);
    $('[data-logout]', main)?.addEventListener('click', logout);
    bindPushPrompt(main, () => load().catch(() => {}));
    infoKey = null;
    renderGameInfo();

    $('[data-share]', main)?.addEventListener('click', () => shareCode(g));
    $('[data-mypic]', main)?.addEventListener('click', () => openLightbox([{ full: g.imageFull || g.image, cap: g.name }], 0));
    $('[data-invite-qr]', main)?.addEventListener('click', () => inviteQr(g));
    $('[data-switch]', main)?.addEventListener('click', switchGroupModal);
    const gf = $('#gf', main);
    if (gf) {
      bindGroupPicker(gf);
      gf.onsubmit = (e) => {
        e.preventDefault();
        busy(e.submitter, async () => {
          const f = Object.fromEntries(new FormData(gf));
          await api('POST', '/api/me/group', f);
          await refreshMe();
          if (f.groupMode === 'create') showGroupCode();
          route();
        });
      };
    }
  }
  // Spiel-Info nur neu zeichnen, wenn sich Runde/Phase ändert (nicht bei jedem Tipp-Fortschritt)
  let infoKey = null;
  function renderGameInfo() {
    const box = $('[data-gameinfo]', main);
    const s = S.game;
    const k = JSON.stringify([s?.rules, s?.game?.id, s?.game?.rounds, s?.round?.no, s?.round?.phase]);
    if (!box || k === infoKey) return;
    infoKey = k;
    set(box, gameInfoCard(s));
  }
  await load();
  return {
    onRefresh: (t) => ['points', 'groups', 'challenges', 'submissions', 'announcements'].includes(t) && !$('.modal-bg') && load().catch(() => {}),
    onGame: () => { if (!!S.game?.game !== !!$('.live-banner', main)) load().catch(() => {}); else renderGameInfo(); },
  };
}

function switchGroupModal() {
  const m = modal(html`
    <form id="sw">
      <h2>Smallgroup wechseln</h2>
      <p class="small muted">Punkte gehören der Smallgroup, nicht dir – sie bleiben bei der alten Gruppe.</p>
      ${groupPicker('join')}
      <div class="row"><button class="btn primary grow">Wechseln</button><button type="button" class="btn grow" data-close>Abbrechen</button></div>
    </form>`);
  const f = $('#sw', m);
  bindGroupPicker(f);
  f.onsubmit = (e) => {
    e.preventDefault();
    busy(e.submitter, async () => {
      const data = Object.fromEntries(new FormData(f));
      await api('POST', '/api/me/group', data);
      await refreshMe();
      m.remove();
      if (data.groupMode === 'create') showGroupCode();
      route();
    });
  };
}

/* =========================================================
   Challenges
   ========================================================= */
function challengeStatus(c) {
  if (isAdmin()) {
    return html`${!c.published ? html`<span class="badge">Entwurf</span>` : ''}
      ${!c.published && c.publishAt ? html`<span class="badge accent">⏰ ${fmtDate(c.publishAt)}</span>` : ''}
      ${c.pending ? html`<span class="badge warn">${c.pending} zu bewerten</span>` : ''}
      ${c.vote && c.published ? html`<span class="badge">${c.voteClosedAt ? '🏁 Abstimmung beendet' : '⭐ Abstimmung läuft'}</span>` : ''}
      <span class="badge">${plural(c.submitted, 'Einreichung', 'Einreichungen')}</span>`;
  }
  if (c.vote && c.myPoints === null) {
    if (c.voteClosedAt) return html`<span class="badge">🏁 Abstimmung beendet</span>`;
    return html`${c.myPhotos ? html`<span class="badge ok">✔ Video ist drin</span>` : c.deadline && now() > c.deadline ? '' : html`<span class="badge">Offen</span>`}
      ${c.toRate && S.me?.group ? html`<span class="badge warn">⭐ ${plural(c.toRate, 'Video', 'Videos')} bewerten</span>` : ''}`;
  }
  if (c.myPoints !== null) return html`<span class="badge ok">✔ ${signed(c.myPoints)} Punkte</span>`;
  if (c.myPhotos || c.myAnswers) return html`<span class="badge warn">Eingereicht · wird bewertet</span>`;
  if (c.deadline && now() > c.deadline) return html`<span class="badge danger">Deadline vorbei</span>`;
  return html`<span class="badge">Offen</span>`;
}
const isTask = (c) => c.kind === 'task';
function challengeItem(c) {
  return html`
    <a class="card ch-item" href="#/challenges/${c.id}">
      <div class="ch-thumb" style="${c.thumb ? `background-image:url('${c.thumb}')` : ''}">${c.thumb ? '' : isTask(c) ? '⚡' : '📸'}</div>
      <div class="grow">
        <h3>${c.title}</h3>
        <div class="row" style="gap:6px">
          <span class="badge accent">${c.vote ? 'bis ' : ''}${isTask(c) ? `+${c.points} Bonus` : `${c.points} Pkt.`}</span>
          ${challengeStatus(c)}
        </div>
        ${c.deadline ? html`<div class="small muted" style="margin-top:6px">⏰ bis ${fmtDate(c.deadline)}</div>` : ''}
      </div>
    </a>`;
}

// Profilbild der Smallgroup (aus der Start-Challenge) – ohne Bild der Anfangsbuchstabe
const groupAvatar = (g, cls = '') => (g?.image
  ? html`<span class="gav ${cls}" style="background-image:url('${g.image}')" role="img" aria-label="Gruppenbild ${g.name}"></span>`
  : html`<span class="gav none ${cls}" aria-hidden="true">${(String(g?.name || '?').trim()[0] || '?').toUpperCase()}</span>`);

async function viewChallenges(main) {
  async function load() {
    const list = await api('GET', '/api/challenges');
    const challenges = list.filter((c) => !isTask(c));
    const tasks = list.filter(isTask);
    set(main, html`
      <div class="row between" style="margin-bottom:14px"><h1 style="margin:0">Challenges</h1>
        ${isAdmin() ? html`<div class="row" style="gap:6px"><a class="btn primary sm" href="#/admin/challenge/neu">+ Challenge</a>
          <a class="btn sm" href="#/admin/challenge/neu?kind=task">+ Task</a></div>` : ''}</div>
      ${chTabs('c')}
      <div class="ch-list">
        ${challenges.length ? challenges.map(challengeItem) : html`<div class="card empty"><div class="big">📸</div>Noch keine Challenges – bald geht's los!</div>`}
      </div>
      ${tasks.length ? html`
        <div class="section" id="tasks">
          <h2 style="margin:0 0 4px">⚡ Tasks für Bonuspunkte</h2>
          <p class="small muted" style="margin:0 0 10px">Könnt ihr während dem ganzen Camp erledigen. Haltet es mit Foto oder Video fest und ladet es hoch – die Punkte gibt's als Bonus. Bitte nicht während Celebration oder Input 😉</p>
          <div class="ch-list">${tasks.map(challengeItem)}</div>
        </div>` : ''}`);
  }
  await load();
  return { onRefresh: (t) => ['challenges', 'submissions', 'points'].includes(t) && load().catch(() => {}) };
}

const chTabs = (active) => html`<div class="seg"><a href="#/challenges" class="${active === 'c' ? 'on' : ''}">📸 Challenges</a><a href="#/galerie" class="${active === 'g' ? 'on' : ''}">🖼️ Galerie</a></div>`;

// Foto-Kachel in Galerie und Startseite – überall gleich, beschriftet mit der Smallgroup (bzw. "ICF Youth")
// Arten intern: official (vom Admin), snapshot (Teilnehmende), photo (Challenge-Einreichung)
const galleryTile = (p) => html`
  <div class="photo">
    <img src="${posterOf(p)}" data-full="${p.url}" data-cap="${p.groupName}" data-kind="${p.kind}" data-photo-id="${p.id}" data-video="${p.video ? '1' : ''}"
      data-mine="${p.kind === 'snapshot' && p.userId === S.me?.user.id ? '1' : ''}" loading="lazy" alt=""
      data-sub="${[p.caption || p.challengeTitle, p.by ? `von ${p.by}` : '', fmtDate(p.createdAt)].filter(Boolean).join(' · ')}">
    ${p.video ? html`<span class="play" aria-label="Video">▶</span>` : ''}
    <span class="by"><b>${p.groupName}</b></span></div>`;
// Vorschaubild; bei Videos ohne eigenes Vorschaubild ein neutrales Bild statt der Videodatei
const VIDEO_PLACEHOLDER = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9"/></svg>');
const posterOf = (p) => (p.video && (!p.thumb || p.thumb === p.url) ? VIDEO_PLACEHOLDER : p.thumb || p.url);

// Fotos teilen: Teilnehmende → Schnappschuss, Admin → Foto vom ICF Youth (entscheidet der Server)
function uploadModal() {
  const official = isAdmin();
  const m = modal(html`
    <h2>📸 Foto/Video teilen</h2>
    <p class="small muted">${official ? 'Erscheint sofort bei allen in der Galerie – mit dem Namen «ICF Youth».'
      : 'Teile deine Camp-Momente – alle sehen sie sofort in der Galerie, mit dem Namen deiner Smallgroup. Deine eigenen Fotos kannst du jederzeit wieder löschen.'}</p>
    <label class="btn block upload-btn" style="margin-bottom:12px">📷 Fotos/Videos auswählen<input type="file" accept="image/*,video/*" multiple data-files></label>
    <div class="photos" data-previews style="margin-bottom:12px"></div>
    <label class="field"><span>Bildtext (optional)</span><input class="input" data-caption maxlength="120" placeholder="${official ? 'z.B. Worship Night in The Hall 🔥' : 'z.B. Pizza-Time mit der Smallgroup 🍕'}"></label>
    <div class="row"><button class="btn primary grow" data-send disabled>Hochladen</button><button class="btn grow" data-close>Abbrechen</button></div>
    <p class="small muted center" style="margin:10px 0 0" data-status></p>`);
  const input = $('[data-files]', m);
  const send = $('[data-send]', m);
  const status = $('[data-status]', m);
  input.onchange = () => {
    set($('[data-previews]', m), [...input.files].map((f) => isVideoFile(f)
      ? html`<div class="photo"><video src="${URL.createObjectURL(f)}" muted playsinline preload="metadata"></video><span class="play">▶</span></div>`
      : html`<div class="photo"><img src="${URL.createObjectURL(f)}" alt=""></div>`));
    send.disabled = !input.files.length;
    send.textContent = input.files.length > 1 ? `${input.files.length} Dateien hochladen` : 'Hochladen';
  };
  send.onclick = () => busy(send, async () => {
    const fd = new FormData();
    status.textContent = 'Bereite vor …';
    try {
      await addMedia(fd, input.files, status);
      fd.append('caption', $('[data-caption]', m).value);
      const prog = progressText(input.files);
      await api('POST', '/api/gallery', fd, { onProgress: (p) => { status.textContent = prog(p); } });
    } catch (e) { status.textContent = ''; throw e; }
    m.remove();
    toast('Geteilt – alle sehen es jetzt 🎉', 'ok');
  });
}

// Galerie: selbst geteilte Fotos & Videos (neuste zuerst), jedes mit dem Namen der Smallgroup.
// Challenge-Einreichungen erscheinen hier nicht – die sieht man bei der jeweiligen Challenge.
async function viewGallery(main) {
  let photos = [];
  let more = false;
  async function load(reset = true) {
    const q = new URLSearchParams({ limit: 60 });
    const last = photos[photos.length - 1];
    if (!reset && last) q.set('before', `${last.createdAt}:${last.kind}:${last.id}`);
    const res = await api('GET', `/api/gallery?${q}`);
    photos = reset ? res.photos : photos.concat(res.photos);
    more = res.more;
    render();
  }
  function render() {
    set(main, html`
      <div class="row between" style="margin-bottom:14px"><h1 style="margin:0">Galerie</h1>
        <button class="btn primary sm" data-upload-snap>📸 Foto teilen</button></div>
      ${chTabs('g')}
      ${isAdmin() && photos.length ? html`<p class="small muted" style="margin:-4px 0 10px">🗑️ Foto antippen → «Löschen», um es für alle zu entfernen.</p>` : ''}
      ${photos.length ? html`
        <div class="photos gallery" data-lb>${photos.map(galleryTile)}</div>
        ${more ? html`<button class="btn block section" data-more>Mehr laden</button>` : ''}`
      : html`<div class="card empty"><div class="big">🖼️</div>Noch keine Fotos.<br>Teile deine Momente aus dem Camp – alle sehen sie hier.</div>`}`);
    $('[data-upload-snap]', main)?.addEventListener('click', uploadModal);
    const m = $('[data-more]', main);
    if (m) m.onclick = () => busy(m, () => load(false));
  }
  await load();
  let t;
  return {
    onRefresh: (topic) => {
      if (topic !== 'gallery' || $('.lightbox')) return;
      clearTimeout(t);
      t = setTimeout(() => load().catch(() => {}), 800);
    },
  };
}

function photoGrid(photos, { canDelete = false } = {}) {
  if (!photos?.length) return '';
  return html`<div class="photos" data-lb>${photos.map((p) => html`
    <div class="photo"><img src="${posterOf(p)}" data-full="${p.url}" data-cap="${p.by || ''}" data-video="${p.video ? '1' : ''}" loading="lazy" alt="">
      ${p.video ? html`<span class="play" aria-label="Video">▶</span>` : ''}
      ${p.by ? html`<span class="by">${p.by}</span>` : ''}
      ${canDelete ? html`<button class="x" data-del-photo="${p.id}" aria-label="Bild löschen">✕</button>` : ''}</div>`)}</div>`;
}

// Bewertungs-Karte für Admins (Challenge-Detail und "Bewerten")
// Antwort mit der Lösung vergleichen – nur ein Hinweis fürs Bewerten, entscheiden tut der Admin.
// Lösung "Simson / Samson": Varianten mit / trennen. Bibelstellen in Klammern und Füllwörter zählen nicht.
const STOPWORDS = new Set(('der die das den dem des ein eine einer eines einem und oder von vom zu zum zur im in am an auf aus mit bei '
  + 'will wollte hat hatte ist war wird sein seine seiner ihr ihre er sie es sich nicht auch als wie dass '
  + 'konig koenig konigin koenigin frau mann prophet apostel').split(' '));
const normText = (t) => String(t || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function answerCheck(answer, solution) {
  if (!String(answer || '').trim() || !String(solution || '').trim()) return null;
  const toks = normText(answer).split(/[^a-z0-9]+/).filter(Boolean);
  const hit = (k) => toks.some((t) => t === k || (Math.min(t.length, k.length) >= 3 && (t.startsWith(k) || k.startsWith(t))));
  let best = 0;
  for (const alt of String(solution).split('/')) {
    const keys = normText(alt).replace(/\([^)]*\)/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
    if (keys.length) best = Math.max(best, keys.filter(hit).length / keys.length);
  }
  return best >= 0.5 ? 'ok' : best > 0 ? 'part' : 'no';
}
const CHECK_MARK = { ok: '✅', part: '🟡', no: '❌' };
const firstLine = (t, max = 90) => { const l = String(t || '').split('\n')[0]; return l.length > max ? `${l.slice(0, max - 1)}…` : l; };
// Antworten einer Smallgroup (Admin): Frage, Antwort, Lösung, Abgleich + Punktevorschlag
function answersBlock(s) {
  if (!s.questions?.length) return '';
  const n = s.questions.length;
  const checks = s.questions.map((q, i) => answerCheck(s.answers?.[i], q.a));
  const withSolution = s.questions.filter((q) => q.a.trim()).length;
  const ok = checks.filter((x) => x === 'ok').length;
  const suggestion = Math.round((ok * s.maxPoints) / n);
  return html`
    <div class="qa-list">
      ${s.questions.map((q, i) => html`
        <div class="qa admin">
          <div class="small muted">${i + 1}. ${firstLine(q.q)}</div>
          <div class="qa-a">${checks[i] ? html`<span title="Automatischer Abgleich">${CHECK_MARK[checks[i]]}</span> ` : ''}${s.answers?.[i] || html`<span class="muted">– keine Antwort –</span>`}</div>
          ${q.a ? html`<div class="qa-sol small">Lösung: ${q.a}</div>` : ''}
        </div>`)}
      ${withSolution ? html`<div class="row between small" style="gap:8px"><span class="muted">Abgleich: ${ok} von ${n} passen zur Lösung</span>
        <button class="btn sm" data-q="${suggestion}" title="Vorschlag ins Punktefeld übernehmen">Vorschlag: ${suggestion}</button></div>` : ''}
    </div>`;
}
function submissionCard(s, { showChallenge = false } = {}) {
  const half = Math.round(s.maxPoints / 2);
  return html`
    <div class="card" data-sub="${s.id}">
      <div class="sub-head">
        <div><b>👥 ${s.groupName}</b>${showChallenge ? html`<div class="small muted">${s.kind === 'task' ? '⚡ Task: ' : ''}${s.challengeTitle}</div>` : ''}</div>
        ${s.points === null ? html`<span class="badge warn">offen</span>` : html`<span class="badge ok">✔ ${signed(s.points)}</span>`}
      </div>
      ${answersBlock(s)}
      ${photoGrid(s.photos, { canDelete: true })}
      ${s.comment ? html`<p class="small" style="margin-top:10px">💬 ${s.comment}</p>` : ''}
      <div class="rate">
        <input class="input" type="number" inputmode="numeric" value="${s.points ?? ''}" placeholder="${s.maxPoints}" data-pts>
        <button class="btn sm" data-q="0">0</button>
        ${half && half !== s.maxPoints ? html`<button class="btn sm" data-q="${half}">${half}</button>` : ''}
        <button class="btn sm" data-q="${s.maxPoints}">${s.maxPoints}</button>
        <button class="btn sm primary" data-save>Speichern</button>
      </div>
    </div>`;
}
function bindSubmissionCards(root, reload) {
  $$('[data-sub]', root).forEach((card) => {
    const id = card.dataset.sub;
    const input = $('[data-pts]', card);
    $$('[data-q]', card).forEach((b) => (b.onclick = () => { input.value = b.dataset.q; }));
    $('[data-save]', card).onclick = (e) => busy(e.currentTarget, async () => {
      await api('POST', `/api/admin/submissions/${id}/points`, { points: input.value === '' ? null : Number(input.value) });
      toast('Punkte gespeichert ✔', 'ok');
      await reload();
    });
  });
  bindPhotoDelete(root, reload);
}
function bindPhotoDelete(root, reload) {
  $$('[data-del-photo]', root).forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    if (!confirm('Bild wirklich löschen?')) return;
    busy(b, async () => { await api('DELETE', `/api/photos/${b.dataset.delPhoto}`); await reload(); });
  }));
}

// ---------- Abstimmung: Smallgroups bewerten gegenseitig ihre Videos ----------
const fmtAvg = (v) => (v === null || v === undefined ? '–' : v.toLocaleString('de-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const placeText = (place) => (place && place <= 3 ? medal(place - 1) : place ? `${place}.` : '–');
const voteThumb = (v, i) => html`<button type="button" class="vote-thumb" data-vote-open="${i}" aria-label="Video von ${v.groupName} abspielen">
  <img src="${posterOf({ ...v, video: true })}" alt="" loading="lazy"><span class="play">▶</span></button>`;
// Noten 1–10 (für die Karte und die Grossansicht)
const rateHtml = (v) => (v.mine ? html`<div class="small muted">Das ist euer Video – die anderen bewerten es.</div>` : html`
  <div class="rate10" role="group" aria-label="Video von ${v.groupName} bewerten">${Array.from({ length: 10 }, (_, k) => k + 1).map((n) => html`
    <button type="button" class="${v.myScore === n ? 'on' : ''}" data-rate="${n}" aria-pressed="${v.myScore === n ? 'true' : 'false'}">${n}</button>`)}</div>
  <div class="small muted">${v.myScore ? `Eure Note: ${v.myScore}${v.myBy ? ` (von ${v.myBy})` : ''} – ihr könnt sie noch ändern.` : '1 = naja, 10 = mega!'}</div>`);
const resultRow = (v, i, { closed }) => html`
  <div class="vote-row ${v.mine ? 'me' : ''}">
    <div class="lb-rank">${placeText(v.place)}</div>${voteThumb(v, i)}
    <div class="grow"><b>${v.groupName}</b><div class="small muted">Ø ${fmtAvg(v.avg)} · ${plural(v.votes, 'Bewertung', 'Bewertungen')}</div></div>
    <div class="vote-prize ${closed ? '' : 'muted'}">+${v.prize}</div>
  </div>`;
function votingHtml(vt) {
  const { videos } = vt;
  if (isAdmin()) {
    return html`<div class="section card stack">
      <div class="row between"><h3 style="margin:0">${vt.closedAt ? '🏆 Resultat' : '⭐ Zwischenstand'}</h3>
        <span class="badge">${plural(videos.length, 'Video', 'Videos')}</span></div>
      ${vt.closedAt ? html`<p class="small muted" style="margin:0">Abstimmung beendet, die Punkte sind vergeben.</p>`
        : html`<p class="small muted" style="margin:0">Den Zwischenstand siehst nur du. Tippe auf ein Video zum Anschauen (dort kannst du es auch löschen).</p>`}
      ${videos.length ? html`<div>${videos.map((v, i) => resultRow(v, i, { closed: vt.closedAt }))}</div>` : html`<div class="muted">Noch keine Videos.</div>`}
      ${!vt.closedAt && videos.length && vt.missing.length ? html`<details class="small"><summary>⏳ ${plural(vt.missing.length, 'Smallgroup hat', 'Smallgroups haben')} noch nicht alle Videos bewertet</summary>
        <p class="muted" style="margin:8px 0 0">${vt.missing.map((m) => `${m.name} (${m.open} offen)`).join(', ')}</p></details>` : ''}
      ${vt.closedAt ? html`<button class="btn sm" data-vote-reopen>↩️ Abstimmung wieder öffnen</button>`
        : videos.length ? html`<button class="btn primary block big" data-vote-close>🏆 Abstimmung beenden & Punkte vergeben</button>` : ''}
    </div>`;
  }
  if (vt.closedAt) {
    return html`<div class="section card stack"><h3 style="margin:0">🏆 Resultat</h3>
      ${videos.length ? html`<div>${videos.map((v, i) => resultRow(v, i, { closed: true }))}</div>` : html`<div class="muted">Es gab keine Videos.</div>`}</div>`;
  }
  const others = videos.filter((v) => !v.mine);
  return html`<div class="section" id="videos">
    <div class="row between"><h2 style="margin:0">⭐ Videos bewerten</h2><span class="badge" data-vote-count></span></div>
    <p class="small muted" style="margin:6px 0 12px">Eine Note pro Smallgroup und Video. Sprecht euch ab – ihr könnt sie ändern, bis die Abstimmung fertig ist.</p>
    ${!S.me.group && others.length ? html`<div class="card muted" style="margin-bottom:10px">Tritt zuerst einer Smallgroup bei (Home), dann kannst du bewerten.</div>` : ''}
    ${others.length ? html`<div class="stack">${videos.map((v, i) => (v.mine ? '' : html`
      <div class="card vote-card">${voteThumb(v, i)}
        <div class="grow"><b>${v.groupName}</b>${S.me.group ? html`<div class="vote-rate" data-vote-card="${i}">${rateHtml(v)}</div>` : ''}</div>
      </div>`))}</div>` : html`<div class="card empty"><div class="big">🎬</div>Noch keine Videos von anderen Smallgroups.<br>Sobald eines da ist, erscheint es hier.</div>`}
  </div>`;
}
// Knöpfe verbinden; gibt onVote zurück (Note von jemand anderem aus der eigenen Smallgroup)
function bindVoting(main, c, vt, reload) {
  const { videos } = vt;
  const canRate = !isAdmin() && !vt.closedAt && !!S.me.group;
  const draw = (v) => {
    const box = $(`[data-vote-card="${videos.indexOf(v)}"]`, main);
    if (box) set(box, rateHtml(v));
    const others = videos.filter((x) => !x.mine);
    const count = $('[data-vote-count]', main);
    if (count) {
      const done = others.filter((x) => x.myScore).length;
      count.textContent = `${done} von ${others.length} bewertet${others.length && done === others.length ? ' ✔' : ''}`;
    }
  };
  let redrawBox = null; // Grossansicht nachführen, falls sie gerade offen ist
  const rate = async (v, score) => {
    const before = [v.myScore, v.myBy];
    [v.myScore, v.myBy] = [score, S.me.user.name]; // sofort anzeigen
    draw(v); redrawBox?.();
    try { await api('PUT', `/api/submissions/${v.id}/vote`, { score }); } catch (e) {
      [v.myScore, v.myBy] = before;
      draw(v); redrawBox?.();
      fail(e);
    }
  };
  videos.forEach((v, i) => {
    const box = $(`[data-vote-card="${i}"]`, main);
    if (box) box.onclick = (e) => { const b = e.target.closest('[data-rate]'); if (b) rate(v, Number(b.dataset.rate)); };
  });
  draw(videos[0]);
  // Grossansicht: Video schauen, direkt darunter bewerten, weiter zum nächsten
  const items = videos.map((v) => ({ full: v.url, poster: posterOf({ ...v, video: true }), video: true, cap: v.groupName, id: v.photoId, kind: 'photo', v }));
  $$('[data-vote-open]', main).forEach((b) => (b.onclick = () => {
    redrawBox = null;
    openLightbox([...items], Number(b.dataset.voteOpen), canRate ? {
      footer: (it) => rateHtml(it.v),
      onFooter: (e, it, redraw) => {
        redrawBox = redraw;
        const r = e.target.closest('[data-rate]');
        if (r) rate(it.v, Number(r.dataset.rate));
      },
    } : {});
  }));
  const close = $('[data-vote-close]', main);
  if (close) close.onclick = () => {
    const top = videos.filter((v) => v.place && v.place <= 3).map((v) => `${medal(v.place - 1)} ${v.groupName}: +${v.prize}`).join('\n');
    if (!confirm(`Abstimmung beenden und Punkte vergeben?\n\n${top || 'Noch keine Bewertungen.'}\nAlle anderen Videos: +${vt.rest}`)) return;
    busy(close, async () => { await api('POST', `/api/admin/challenges/${c.id}/vote/close`); toast('Punkte vergeben 🎉', 'ok'); await reload(); });
  };
  const reopen = $('[data-vote-reopen]', main);
  if (reopen) reopen.onclick = () => {
    if (!confirm('Abstimmung wieder öffnen? Die vergebenen Punkte werden zurückgenommen, die Noten bleiben.')) return;
    busy(reopen, async () => { await api('POST', `/api/admin/challenges/${c.id}/vote/open`); toast('Abstimmung läuft wieder', 'ok'); await reload(); });
  };
  return (p) => {
    const v = videos.find((x) => x.id === p.id);
    if (!v || p.userId === S.me?.user.id) return;
    [v.myScore, v.myBy] = [p.score, p.by];
    draw(v); redrawBox?.();
  };
}

async function viewChallenge(main, { id }) {
  let dirty = new Set(); // Antwortfelder, die geändert, aber noch nicht gespeichert sind
  let uploading = false; // während eines Uploads nicht neu zeichnen (sonst verschwindet die Fortschrittsanzeige)
  let onVote = null;
  let isVote = false;
  let stale = false; // Neues kam, während jemand in der Grossansicht bewertet → erst danach neu zeichnen
  async function load() {
    const { challenge: c, mine, all: subs, voting: vt } = await api('GET', `/api/challenges/${id}`);
    isVote = !!vt;
    const closed = c.deadline && now() > c.deadline;
    const rated = mine && mine.points !== null;
    const hasGroup = !!S.me.group;
    const qs = c.questions || [];
    const ans = mine?.answers || [];
    const submitted = mine && (mine.photos.length || ans.some(Boolean));
    const canAnswer = hasGroup && !rated && !closed;
    const canUpload = hasGroup && !rated && !closed && !(vt && (vt.closedAt || mine?.photos.length));
    dirty = new Set();
    set(main, html`
      <a href="#/challenges" class="small">← Alle Challenges</a>
      <div style="height:12px"></div>
      ${c.image ? html`<img class="ch-cover" src="${c.image}" data-full="${c.image}" alt="">` : ''}
      <div class="row" style="gap:6px;margin-bottom:10px">${isTask(c) ? html`<span class="badge">⚡ Task</span><span class="badge accent">${vt ? 'bis ' : ''}+${c.points} Bonuspunkte</span>`
        : html`<span class="badge accent">${vt ? 'bis ' : ''}${c.points} Punkte</span>`}
        ${c.deadline ? html`<span class="badge ${closed ? 'danger' : ''}">⏰ ${closed ? 'vorbei' : 'bis'} ${fmtDate(c.deadline)}</span>` : ''}
        ${!c.published ? html`<span class="badge">Entwurf (nur Admin sieht das)</span>` : ''}
        ${!c.published && c.publishAt ? html`<span class="badge accent">⏰ geht live ${fmtDate(c.publishAt)}</span>` : ''}</div>
      <h1>${c.title}</h1>
      <div class="desc">${c.description}</div>
      ${c.groupPhoto ? html`<div class="card hint-card section">🖼️ <span>Euer Foto wird das <b>Profilbild eurer Smallgroup</b> – auf der Startseite, in der Rangliste und auf dem Beamer. Ladet ihr nochmals ein Foto hoch, ersetzt es das alte (bis zur Bewertung).</span></div>` : ''}

      ${isAdmin() ? html`
        <div class="section adminbar row between"><b>Admin</b>
          <div class="row" style="gap:6px">
            ${!c.published ? html`<button class="btn sm primary" data-publish>🚀 Freischalten</button>` : ''}
            <a class="btn sm" href="#/admin/challenge/neu?copy=${c.id}" title="Als Vorlage für eine neue Challenge (z.B. Rätsel für den nächsten Tag)">📄 Duplizieren</a>
            <a class="btn sm" href="#/admin/challenge/${c.id}">✏️ Bearbeiten</a>
          </div></div>
        ${qs.length ? html`<div class="section card stack"><h3 style="margin:0">✍️ Antwortfelder (${qs.length})</h3>
          ${qs.map((q, i) => html`<div class="qa"><div class="qa-q"><b>${i + 1}.</b> <span>${q.q}</span></div>
            ${q.a ? html`<div class="qa-sol">💡 Lösung: ${q.a}</div>` : html`<div class="small muted">Keine Lösung hinterlegt</div>`}</div>`)}
          <p class="small muted" style="margin:0">Die Lösungen sehen die Smallgroups erst nach der Deadline.</p></div>` : ''}
        ${vt ? votingHtml(vt) : html`<div class="section"><h3>Einreichungen (${subs.length})</h3>
          ${subs.length ? subs.map((s) => submissionCard(s)) : html`<div class="card empty">Noch keine Einreichungen.</div>`}
        </div>`}`
      : html`
        ${qs.length ? html`
        <div class="section card stack" data-answers>
          <div class="row between"><h3 style="margin:0">✍️ Eure Antworten</h3>
            ${rated ? html`<span class="badge ok">✔ ${signed(mine.points)} Punkte</span>` : ans.some(Boolean) ? html`<span class="badge warn">gespeichert · wird bewertet</span>` : ''}</div>
          ${!hasGroup ? html`<p class="muted">Tritt zuerst einer Smallgroup bei (Home).</p>` : ''}
          ${qs.map((q, i) => html`
            <div class="qa">
              <label class="qa-q" for="ans-${i}"><b>${i + 1}.</b> <span>${q.q}</span></label>
              ${canAnswer ? html`<textarea class="input" id="ans-${i}" data-ans="${i}" rows="2" maxlength="500" placeholder="Eure Antwort …">${ans[i] || ''}</textarea>`
                : html`<div class="qa-a">${ans[i] || html`<span class="muted">– keine Antwort –</span>`}</div>`}
              ${q.a ? html`<div class="qa-sol">💡 Lösung: ${q.a}</div>` : ''}
            </div>`)}
          ${canAnswer ? html`
            <button class="btn primary block big" data-save-answers>Antworten speichern</button>
            <div class="small muted center" data-ans-status>Alle aus deiner Smallgroup sehen und ändern dieselben Antworten – bis zur Bewertung${c.deadline ? ' bzw. Deadline' : ''}.</div>` : ''}
        </div>` : ''}
        <div class="section card stack">
          <div class="row between"><h3 style="margin:0">${qs.length ? '📷 Foto/Video (optional)' : vt ? '🎬 Euer Video' : 'Eure Einreichung'}</h3>
            ${qs.length ? '' : rated ? html`<span class="badge ok">✔ ${signed(mine.points)} Punkte</span>` : vt && mine?.photos.length ? html`<span class="badge ok">✔ ist drin</span>` : submitted ? html`<span class="badge warn">wird bewertet</span>` : ''}</div>
          ${!hasGroup ? html`<p class="muted">Tritt zuerst einer Smallgroup bei (Home).</p>` : ''}
          ${photoGrid(mine?.photos, { canDelete: !rated })}
          ${vt && canUpload ? html`
            <label class="btn primary block big upload-btn">🎬 Video hochladen<input type="file" accept="video/*" data-upload></label>
            <div class="small muted center" data-upstatus>Ein Video pro Smallgroup. Alle Smallgroups können es hier anschauen und bewerten.</div>`
          : vt && mine?.photos.length && !rated ? html`<p class="small muted" style="margin:0">Alle Smallgroups sehen euer Video. Anderes Video? Löscht dieses mit dem ✕ und ladet das neue hoch – die Noten beginnen dann wieder bei null.</p>`
          : vt && vt.closedAt && !rated ? html`<p class="muted small" style="margin:0">Die Abstimmung ist beendet.</p>`
          : !vt && canUpload ? html`
            <label class="btn primary block big upload-btn">📷 Foto/Video hochladen<input type="file" accept="image/*,video/*" multiple data-upload></label>
            <div class="small muted center" data-upstatus>Alle aus deiner Smallgroup sehen eure Bilder. Bis zur Bewertung könnt ihr Bilder löschen.</div>
            ${submitted ? html`
              <label class="field" style="margin:0"><span>Kommentar (optional)</span><textarea class="input" data-comment maxlength="500" placeholder="Was sollen die Leiter wissen?">${mine.comment}</textarea></label>
              <button class="btn sm" data-save-comment>Kommentar speichern</button>` : ''}`
          : rated ? html`<p class="muted small" style="margin:0">Bewertet – danke fürs Mitmachen! 🙌</p>`
          : closed ? html`<p class="muted small" style="margin:0">Die Deadline ist vorbei.${qs.some((q) => q.a) ? ' Die Lösungen stehen oben.' : ''}</p>` : ''}
        </div>
        ${vt ? votingHtml(vt) : ''}`}`);

    onVote = vt ? bindVoting(main, c, vt, load) : null;
    bindSubmissionCards(main, load);
    const up = $('[data-upload]', main);
    if (up) up.onchange = async () => {
      const files = [...up.files];
      if (!files.length) return;
      const status = $('[data-upstatus]', main);
      const label = up.closest('label');
      label.style.opacity = '.5';
      uploading = true;
      try {
        status.textContent = `Bereite ${plural(files.length, 'Datei', 'Dateien')} vor…`;
        const fd = new FormData();
        await addMedia(fd, files, status);
        const prog = progressText(files);
        await api('POST', `/api/challenges/${id}/photos`, fd, { onProgress: (p) => { status.textContent = prog(p); } });
        uploading = false;
        status.textContent = '';
        toast('Hochgeladen 🎉', 'ok');
        await load();
      } catch (e) { fail(e); status.textContent = ''; }
      uploading = false;
      label.style.opacity = '';
    };
    const ansStatus = $('[data-ans-status]', main);
    $$('[data-ans]', main).forEach((t) => (t.oninput = () => {
      dirty.add(t.dataset.ans);
      if (ansStatus) ansStatus.textContent = '✏️ Noch nicht gespeichert – tippe auf «Antworten speichern».';
    }));
    const sa = $('[data-save-answers]', main);
    if (sa) sa.onclick = () => busy(sa, async () => {
      // nur geänderte Felder schicken → andere aus der Smallgroup können gleichzeitig andere Felder ausfüllen
      const changed = Object.fromEntries([...dirty].map((i) => [i, $(`[data-ans="${i}"]`, main).value]));
      if (!dirty.size) { toast('Schon gespeichert ✔', 'ok'); return; }
      await api('PUT', `/api/challenges/${id}/answers`, { answers: changed });
      toast('Antworten gespeichert ✔', 'ok');
      await load();
    });
    const sc = $('[data-save-comment]', main);
    if (sc) sc.onclick = () => busy(sc, async () => {
      await api('PUT', `/api/challenges/${id}/comment`, { comment: $('[data-comment]', main).value });
      toast('Gespeichert ✔', 'ok');
    });
    const pub = $('[data-publish]', main);
    if (pub) pub.onclick = () => {
      const planned = !!c.publishAt;
      const m = modal(html`
        <h2>🚀 «${c.title}» freischalten</h2>
        <p class="small muted">Danach sehen alle Smallgroups ${isTask(c) ? 'den Task' : 'die Challenge'} und können mitmachen.</p>
        <label class="check" style="margin-bottom:8px"><input type="checkbox" name="announce" ${!planned || c.publishAnnounce ? 'checked' : ''}> <span>📢 Auf der Startseite ankündigen</span></label>
        <label class="check" style="margin-bottom:14px"><input type="checkbox" name="push" ${!planned || c.publishPush ? 'checked' : ''}> <span>🔔 Push-Benachrichtigung an alle senden</span></label>
        <button class="btn primary block" data-go style="margin-bottom:16px">Jetzt freischalten</button>
        <div class="adminbar" style="padding:12px">
          <label class="field" style="margin-bottom:8px"><span>⏰ Oder automatisch freischalten am</span>
            <input class="input" type="datetime-local" name="at" value="${toLocalInput(c.publishAt)}"></label>
          <div class="row" style="gap:8px"><button class="btn grow" data-plan>Planen</button>
            ${planned ? html`<button class="btn ghost" data-unplan>Planung aufheben</button>` : ''}</div>
          <p class="small muted" style="margin:8px 0 0">Die App schaltet zur gewählten Zeit selbst frei – mit Ankündigung/Push gemäss den Häkchen oben.</p>
        </div>
        <button class="btn block" data-close style="margin-top:12px">Abbrechen</button>`);
      const schedule = (btn, at) => busy(btn, async () => {
        await api('POST', `/api/admin/challenges/${c.id}/schedule`, {
          publishAt: at, announce: $('[name=announce]', m).checked, push: $('[name=push]', m).checked,
        });
        m.remove();
        toast(at ? `⏰ Geht automatisch live: ${fmtDate(at)}` : 'Planung aufgehoben', 'ok');
        await load();
      });
      $('[data-plan]', m).onclick = (e) => {
        const v = $('[name=at]', m).value;
        if (!v) return toast('Bitte Datum und Uhrzeit wählen', 'error');
        const at = new Date(v).getTime();
        if (at <= now() && !confirm('Dieser Zeitpunkt ist schon vorbei – jetzt sofort freischalten?')) return;
        schedule(e.currentTarget, new Date(v).toISOString());
      };
      const un = $('[data-unplan]', m);
      if (un) un.onclick = (e) => schedule(e.currentTarget, null);
      const goBtn = $('[data-go]', m);
      goBtn.onclick = () => busy(goBtn, async () => {
        const res = await api('POST', `/api/admin/challenges/${c.id}/publish`, {
          announce: $('[name=announce]', m).checked, push: $('[name=push]', m).checked,
        });
        m.remove();
        toast(`Freigeschaltet 🎉${pushInfo(res.push)}`, 'ok');
        await load();
      });
    };
  }
  await load();
  return {
    // Nicht neu laden, solange jemand gerade Antworten tippt (sonst wäre der Text weg)
    // (und bei einer Abstimmung auch, wenn neue Videos bzw. für den Admin neue Noten kommen)
    onRefresh: (t) => {
      if (!['challenges', 'points', 'answers', ...(isVote ? ['submissions', 'votes'] : [])].includes(t)) return false;
      if (isVote && $('.lightbox')) return (stale = true);
      return !dirty.size && !uploading && !$('.modal-bg') && load().catch(() => {});
    },
    onLightboxClosed: () => { if (stale) { stale = false; load().catch(() => {}); } },
    onVote: (p) => { if (p.challengeId === Number(id)) onVote?.(p); },
  };
}

/* =========================================================
   Rangliste
   ========================================================= */
async function viewLeaderboard(main) {
  const open = new Set();
  async function load() {
    const lb = await api('GET', '/api/leaderboard');
    if (lb.hidden && !isAdmin()) {
      set(main, html`<h1>Rangliste</h1><div class="card empty"><div class="big">🤫</div>Die Rangliste ist gerade versteckt.<br>Die Auflösung gibt's am Schluss!</div>`);
      return;
    }
    const myId = S.me.group?.id;
    // Alle Gruppenbilder in Ranglisten-Reihenfolge (zum Durchwischen in der Grossansicht)
    const pics = lb.groups.map((g, i) => ({ g, i })).filter(({ g }) => g.image);
    const picItems = pics.map(({ g, i }) => ({ full: g.imageFull || g.image, cap: g.name, sub: `${i + 1}. Platz · ${g.total} Punkte` }));
    const showPics = (gid) => openLightbox(picItems.map((x) => ({ ...x })), Math.max(0, pics.findIndex(({ g }) => g.id === gid)));
    set(main, html`
      <div class="row between" style="margin-bottom:14px"><h1 style="margin:0">Rangliste</h1>
        ${isAdmin() ? html`<button class="btn sm" data-toggle>${lb.hidden ? '🙈 Versteckt – zeigen' : '👀 Sichtbar – verstecken'}</button>` : ''}</div>
      ${pics.length ? html`<button class="btn block lb-pics-btn" data-allpics>🖼️ Alle Gruppenbilder ansehen (${pics.length})</button>` : ''}
      <div class="lb">
        ${lb.groups.length ? lb.groups.map((g, i) => html`
          <div class="card lb-row ${g.id === myId ? 'me' : ''}" data-g="${g.id}">
            <div class="lb-rank">${medal(i)}</div>
            ${g.image ? html`<button type="button" class="gav-btn" data-gimg="${g.id}" aria-label="Gruppenbild von ${g.name} gross anzeigen">${groupAvatar(g)}</button>` : groupAvatar(g)}
            <div class="grow"><b>${g.name}</b><div class="small muted">${plural(g.members, 'Person', 'Personen')}</div></div>
            <div class="lb-pts">${g.total}</div>
            <div class="lb-detail ${open.has(g.id) ? '' : 'hidden'}" data-detail="${g.id}">
              ${g.image ? html`<button type="button" class="lb-gpic" data-gimg="${g.id}" aria-label="Gruppenbild gross anzeigen">
                <img data-src="${g.imageFull || g.image}" alt="Gruppenbild ${g.name}"></button>` : ''}
              📸 Challenges ${g.challenge} · 🔤 Spiel ${g.game} · ⭐ Bonus & Tasks ${g.bonus}
              ${g.id === myId || isAdmin() ? html`<ul class="ledger" data-ledger="${g.id}"></ul>` : ''}
            </div>
          </div>`) : html`<div class="card empty">Noch keine Smallgroups.</div>`}
      </div>`);
    // Bild erst laden, wenn die Zeile aufgeklappt wird (spart Daten bei vielen Smallgroups)
    const loadPic = (gid) => { const img = $(`[data-detail="${gid}"] img[data-src]`, main); if (img && !img.getAttribute('src')) img.src = img.dataset.src; };
    $$('[data-g]', main).forEach((row) => (row.onclick = (e) => {
      const pic = e.target.closest('[data-gimg]');
      if (pic) return showPics(Number(pic.dataset.gimg));
      const gid = Number(row.dataset.g);
      if (open.has(gid)) open.delete(gid); else open.add(gid);
      $(`[data-detail="${gid}"]`, main).classList.toggle('hidden', !open.has(gid));
      if (open.has(gid)) { loadLedger(gid); loadPic(gid); }
    }));
    open.forEach((gid) => { loadLedger(gid); loadPic(gid); });
    const ap = $('[data-allpics]', main);
    if (ap) ap.onclick = () => showPics(pics[0].g.id);
    const t = $('[data-toggle]', main);
    if (t) t.onclick = () => busy(t, async () => { await api('POST', '/api/admin/settings', { leaderboardHidden: !lb.hidden }); await load(); });
  }
  async function loadLedger(gid) {
    const ul = $(`[data-ledger="${gid}"]`, main);
    if (!ul) return;
    const rows = await api('GET', `/api/groups/${gid}/points`).catch(() => []);
    set(ul, rows.length ? rows.map((r) => html`<li><span>${r.reason}</span><span class="amt ${r.amount < 0 ? 'neg' : ''}">${signed(r.amount)}</span></li>`) : html`<li>Noch keine Punkte</li>`);
  }
  await load();
  return { onRefresh: (t) => ['points', 'groups'].includes(t) && load().catch(() => {}) };
}

/* =========================================================
   Admin
   ========================================================= */
async function viewAdmin(main) {
  const [pending, groups, st] = await Promise.all([api('GET', '/api/admin/submissions?pending=1'), api('GET', '/api/admin/groups'),
    api('GET', '/api/admin/status').catch(() => null)]);
  const users = groups.groups.reduce((n, g) => n + g.users.length, 0) + groups.loose.filter((u) => u.role === 'user').length;
  const gb = (m) => (m >= 1024 ? `${(m / 1024).toFixed(1)} GB` : `${m} MB`);
  set(main, html`
    <h1>Admin</h1>
    ${st ? html`<div class="card status-line small">
      <span>🟢 <b>${st.people}</b> ${st.people === 1 ? 'Person' : 'Personen'} gerade in der App</span>
      <span>🔔 Push bei <b>${st.push.people}</b> von ${users}</span>
      ${st.uploadsMb !== null ? html`<span>💾 ${gb(st.uploadsMb)} Fotos & Videos${st.freeMb !== null ? html` · <span class="${st.freeMb < 2048 ? 'warn-text' : ''}">${gb(st.freeMb)} frei</span>` : ''}</span>` : ''}
      ${st.mail ? html`<span>✉️ Mail: ${!st.mail.configured ? html`<span class="warn-text">nicht eingerichtet</span>` : st.mail.ok ? 'bereit' : html`<span class="warn-text">Fehler</span>`}
        · <a href="#" data-mailtest>Testmail senden</a></span>` : ''}
    </div>` : ''}
    ${st?.mail?.configured && !st.mail.ok ? html`<div class="card section mail-warn">
      <b>✉️ Mailversand funktioniert nicht</b>
      <p class="small" style="margin:6px 0">${st.mail.error}</p>
      <p class="small muted" style="margin:0">Server ${st.mail.host} · Benutzer ${st.mail.user || '–'} · Absender ${st.mail.from}.
        Neue Konten kannst du bis dahin unter 👥 Smallgroups von Hand freischalten.</p>
    </div>` : ''}
    <div class="tiles">
      <a class="card tile" href="#/admin/ankuendigungen"><span class="ic">📢</span><b>Ankündigungen</b><span class="muted">Quick-Events & News, mit oder ohne Push</span></a>
      <a class="card tile" href="#/admin/challenge/neu"><span class="ic">➕</span><b>Neue Challenge</b><span class="muted">Titel, Beschrieb, Punkte, Bild, Deadline</span></a>
      <a class="card tile" href="#/admin/bewerten"><span class="ic">✅</span><b>Bewerten</b><span class="muted">${pending.length ? `${pending.length} Einreichungen offen` : 'Alles bewertet'}</span></a>
      <a class="card tile" href="#/spiel"><span class="ic">🔤</span><b>Stadt Land Youth</b><span class="muted">${S.game?.game ? 'Spiel läuft – steuern' : 'Neues Spiel starten'}</span></a>
      <a class="card tile" href="#/admin/punkte"><span class="ic">⭐</span><b>Bonuspunkte</b><span class="muted">Zusatz-Challenges & Korrekturen</span></a>
      <a class="card tile" href="#/admin/gruppen"><span class="ic">👥</span><b>Smallgroups</b><span class="muted">${plural(groups.groups.length, 'Gruppe', 'Gruppen')} · ${plural(users, 'Person', 'Personen')}</span></a>
      <a class="card tile" href="#/beamer" target="_blank"><span class="ic">📽️</span><b>Beamer-Ansicht</b><span class="muted">Für die Leinwand in der Halle</span></a>
      <a class="card tile" href="#/admin/qr"><span class="ic">📲</span><b>QR-Code & Plakat</b><span class="muted">App installieren: drucken oder auf den Beamer</span></a>
      <a class="card tile" href="#/galerie"><span class="ic">🖼️</span><b>Galerie</b><span class="muted">Alle Fotos – unpassende kannst du löschen</span></a>
    </div>
    <div class="section card">
      <h3>Tipps</h3>
      <p class="small muted" style="margin:0">Die Beamer-Ansicht in einem eigenen Fenster auf dem Laptop öffnen (Vollbild mit F11). Sie zeigt automatisch das laufende Spiel oder die Rangliste.</p>
    </div>
    <button class="btn ghost block section" data-logout>Ausloggen</button>`);
  $('[data-logout]', main).onclick = logout;
  const mt = $('[data-mailtest]', main);
  if (mt) mt.onclick = (e) => { e.preventDefault(); mailTest(); };
}

// Testmail an eine beliebige Adresse – zeigt bei Problemen direkt den Grund (z.B. Passwort falsch)
function mailTest() {
  const m = modal(html`
    <h2>✉️ Testmail senden</h2>
    <p class="small muted">Die App meldet sich beim Mailserver an und schickt eine Testmail. So siehst du, ob Bestätigungs-Mails und «Passwort vergessen» funktionieren.</p>
    <form>
      <label class="field"><span>An diese Adresse</span><input class="input" name="email" type="email" required autocomplete="email" placeholder="deine@mail.ch"></label>
      <p class="small" data-result style="margin:0 0 12px"></p>
      <div class="row" style="gap:8px"><button class="btn primary">Senden</button><button type="button" class="btn" data-close>Schliessen</button></div>
    </form>`);
  const f = $('form', m);
  const out = $('[data-result]', m);
  f.onsubmit = (e) => {
    e.preventDefault();
    const btn = $('button.primary', f);
    if (btn.disabled) return;
    btn.disabled = true;
    out.className = 'small';
    out.textContent = 'Wird gesendet …';
    api('POST', '/api/admin/mail-test', { email: f.email.value })
      .then(() => { out.textContent = `✔ Gesendet an ${f.email.value}. Schau im Posteingang nach (und im Spam-Ordner).`; })
      .catch((err) => { out.className = 'small warn-text'; out.textContent = `✘ ${err.message}`; })
      .finally(() => { btn.disabled = false; });
  };
}

async function viewChallengeEdit(main, params) {
  const editing = !!params.id;
  const copyId = !editing && params.query?.get('copy');
  let c = { title: '', description: '', points: 50, published: 1, kind: params.query?.get('kind') === 'task' ? 'task' : 'challenge', groupPhoto: 0, vote: 0, questions: [] };
  if (editing) c = (await api('GET', `/api/challenges/${params.id}`)).challenge;
  else if (copyId) {
    // Vorlage: Texte und Punkte übernehmen, neues Titelbild, Deadline leer (z.B. Rätsel für den nächsten Tag)
    const src = (await api('GET', `/api/challenges/${copyId}`)).challenge;
    c = { title: src.title, description: src.description, points: src.points, published: src.published, kind: src.kind, groupPhoto: src.groupPhoto,
      questions: src.questions, vote: src.vote };
  }
  const qRow = (q = { q: '', a: '' }) => html`
    <div class="q-row" data-qrow>
      <div class="row between"><b class="small">Antwortfeld <span data-qnum></span></b>
        <button type="button" class="btn sm ghost" data-qdel aria-label="Antwortfeld entfernen" title="Entfernen">✕</button></div>
      <textarea class="input" data-qq rows="3" maxlength="1500" placeholder="Frage oder Rätsel, z.B. «Ich erhielt einen ägyptischen Namen …»">${q.q}</textarea>
      <input class="input" data-qa maxlength="300" placeholder="Lösung (nur Admin), Varianten mit / trennen" value="${q.a}">
    </div>`;
  const word = isTask(c) ? 'Task' : 'Challenge';
  // Neue Challenge oder Entwurf → beim Freischalten melden (bei geplanten Entwürfen die gespeicherte Wahl)
  const announceDefault = c.publishAt ? !!c.publishAnnounce : !editing || !c.published;
  const pushDefault = c.publishAt ? !!c.publishPush : announceDefault;
  set(main, html`
    <a href="#/challenges" class="small">← Challenges</a>
    <h1 style="margin-top:12px">${editing ? `${word} bearbeiten` : copyId ? `${word} duplizieren` : isTask(c) ? 'Neuer Task' : 'Neue Challenge'}</h1>
    ${copyId ? html`<p class="small muted">Texte und Punkte sind übernommen. Passe z.B. den Titel an («… · 31.12.») und setze die Deadline.</p>` : ''}
    <form id="f" class="card">
      <div class="field"><span>Art</span>
        <div class="seg" style="margin:0" data-kind-seg>
          <button type="button" data-kind="challenge" class="${isTask(c) ? '' : 'on'}">📸 Challenge</button>
          <button type="button" data-kind="task" class="${isTask(c) ? 'on' : ''}">⚡ Task (Bonuspunkte)</button>
        </div>
        <p class="small muted" style="margin:6px 0 0">Tasks stehen unter «Tasks für Bonuspunkte» und laufen meist das ganze Camp. Die Punkte zählen als Bonus.</p>
      </div>
      <label class="field"><span>Titel</span><input class="input" name="title" required maxlength="80" value="${c.title}" placeholder="z.B. Smallgroup-Selfie mit einem Leiter"></label>
      <label class="field"><span>Beschreibung / Infos</span><textarea class="input" name="description" maxlength="4000" placeholder="Was ist zu tun? Regeln, Tipps, Bibelvers …">${c.description}</textarea></label>
      <div class="two-col">
        <label class="field"><span>Punkte (max.)</span><input class="input" name="points" type="number" min="0" inputmode="numeric" value="${c.points}" ${c.vote ? 'readonly' : ''}></label>
        <label class="field"><span>Deadline (optional)</span><input class="input" name="deadline" type="datetime-local" value="${toLocalInput(c.deadline)}"></label>
      </div>
      <div class="field"><span>Titelbild</span>
        <div class="cover-preview"><img data-cover-img alt="Vorschau Titelbild"></div>
        <div class="row" style="margin-top:8px">
          <button type="button" class="btn sm" data-cover-auto>🎨 ${c.image ? 'Neu im JFC-Stil' : 'Andere Variante'}</button>
          <label class="btn sm upload-btn">📷 Eigenes Bild<input type="file" accept="image/*" name="image"></label>
        </div>
        <p class="small muted" style="margin:6px 0 0" data-cover-hint></p>
      </div>
      <div class="field"><span>✍️ Antwortfelder (optional)</span>
        <p class="small muted" style="margin:0 0 8px">Für Rätsel und Quiz: Jede Frage bekommt ein Antwortfeld, die Smallgroups antworten direkt in der App (Foto ist dann freiwillig).
          Die Lösung sehen die Smallgroups erst nach der Deadline. Beim Bewerten zeigt die App, welche Antworten zur Lösung passen.</p>
        <div class="stack" data-qlist>${(c.questions || []).map((q) => qRow(q))}</div>
        <button type="button" class="btn sm" data-qadd style="margin-top:8px">+ Antwortfeld</button>
      </div>
      <label class="check" style="margin-bottom:10px"><input type="checkbox" name="groupPhoto" ${c.groupPhoto ? 'checked' : ''}> <span>🖼️ Hochgeladenes Foto wird das Profilbild der Smallgroup (Start-Challenge)</span></label>
      <label class="check" style="margin-bottom:10px"><input type="checkbox" name="vote" ${c.vote ? 'checked' : ''}> <span>⭐ Smallgroups bewerten gegenseitig ihre Videos (1–10)
        <span class="small muted" style="display:block;font-weight:400">Ein Video pro Smallgroup. Punkte nach Durchschnitt: 1. Platz 30, 2. Platz 20, 3. Platz 15, alle anderen 5. Du beendest die Abstimmung auf der Seite des Tasks.</span></span></label>
      <label class="check" style="margin-bottom:10px"><input type="checkbox" name="published" ${c.published ? 'checked' : ''}> <span>Für alle sichtbar (sonst Entwurf)</span></label>
      <label class="field ${c.published ? 'hidden' : ''}" data-schedule><span>⏰ Automatisch freischalten am (optional)</span>
        <input class="input" type="datetime-local" name="publishAt" value="${toLocalInput(c.publishAt)}">
        <span class="small muted" style="display:block;margin-top:6px;font-weight:400">Leer = bleibt Entwurf, bis du «🚀 Freischalten» tippst. Ankündigung und Push gemäss den Häkchen unten.</span></label>
      <div class="adminbar" style="margin-bottom:16px;padding:12px">
        <label class="check" style="margin-bottom:8px"><input type="checkbox" name="announce" ${announceDefault ? 'checked' : ''}> <span>📢 Auf der Startseite ankündigen</span></label>
        <label class="check"><input type="checkbox" name="push" ${pushDefault ? 'checked' : ''}> <span>🔔 Push-Benachrichtigung an alle senden</span></label>
        <p class="small muted" style="margin:8px 0 0">${editing && c.published ? 'Nur ankreuzen, wenn du die Änderung nochmals melden willst.' : 'Wird gemeldet, sobald sie für alle sichtbar ist.'}</p>
      </div>
      <button class="btn primary block big" data-submit>${editing ? 'Speichern' : `${word} erstellen`}</button>
    </form>
    ${editing ? html`<button class="btn danger block section" data-del>${word} löschen</button>` : ''}`);
  let kind = isTask(c) ? 'task' : 'challenge';
  const qlist = $('[data-qlist]', main);
  const renumber = () => $$('[data-qrow]', qlist).forEach((r, i) => { $('[data-qnum]', r).textContent = i + 1; });
  qlist.addEventListener('click', (e) => {
    const del = e.target.closest('[data-qdel]');
    if (!del) return;
    const row = del.closest('[data-qrow]');
    if ($('[data-qq]', row).value.trim() && !confirm('Dieses Antwortfeld entfernen?')) return;
    row.replaceWith();
    renumber();
  });
  $('[data-qadd]', main).onclick = () => {
    qlist.insertAdjacentHTML('beforeend', String(qRow()));
    renumber();
    $$('[data-qq]', qlist).at(-1).focus();
  };
  renumber();
  const voteBox = $('[name=vote]', main);
  const pointsInput = $('[name=points]', main);
  voteBox.addEventListener('change', () => { pointsInput.readOnly = voteBox.checked; if (voteBox.checked) pointsInput.value = 30; });
  const pubBox = $('[name=published]', main);
  pubBox.addEventListener('change', () => $('[data-schedule]', main).classList.toggle('hidden', pubBox.checked));

  // Titelbild: automatisch im JFC-Stil (aus dem Titel), eigenes Foto oder bestehendes Bild behalten
  const { coverFiles } = await import('./cover.js');
  const titleInput = $('[name=title]', main);
  const fileInput = $('[name=image]', main);
  const preview = $('[data-cover-img]', main);
  const hint = $('[data-cover-hint]', main);
  const autoBtn = $('[data-cover-auto]', main);
  let mode = c.image ? 'keep' : 'auto';
  let variant = 0;
  let previewUrl = null;
  const showPreview = (src) => { if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = src.startsWith('blob:') ? src : null; preview.src = src; };
  async function renderAuto() {
    const { image } = await coverFiles(titleInput.value || (kind === 'task' ? 'Neuer Task' : 'Neue Challenge'), variant, kind);
    if (mode === 'auto') showPreview(URL.createObjectURL(image));
  }
  function updateHint() {
    hint.textContent = mode === 'auto' ? 'Wird automatisch aus dem Titel erstellt. «Andere Variante» für ein anderes Design.'
      : mode === 'file' ? 'Dein eigenes Bild wird verwendet.' : 'Aktuelles Titelbild bleibt.';
    autoBtn.textContent = mode === 'auto' ? '🔄 Andere Variante' : '🎨 Im JFC-Stil erstellen';
  }
  if (mode === 'keep') preview.src = c.image; else renderAuto();
  updateHint();
  $$('[data-kind]', main).forEach((b) => (b.onclick = () => {
    kind = b.dataset.kind;
    $$('[data-kind]', main).forEach((x) => x.classList.toggle('on', x === b));
    if (!editing) $('[data-submit]', main).textContent = kind === 'task' ? 'Task erstellen' : 'Challenge erstellen';
    if (mode === 'auto') renderAuto();
  }));
  let typing;
  titleInput.addEventListener('input', () => { if (mode === 'auto') { clearTimeout(typing); typing = setTimeout(renderAuto, 250); } });
  autoBtn.onclick = () => { if (mode === 'auto') variant++; mode = 'auto'; fileInput.value = ''; updateHint(); renderAuto(); };
  fileInput.onchange = () => {
    const f = fileInput.files[0];
    if (!f) return;
    mode = 'file';
    showPreview(URL.createObjectURL(f));
    updateHint();
  };

  $('#f', main).onsubmit = (e) => {
    e.preventDefault();
    const form = e.target;
    busy(e.submitter, async () => {
      const el = form.elements;
      const fd = new FormData();
      fd.append('title', el.namedItem('title').value);
      fd.append('description', el.namedItem('description').value);
      fd.append('points', el.namedItem('points').value || '0');
      const dl = el.namedItem('deadline').value;
      fd.append('deadline', dl ? new Date(dl).toISOString() : '');
      fd.append('published', el.namedItem('published').checked ? '1' : '0');
      fd.append('kind', kind);
      fd.append('groupPhoto', el.namedItem('groupPhoto').checked ? '1' : '0');
      fd.append('vote', voteBox.checked ? '1' : '0');
      fd.append('questions', JSON.stringify($$('[data-qrow]', qlist)
        .map((r) => ({ q: $('[data-qq]', r).value.trim(), a: $('[data-qa]', r).value.trim() })).filter((q) => q.q)));
      const pa = el.namedItem('publishAt').value;
      fd.append('publishAt', !el.namedItem('published').checked && pa ? new Date(pa).toISOString() : '');
      fd.append('announce', el.namedItem('announce').checked ? '1' : '0');
      fd.append('push', el.namedItem('push').checked ? '1' : '0');
      const img = fileInput.files[0];
      if (mode === 'file' && img) {
        fd.append('image', await shrinkImage(img, 1800));
        fd.append('thumb', await shrinkImage(img, 320, 0.75));
      } else if (mode === 'auto') {
        const cover = await coverFiles(el.namedItem('title').value, variant, kind);
        fd.append('image', cover.image);
        fd.append('thumb', cover.thumb);
      }
      const res = await api(editing ? 'PUT' : 'POST', editing ? `/api/admin/challenges/${params.id}` : '/api/admin/challenges', fd);
      toast(`${editing ? 'Gespeichert ✔' : `${kind === 'task' ? 'Task' : 'Challenge'} erstellt 🎉`}${pushInfo(res.push)}`, 'ok');
      go(`/challenges/${editing ? params.id : res.id}`);
    });
  };
  const del = $('[data-del]', main);
  if (del) del.onclick = () => {
    if (!confirm(`${word} inkl. aller Bilder und vergebenen Punkte löschen?`)) return;
    busy(del, async () => { await api('DELETE', `/api/admin/challenges/${params.id}`); toast('Gelöscht'); go('/challenges'); });
  };
}

async function viewReview(main) {
  let tab = 'pending';
  async function load() {
    const subs = await api('GET', `/api/admin/submissions${tab === 'pending' ? '?pending=1' : ''}`);
    set(main, html`
      <h1>Bewerten</h1>
      <div class="seg"><button data-t="pending" class="${tab === 'pending' ? 'on' : ''}">Offen</button><button data-t="all" class="${tab === 'all' ? 'on' : ''}">Alle</button></div>
      ${subs.length ? subs.map((s) => submissionCard(s, { showChallenge: true })) : html`<div class="card empty"><div class="big">✅</div>Nichts zu bewerten.</div>`}`);
    $$('[data-t]', main).forEach((b) => (b.onclick = () => { tab = b.dataset.t; load(); }));
    bindSubmissionCards(main, load);
  }
  await load();
  let t;
  return { onRefresh: (topic) => { if (topic === 'submissions' && !main.contains(document.activeElement)) { clearTimeout(t); t = setTimeout(() => load().catch(() => {}), 500); } } };
}

async function viewPoints(main) {
  const selected = new Set();
  let amount = 10;
  async function load() {
    const [{ groups }, ledger] = await Promise.all([api('GET', '/api/admin/groups'), api('GET', '/api/admin/points')]);
    set(main, html`
      <h1>Bonuspunkte</h1>
      <form class="card" id="f">
        <div class="field"><span class="small muted" style="font-weight:600">Smallgroups (mehrere möglich)</span>
          <div class="chips" style="margin-top:8px">${groups.length ? groups.map((g) => html`<button type="button" class="chip ${selected.has(g.id) ? 'on' : ''}" data-g="${g.id}">${g.name}</button>`) : html`<span class="muted small">Noch keine Smallgroups</span>`}</div>
          ${groups.length > 1 ? html`<button type="button" class="btn sm ghost" style="margin-top:8px" data-allg>Alle auswählen</button>` : ''}
        </div>
        <div class="field"><span class="small muted" style="font-weight:600">Punkte</span>
          <div class="row" style="margin-top:8px">
            ${[5, 10, 20, 50].map((n) => html`<button type="button" class="chip ${amount === n ? 'on' : ''}" data-a="${n}">+${n}</button>`)}
            <input class="input" style="width:100px;min-height:38px;padding:6px 10px" type="number" inputmode="numeric" name="amount" value="${amount}">
          </div>
          <p class="small muted" style="margin:6px 0 0">Negativ für Abzug, z.B. -10</p>
        </div>
        <label class="field"><span>Grund</span><input class="input" name="reason" list="reasons" required maxlength="120" placeholder="z.B. Zusatz-Challenge: Lobpreis-Flashmob"></label>
        <datalist id="reasons"><option value="Zusatz-Challenge"><option value="Bei der Abendaktion dabei"><option value="Pünktlich beim Programm"><option value="Spezialauftrag erledigt"></datalist>
        <button class="btn primary block big">Punkte vergeben</button>
      </form>
      <div class="section"><h3>Verlauf</h3>
        <div class="card"><ul class="ledger" style="margin:0">
          ${ledger.length ? ledger.map((p) => html`<li><span><b>${p.groupName}</b> · ${p.reason}<br><span class="muted small">${fmtDate(p.createdAt)} · ${({ bonus: '⭐ Bonus', challenge: '📸 Challenge', game: '🔤 Spiel' })[p.source]}</span></span>
            <span class="row" style="flex-wrap:nowrap"><span class="amt ${p.amount < 0 ? 'neg' : ''}">${signed(p.amount)}</span>${p.source === 'bonus' ? html`<button class="btn sm ghost" data-del="${p.id}" aria-label="Löschen">✕</button>` : ''}</span></li>`) : html`<li>Noch keine Punkte vergeben</li>`}
        </ul></div></div>`);
    const form = $('#f', main);
    const amountEl = form.elements.namedItem('amount');
    const reasonEl = form.elements.namedItem('reason');
    $$('[data-g]', main).forEach((b) => (b.onclick = () => { const id = Number(b.dataset.g); selected.has(id) ? selected.delete(id) : selected.add(id); b.classList.toggle('on'); }));
    $('[data-allg]', main)?.addEventListener('click', () => { groups.forEach((g) => selected.add(g.id)); $$('[data-g]', main).forEach((b) => b.classList.add('on')); });
    $$('[data-a]', main).forEach((b) => (b.onclick = () => { amount = Number(b.dataset.a); amountEl.value = amount; $$('[data-a]', main).forEach((x) => x.classList.toggle('on', x === b)); }));
    amountEl.oninput = () => { amount = Number(amountEl.value); $$('[data-a]', main).forEach((x) => x.classList.toggle('on', Number(x.dataset.a) === amount)); };
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!selected.size) return toast('Mindestens eine Smallgroup auswählen', 'error');
      busy(e.submitter, async () => {
        await api('POST', '/api/admin/points', { groupIds: [...selected], amount: Number(amountEl.value), reason: reasonEl.value });
        toast(`${signed(Number(amountEl.value))} Punkte an ${plural(selected.size, 'Smallgroup', 'Smallgroups')} ✔`, 'ok');
        selected.clear();
        await load();
      });
    };
    $$('[data-del]', main).forEach((b) => (b.onclick = () => {
      if (!confirm('Diesen Bonus-Eintrag löschen?')) return;
      busy(b, async () => { await api('DELETE', `/api/admin/points/${b.dataset.del}`); await load(); });
    }));
  }
  await load();
  return {};
}

async function viewGroups(main) {
  const open = new Set();
  async function load() {
    const { groups, loose, mailConfigured } = await api('GET', '/api/admin/groups');
    const pending = [...groups.flatMap((g) => g.users.map((u) => ({ ...u, gid: g.id }))), ...loose.filter((u) => u.role === 'user').map((u) => ({ ...u, gid: null }))]
      .filter((u) => !u.verified);
    const options = (sel) => html`<option value="">– keine –</option>${groups.map((g) => html`<option value="${g.id}" ${g.id === sel ? 'selected' : ''}>${g.name}</option>`)}`;
    const member = (u, gid) => html`
      <div class="member"><div class="who"><b>${u.name}</b> ${u.verified ? '' : html`<span class="badge warn">nicht bestätigt</span>`}<span class="muted small">${u.email}</span></div>
        ${u.verified ? '' : html`<button class="btn sm" data-verify="${u.id}" title="E-Mail manuell bestätigen">✔︎ Freischalten</button>`}
        <select class="input" data-move="${u.id}">${options(gid)}</select>
        <button class="btn sm ghost" data-pw="${u.id}" title="Passwort zurücksetzen">🔑</button>
        <button class="btn sm ghost" data-deluser="${u.id}" title="Konto löschen">🗑️</button></div>`;
    set(main, html`
      <h1>Smallgroups</h1>
      ${!mailConfigured && S.config.emailVerification ? html`<div class="notice error" style="margin-bottom:14px">⚠️ Der Mailversand ist noch nicht eingerichtet (SMTP). Neue Konten bekommen keine Bestätigungs-Mail – schalte sie hier mit «Freischalten» frei.</div>` : ''}
      ${pending.length ? html`<div class="card" style="margin-bottom:14px"><h3>Warten auf Bestätigung (${pending.length})</h3>
        <p class="small muted" style="margin:0 0 4px">Diese Personen haben ihre E-Mail noch nicht bestätigt. Wenn die Mail nicht ankommt, kannst du sie hier freischalten.</p>
        ${pending.map((u) => member(u, u.gid))}</div>` : ''}
      <form class="card row" id="nf"><input class="input grow" name="name" placeholder="Neue Smallgroup (optional vorab erstellen)" maxlength="40" required><button class="btn primary">Erstellen</button></form>
      <div class="section">
        ${groups.map((g) => html`
          <details class="card" data-gid="${g.id}" ${open.has(g.id) ? 'open' : ''}>
            <summary class="row between"><div class="row" style="gap:10px">${groupAvatar(g)}<div><b>${g.name}</b><div class="small muted">${plural(g.users.length, 'Person', 'Personen')} · ${g.total} Punkte</div></div></div><span class="join-code" style="font-size:16px">${g.code}</span></summary>
            <div style="margin-top:12px">
              ${g.users.map((u) => member(u, g.id))}
              <div class="row" style="margin-top:12px"><button class="btn sm" data-rename="${g.id}">✏️ Umbenennen</button>
                ${g.image ? html`<button class="btn sm" data-delimg="${g.id}">🖼️ Gruppenbild entfernen</button>` : ''}
                <button class="btn sm danger" data-delgroup="${g.id}">Gruppe löschen</button></div>
            </div>
          </details>`)}
        ${!groups.length ? html`<div class="card empty">Noch keine Smallgroups.</div>` : ''}
      </div>
      ${loose.some((u) => u.role === 'user') ? html`<div class="section"><h3>Ohne Smallgroup</h3><div class="card">${loose.filter((u) => u.role === 'user').map((u) => member(u, null))}</div></div>` : ''}`);

    $$('details[data-gid]', main).forEach((d) => d.addEventListener('toggle', () => { const id = Number(d.dataset.gid); d.open ? open.add(id) : open.delete(id); }));
    $('#nf', main).onsubmit = (e) => { e.preventDefault(); busy(e.submitter, async () => { await api('POST', '/api/admin/groups', { name: e.target.elements.namedItem('name').value }); await load(); }); };
    $$('[data-move]', main).forEach((s) => (s.onchange = () => busy(null, async () => { await api('PUT', `/api/admin/users/${s.dataset.move}`, { groupId: s.value || null }); toast('Verschoben ✔', 'ok'); await load(); })));
    $$('[data-pw]', main).forEach((b) => (b.onclick = () => {
      const pw = prompt('Neues Passwort (mind. 8 Zeichen):');
      if (pw) busy(b, async () => { await api('PUT', `/api/admin/users/${b.dataset.pw}`, { password: pw }); toast('Passwort geändert ✔', 'ok'); });
    }));
    $$('[data-delimg]', main).forEach((b) => (b.onclick = () => {
      if (confirm('Gruppenbild entfernen? Die Smallgroup kann bei der Start-Challenge ein neues hochladen, solange sie nicht bewertet ist.')) {
        busy(b, async () => { await api('DELETE', `/api/admin/groups/${b.dataset.delimg}/image`); toast('Entfernt ✔', 'ok'); await load(); });
      }
    }));
    $$('[data-verify]', main).forEach((b) => (b.onclick = () => busy(b, async () => {
      await api('PUT', `/api/admin/users/${b.dataset.verify}`, { verified: true });
      toast('Freigeschaltet ✔', 'ok');
      await load();
    })));
    $$('[data-deluser]', main).forEach((b) => (b.onclick = () => {
      if (confirm('Konto löschen? Die Punkte der Smallgroup bleiben.')) busy(b, async () => { await api('DELETE', `/api/admin/users/${b.dataset.deluser}`); await load(); });
    }));
    $$('[data-rename]', main).forEach((b) => (b.onclick = () => {
      const name = prompt('Neuer Name:');
      if (name) busy(b, async () => { await api('PUT', `/api/admin/groups/${b.dataset.rename}`, { name }); await load(); });
    }));
    $$('[data-delgroup]', main).forEach((b) => (b.onclick = () => {
      if (confirm('Smallgroup inkl. aller Punkte und Einreichungen löschen? Die Personen bleiben ohne Gruppe.')) busy(b, async () => { await api('DELETE', `/api/admin/groups/${b.dataset.delgroup}`); await load(); });
    }));
  }
  await load();
  return { onRefresh: (t) => t === 'groups' && !main.contains(document.activeElement) && load().catch(() => {}) };
}

async function logout() {
  await api('POST', '/api/logout').catch(() => {});
  disconnectSocket();
  S.me = null;
  go('/login');
}

/* =========================================================
   Stadt Land Youth
   ========================================================= */
const ROLL_MS = 2500;
const COUNT_MS = 5000;
const LETTERS = 'ABCDEFGHIJKLMNOPRSTUVWZ';

function stageHtml() {
  return html`<div class="stage" data-stage><div class="label">Der Buchstabe ist …</div><div class="letter">?</div><div class="count"></div></div>`;
}
// Animiert Buchstaben-Würfeln und Countdown – läuft auf allen Geräten synchron zur Serverzeit
function tickStage(root, round) {
  const stage = $('[data-stage]', root);
  if (!stage || !round) return;
  const t = now();
  const letterEl = $('.letter', stage), countEl = $('.count', stage), label = $('.label', stage);
  if (t < round.playAt - COUNT_MS) {
    stage.classList.add('rolling');
    letterEl.textContent = LETTERS[Math.floor(Math.random() * LETTERS.length)];
    label.textContent = 'Der Buchstabe ist …';
  } else {
    if (stage.classList.contains('rolling') || letterEl.textContent !== round.letter) {
      stage.classList.remove('rolling');
      letterEl.textContent = round.letter;
      letterEl.classList.remove('pop'); void letterEl.offsetWidth; letterEl.classList.add('pop');
      vibrate(60);
    }
    label.textContent = 'Bereit machen!';
    const n = Math.max(1, Math.ceil((round.playAt - t) / 1000));
    if (countEl.dataset.n !== String(n)) { countEl.dataset.n = n; countEl.innerHTML = `<span>${n}</span>`; }
  }
}
const fmtTimer = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// Wer schreibt in meiner Smallgroup mit? (max. Handys pro Smallgroup, vom Admin festgelegt)
function seatsHtml(s) {
  if (!s?.game || s.game.solo || s.isAdmin || !s.joined) return '';
  const max = s.game.maxPlayers;
  if (!max) return html`<p class="small muted" style="margin:0">✍️ Alle aus eurer Smallgroup können mitschreiben.</p>`;
  const me = S.me?.user.id;
  return html`
    <div class="row between"><b>✍️ Schreiben für eure Smallgroup (${s.myPlayers.length}/${max})</b>
      ${s.mySeat ? html`<button class="btn sm ghost" data-seat-release>Platz freigeben</button>`
        : s.seatsFree ? html`<button class="btn sm primary" data-seat-take>Ich schreibe mit</button>` : ''}</div>
    <div class="chips" style="margin-top:8px">${s.myPlayers.length
      ? s.myPlayers.map((p) => html`<span class="chip ${p.id === me ? 'me' : ''}">${p.id === me ? `${p.name} (du)` : p.name}</span>`)
      : html`<span class="small muted">Noch niemand – nimm einen Platz!</span>`}</div>
    ${!s.mySeat && !s.seatsFree ? html`<p class="small muted" style="margin:8px 0 0">👀 Alle Plätze sind besetzt – du siehst das Antwortblatt live und hilfst mündlich mit. Wird ein Platz frei, kannst du übernehmen.</p>` : ''}`;
}

function progressHtml(s) {
  const total = s.game.categories.length;
  return html`<div class="progress">${s.groups.map((g) => {
    const filled = s.progress?.find((p) => p.groupId === g.id)?.filled ?? 0;
    return html`<div class="prog"><span>${g.id === s.myGroupId ? html`<b>${g.name}</b>` : g.name}</span><span class="muted small">${filled}/${total}</span><div class="bar"><i style="width:${(filled / total) * 100}%"></i></div></div>`;
  })}</div>`;
}

function totalsHtml(s) {
  if (!s.round) return '';
  const rows = s.groups.map((g) => ({ ...g, total: s.totals[g.id] || 0 })).sort((a, b) => b.total - a.total);
  return html`<div class="card section"><h3>Spielstand ${s.game.title}</h3>
    <ul class="ledger" style="margin:0">${rows.map((g, i) => html`<li><span>${medal(i)} ${g.id === s.myGroupId ? html`<b>${g.name}</b>` : g.name}</span><span class="amt">${g.total}</span></li>`)}</ul></div>`;
}

function stopperText(r) {
  return r.stoppedBy ? `${r.stoppedBy} war am schnellsten` : r.endsAt && r.stoppedAt >= r.endsAt ? 'Die Zeit ist abgelaufen' : 'Die Runde wurde beendet';
}

async function viewGame(main) {
  let key = '';
  const pending = {};      // Debounce-Timer pro Feld
  let answers = [];        // eigene Antworten (lokal)
  const draft = {};        // Admin: angeklickte Punkte {roundId: {groupId: {idx: pts}}}

  const ctl = {
    onGame: update,
    onAnswer(p) {
      const s = S.game;
      if (!s?.round || p.roundId !== s.round.id || p.by === S.me.user.id) return;
      answers[p.idx] = p.value;
      const input = $(`input[data-idx="${p.idx}"]`, main);
      if (input && document.activeElement !== input) { input.value = p.value; input.classList.toggle('filled', !!p.value.trim()); }
      updateFilled();
    },
    onStopped(p) {
      flushAll();
      $$('.answers input', main).forEach((i) => (i.disabled = true));
      $('.answers', main)?.classList.add('locked');
      toast(`🛑 STOPP! ${p.by ? p.by + ' war am schnellsten' : 'Runde vorbei'}`);
    },
    onRefresh() {},
    destroy() { clearInterval(ticker); flushAll(); },
  };
  const ticker = setInterval(tick, 120);

  function flushAll() {
    for (const idx of Object.keys(pending)) { clearTimeout(pending[idx]); delete pending[idx]; send(Number(idx)); }
  }
  function send(idx) {
    const s = S.game;
    if (!s?.round) return;
    S.socket?.emit('game:answer', { roundId: s.round.id, idx, value: answers[idx] ?? '' }, (res) => { if (res?.error && !/vorbei/.test(res.error)) fail(new Error(res.error)); });
  }
  function updateFilled() {
    const s = S.game;
    if (!s?.game) return;
    const total = s.game.categories.length;
    const filled = s.game.categories.filter((_, i) => (answers[i] || '').trim()).length;
    const el = $('[data-filled]', main);
    if (el) el.textContent = `${filled}/${total} ausgefüllt`;
    $('.stop-btn', main)?.classList.toggle('notyet', filled < total);
  }

  function tick() {
    const s = S.game;
    const r = s?.round;
    if (!r) return;
    if (r.phase === 'countdown') {
      if (now() >= r.playAt) { r.phase = 'playing'; update(s); return; }
      tickStage(main, r);
    }
    const timer = $('[data-timer]', main);
    if (timer && r.endsAt) timer.textContent = fmtTimer(r.endsAt - now());
  }

  function keyOf(s) {
    const r = s.round;
    return [s.game?.id, r?.id, r?.phase, s.joined, s.myGroupId, s.isAdmin, s.canWrite].join('|');
  }

  function update(s) {
    if (!s) { set(main, html`<div class="empty">Verbinde …</div>`); return; }
    const k = keyOf(s);
    if (k !== key) {
      key = k;
      if (s.round && (s.round.phase === 'playing' || s.round.phase === 'countdown')) {
        answers = [...(s.myAnswers || [])];
      }
      set(main, render(s));
      bind(s);
      tick();
    }
    renderParts(s);
  }

  // ---------- Teile, die sich laufend ändern ----------
  function renderParts(s) {
    set($('[data-part=groupcount]', main), s.game ? `(${s.groups.length})` : '');
    set($('[data-part=groups]', main), s.game ? (s.groups.length ? html`<div class="chips">${s.groups.map((g) => html`<span class="chip ${g.id === s.myGroupId ? 'me' : ''}">${g.name}${s.game.maxPlayers ? html` · ✍️${g.players}` : ''}${s.isAdmin ? html` <button class="btn sm ghost" style="min-height:20px;padding:0 4px" data-kick="${g.id}" title="Entfernen">✕</button>` : ''}</span>`)}</div>` : html`<p class="muted small" style="margin:0">Noch niemand dabei …</p>`) : '');
    set($('[data-part=seats]', main), seatsHtml(s));
    $('[data-seat-take]', main)?.addEventListener('click', (e) => busy(e.currentTarget, () => api('POST', '/api/game/seat')));
    $('[data-seat-release]', main)?.addEventListener('click', (e) => {
      if (s.round?.phase === 'playing' && !confirm('Platz freigeben? Du kannst dann nur noch zuschauen, jemand anderes kann übernehmen.')) return;
      busy(e.currentTarget, () => api('POST', '/api/game/seat/release'));
    });
    set($('[data-part=progress]', main), s.game && s.progress ? progressHtml(s) : '');
    set($('[data-part=totals]', main), s.game ? totalsHtml(s) : '');
    if (s.reveal) set($('[data-part=reveal]', main), s.isAdmin ? scoringHtml(s) : revealHtml(s));
    $$('[data-kick]', main).forEach((b) => (b.onclick = () => { if (confirm(S.game?.game?.solo ? 'Diese Person aus dem Spiel entfernen?' : 'Smallgroup aus dem Spiel entfernen?')) busy(b, () => api('POST', `/api/admin/game/kick/${b.dataset.kick}`)); }));
    if (s.isAdmin && s.reveal) bindScoring(s);
  }

  function revealHtml(s) {
    const scored = s.round.phase === 'scored';
    const sums = Object.fromEntries(s.reveal.map((row) => [row.groupId, row.answers.reduce((a, x) => a + (x.points || 0), 0)]));
    return html`
      ${scored ? html`<div class="sums" style="margin-bottom:12px">${[...s.reveal].sort((a, b) => sums[b.groupId] - sums[a.groupId]).map((row) => html`<span class="chip ${row.groupId === s.myGroupId ? 'me' : ''}">${row.name}: ${signed(sums[row.groupId])}</span>`)}</div>` : ''}
      ${s.game.categories.map((cat, i) => html`
        <div class="cat-block"><h4>${cat}</h4>
          ${s.reveal.map((row) => html`<div class="ans-row ${row.groupId === s.myGroupId ? 'mine' : ''}"><span class="g">${row.name}</span><span class="a">${row.answers[i].value || '–'}</span><span class="pts">${scored ? signed(row.answers[i].points) : row.answers[i].zero ? '0' : ''}</span></div>`)}
        </div>`)}`;
  }

  const pointsOf = (s, gid, i) => {
    const d = draft[s.round.id]?.[gid]?.[i];
    if (d !== undefined) return d;
    const a = s.reveal.find((r) => r.groupId === gid).answers[i];
    return s.round.phase === 'scored' ? a.points : a.suggested;
  };
  function scoringHtml(s) {
    const sc = s.rules?.scoring || SCORING_FALLBACK;
    const chips = [...new Set([0, sc.dup, sc.unique, sc.only])].sort((a, b) => a - b);
    const sums = Object.fromEntries(s.reveal.map((row) => [row.groupId, s.game.categories.reduce((a, _, i) => a + pointsOf(s, row.groupId, i), 0)]));
    return html`
      <p class="small muted">Vorschlag: ${sc.only} = als einzige ${s.game.solo ? 'Person' : 'Gruppe'} etwas, ${sc.unique} = Wort hat sonst niemand, ${sc.dup} = doppelt, 0 = leer, falscher Buchstabe oder nur der Anfangsbuchstabe. Tippe zum Ändern.</p>
      ${s.game.categories.map((cat, i) => html`
        <div class="cat-block"><h4>${cat}</h4>
          ${s.reveal.map((row) => {
            const p = pointsOf(s, row.groupId, i);
            return html`<div class="ans-row admin"><div><span class="g">${row.name}</span><div class="a">${row.answers[i].value || '–'}</div></div>
              <div class="score-chips">${chips.map((v) => html`<button type="button" class="${p === v ? 'on' : ''}" data-score="${row.groupId}:${i}:${v}">${v}</button>`)}</div></div>`;
          })}
        </div>`)}
      <div class="sticky-actions">
        <div class="sums" style="margin-bottom:8px">${s.reveal.map((row) => html`<span class="chip">${row.name}: <b>${sums[row.groupId]}</b></span>`)}</div>
        <button class="btn primary block big" data-score-save>${s.round.phase === 'scored' ? 'Punkte aktualisieren' : 'Punkte vergeben ✔'}</button>
      </div>`;
  }
  function bindScoring(s) {
    $$('[data-score]', main).forEach((b) => (b.onclick = () => {
      const [gid, i, v] = b.dataset.score.split(':').map(Number);
      ((draft[s.round.id] ||= {})[gid] ||= {})[i] = v;
      renderParts(S.game);
    }));
    const save = $('[data-score-save]', main);
    if (save) save.onclick = () => busy(save, async () => {
      const points = {};
      for (const row of s.reveal) points[row.groupId] = s.game.categories.map((_, i) => pointsOf(s, row.groupId, i));
      await api('POST', '/api/admin/game/score', { points });
      toast('Punkte vergeben 🎉', 'ok');
    });
  }

  // ---------- Grundgerüst je nach Phase ----------
  function render(s) {
    const g = s.game;
    const r = s.round;
    const solo = g ? g.solo : s.rules?.solo;
    if (!g) return s.isAdmin ? html`${createGameHtml(s)}${lastResultCard(s)}` : html`
      <h1>Stadt Land Youth</h1>
      ${DEMO ? html`<div class="demobar stack" style="margin-bottom:14px"><b>🧪 Demo</b>
        <p class="small muted" style="margin:0">Im Camp eröffnet der Admin das Spiel. Hier kannst du es selbst starten – zwei Bot-Smallgroups spielen gegen dich.</p>
        <button class="btn primary block big" data-demo-game>Spiel gegen Bots starten</button>
        <button class="btn block" data-demo-solo>🙋 Open Lobby (jede Person für sich)</button></div>` : ''}
      <div class="card empty"><div class="big">🔤</div>Gerade läuft kein Spiel.<br>Sobald es losgeht, erscheint es hier – mit einem roten Punkt unten.</div>
      ${lastResultCard(s)}
      <div class="card section"><h3>So geht's</h3>
        ${solo ? html`<p class="small muted" style="margin:0">1. Tritt der Open Lobby bei – du spielst für dich allein, ohne Smallgroup.<br>2. Ein zufälliger Buchstabe erscheint, dann zählt es von 5 runter – fülle alle Kategorien aus.<br>3. Wer zuerst fertig ist, drückt STOPP – dann ist für alle Schluss!<br>4. Die Punkte zählen nur in diesem Spiel, nicht in der Rangliste.</p></div>`
        : html`<p class="small muted" style="margin:0">1. Eine Person eurer Smallgroup tritt dem Spiel bei – dann seid ihr alle dabei.<br>2. Pro Smallgroup schreiben bis zu 2 Handys mit (stellt der Admin ein), die anderen sehen das Antwortblatt live und helfen mündlich.<br>3. Ein zufälliger Buchstabe erscheint, dann zählt es von 5 runter – füllt alle Kategorien aus.<br>4. Die erste Gruppe, die fertig ist, drückt STOPP – dann ist für alle Schluss!<br>5. Pro Spiel gibt es ${roundsText(s.rules?.rounds)}.</p></div>`}
      <div class="card section"><h3>Punkte pro Kategorie</h3>${gameRulesList(s.rules)}</div>`;

    const head = html`<div class="game-head"><div><div class="small muted">${r ? `Runde ${r.no}${g.rounds ? ` von ${g.rounds}` : ''}` : `${solo ? 'Open Lobby' : 'Lobby'} · ${roundsText(g.rounds)}`}${s.usedLetters?.length ? ` · gespielt: ${s.usedLetters.join(' ')}` : ''}</div><h1>${g.title}</h1></div>${g.timeLimit ? html`<span class="badge">⏱ ${fmtTimer(g.timeLimit * 1000)}</span>` : ''}</div>`;
    const joinBtn = solo && !s.joined
      ? html`<button class="btn ${s.isAdmin ? '' : 'primary big'} block" data-join>✋ ${s.isAdmin ? 'Selbst mitspielen' : 'Mitspielen'}</button>
          <p class="small muted center" style="margin:8px 0 0">${s.isAdmin ? 'Du spielst als «Admin» mit und leitest das Spiel weiter.' : 'Du spielst für dich allein. Die Punkte zählen nur in diesem Spiel.'}</p>`
      : !s.joined && !s.isAdmin
      ? (s.myGroupId ? html`<button class="btn primary block big" data-join>✋ Mit meiner Smallgroup beitreten</button>
          ${g.maxPlayers ? html`<p class="small muted center" style="margin:8px 0 0">Du schreibst dann für eure Smallgroup mit (max. ${g.maxPlayers === 1 ? '1 Handy' : `${g.maxPlayers} Handys`} pro Smallgroup).</p>` : ''}`
        : html`<div class="card muted">Tritt zuerst auf der Home-Seite einer Smallgroup bei.</div>`)
      : '';
    const seatsCard = s.joined && !s.isAdmin && !solo ? html`<div class="card section" data-part="seats"></div>` : '';
    const groupsCard = html`<div class="card section"><h3>Dabei <span data-part="groupcount"></span></h3><div data-part="groups"></div></div>`;
    const phase = r?.phase;

    // Lobby / zwischen den Runden
    if (!r || phase === 'scored') {
      const done = lastRoundDone(s);
      const next = `Runde ${(r?.no || 0) + 1}${g.rounds ? ` von ${g.rounds}` : ''}`;
      return html`${head}
        ${s.isAdmin ? html`<div class="adminbar stack">
            ${done ? html`<div class="center"><b>🏁 ${allPlayed(g.rounds)}</b><div class="small muted">Punkte sind vergeben – beende jetzt das Spiel.</div></div>
              <button class="btn primary block big" data-finish>🏁 Spiel beenden</button>`
              : html`<button class="btn primary block big" data-start>▶ ${next} starten</button>`}
            <div class="row">${done ? '' : html`<button class="btn sm grow" data-finish>Spiel beenden</button>`}${r ? html`<button class="btn sm grow" data-discard>Letzte Runde verwerfen</button>` : ''}</div>
          </div>${solo ? html`<div class="section">${s.joined ? html`<div class="card center"><b>Du spielst selbst mit ✅</b></div>` : joinBtn}</div>` : ''}`
          : s.joined ? html`<div class="card accent center"><b>${done ? 'Das war die letzte Runde! 🏁' : solo ? 'Du bist dabei! ✅' : 'Ihr seid dabei! ✅'}</b><div class="small muted">${done ? (solo ? 'Danke fürs Mitspielen!' : 'Danke fürs Mitspielen – die Punkte zählen in der Rangliste.')
            : r ? 'Nächste Runde startet gleich …' : solo ? 'Gleich geht es los. Du spielst für dich allein.' : `Wartet, bis die Runde startet. Es gibt ${roundsText(g.rounds)}.`}</div></div>${seatsCard}` : joinBtn}
        ${DEMO && !s.isAdmin && s.joined ? html`<div class="demobar section">${done
          ? html`<button class="btn primary block big" data-demo-finish>🏁 Demo: Spiel beenden</button>`
          : html`<button class="btn primary block big" data-demo-round>▶ Demo: ${next} starten</button>
            ${solo && r ? html`<button class="btn block" style="margin-top:8px" data-demo-finish>🏁 Demo: Spiel beenden</button>` : ''}`}
          <p class="small muted" style="margin:8px 0 0">Im Camp startet der Admin die Runden – für alle gleichzeitig.</p></div>` : ''}
        ${r ? html`<div class="card section"><h3>Resultat Runde ${r.no} · ${r.letter}</h3><div class="small muted" style="margin-bottom:10px">${stopperText(r)}</div><div data-part="reveal"></div></div>` : ''}
        <div data-part="totals"></div>
        ${groupsCard}
        <div class="card section"><h3>Kategorien</h3><div class="chips">${g.categories.map((c) => html`<span class="chip">${c}</span>`)}</div></div>
        <div class="card section"><h3>Punkte pro Kategorie</h3>${gameRulesList(s.rules)}</div>`;
    }

    if (phase === 'countdown') {
      return html`${head}${stageHtml()}${s.isAdmin ? '' : joinBtn}
        ${s.isAdmin ? html`<button class="btn sm ghost block" data-discard>Runde abbrechen</button>` : ''}`;
    }

    if (phase === 'playing') {
      if (s.isAdmin && !s.canWrite) {
        return html`${head}
          <div class="playbar"><span class="l">${r.letter}</span><span>${solo ? 'Alle' : 'Gruppen'} schreiben …</span><span class="t" data-timer></span></div>
          <div class="card"><h3>Fortschritt</h3><div data-part="progress"></div></div>
          <div class="adminbar section row"><button class="btn danger grow" data-forcestop>⏹ Runde jetzt stoppen</button><button class="btn sm ghost" data-discard>Verwerfen</button></div>`;
      }
      if (!s.joined) return html`${head}<div class="playbar"><span class="l">${r.letter}</span><span>Runde läuft</span><span class="t" data-timer></span></div>${joinBtn}<div class="card section"><div data-part="progress"></div></div>`;
      // Smallgroup ist dabei, aber alle Plätze besetzt → Antwortblatt live mitlesen
      if (!s.canWrite) {
        const writers = s.myPlayers.map((p) => p.name).join(' und ') || 'Deine Smallgroup';
        return html`
          <div class="playbar"><span class="l">${r.letter}</span><span><b>Live 👀</b><br><span class="small" data-filled></span></span><span class="t" data-timer></span></div>
          <div class="notice" style="margin-bottom:12px">👀 <b>${writers}</b> ${s.myPlayers.length > 1 ? 'schreiben' : 'schreibt'} für eure Smallgroup – du siehst alles live und hilfst mündlich mit.</div>
          <form class="answers readonly" autocomplete="off" onsubmit="return false">
            ${g.categories.map((c, i) => html`<label class="ans"><span>${c}</span><input class="input ${answers[i]?.trim() ? 'filled' : ''}" data-idx="${i}" value="${answers[i] || ''}" disabled placeholder="…"></label>`)}
          </form>
          ${seatsCard}
          <div class="card section"><h4>Die anderen</h4><div data-part="progress"></div></div>`;
      }
      return html`
        <div class="playbar"><span class="l">${r.letter}</span><span><b>Los!</b><br><span class="small" data-filled></span></span><span class="t" data-timer></span></div>
        <form class="answers" autocomplete="off" onsubmit="return false">
          ${g.categories.map((c, i) => html`<label class="ans"><span>${c}</span><input class="input ${answers[i]?.trim() ? 'filled' : ''}" data-idx="${i}" value="${answers[i] || ''}" maxlength="60" autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="words" enterkeyhint="${i === g.categories.length - 1 ? 'done' : 'next'}" placeholder="${r.letter} …"></label>`)}
        </form>
        <button class="stop-btn" data-stop>STOPP! ✋</button>
        <p class="small muted center" style="margin-top:10px">Erst wenn alle Felder ausgefüllt sind. ${solo ? 'Nur der Anfangsbuchstabe gibt 0 Punkte.' : g.maxPlayers ? 'Wer für eure Smallgroup mitschreibt, sieht die Eingaben der anderen live.' : 'Alle in deiner Smallgroup können mittippen.'}</p>
        ${seatsCard}
        <div class="card section"><h4>${solo ? 'Alle im Spiel' : 'Die anderen'}</h4><div data-part="progress"></div></div>
        ${s.isAdmin ? html`<div class="adminbar section row"><button class="btn danger grow" data-forcestop>⏹ Runde für alle stoppen</button><button class="btn sm ghost" data-discard>Verwerfen</button></div>` : ''}`;
    }

    // stopped – Auswertung
    return html`${head}
      <div class="stopped-banner"><b>STOPP!</b>${stopperText(r)}</div>
      ${s.isAdmin ? html`<div class="row" style="margin-bottom:12px"><span class="grow small muted">Buchstabe <b style="color:var(--accent)">${r.letter}</b></span><button class="btn sm ghost" data-discard>Runde verwerfen</button></div>`
        : html`<p class="muted center small">Die Leiter werten jetzt aus … 🤔</p>
          ${DEMO ? html`<div class="demobar" style="margin-bottom:14px"><button class="btn primary block" data-demo-score>Demo: Punkte automatisch vergeben</button>
            <p class="small muted" style="margin:8px 0 0">Im Camp prüft der Admin die Antworten und vergibt die Punkte.</p></div>` : ''}`}
      <div class="card" data-part="reveal"></div>`;
  }

  function createGameHtml(s) {
    const d = S.config.defaults;
    const solo = !!s?.rules?.solo; // Vorwahl: wie beim letzten Spiel
    const lastRounds = solo ? 2 : s?.rules?.rounds || 2;
    const lastSolo = solo ? s.rules.rounds : 0;
    const sc = s?.rules?.scoring || SCORING_FALLBACK;
    return html`
      <h1>Stadt Land Youth</h1>
      <form class="card" id="cg">
        <h3>Neues Spiel starten</h3>
        <div class="seg" data-modes>
          <button type="button" data-gmode="groups" class="${solo ? '' : 'on'}">👥 Smallgroups</button>
          <button type="button" data-gmode="solo" class="${solo ? 'on' : ''}">🙋 Open Lobby</button>
        </div>
        <input type="hidden" name="mode" value="${solo ? 'solo' : 'groups'}">
        <p class="small muted ${solo ? 'hidden' : ''}" data-when="groups" style="margin-top:-4px">Smallgroups spielen gegeneinander, die Punkte zählen in der Rangliste.</p>
        <p class="small muted ${solo ? '' : 'hidden'}" data-when="solo" style="margin-top:-4px">Jede Person spielt für sich, auch ohne Smallgroup. Die Punkte zählen nur in diesem Spiel, die Rangliste bleibt unverändert.</p>
        <label class="field"><span>Titel</span><input class="input" name="title" value="Stadt Land Youth" maxlength="60"></label>
        <label class="field"><span>Kategorien (eine pro Zeile)</span><textarea class="input" name="categories" rows="8">${d.categories.join('\n')}</textarea></label>
        <div class="two-col">
          <label class="field"><span>Zeitlimit pro Runde</span><select class="input" name="timeLimit">
            <option value="0">Kein Limit (nur STOPP)</option><option value="60">1 Minute</option><option value="90">1:30</option><option value="120">2 Minuten</option><option value="180" selected>3 Minuten</option><option value="300">5 Minuten</option></select></label>
          <label class="field"><span>Buchstaben</span><input class="input" name="letters" value="${d.letters}"></label>
        </div>
        <p class="small muted" style="margin-top:-4px">Das Zeitlimit ist nur ein Sicherheitsnetz – normalerweise stoppt, wer zuerst fertig ist.</p>
        <label class="field ${solo ? '' : 'hidden'}" data-when="solo"><span>Runden</span><select class="input" name="soloRounds">
          ${[0, 1, 2, 3, 5, 10].map((n) => html`<option value="${n}" ${n === lastSolo ? 'selected' : ''}>${n ? roundsText(n) : 'Offen – bis du das Spiel beendest'}</option>`)}</select></label>
        <label class="field ${solo ? 'hidden' : ''}" data-when="groups"><span>Runden</span><select class="input" name="rounds">
          ${[1, 2, 3].map((n) => html`<option value="${n}" ${n === lastRounds ? 'selected' : ''}>${roundsText(n)}</option>`)}</select></label>
        <p class="small muted" style="margin-top:-4px">Punkte pro Kategorie: ${sc.only} = als Einzige etwas, ${sc.unique} = Wort hat sonst niemand, ${sc.dup} = doppelt, 0 = leer, falscher Buchstabe oder nur der Anfangsbuchstabe.</p>
        <label class="field ${solo ? 'hidden' : ''}" data-when="groups"><span>Handys pro Smallgroup, die mitschreiben</span><select class="input" name="maxPlayers">
          <option value="1">1 Handy</option><option value="2" selected>2 Handys</option><option value="3">3 Handys</option><option value="4">4 Handys</option><option value="0">Unbegrenzt</option></select></label>
        <p class="small muted ${solo ? 'hidden' : ''}" data-when="groups" style="margin-top:-4px">Wer für die Smallgroup beitritt, schreibt mit. Die anderen sehen das Antwortblatt live und helfen mündlich.</p>
        <div class="adminbar" style="margin-bottom:16px;padding:12px">
          <label class="check"><input type="checkbox" name="push" ${solo ? '' : 'checked'}> <span>🔔 Push-Benachrichtigung an alle: «Stadt Land Youth startet»</span></label>
        </div>
        <button class="btn primary block big">Spiel eröffnen</button>
      </form>`;
  }

  function bind(s) {
    const cg = $('#cg', main);
    $$('[data-gmode]', main).forEach((b) => (b.onclick = () => {
      const mode = b.dataset.gmode;
      $$('[data-gmode]', main).forEach((x) => x.classList.toggle('on', x === b));
      cg.elements.namedItem('mode').value = mode;
      $$('[data-when]', cg).forEach((x) => x.classList.toggle('hidden', x.dataset.when !== mode));
      cg.elements.namedItem('push').checked = mode === 'groups'; // Open Lobby: Push an alle nur, wenn man ihn bewusst ankreuzt
    }));
    if (cg) cg.onsubmit = (e) => {
      e.preventDefault();
      busy(e.submitter, async () => {
        const data = Object.fromEntries(new FormData(cg));
        data.push = cg.elements.namedItem('push').checked;
        if (data.mode === 'solo') data.rounds = data.soloRounds;
        const res = await api('POST', '/api/admin/game', data);
        toast(`Spiel eröffnet 🔤${pushInfo(res.push)}`, 'ok');
      });
    };
    const on = (sel, fn) => { const el = $(sel, main); if (el) el.onclick = () => busy(el, fn); };
    on('[data-join]', () => api('POST', '/api/game/join'));
    on('[data-demo-game]', async () => {
      const d = S.config.defaults;
      await S.demo.adminApi('POST', '/api/admin/game', { title: 'Stadt Land Youth', categories: d.categories.join('\n'), timeLimit: 180, letters: d.letters, maxPlayers: 2 });
      if (S.me.group) await api('POST', '/api/game/join');
    });
    on('[data-demo-solo]', async () => {
      const d = S.config.defaults;
      await S.demo.adminApi('POST', '/api/admin/game', { title: 'Stadt Land Youth', mode: 'solo', categories: d.categories.join('\n'), timeLimit: 180, letters: d.letters, rounds: 0 });
      await api('POST', '/api/game/join');
    });
    on('[data-demo-round]', () => S.demo.adminApi('POST', '/api/admin/game/round'));
    on('[data-demo-finish]', () => S.demo.adminApi('POST', '/api/admin/game/finish'));
    on('[data-demo-score]', async () => S.demo.autoScore());
    on('[data-start]', () => api('POST', '/api/admin/game/round'));
    on('[data-forcestop]', () => api('POST', '/api/admin/game/stop'));
    const confirmOn = (sel, msg, fn) => { const el = $(sel, main); if (el) el.onclick = () => { if (confirm(msg)) busy(el, fn); }; };
    if (lastRoundDone(s)) on('[data-finish]', () => api('POST', '/api/admin/game/finish'));
    else confirmOn('[data-finish]', s.game?.solo ? 'Spiel beenden? Den Endstand sehen danach alle im Spiel-Tab.' : 'Spiel beenden? Die vergebenen Punkte bleiben.', () => api('POST', '/api/admin/game/finish'));
    $$('[data-discard]', main).forEach((el) => (el.onclick = () => { if (confirm('Diese Runde verwerfen? Antworten und Punkte dieser Runde werden gelöscht.')) busy(el, () => api('POST', '/api/admin/game/discard')); }));

    const inputs = $$('.answers input', main);
    inputs.forEach((input, n) => {
      const idx = Number(input.dataset.idx);
      input.oninput = () => {
        answers[idx] = input.value;
        input.classList.toggle('filled', !!input.value.trim());
        updateFilled();
        clearTimeout(pending[idx]);
        pending[idx] = setTimeout(() => { delete pending[idx]; send(idx); }, 350);
      };
      input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); (inputs[n + 1] || input).focus(); if (!inputs[n + 1]) input.blur(); } };
    });
    if (inputs.length) { updateFilled(); if (!matchMedia('(pointer: coarse)').matches) inputs[0].focus(); }

    const stop = $('[data-stop]', main);
    if (stop) stop.onclick = () => {
      const missing = s.game.categories.filter((_, i) => !(answers[i] || '').trim()).length;
      if (missing) { toast(`Noch ${missing} Feld${missing > 1 ? 'er' : ''} leer!`, 'error'); vibrate(80); return; }
      flushAll();
      S.socket.emit('game:stop', { roundId: s.round.id, answers }, (res) => { if (res?.error) fail(new Error(res.error)); });
    };
  }

  update(S.game);
  return ctl;
}

/* =========================================================
   Beamer-Ansicht (für die Leinwand)
   ========================================================= */
async function viewBeamer(main) {
  let key = '';
  let lb = null;
  document.body.style.overflow = 'hidden';
  async function loadLb() { lb = await api('GET', '/api/leaderboard').catch(() => null); if (!S.game?.game) { key = ''; update(S.game); } }
  const ticker = setInterval(() => {
    const r = S.game?.round;
    if (!r) return;
    if (r.phase === 'countdown') {
      if (now() >= r.playAt) { r.phase = 'playing'; update(S.game); return; }
      tickStage(main, r);
    }
    const t = $('[data-timer]', main);
    if (t && r.endsAt) t.textContent = fmtTimer(r.endsAt - now());
  }, 120);

  const top = (right = '') => html`<div class="b-top"><span class="brandline"><img src="logo-96.png" alt="">Jesus First Camp</span><span>${right}</span></div>`;

  function update(s) {
    if (!s) return;
    const r = s.round;
    const k = [s.game?.id, r?.id, r?.phase, s.groups?.length, JSON.stringify(s.progress), JSON.stringify(s.totals), !!lb].join('|');
    if (k === key) return;
    key = k;
    const g = s.game;
    let body;
    if (!g) {
      const last = s.last; // zuletzt Open Lobby gespielt → deren Endstand statt der Camp-Rangliste
      body = last ? html`
        <div class="b-main"><div><h1 style="margin-bottom:4vh">Endstand 🏁</h1>
          <div class="b-lb">${last.ranking.slice(0, 8).map((x, i) => html`<div class="r"><b>${medal(i)}</b><span style="text-align:left">${x.name}</span><b>${x.total}</b></div>`)}</div></div></div>`
        : lb && !lb.hidden && lb.groups.length ? html`
        <div class="b-main"><div><h1 style="margin-bottom:4vh">Rangliste</h1>
          <div class="b-lb">${lb.groups.slice(0, 8).map((x, i) => html`<div class="r"><b>${medal(i)}</b><span class="b-name">${groupAvatar(x, 'lg')}<span>${x.name}</span></span><b>${x.total}</b></div>`)}</div></div></div>`
        : html`<div class="b-main"><div><img class="b-logo" src="logo.png" alt=""><h1>Jesus First Camp</h1><div class="b-sub">ICF Youth Zürich · 26/27</div></div></div>`;
    } else if (!r || r.phase === 'scored') {
      const ranking = s.groups.map((x) => ({ ...x, total: s.totals[x.id] || 0 })).sort((a, b) => b.total - a.total);
      body = r ? html`
        <div class="b-main"><div><h1 style="margin-bottom:4vh">${lastRoundDone(s) ? 'Endstand 🏁' : `Spielstand nach Runde ${r.no}${g.rounds ? ` von ${g.rounds}` : ''}`}</h1>
          <div class="b-lb">${ranking.slice(0, 8).map((x, i) => html`<div class="r"><b>${medal(i)}</b><span style="text-align:left">${x.name}</span><b>${x.total}</b></div>`)}</div></div></div>`
        : html`<div class="b-main"><div><h1>${g.title}</h1><div class="b-sub">${g.solo ? 'Open Lobby · Jede Person spielt für sich – tritt jetzt in der App bei!' : `${roundsText(g.rounds)} · Joint jetzt mit eurer Smallgroup in der App!`} · ${location.host}</div>
          <div class="b-groups">${s.groups.map((x) => html`<span>${x.name}</span>`)}</div></div></div>`;
    } else if (r.phase === 'countdown') {
      body = html`<div class="b-main">${stageHtml()}</div>`;
    } else if (r.phase === 'playing') {
      body = html`<div class="b-main"><div class="b-play"><div class="bigletter">${r.letter}</div>
        <div style="text-align:left"><div class="b-sub" style="margin:0 0 2vh">Wer drückt zuerst STOPP? <span data-timer style="color:var(--text)">${r.endsAt ? fmtTimer(r.endsAt - now()) : ''}</span></div>${progressHtml(s)}</div></div></div>`;
    } else {
      body = html`<div class="b-main" style="place-items:start center"><div style="width:100%">
        <div class="stopped-banner"><b>STOPP!</b>${stopperText(r)}</div>
        <table><thead><tr><th>${g.solo ? 'Name' : 'Smallgroup'}</th>${g.categories.map((c) => html`<th>${c}</th>`)}</tr></thead>
        <tbody>${(s.reveal || []).map((row) => html`<tr><td><b>${row.name}</b></td>${row.answers.map((a) => html`<td>${a.value || '–'}</td>`)}</tr>`)}</tbody></table></div></div>`;
    }
    set(main, html`<div class="beamer">${top(g ? `${g.title}${r ? ` · Runde ${r.no}${g.rounds ? `/${g.rounds}` : ''}` : ''}` : '')}${body}</div>`);
  }

  await loadLb();
  update(S.game);
  return {
    onGame: update,
    onRefresh: (t) => t === 'points' && loadLb(),
    destroy() { clearInterval(ticker); document.body.style.overflow = ''; },
  };
}

/* =========================================================
   Start
   ========================================================= */
// ---------- Demo-Menü ----------
async function demoSwitch(role) {
  try {
    S.demo.switchTo(role);
    await afterLogin();
    toast(role === 'admin' ? 'Du bist jetzt Admin 🛠️' : 'Du bist jetzt Teilnehmer:in 👋', 'ok');
  } catch (e) { fail(e); }
}
function demoMenu() {
  const m = modal(html`
    <h2>🧪 Demo-Version</h2>
    <p class="small muted">Diese Testversion läuft komplett auf deinem Handy: Die Daten siehst nur du, Mails werden keine verschickt. Zwei Bot-Smallgroups spielen Stadt Land Youth mit.</p>
    <div class="stack">
      <button class="btn block ${isAdmin() ? '' : 'primary'}" data-sw="admin">🛠️ Zur Admin-Ansicht</button>
      <button class="btn block ${isAdmin() ? 'primary' : ''}" data-sw="user">👋 Zur Teilnehmer-Ansicht</button>
      <button class="btn block danger" data-reset>Demo zurücksetzen</button>
      <button class="btn block ghost" data-close>Schliessen</button>
    </div>`);
  $$('[data-sw]', m).forEach((b) => (b.onclick = () => { m.remove(); demoSwitch(b.dataset.sw); }));
  $('[data-reset]', m).onclick = () => {
    if (confirm('Alle Demo-Daten auf diesem Gerät löschen und neu beginnen?')) S.demo.reset();
  };
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-demo-menu]')) demoMenu(); });

async function boot() {
  if (DEMO) {
    try {
      S.demo = await import('./demo.js');
      await S.demo.init();
    } catch (e) {
      console.error(e);
      set($('#app'), html`<div class="empty">Die Demo konnte nicht starten 😕<br>${e.message}</div>`);
      return;
    }
  }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  try { S.config = await api('GET', '/api/config'); } catch (e) { set($('#app'), html`<div class="empty">Server nicht erreichbar 😕<br>${e.message}</div>`); return; }
  try { await refreshMe(); } catch { S.me = null; }
  if (S.me) { connectSocket(); syncPush(); }
  window.addEventListener('hashchange', route);
  route();
}
boot();
