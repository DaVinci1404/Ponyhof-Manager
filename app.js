/* Ponyhof Manager – App-Logik */
'use strict';
{
const CFG = window.PONYHOF;
const sb = supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
const PROFILE_COLS = 'id, display_name, role, active, phone, email, must_change_password, created_at, color, avatar_path, avatar_horse_id, birthday, guest_horse_id';

/* ---------- Hilfsfunktionen ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
const WD = ['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const WDS = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => iso(new Date());
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const isoWd = (s) => ((parse(s).getDay() + 6) % 7) + 1;
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
function fmtDay(s, long) {
  const t = today();
  if (s === t) return 'heute';
  if (s === addDays(t, 1)) return 'morgen';
  if (s === addDays(t, -1)) return 'gestern';
  const d = parse(s);
  return `${(long ? WD : WDS)[isoWd(s)]}, ${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() : ''}`;
}
const fmtTime = (ts) => new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const dayOfTs = (ts) => iso(new Date(ts));
const ago = (s) => { const n = daysBetween(s, today()); return n <= 0 ? 'heute' : n === 1 ? 'gestern' : n < 14 ? `vor ${n} Tagen` : n < 60 ? `vor ${Math.round(n / 7)} Wochen` : `vor ${Math.round(n / 30)} Monaten`; };
const initials = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isNaN(n) ? null : n; };
const fmtNum = (n) => (n == null ? '–' : String(+(+n).toFixed(2)).replace('.', ','));
const nextFriday = () => { const t = today(), w = isoWd(t); return w >= 5 ? addDays(t, 5 - w) : addDays(t, 5 - w); };

function toast(msg, err) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), err ? 5000 : 3000);
}
async function run(p) {
  const { data, error } = await p;
  if (error) { toast(error.message || 'Das hat nicht geklappt.', true); throw error; }
  return data;
}
function sheet(title, html, onMount) {
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="grab"></div><h3>${esc(title)}</h3>${html}</div>`;
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(bg);
  const root = bg.firstElementChild;
  $$('[data-close]', root).forEach((b) => (b.onclick = close));
  onMount?.(root, close);
  return { root, close };
}
function confirmSheet(text, yes, action) {
  sheet('Bist du sicher?', `<p>${esc(text)}</p><div class="row"><button class="btn ghost grow" data-close>Abbrechen</button><button class="btn warn grow" id="cfYes">${esc(yes)}</button></div>`,
    (r, close) => { $('#cfYes', r).onclick = async () => { close(); await action(); }; });
}
const formData = (form) => Object.fromEntries(new FormData(form).entries());

/* ---------- Zustand ---------- */
let me = null;
const S = { people: [], horses: [], slots: [], photoUrls: {}, avatarUrls: {} };
const person = (id) => S.people.find((p) => p.id === id);
const pname = (id) => person(id)?.display_name ?? 'Unbekannt';
const horse = (id) => S.horses.find((h) => h.id === id);
const ownerName = (h) => (h.owner_id ? pname(h.owner_id) : h.owner_name || 'ohne Besitzer');
const ROLES = { vertretung: 'Vertretung', pflegebeteiligung: 'Pflegebeteiligung', partner: 'Partner/in', familie: 'Familie', tierarzt: 'Tierarzt', sonstiges: 'Kontakt' };
const contactName = (c) => (c.user_id ? pname(c.user_id) : c.name);
const DAYTIMES = ['morgens', 'mittags', 'abends'];
// Wer ist laut Stalltage-Plan da? (App-Person oder Kontakt von außen)
const careWho = (k, contacts) => {
  if (k.user_id) return { name: pname(k.user_id), uid: k.user_id };
  const c = contacts.find((x) => x.id === k.contact_id);
  return c ? { name: contactName(c), uid: c.user_id, role: c.user_id ? null : ROLES[c.role] } : { name: 'Unbekannt' };
};
const contactPhone = (c) => c.phone || (c.user_id ? person(c.user_id)?.phone : '') || '';
function personBirthday(p) {
  if (!p?.birthday) return null;
  const t = today(), md = p.birthday.slice(5);
  let next = `${t.slice(0, 4)}-${md}`;
  if (next < t) next = `${+t.slice(0, 4) + 1}-${md}`;
  return { isToday: next === t, inDays: daysBetween(t, next), label: `${parse(next).getDate()}. ${MON[parse(next).getMonth()]}` };
}
const isAdmin = () => me?.role === 'admin';
// Mitglieder ohne Gäste; Gäste getrennt
const active = () => S.people.filter((p) => p.active && p.role !== 'guest');
const isGuest = () => me?.role === 'guest';
const guestsOf = (hid) => S.people.filter((p) => p.role === 'guest' && p.guest_horse_id === hid);
async function openHorseChat(hid) { const id = await run(sb.rpc('open_horse_chat', { h: hid })); chatConvs = []; location.hash = '#chat/' + id; }
const COLORS_P = ['#344b3b', '#80634c', '#b5462f', '#c08a2b', '#3f7d4e', '#2f6f8f', '#6a4c93', '#c2577a', '#4f6d7a', '#8a8f2e'];
function avatarUrl(p) {
  if (!p) return null;
  if (p.avatar_path) return S.avatarUrls[p.avatar_path] || null;
  const h = p.avatar_horse_id && horse(p.avatar_horse_id);
  return h ? horseThumb(h) : null;
}
// Kleines Vorschaubild (für Profilbilder und Kacheln), sonst das große Foto
const horseThumb = (h) => (h.thumb_path && S.photoUrls[h.thumb_path]) || (h.photo_path && S.photoUrls[h.photo_path]) || null;
const avatarInner = (id) => { const u = avatarUrl(person(id)); return u ? `<img src="${esc(u)}" alt="" decoding="async">` : esc(initials(pname(id))); };
const avatarStyle = (id) => { const p = person(id); return p?.color && !avatarUrl(p) ? `background:${p.color};color:#fff` : ''; };
const avatar = (id, sm) => `<span class="avatar${sm ? ' sm' : ''}" aria-hidden="true" style="${avatarStyle(id)}">${avatarInner(id)}</span>`;
function paintMe() { const b = $('#meBtn'); b.innerHTML = avatarInner(me.id); b.style.cssText = avatarStyle(me.id); }
const personChip = (id) => `<span class="person">${avatar(id, 1)}${esc(pname(id))}</span>`;
const peopleOptions = (sel, withEmpty) => (withEmpty ? `<option value="">${esc(withEmpty)}</option>` : '') + active().map((p) => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.display_name)}</option>`).join('');
const horseOptions = (sel, withEmpty) => (withEmpty ? `<option value="">${esc(withEmpty)}</option>` : '') + S.horses.map((h) => `<option value="${h.id}" ${h.id === sel ? 'selected' : ''}>${esc(h.name)}</option>`).join('');

async function loadBase() {
  const [people, horses, slots] = await Promise.all([
    run(sb.from('profiles').select(PROFILE_COLS).order('display_name')),
    run(sb.from('horses').select('*').order('name')),
    run(sb.from('duty_slots').select('*').order('sort')),
  ]);
  S.people = people; S.horses = horses; S.slots = slots;
  me = people.find((p) => p.id === me.id) || me;
  // Bilder nicht abwarten: gemerkte Links sofort nutzen, fehlende im Hintergrund holen
  const pending = loadPhotos();
  if (pending) pending.then((changed) => { if (changed) { if (me) paintMe(); rerender(); } });
}
// Bild-Links 7 Tage gültig und gemerkt: gleicher Link = Handy nimmt das Bild aus dem eigenen Speicher
const URLKEY = 'ponyhof.bildlinks';
let urlCache = {};
try { urlCache = JSON.parse(localStorage.getItem(URLKEY) || '{}'); } catch { urlCache = {}; }
function loadPhotos() {
  loadPhotos.tried ??= new Set();
  const now = Date.now();
  const want = [['pferde', S.horses.flatMap((h) => [h.photo_path, h.thumb_path]).filter(Boolean), S.photoUrls], ['avatare', S.people.map((p) => p.avatar_path).filter(Boolean), S.avatarUrls]];
  const missing = [];
  for (const [bucket, paths, target] of want) {
    const need = [];
    for (const p of paths) { const k = bucket + '/' + p, c = urlCache[k]; if (c && c.exp > now + 864e5) target[p] = c.url; else if (!loadPhotos.tried.has(k)) { loadPhotos.tried.add(k); need.push(p); } }
    if (need.length) missing.push([bucket, need, target]);
  }
  if (!missing.length) return null;
  return Promise.all(missing.map(async ([bucket, need, target]) => {
    const { data } = await sb.storage.from(bucket).createSignedUrls(need, 7 * 24 * 3600);
    (data || []).forEach((d) => { if (d.signedUrl) { target[d.path] = d.signedUrl; urlCache[bucket + '/' + d.path] = { url: d.signedUrl, exp: now + 7 * 864e5 }; } });
  })).then(() => {
    for (const k in urlCache) if (urlCache[k].exp < now) delete urlCache[k];
    try { localStorage.setItem(URLKEY, JSON.stringify(urlCache)); } catch { /* egal */ }
    return true;
  }).catch(() => false);
}
const horsePic = (h) => (h.photo_path && S.photoUrls[h.photo_path] ? `<img src="${esc(S.photoUrls[h.photo_path])}" alt="${esc(h.name)}" decoding="async">` : esc(h.name[0]));
const horseTilePic = (h) => { const u = horseThumb(h); return u ? `<img src="${esc(u)}" alt="${esc(h.name)}" loading="lazy" decoding="async">` : esc(h.name[0]); };

/* ---------- Anmeldung ---------- */
function showLogin(msg) {
  $('#app').hidden = true;
  const L = $('#login');
  L.hidden = false;
  L.innerHTML = `<div class="box"><img src="icon-192.png" alt=""><h1>Ponyhof Manager</h1><p class="muted" style="margin:0 0 18px">Schön, dass du da bist.</p>
    <form id="lf"><div class="field"><label for="le">E-Mail-Adresse</label><input id="le" name="email" type="email" autocomplete="username" required></div>
    <div class="field"><label for="lp">Passwort</label><input id="lp" name="password" type="password" autocomplete="current-password" required></div>
    <button class="btn block big">Anmelden</button><p id="lerr" class="small" style="color:var(--warn);min-height:1.4em">${esc(msg || '')}</p></form>
    <p class="hint">Noch kein Zugang oder Passwort vergessen? Melde dich bei der Stall-Admin. Sie legt Konten an und kann dein Passwort zurücksetzen.</p></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    const f = formData(e.target);
    $('#lerr').textContent = 'Anmeldung läuft …';
    const { error } = await sb.auth.signInWithPassword({ email: f.email.trim(), password: f.password });
    if (error) $('#lerr').textContent = /invalid/i.test(error.message) ? 'E-Mail oder Passwort stimmt nicht.' : /banned/i.test(error.message) ? 'Dieses Konto ist gesperrt.' : error.message;
  };
}
function forcePasswordChange() {
  $('#app').hidden = true;
  const L = $('#login');
  L.hidden = false;
  L.innerHTML = `<div class="box"><h1>Willkommen, ${esc(me.display_name)}!</h1><p class="muted">Bitte leg jetzt dein eigenes Passwort fest. Das Startpasswort gilt danach nicht mehr.</p>
    <form id="pf"><div class="field"><label for="p1">Neues Passwort (mind. 8 Zeichen)</label><input id="p1" name="p1" type="password" minlength="8" autocomplete="new-password" required></div>
    <div class="field"><label for="p2">Noch einmal</label><input id="p2" name="p2" type="password" minlength="8" autocomplete="new-password" required></div>
    <button class="btn block big">Passwort speichern</button><p id="perr" class="small" style="color:var(--warn)"></p></form></div>`;
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const f = formData(e.target);
    if (f.p1 !== f.p2) return ($('#perr').textContent = 'Die beiden Passwörter sind nicht gleich.');
    const { error } = await sb.auth.updateUser({ password: f.p1 });
    if (error) return ($('#perr').textContent = /same|different/i.test(error.message) ? 'Bitte ein anderes Passwort als das Startpasswort wählen.' : error.message);
    await sb.from('profiles').update({ must_change_password: false }).eq('id', me.id);
    me.must_change_password = false;
    start();
  };
}

let started = false;
async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return showLogin();
  me = { id: session.user.id };
  const { data: prof } = await sb.from('profiles').select(PROFILE_COLS).eq('id', me.id).maybeSingle();
  if (!prof || !prof.active) { await sb.auth.signOut(); return showLogin('Dieses Konto ist nicht freigeschaltet.'); }
  me = prof;
  if (me.must_change_password) return forcePasswordChange();
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#meBtn').onclick = () => (location.hash = '#profil');
  await loadBase();
  paintMe();
  if (isGuest()) {
    document.body.classList.add('guest');
    $$('#tabs a[data-t="dienste"]').forEach((a) => (a.hidden = true));
    const m = $('#tabs a[data-t="mehr"]');
    m.href = '#pferde';
    m.lastChild.textContent = 'Pferde';
  }
  if (!started) { started = true; listenRealtime(); window.addEventListener('hashchange', route); }
  route();
  refreshChatBadge();
  refreshTaskBadge(); refreshDutyBadge();
  syncPushSubscription();
}
sb.auth.onAuthStateChange((ev) => {
  if (ev === 'SIGNED_IN' && !me?.display_name) start();
  if (ev === 'SIGNED_OUT') { me = null; showLogin(); }
});

/* ---------- Router ---------- */
const ROUTES = {};
let current = '';
async function route() {
  const [name, arg] = (location.hash.slice(1) || 'start').split('/');
  let r = ROUTES[name] ? name : 'start';
  if (isGuest() && !['start', 'pferde', 'pferd', 'chat', 'profil', 'aufgaben', 'abzeichen'].includes(r)) { r = 'start'; if (location.hash && location.hash !== '#start') { location.hash = '#start'; return; } }
  const next = r + (arg ? '/' + arg : '');
  if (next !== current) $$('.sheet-bg').forEach((x) => x.remove());
  current = next;
  const tab = { koppeln: 'mehr', abzeichen: 'mehr', jahr: 'mehr', defekte: 'mehr', kalender: 'mehr', pferde: 'mehr', pferd: 'mehr', wuensche: 'mehr', hof: 'mehr', team: 'mehr', profil: 'mehr' }[r] || r;
  $$('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.t === tab));
  try { await ROUTES[r](arg); } catch (e) { console.error(e); view.innerHTML = `<div class="card alert">Da ist etwas schiefgelaufen. Lade die App neu.<br><span class="tiny">${esc(e.message || '')}</span></div>`; }
}
const rerender = () => route();
function head(title, sub) { $('#hTitle').textContent = title; $('#hSub').textContent = sub || ''; }

/* ---------- Start ---------- */
ROUTES.start = async () => {
  if (isGuest()) return guestStart();
  const t = today();
  const hour = new Date().getHours();
  const myH = myHorse();
  head(`${hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Hallo' : 'Guten Abend'}, ${me.display_name}${myH ? ' & ' + myH.name : ''}`, `${WD[isoWd(t)]}, ${parse(t).getDate()}. ${MON[parse(t).getMonth()]}`);
  const fri = nextFriday();
  const wdates = [...new Set(S.slots.filter((s) => s.active).map((s) => addDays(fri, s.weekday - 5)))];
  const month = t.slice(0, 7);
  const lastDay = iso(new Date(parse(t).getFullYear(), parse(t).getMonth() + 1, 0));
  const rentSoon = daysBetween(t, lastDay) <= 4;
  const myHorseIds = S.horses.filter((h) => h.owner_id === me.id).map((h) => h.id);
  const [help, tasks, events, abs, hof, asg, rent, parts, health, contacts, carePlan, careChanges, defects, wvotes] = await Promise.all([
    run(sb.from('help_requests').select('*').gte('date', t).neq('status', 'zurückgezogen').order('date').order('created_at')),
    run(sb.from('tasks').select('*, task_assignees(user_id, permanent)').eq('status', 'offen').order('due_date', { nullsFirst: false })),
    run(sb.from('events').select('*').gte('starts_at', new Date(new Date().setHours(0, 0, 0, 0)).toISOString()).order('starts_at').limit(4)),
    run(sb.from('absences').select('*').lte('start_date', addDays(t, 6)).gte('end_date', t).order('start_date')),
    run(sb.from('hof_log').select('*').order('date', { ascending: false }).limit(60)),
    wdates.length ? run(sb.from('duty_assignments').select('*').in('date', wdates)) : [],
    rentSoon ? run(sb.from('rent_payments').select('user_id').eq('month', month)) : [],
    run(sb.from('event_participants').select('event_id')),
    myHorseIds.length ? run(sb.from('horse_health').select('*').in('horse_id', myHorseIds).not('next_due', 'is', null).order('date', { ascending: false })) : [],
    run(sb.from('horse_contacts').select('id, horse_id, user_id, name, role')),
    run(sb.from('horse_care').select('*').eq('weekday', isoWd(t))),
    run(sb.from('horse_care_changes').select('*').eq('date', t)),
    run(sb.from('defects').select('id, title, location, urgency, status').neq('status', 'erledigt')),
    wdates.length ? run(sb.from('duty_votes').select('slot_id, date, user_id, answer').in('date', wdates).eq('answer', 'ja')) : [],
  ]);
  const danger = defects.filter((d) => d.urgency === 'sofort');
  // Tausch ersetzt den festen Plan für dasselbe Pferd und dieselbe Tageszeit
  const careToday = [
    ...carePlan.filter((k) => !careChanges.some((c) => c.horse_id === k.horse_id && c.daytime === k.daytime)),
    ...careChanges.map((c) => ({ ...c, swapped: true })),
  ];
  const pbdays = active().map((p) => ({ p, b: personBirthday(p) })).filter((x) => x.b && x.b.inDays <= 7).sort((a, b) => a.b.inDays - b.b.inDays);
  const subsFor = (uid) => S.horses.filter((h) => h.owner_id === uid).map((h) => {
    const v = contacts.filter((c) => c.horse_id === h.id && c.role === 'vertretung').map((c) => (c.user_id ? pname(c.user_id) : c.name));
    return v.length ? `Vertretung für ${esc(h.name)}: ${esc(v.join(', '))}` : '';
  }).filter(Boolean).join('; ');
  const seenH = new Set();
  const dueSoon = health.filter((x) => { const k = x.horse_id + x.kind + x.title.toLowerCase(); if (seenH.has(k)) return false; seenH.add(k); return x.next_due <= addDays(t, 14); });
  const bdays = S.horses.map((h) => ({ h, b: birthdayInfo(h) })).filter((x) => x.b && x.b.inDays <= 7).sort((a, b) => a.b.inDays - b.b.inDays);
  const rentPaid = rent.some((x) => x.user_id === me.id);
  const mine = tasks.filter((x) => x.task_assignees.some((a) => a.user_id === me.id));
  // Alle offenen Aufgaben, bei denen noch Leute fehlen (überfällige und baldige zuerst)
  const needPeople = tasks.filter((x) => x.self_signup && x.task_assignees.length < x.people_needed && !x.task_assignees.some((a) => a.user_id === me.id))
    .sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999'));
  setTaskBadge(needPeople.length); refreshDutyBadge();
  const lastFeed = hof.find((x) => x.kind === 'futter'), lastMist = hof.find((x) => x.kind === 'mist');
  const absentToday = abs.filter((a) => a.start_date <= t);
  const pushBox = pushState();

  view.innerHTML = `
  ${pushBox}
  <div id="festBox"></div>
  ${myH ? '<div id="myHorse"></div>' : ''}
  ${wrapTime() ? `<button class="card" id="wrapBtn" style="display:block;width:100%;text-align:left;margin-top:14px;cursor:pointer;color:#fff;border:0;background:linear-gradient(135deg,#344b3b,#80634c)"><b style="font-size:18px">Dein Stalljahr ${wrapYear()} ist da</b><div class="small" style="opacity:.85">Deine Dienste, Trainings und Abzeichen in einer Rückschau. Antippen!</div></button>` : ''}
  ${danger.map((d) => `<a href="#defekte" class="card" style="display:block;margin-top:14px;background:var(--warn);border-color:var(--warn);color:#fff;text-decoration:none"><b>Achtung: ${esc(d.title)}</b><div class="small">${esc(d.location)} · ${d.status === 'in_arbeit' ? 'wird gerade repariert' : 'noch nicht behoben'}</div></a>`).join('')}
  <div id="bdayBox"></div>
  ${pbdays.filter((x) => !x.b.isToday).length ? `<p class="hint">${pbdays.filter((x) => !x.b.isToday).map((x) => `${esc(x.p.display_name)} hat ${x.b.inDays === 1 ? 'morgen' : `am ${x.b.label}`} Geburtstag.`).join(' ')}</p>` : ''}
  ${dueSoon.length ? `<div class="card alert" style="margin-top:14px"><b>Bald fällig</b>${dueSoon.map((x) => `<a href="#pferd/${x.horse_id}" class="row spread" style="color:inherit;text-decoration:none;margin-top:6px"><span>${esc(horse(x.horse_id)?.name || '')}: ${esc(x.title)}</span><span class="small">${x.next_due < t ? 'überfällig' : fmtDay(x.next_due)}</span></a>`).join('')}</div>` : ''}
  ${rentSoon ? `<div class="card ${rentPaid ? 'soft' : 'alert'}" style="margin-top:14px"><b>Stallmiete ${MON[parse(t).getMonth()]}</b><div class="small">${rentPaid ? 'Ist bei dir erledigt. Danke!' : `Bitte bis ${fmtDay(lastDay, 1)} passend bereithalten.`}</div></div>` : ''}
  <button class="btn big block" id="helpBtn" style="margin-top:14px">
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v3M5.6 5.6l2.1 2.1M3 12h3M18.4 5.6l-2.1 2.1M21 12h-3"/><path d="M8 21h8M9 17h6a5 5 0 1 0-6 0Z"/></svg>
    Kann heute jemand für mich?</button>
  <div class="row" style="margin-top:8px"><button class="btn light grow" id="defBtn">Defekt melden</button>${defects.length ? `<a href="#defekte" class="btn ghost">${defects.length} offen</a>` : ''}</div>
  ${help.length ? `<h2>Hilfe gesucht</h2>${help.map(helpCard).join('')}` : ''}

  <div class="sectionhead"><h2>Heute im Stall</h2><a href="#" id="swapBtn">Tausch eintragen</a></div>
  ${careToday.length ? `<div class="card">${DAYTIMES.filter((dt) => careToday.some((k) => k.daytime === dt)).map((dt) => `<div style="margin-bottom:8px"><b class="small muted">${dt}</b>${careToday.filter((k) => k.daytime === dt).map((k) => {
      const w = careWho(k, contacts); const h = horse(k.horse_id); const away = w.uid && absentToday.some((a) => a.user_id === w.uid);
      return `<div class="row" style="margin-top:4px">${w.uid ? avatar(w.uid, 1) : `<span class="avatar sm" aria-hidden="true">${esc(initials(w.name))}</span>`}<span class="grow">${esc(w.name)}${w.role ? ` <span class="tag">${esc(w.role)}</span>` : ''} <span class="muted small">· ${esc(h?.name || '')}</span>${k.swapped ? ' <span class="tag ok">getauscht</span>' : ''}${k.notes && k.swapped ? `<br><span class="small muted">${esc(k.notes)}</span>` : ''}</span>${away ? '<span class="tag warn">abwesend, Ersatz nötig</span>' : ''}</div>`; }).join('')}</div>`).join('')}</div>`
    : '<div class="card"><p class="empty">Für heute ist nichts geplant. Feste Stalltage trägst du beim Pferd ein, einmalige Änderungen hier über „Tausch eintragen“.</p></div>'}

  <div class="sectionhead"><h2>Dieses Wochenende</h2><a href="#dienste">Alle Dienste</a></div>
  <div class="weekend-mini">${S.slots.filter((s) => s.active).map((s) => {
    const d = addDays(fri, s.weekday - 5); const a = asg.find((x) => x.slot_id === s.id && x.date === d);
    const can = a ? [] : wvotes.filter((v) => v.slot_id === s.id && v.date === d).map((v) => pname(v.user_id));
    return `<a href="#dienste" class="${a ? '' : 'free'}"><b>${esc(s.label)}</b>${a ? esc(pname(a.user_id)) : `noch frei${can.length ? `<span class="tiny" style="display:block;color:var(--maybe);font-weight:600">${esc(can.join(', '))} ${can.length === 1 ? 'kann' : 'können'}</span>` : ''}`}</a>`;
  }).join('') || '<p class="empty">Keine Dienstzeiten angelegt.</p>'}</div>

  <div id="kudosBox"></div>
  <div class="sectionhead"><h2>Meine Aufgaben</h2><a href="#aufgaben">Alle</a></div>
  <div class="card">${mine.length ? `<div class="list">${mine.slice(0, 5).map(taskRow).join('')}</div>` : '<p class="empty">Gerade nichts für dich.</p>'}
  </div>
  ${needPeople.length ? `<div class="sectionhead"><h2>Sucht noch jemanden</h2><a href="#aufgaben" id="allOpen">Alle ${needPeople.length}</a></div>
  <div class="card alert"><p class="small" style="margin:0 0 6px"><b>${needPeople.length} ${needPeople.length === 1 ? 'Aufgabe am Stall ist' : 'Aufgaben am Stall sind'} noch offen.</b> Wer hat Zeit?</p>
    <div class="list">${needPeople.slice(0, 3).map((x) => `<div class="row"><div class="grow"><b>${esc(x.title)}</b><div class="small muted">${x.due_date ? (x.due_date < t ? `<span style="color:var(--warn);font-weight:600">überfällig seit ${fmtDay(x.due_date)}</span>` : 'fällig ' + fmtDay(x.due_date)) : 'ohne Termin'} · ${REC[x.recurrence]}${x.category === 'hof' ? ' · Hof' : ''}</div></div><button class="btn sm" data-join="${x.id}">Ich mach's</button></div>`).join('')}</div>
    ${needPeople.length > 3 ? `<a href="#aufgaben" class="small" id="moreOpen" style="display:inline-block;margin-top:8px">und ${needPeople.length - 3} weitere ansehen</a>` : ''}</div>` : ''}

  <div class="sectionhead"><h2>Nächste Termine</h2><a href="#kalender">Kalender</a></div>
  <div class="card">${events.length ? `<div class="list">${events.map((e) => `<div class="row" data-sev="${e.id}" style="cursor:pointer"><div class="grow"><b>${esc(e.title)}</b>${e.horse_id ? ` <span class="tag">${esc(horse(e.horse_id)?.name || '')}</span>` : ''}<div class="small muted">${fmtDay(dayOfTs(e.starts_at), 1)}${e.all_day ? '' : ', ' + fmtTime(e.starts_at) + ' Uhr'}${e.location ? ' · ' + esc(e.location) : ''}${(() => { const n = parts.filter((p) => p.event_id === e.id).length; return n ? ` · ${n} dabei` : ''; })()}</div></div></div>`).join('')}</div>` : '<p class="empty">Keine Termine eingetragen.</p>'}
  ${absentToday.length ? `<p class="hint" style="margin-top:10px">Heute nicht im Stall: ${absentToday.map((a) => { const v = subsFor(a.user_id); return esc(pname(a.user_id)) + (v ? ` (${v})` : ''); }).join(', ')}</p>` : ''}</div>

  <h2>Hof</h2>
  <div class="grid2">
    <div class="card" style="margin:0"><div class="small muted">Futter bestellt</div><b>${lastFeed ? ago(lastFeed.date) : 'noch nie'}</b><div class="tiny muted">${lastFeed ? esc([lastFeed.title, lastFeed.amount].filter(Boolean).join(', ')) : ''}</div></div>
    <div class="card" style="margin:0"><div class="small muted">Mist abgeholt</div><b>${lastMist ? ago(lastMist.date) : 'noch nie'}</b><div class="tiny muted">${lastMist ? fmtDay(lastMist.date) : ''}</div></div>
  </div>

  <div id="supWarn"></div>
  <div class="sectionhead"><h2>Unsere Pferdebande</h2><a href="#pferde">Alle</a></div>
  ${bdays.filter((x) => !x.b.isToday).map((x) => `<p class="hint" style="margin-top:0">${esc(x.h.name)} hat ${x.b.inDays === 1 ? 'morgen' : `in ${x.b.inDays} Tagen`} Geburtstag.</p>`).join('')}
  <div class="horses">${S.horses.map(horseTile).join('')}</div>`;

  $('#helpBtn').onclick = helpSheet;
  if (myH) renderMyHorse(myH);
  renderSupWarn(); checkBadges();
  $('#wrapBtn')?.addEventListener('click', showWrapped);
  [$('#allOpen'), $('#moreOpen')].forEach((a) => a?.addEventListener('click', () => { taskFilter = 'frei'; }));
  $('#defBtn').onclick = () => defectForm();
  $('#swapBtn').onclick = (e) => { e.preventDefault(); swapForm(contacts); };
  renderBirthdays(bdays.filter((x) => x.b.isToday).map((x) => x.h), pbdays.filter((x) => x.b.isToday).map((x) => x.p));
  renderKudos(); seasonFx(); renderFest();
  $$('[data-sev]').forEach((b) => (b.onclick = () => eventDetail(events.find((e) => e.id === b.dataset.sev))));
  bindHelp(view);
  bindTasks(view);
  bindPushBox(view);
};
const horseTile = (h) => `<a class="horse" href="#pferd/${h.id}"><div class="pic">${horseTilePic(h)}</div><div class="t"><b>${esc(h.name)}</b><span class="small muted">${esc(ownerName(h))}</span>${h.status_tags?.length || h.status_note ? `<div class="tiny" style="color:var(--green);margin-top:3px;font-weight:600">${esc((h.status_tags || []).join(' · '))}</div>${h.status_note ? `<div class="tiny" style="margin-top:2px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(h.status_note)}</div>` : ''}${h.status_at ? `<div class="tiny muted" style="margin-top:2px">${esc(pname(h.status_by))}, ${dayOfTs(h.status_at) === today() ? 'heute ' + fmtTime(h.status_at) : fmtDay(dayOfTs(h.status_at))}</div>` : ''}` : ''}${birthdayInfo(h)?.isToday ? '<div class="tiny" style="color:var(--warn)">hat heute Geburtstag!</div>' : ''}</div></a>`;

function helpCard(r) {
  const h = horse(r.horse_id);
  const taken = r.status === 'übernommen';
  return `<div class="card ${taken ? 'soft' : 'alert'}"><div class="row top">${avatar(r.created_by)}<div class="grow">
    <b>${esc(pname(r.created_by))}</b>${h ? ` <span class="tag">${esc(h.name)}</span>` : ''} <span class="small muted">· ${fmtDay(r.date)}</span>
    <div>${esc(r.what)}</div>
    ${taken ? `<div class="small" style="margin-top:6px;color:var(--ok)"><b>${esc(pname(r.taken_by))}</b> übernimmt. Danke!</div>` : ''}</div></div>
    ${!taken ? `<div class="row" style="margin-top:10px">${r.created_by === me.id || isAdmin() ? `<button class="btn ghost sm" data-help-withdraw="${r.id}">Zurückziehen</button>` : ''}${r.created_by !== me.id ? `<button class="btn grow" data-help-take="${r.id}">Mach ich</button>` : '<span class="small muted grow">Alle wurden benachrichtigt.</span>'}</div>` : ''}</div>`;
}
function bindHelp(root) {
  $$('[data-help-take]', root).forEach((b) => (b.onclick = async () => { await run(sb.rpc('take_help_request', { rid: b.dataset.helpTake })); toast('Danke! Die anderen wissen Bescheid.'); rerender(); }));
  $$('[data-help-withdraw]', root).forEach((b) => (b.onclick = async () => { await run(sb.from('help_requests').update({ status: 'zurückgezogen' }).eq('id', b.dataset.helpWithdraw)); rerender(); }));
}
function helpSheet() {
  const myHorse = S.horses.find((h) => h.owner_id === me.id);
  const quick = ['Füttern morgens', 'Füttern abends', 'Rausbringen', 'Reinholen', 'Decke wechseln', 'Misten'];
  sheet('Kann heute jemand?', `<form id="hf">
    <div class="field"><label for="hh">Für welches Pferd?</label><select id="hh" name="horse_id">${horseOptions(myHorse?.id, 'Kein bestimmtes Pferd')}</select></div>
    <p class="hint" id="hsub" style="margin-top:-6px"></p>
    <div class="field"><label>Wann?</label><div class="chips" id="hdc"><button type="button" class="chip on" data-d="${today()}">Heute</button><button type="button" class="chip" data-d="${addDays(today(), 1)}">Morgen</button><input type="date" id="hdate" name="date" value="${today()}" style="width:auto;min-height:36px;padding:4px 10px"></div></div>
    <div class="field"><label for="hw">Was ist zu tun?</label><div class="chips" style="margin-bottom:8px">${quick.map((q) => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    <textarea id="hw" name="what" required placeholder="z. B. Bitte abends füttern und Decke drauf, ich schaffe es nicht vor 21 Uhr."></textarea></div>
    <button class="btn block big">An alle senden</button><p class="hint">Alle im Stall bekommen eine Push-Nachricht. Wer übernimmt, tippt auf „Mach ich“.</p></form>`, (r, close) => {
    const showSub = async () => {
      const hid = $('#hh', r).value;
      if (!hid) return ($('#hsub', r).textContent = '');
      const { data } = await sb.from('horse_contacts').select('*').eq('horse_id', hid).eq('role', 'vertretung');
      $('#hsub', r).innerHTML = data?.length ? 'Eingetragene Vertretung: ' + data.map((c) => esc(contactName(c)) + (contactPhone(c) ? ` (<a href="tel:${esc(contactPhone(c).replace(/[^+0-9]/g, ''))}">${esc(contactPhone(c))}</a>)` : '')).join(', ') : '';
    };
    $('#hh', r).onchange = showSub; showSub();
    $$('[data-d]', r).forEach((b) => (b.onclick = () => { $('#hdate', r).value = b.dataset.d; $$('[data-d]', r).forEach((x) => x.classList.toggle('on', x === b)); }));
    $$('[data-q]', r).forEach((b) => (b.onclick = () => { const t = $('#hw', r); t.value = t.value ? t.value.replace(/\s*$/, ', ') + b.dataset.q : b.dataset.q; }));
    $('#hf', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      await run(sb.from('help_requests').insert({ horse_id: f.horse_id || null, date: f.date || today(), what: f.what.trim() }));
      close(); toast('Gesendet. Alle wurden benachrichtigt.'); rerender();
    };
  });
}

/* ---------- Startseite für Gäste ---------- */
async function guestStart() {
  const h = horse(me.guest_horse_id), t = today();
  head(`Hallo, ${me.display_name}`, h ? `Gast bei ${h.name}` : 'Gastzugang');
  checkBadges();
  if (!h) { view.innerHTML = '<div class="card" style="margin-top:14px">Dein Gastzugang ist gerade keinem Pferd zugeordnet. Bitte melde dich bei der Besitzerin.</div>'; return; }
  const [help, contacts, plan, changes] = await Promise.all([
    run(sb.from('help_requests').select('*').gte('date', t).neq('status', 'zurückgezogen').order('date').order('created_at')),
    run(sb.from('horse_contacts').select('*').eq('horse_id', h.id)),
    run(sb.from('horse_care').select('*').eq('horse_id', h.id).eq('weekday', isoWd(t))),
    run(sb.from('horse_care_changes').select('*').eq('horse_id', h.id).eq('date', t)),
  ]);
  const care = [...plan.filter((k) => !changes.some((c) => c.daytime === k.daytime)), ...changes.map((c) => ({ ...c, swapped: true }))]
    .sort((a, b) => DAYTIMES.indexOf(a.daytime) - DAYTIMES.indexOf(b.daytime));
  const owner = h.owner_id ? pname(h.owner_id) : h.owner_name || 'Besitzerin';
  view.innerHTML = `${pushState()}
  <div id="festBox"></div>
  ${help.length ? `<h2>Hilfe gesucht</h2>${help.map(helpCard).join('')}` : ''}
  <h2>Heute bei ${esc(h.name)}</h2>
  <div class="card"><div>${statusLine(h) || '<span class="muted small">Kein Status gesetzt.</span>'}</div>
    ${h.status_at ? `<div class="tiny muted" style="margin-top:4px">${esc(pname(h.status_by))}, ${dayOfTs(h.status_at) === t ? 'heute ' + fmtTime(h.status_at) : fmtDay(dayOfTs(h.status_at))}</div>` : ''}
    <div style="margin-top:10px">${care.length ? care.map((k) => `<div class="row" style="margin-top:4px"><span class="small muted" style="width:5em">${k.daytime}</span><b class="grow">${esc(careWho(k, contacts).name)}</b>${k.swapped ? '<span class="tag ok">getauscht</span>' : ''}</div>`).join('') : '<span class="small muted">Für heute ist niemand fest eingeplant.</span>'}</div>
    <div class="row wrap" style="margin-top:12px"><button class="btn light sm" id="gStatus">Status ändern</button><button class="btn light sm" id="gTrain">Heute trainiert</button></div></div>
  <div class="horses" style="margin-top:14px">${horseTile(h)}</div>
  <button class="btn block" id="gChat" style="margin-top:14px">Nachricht an ${esc(owner)}</button>
  <p class="hint">Unter „Pferde“ findest du für den Notfall Fütterung und Kontakte aller Pferde.</p>`;
  bindHelp(view); bindPushBox(view); renderFest(); seasonFx();
  $('#gStatus').onclick = () => statusForm(h);
  $('#gTrain').onclick = () => trainingForm(h, 'log');
  $('#gChat').onclick = () => openHorseChat(h.id);
}

/* ---------- Dienste ---------- */
let dutyWeek = 0;
ROUTES.dienste = async () => {
  head('Wochenend-Dienste', 'Abstimmen, übernehmen, tauschen');
  const fri = addDays(nextFriday(), 7 * dutyWeek);
  const slots = S.slots.filter((s) => s.active).map((s) => ({ ...s, date: addDays(fri, s.weekday - 5) }));
  const dates = [...new Set(slots.map((s) => s.date))];
  const since = addDays(today(), -56);
  const [votes, asg, abs, history] = await Promise.all([
    dates.length ? run(sb.from('duty_votes').select('*').in('date', dates)) : [],
    dates.length ? run(sb.from('duty_assignments').select('*').in('date', dates)) : [],
    run(sb.from('absences').select('*').lte('start_date', addDays(fri, 2)).gte('end_date', fri)),
    run(sb.from('duty_assignments').select('user_id').gte('date', since).lte('date', today())),
  ]);
  const people = active();
  // Wer einen Dienst übernommen hat, hat für diesen Dienst automatisch abgestimmt
  const answered = (p, s) => votes.some((v) => v.user_id === p.id && v.slot_id === s.id && v.date === s.date) || asg.some((a) => a.user_id === p.id && a.slot_id === s.id && a.date === s.date);
  const responded = people.filter((p) => slots.some((s) => answered(p, s)));
  // Deine Antwort fehlt nur bei Diensten, die noch frei sind und an denen du nicht abwesend bist
  const isTaken = (s) => asg.some((a) => a.slot_id === s.id && a.date === s.date);
  const iAmAway = (s) => abs.some((x) => x.user_id === me.id && x.start_date <= s.date && x.end_date >= s.date);
  const openSlots = slots.filter((s) => !isTaken(s));
  const myOpen = openSlots.filter((s) => !answered(me, s) && !iAmAway(s)).length;
  const taken = slots.filter((s) => asg.some((a) => a.slot_id === s.id && a.date === s.date)).length;
  if (dutyWeek === 0) setDutyBadge(myOpen);
  const tabs = [0, 1, 2, 3].map((i) => { const f = addDays(nextFriday(), 7 * i); const d = parse(f); return `<button class="chip ${i === dutyWeek ? 'on' : ''}" data-w="${i}">${i === 0 ? 'Dieses' : i === 1 ? 'Nächstes' : `${d.getDate()}.${d.getMonth() + 1}.`}${i < 2 ? ' WE' : ''}</button>`; }).join('');
  const counts = Object.fromEntries(people.map((p) => [p.id, 0]));
  history.forEach((h) => { if (h.user_id in counts) counts[h.user_id]++; });

  view.innerHTML = `<div class="chips" style="margin-top:14px">${tabs}</div>
  <p class="small muted"><b style="color:var(--text)">${taken} von ${slots.length} Diensten vergeben</b> · ${responded.length} von ${people.length} haben sich gemeldet${!openSlots.length ? '. <b style="color:var(--ok)">Alle Dienste sind vergeben.</b>' : !myOpen ? '' : `. <b style="color:var(--warn)">Bei ${myOpen === 1 ? 'einem freien Dienst' : `${myOpen} freien Diensten`} fehlt noch deine Antwort.</b>`}</p>
  ${slots.map((s) => {
    const a = asg.find((x) => x.slot_id === s.id && x.date === s.date);
    const v = votes.filter((x) => x.slot_id === s.id && x.date === s.date);
    const myV = v.find((x) => x.user_id === me.id)?.answer || (a && a.user_id === me.id ? 'ja' : undefined);
    const absent = abs.filter((x) => x.start_date <= s.date && x.end_date >= s.date).map((x) => x.user_id);
    const ansOf = (p) => v.find((x) => x.user_id === p.id)?.answer || (a && a.user_id === p.id ? 'ja' : 'keine');
    const by = (ans) => people.filter((p) => ansOf(p) === ans);
    return `<div class="card slot"><div class="row spread"><h3>${esc(s.label)}</h3><span class="small muted">${fmtDay(s.date)} · ${String(s.start_time).slice(0, 5)}</span></div>
      <div class="who">${a ? `${avatar(a.user_id)}<div class="grow"><b>${esc(pname(a.user_id))}</b><div class="tiny muted">macht den Dienst</div></div>${a.user_id === me.id || isAdmin() ? `<button class="btn ghost sm" data-unassign="${s.id}|${s.date}">${a.user_id === me.id ? 'Abgeben' : 'Entfernen'}</button>` : ''}`
        : `<span class="tag warn">Noch frei</span><span class="grow small muted">Tippe „Ja“, um ihn zu übernehmen.</span>`}</div>
      <label>Kannst du? <span class="tiny">${a ? (a.user_id === me.id ? '(„Nein“ oder „Vielleicht“ gibt deinen Dienst ab)' : '(„Ja“ heißt: ich könnte einspringen)') : '(„Ja“ trägt dich fest ein)'}</span></label><div class="seg" data-vote="${s.id}|${s.date}">${['ja', 'vielleicht', 'nein'].map((x) => `<button type="button" class="${x} ${myV === x ? 'on' : ''}" data-a="${x}">${{ ja: 'Ja', vielleicht: 'Vielleicht', nein: 'Nein' }[x]}</button>`).join('')}</div>
      <div class="votes">${['ja', 'vielleicht', 'nein', 'keine'].map((ans) => by(ans).map((p) => `<span><i class="dot ${ans}"></i>${esc(p.display_name)}${absent.includes(p.id) ? ' (abwesend)' : ''}</span>`).join('')).join('')}</div>
      ${isAdmin() ? `<div class="row" style="margin-top:12px"><select data-assign="${s.id}|${s.date}" aria-label="Einteilen"><option value="">Einteilen …</option>${[...by('ja'), ...by('vielleicht'), ...by('keine'), ...by('nein')].map((p) => `<option value="${p.id}">${esc(p.display_name)}${v.find((x) => x.user_id === p.id) ? ' · ' + v.find((x) => x.user_id === p.id).answer : ''}</option>`).join('')}</select></div>` : ''}
    </div>`;
  }).join('') || '<p class="empty">Es sind keine Dienstzeiten angelegt.</p>'}
  <h2>Wer hat wie oft?</h2>
  <div class="card"><p class="small muted" style="margin-top:0">Dienste in den letzten 8 Wochen</p>${people.sort((x, y) => counts[y.id] - counts[x.id]).map((p) => `<div class="row" style="margin:6px 0">${avatar(p.id, 1)}<span class="grow">${esc(p.display_name)}</span><b>${counts[p.id]}</b></div>`).join('')}</div>
  ${isAdmin() ? '<button class="btn ghost block" id="slotEdit">Dienstzeiten bearbeiten</button>' : ''}
  <p class="hint">Mittwochs um 18 Uhr kommt eine Erinnerung an alle, die noch nicht abgestimmt haben. Donnerstags werden offene Dienste gemeldet, und am Abend vor deinem Dienst wirst du erinnert.</p>`;

  $$('[data-w]').forEach((b) => (b.onclick = () => { dutyWeek = +b.dataset.w; rerender(); }));
  $$('[data-vote]').forEach((g) => $$('button', g).forEach((b) => (b.onclick = async () => {
    const [slot_id, date] = g.dataset.vote.split('|');
    await run(sb.from('duty_votes').upsert({ slot_id, date, user_id: me.id, answer: b.dataset.a, updated_at: new Date().toISOString() }));
    const cur = asg.find((a) => a.slot_id === slot_id && a.date === date);
    if (b.dataset.a === 'ja' && !cur) {
      const { error } = await sb.from('duty_assignments').insert({ slot_id, date, user_id: me.id });
      if (!error) setTimeout(() => checkBadges(true), 1500);
      toast(error ? 'Jemand anderes war schneller. Dein Ja ist als Einspringen gespeichert.' : 'Eingetragen. Du machst diesen Dienst. Danke!', !!error);
    } else if (b.dataset.a !== 'ja' && cur?.user_id === me.id) {
      await run(sb.from('duty_assignments').delete().eq('slot_id', slot_id).eq('date', date));
      toast('Du hast den Dienst abgegeben. Er ist jetzt wieder frei.');
    }
    rerender();
  })));
  $$('[data-take]').forEach((b) => (b.onclick = async () => {
    const [slot_id, date] = b.dataset.take.split('|');
    await run(sb.from('duty_assignments').insert({ slot_id, date, user_id: me.id }));
    await sb.from('duty_votes').upsert({ slot_id, date, user_id: me.id, answer: 'ja', updated_at: new Date().toISOString() });
    toast('Eingetragen. Danke!'); rerender();
  }));
  $$('[data-unassign]').forEach((b) => (b.onclick = async () => { const [slot_id, date] = b.dataset.unassign.split('|'); await run(sb.from('duty_assignments').delete().eq('slot_id', slot_id).eq('date', date)); rerender(); }));
  $$('[data-assign]').forEach((s) => (s.onchange = async () => {
    if (!s.value) return;
    const [slot_id, date] = s.dataset.assign.split('|');
    await run(sb.from('duty_assignments').delete().eq('slot_id', slot_id).eq('date', date));
    await run(sb.from('duty_assignments').insert({ slot_id, date, user_id: s.value }));
    toast(`${pname(s.value)} ist eingeteilt und wird benachrichtigt.`); rerender();
  }));
  $('#slotEdit')?.addEventListener('click', slotEditor);
};
function slotEditor() {
  const row = (s) => `<div class="card" data-slot="${s.id || ''}"><div class="field"><label>Name</label><input name="label" value="${esc(s.label || '')}" placeholder="z. B. Samstagmorgen"></div>
    <div class="grid2"><div><label>Tag</label><select name="weekday">${[5, 6, 7].map((d) => `<option value="${d}" ${s.weekday === d ? 'selected' : ''}>${WD[d]}</option>`).join('')}</select></div>
    <div><label>Uhrzeit</label><input type="time" name="start_time" value="${String(s.start_time || '08:00').slice(0, 5)}"></div></div>
    <label class="check"><input type="checkbox" name="active" ${s.active !== false ? 'checked' : ''}> aktiv</label></div>`;
  sheet('Dienstzeiten', `<div id="sl">${S.slots.map(row).join('')}</div><button class="btn ghost block" id="slAdd">Dienstzeit hinzufügen</button><br><br><button class="btn block" id="slSave">Speichern</button>`, (r, close) => {
    $('#slAdd', r).onclick = () => $('#sl', r).insertAdjacentHTML('beforeend', row({ weekday: 6 }));
    $('#slSave', r).onclick = async () => {
      const rows = $$('[data-slot]', r).map((c, i) => ({ id: c.dataset.slot || undefined, label: $('[name=label]', c).value.trim(), weekday: +$('[name=weekday]', c).value, start_time: $('[name=start_time]', c).value, active: $('[name=active]', c).checked, sort: i + 1 })).filter((x) => x.label);
      for (const x of rows) { if (x.id) await run(sb.from('duty_slots').update(x).eq('id', x.id)); else { delete x.id; await run(sb.from('duty_slots').insert(x)); } }
      S.slots = await run(sb.from('duty_slots').select('*').order('sort'));
      close(); toast('Dienstzeiten gespeichert.'); rerender();
    };
  });
}

/* ---------- Feier-Animationen beim Abhaken ---------- */
function celebrate(kind) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:70';
  document.body.append(c);
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = innerWidth, H = innerHeight;
  c.width = W * dpr; c.height = H * dpr;
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const COLORS = ['#ffd23f', '#ff7a45', '#ff4f81', '#6ee28a', '#5cc8ff', '#c38bff', '#ffffff'];
  const R = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const parts = [], rockets = [], pending = [];
  const burst = (x, y, n = 70, speed = 5) => {
    const col = pick(COLORS), col2 = pick(COLORS);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + R(-.1, .1), v = R(speed * .4, speed);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: R(55, 90), max: 90, col: i % 3 ? col : col2, size: R(2.4, 4.2), drag: .965, grav: .06, type: 'spark' });
    }
  };
  kind = kind || pick(['feuerwerk', 'raketen', 'regen']);
  let t = 0;
  if (kind === 'feuerwerk') {
    [[.3, .28, 0], [.7, .22, 14], [.5, .38, 28], [.22, .45, 44], [.78, .42, 56]].forEach(([fx, fy, at]) => pending.push({ at, x: W * fx, y: H * fy }));
  } else if (kind === 'raketen') {
    for (let i = 0; i < 4; i++) rockets.push({ x: W * (.2 + i * .2) + R(-20, 20), y: H + 10, vy: R(-13, -10.5), vx: R(-.8, .8), delay: i * 12, boom: H * R(.18, .4), col: pick(COLORS) });
  } else {
    const shapes = kind === 'konfetti' ? ['rect', 'rect', 'rect', 'heart'] : kind === 'herzen' ? ['heart'] : ['shoe', 'carrot', 'heart', 'shoe', 'carrot'];
    for (let i = 0; i < 90; i++) parts.push({ x: R(0, W), y: R(-H * .6, -10), vx: R(-1, 1), vy: R(2, 4.5), rot: R(0, 6.3), vr: R(-.12, .12), life: 200, max: 200, col: pick(COLORS), size: R(9, 15), drag: 1, grav: .03, type: pick(shapes) });
  }
  const shape = (p) => {
    g.save(); g.translate(p.x, p.y); g.rotate(p.rot || 0);
    const s = p.size;
    if (p.type === 'shoe') { // Hufeisen, offen nach oben
      g.strokeStyle = '#c9ced6'; g.lineWidth = s * .32; g.lineCap = 'round';
      g.beginPath(); g.arc(0, 0, s * .55, 0, Math.PI); g.moveTo(s * .55, 0); g.lineTo(s * .55, -s * .45); g.moveTo(-s * .55, 0); g.lineTo(-s * .55, -s * .45); g.stroke();
    } else if (p.type === 'carrot') {
      g.fillStyle = '#ff8a2a'; g.beginPath(); g.moveTo(-s * .3, -s * .5); g.lineTo(s * .3, -s * .5); g.lineTo(0, s * .7); g.closePath(); g.fill();
      g.fillStyle = '#4caf50'; g.fillRect(-s * .22, -s * .8, s * .14, s * .32); g.fillRect(s * .06, -s * .8, s * .14, s * .32);
    } else if (p.type === 'rect') {
      g.fillStyle = p.col; g.fillRect(-s * .35, -s * .2, s * .7, s * .4);
    } else if (p.type === 'heart') {
      g.fillStyle = p.col; g.beginPath(); g.moveTo(0, s * .35);
      g.bezierCurveTo(-s * .8, -s * .2, -s * .3, -s * .8, 0, -s * .3); g.bezierCurveTo(s * .3, -s * .8, s * .8, -s * .2, 0, s * .35); g.fill();
    }
    g.restore();
  };
  const frame = () => {
    t++;
    g.clearRect(0, 0, W, H);
    if (kind === 'feuerwerk' || kind === 'raketen') { // kurz Nacht: Himmel abdunkeln, damit Funken leuchten
      const night = Math.min(1, t / 12) * Math.min(1, Math.max(0, (330 - t) / 40), parts.length || pending.length || rockets.some((r) => !r.done) ? 1 : 0);
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = `rgba(14,22,30,${.62 * night})`; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter';
    } else g.globalCompositeOperation = 'source-over';
    for (let i = pending.length - 1; i >= 0; i--) if (t >= pending[i].at) { burst(pending[i].x, pending[i].y, 110, 7); pending.splice(i, 1); }
    for (const r of rockets) {
      if (r.done || t < r.delay) continue;
      r.x += r.vx; r.y += r.vy; r.vy += .12;
      parts.push({ x: r.x + R(-2, 2), y: r.y, vx: R(-.4, .4), vy: R(.5, 1.5), life: 22, max: 22, col: '#ffd27a', size: 2.6, drag: .95, grav: 0, type: 'spark' });
      if (r.y <= r.boom || r.vy >= 0) { r.done = true; burst(r.x, r.y, 120, 7.5); }
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.vx *= p.drag; p.vy = p.vy * p.drag + p.grav; p.x += p.vx; p.y += p.vy; p.life--;
      if (p.rot != null) p.rot += p.vr;
      if (p.life <= 0 || p.y > H + 30) { parts.splice(i, 1); continue; }
      g.globalAlpha = Math.min(1, p.life / (p.max * .5));
      if (p.type === 'spark') { g.fillStyle = p.col; g.beginPath(); g.arc(p.x, p.y, p.size, 0, Math.PI * 2); g.fill(); }
      else shape(p);
    }
    g.globalAlpha = 1;
    if ((parts.length || pending.length || rockets.some((r) => !r.done)) && t < 360) requestAnimationFrame(frame); else c.remove();
  };
  requestAnimationFrame(frame);
  navigator.vibrate?.([30, 40, 30]);
}
window.__celebrate = celebrate;

/* ---------- Aufgaben ---------- */
let taskFilter = 'meine';
const REC = { none: 'einmalig', daily: 'täglich', weekly: 'jede Woche', biweekly: 'alle 2 Wochen', monthly: 'jeden Monat' };
const CATN = { stall: 'Stall', pferd: 'Pferd', hof: 'Hof' };
let taskCache = [];
function taskRow(t) {
  const ids = t.task_assignees.map((a) => a.user_id);
  const isMine = ids.includes(me.id);
  const overdue = t.status === 'offen' && t.due_date && t.due_date < today();
  const canEdit = isAdmin() || t.created_by === me.id;
  const free = t.people_needed - ids.length;
  return `<div class="task ${t.status === 'erledigt' ? 'done' : ''}">
    <button class="cb ${t.status === 'erledigt' ? 'done' : ''}" data-done="${t.id}" aria-label="Erledigt">${t.status === 'erledigt' ? '✓' : ''}</button>
    <div class="grow"><div class="row spread top"><b class="title">${esc(t.title)}</b>${canEdit ? `<button class="btn ghost sm" data-edit="${t.id}" aria-label="Bearbeiten">…</button>` : ''}</div>
      <div class="small muted">${t.due_date ? `<span ${overdue ? 'style="color:var(--warn);font-weight:600"' : ''}>${overdue ? 'überfällig seit ' : 'fällig '}${fmtDay(t.due_date)}</span> · ` : ''}${REC[t.recurrence]}${t.category !== 'stall' ? ` · ${CATN[t.category]}` : ''}${t.horse_id ? ' · ' + esc(horse(t.horse_id)?.name || '') : ''}</div>
      ${t.description ? `<div class="small" style="margin-top:4px">${esc(t.description)}</div>` : ''}
      ${t.status === 'erledigt' ? `<div class="tiny muted" style="margin-top:4px">erledigt von ${esc(pname(t.done_by))}${t.done_by && t.done_by !== me.id ? ` ${thankBtn('task', t.id, t.done_by, t.title)}` : ''}</div>` : `
      <div class="ppl">${t.task_assignees.map((a) => personChip(a.user_id).replace('</span>' + esc(pname(a.user_id)), '</span>' + esc(pname(a.user_id)) + (a.permanent && t.recurrence !== 'none' ? ' · dauerhaft' : ''))).join('')}${free > 0 ? `<span class="tag ${ids.length ? '' : 'warn'}">${free === 1 ? 'noch 1 Person' : `noch ${free} Personen`}</span>` : ''}</div>
      <div class="row wrap" style="margin-top:8px">${isMine ? `<button class="btn ghost sm" data-leave="${t.id}">Austragen</button>` : t.self_signup && free > 0 ? `<button class="btn light sm" data-join="${t.id}">Ich mach's</button>` : t.self_signup && t.task_assignees.some((a) => !a.permanent) ? `<button class="btn light sm" data-take="${t.id}">Übernehmen</button>` : ''}
        ${isMine && t.self_signup && t.recurrence !== 'none' ? `<label class="check" style="min-height:36px;font-size:14px"><input type="checkbox" data-perm="${t.id}" ${t.task_assignees.find((a) => a.user_id === me.id)?.permanent ? 'checked' : ''}> Dauerhaft übernehmen</label>` : ''}</div>
      ${isMine && t.self_signup && t.recurrence !== 'none' ? `<div class="tiny muted" style="margin-top:2px">${t.task_assignees.find((a) => a.user_id === me.id)?.permanent ? 'Du bist bei jeder neuen Runde automatisch wieder eingetragen.' : 'Nach dem Abhaken ist die nächste Runde wieder frei für andere.'}</div>` : ''}`}
    </div></div>`;
}
function bindTasks(root) {
  $$('[data-done]', root).forEach((b) => (b.onclick = async () => {
    const t = taskCache.find((x) => x.id === b.dataset.done);
    const done = !b.classList.contains('done');
    await run(sb.rpc('task_set_done', { tid: b.dataset.done, done }));
    if (done) {
      celebrate(); setTimeout(() => checkBadges(true), 1500);
      const cheer = ['Stark gemacht!', 'Danke dir!', 'Erledigt. Die Ponys sind stolz auf dich.', 'Wieder eins weniger!', 'Läuft bei dir!'];
      toast(cheer[Math.floor(Math.random() * cheer.length)] + (t && t.recurrence !== 'none' ? (t.self_signup && !t.task_assignees.some((a) => a.user_id === me.id && a.permanent) ? ' Die nächste Runde ist jetzt frei für andere.' : ' Die nächste ist schon angelegt.') : ''));
    }
    rerender();
  }));
  $$('[data-join]', root).forEach((b) => (b.onclick = async () => { await run(sb.rpc('task_signup', { tid: b.dataset.join, join_task: true })); toast('Eingetragen.'); rerender(); }));
  $$('[data-perm]', root).forEach((c) => (c.onchange = async () => { await run(sb.rpc('task_set_permanent', { tid: c.dataset.perm, perm: c.checked })); toast(c.checked ? 'Du übernimmst diese Aufgabe dauerhaft.' : 'Nach dem Abhaken ist die nächste Runde wieder frei.'); rerender(); }));
  $$('[data-take]', root).forEach((b) => (b.onclick = () => {
    const t = taskCache.find((x) => x.id === b.dataset.take);
    const who = t ? t.task_assignees.filter((a) => !a.permanent).map((a) => pname(a.user_id))[0] : '';
    confirmSheet(`„${t?.title || 'Aufgabe'}“ übernehmen? ${who} wird ausgetragen und bekommt eine Nachricht.`, 'Übernehmen', async () => {
      await run(sb.rpc('task_take_over', { tid: b.dataset.take })); toast('Übernommen. Danke dir!'); rerender();
    });
  }));
  $$('[data-leave]', root).forEach((b) => (b.onclick = async () => { await run(sb.rpc('task_signup', { tid: b.dataset.leave, join_task: false })); rerender(); }));
  $$('[data-edit]', root).forEach((b) => (b.onclick = () => taskForm(taskCache.find((x) => x.id === b.dataset.edit))));
}
ROUTES.aufgaben = async () => {
  await loadSentThanks();
  refreshTaskBadge(); refreshDutyBadge();
  head('Aufgaben', 'Wer macht was?');
  const all = await run(sb.from('tasks').select('*, task_assignees(user_id, permanent)').order('due_date', { nullsFirst: false }).order('created_at'));
  taskCache = all;
  const open = all.filter((t) => t.status === 'offen');
  const lists = {
    meine: open.filter((t) => t.task_assignees.some((a) => a.user_id === me.id)),
    offen: open,
    frei: open.filter((t) => t.self_signup && t.task_assignees.length < t.people_needed),
    erledigt: all.filter((t) => t.status === 'erledigt').sort((a, b) => (b.done_at || '').localeCompare(a.done_at || '')).slice(0, 30),
  };
  const names = { meine: 'Meine', frei: 'Sucht Leute', offen: 'Alle offenen', erledigt: 'Erledigt' };
  view.innerHTML = `<div class="row spread" style="margin-top:14px"><div class="chips">${Object.keys(names).map((k) => `<button class="chip ${k === taskFilter ? 'on' : ''}" data-f="${k}">${names[k]} <span class="muted">${lists[k].length}</span></button>`).join('')}</div></div>
    ${isGuest() ? '<div style="height:12px"></div>' : '<button class="btn block" id="newTask" style="margin:10px 0 14px">Neue Aufgabe</button>'}
    <div class="card"><div class="list">${lists[taskFilter].map(taskRow).join('') || `<p class="empty">${taskFilter === 'meine' ? 'Du hast gerade keine Aufgaben. Unter „Sucht Leute“ findest du welche zum Eintragen.' : 'Nichts da.'}</p>`}</div></div>`;
  $$('[data-f]').forEach((b) => (b.onclick = () => { taskFilter = b.dataset.f; rerender(); }));
  $('#newTask')?.addEventListener('click', () => taskForm());
  bindTasks(view); bindThanks(view);
};
function taskForm(t, preset = {}) {
  const editing = !!t;
  t = t || { title: preset.title || '', description: preset.description || '', category: preset.category || 'stall', due_date: '', recurrence: 'none', people_needed: 1, self_signup: true, task_assignees: [] };
  const ids = t.task_assignees.map((a) => a.user_id);
  sheet(editing ? 'Aufgabe bearbeiten' : 'Neue Aufgabe', `<form id="tf">
    <div class="field"><label for="tt">Was ist zu tun?</label><input id="tt" name="title" required value="${esc(t.title)}" placeholder="z. B. Tränken sauber machen"></div>
    <div class="field"><label for="td">Details (optional)</label><textarea id="td" name="description">${esc(t.description || '')}</textarea></div>
    <div class="grid2"><div class="field"><label for="tc">Bereich</label><select id="tc" name="category">${Object.entries(CATN).map(([k, v]) => `<option value="${k}" ${t.category === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="field"><label for="th">Pferd</label><select id="th" name="horse_id">${horseOptions(t.horse_id, '–')}</select></div></div>
    <div class="grid2"><div class="field"><label for="tdd">Fällig am</label><input id="tdd" type="date" name="due_date" value="${esc(t.due_date || '')}"></div>
    <div class="field"><label for="tr">Wiederholen</label><select id="tr" name="recurrence">${Object.entries(REC).map(([k, v]) => `<option value="${k}" ${t.recurrence === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    <div class="field"><label for="tn">Wie viele Leute braucht es?</label><input id="tn" type="number" min="1" max="20" name="people_needed" value="${t.people_needed}"></div>
    <label class="check"><input type="radio" name="mode" value="self" ${t.self_signup ? 'checked' : ''}> Jeder kann sich selbst eintragen</label>
    <label class="check"><input type="radio" name="mode" value="fixed" ${!t.self_signup ? 'checked' : ''}> Ich teile Leute fest ein</label>
    <div class="field" style="margin-top:8px"><label>Eingetragen</label>${active().map((p) => `<label class="check"><input type="checkbox" name="who" value="${p.id}" ${ids.includes(p.id) ? 'checked' : ''}> ${esc(p.display_name)}</label>`).join('')}</div>
    <p class="hint">Wiederkehrende Aufgaben legen sich automatisch neu an, sobald sie abgehakt sind. Fest eingeteilte Personen bleiben dabei eingetragen. Wer sich selbst einträgt, ist beim nächsten Mal nur dabei, wenn er „Dauerhaft übernehmen“ anhakt.</p>
    <button class="btn block big">${editing ? 'Speichern' : 'Aufgabe anlegen'}</button>
    ${editing ? '<br><button type="button" class="btn ghost block" id="tdel" style="margin-top:8px">Aufgabe löschen</button>' : ''}</form>`, (r, close) => {
    $('#tf', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      const who = $$('[name=who]:checked', r).map((c) => c.value);
      const row = { title: f.title.trim(), description: f.description.trim() || null, category: f.category, horse_id: f.horse_id || null, due_date: f.due_date || null, recurrence: f.recurrence, people_needed: Math.max(1, +f.people_needed || 1, who.length), self_signup: f.mode === 'self' };
      let id = t.id;
      if (editing) await run(sb.from('tasks').update(row).eq('id', id));
      else id = (await run(sb.from('tasks').insert(row).select('id').single())).id;
      const add = who.filter((x) => !ids.includes(x)), del = ids.filter((x) => !who.includes(x));
      if (add.length) await run(sb.from('task_assignees').insert(add.map((user_id) => ({ task_id: id, user_id }))));
      if (del.length) await run(sb.from('task_assignees').delete().eq('task_id', id).in('user_id', del));
      close(); toast(editing ? 'Gespeichert.' : 'Aufgabe angelegt.'); rerender();
    };
    $('#tdel', r)?.addEventListener('click', () => { close(); confirmSheet(`„${t.title}“ löschen?`, 'Löschen', async () => { await run(sb.from('tasks').delete().eq('id', t.id)); rerender(); }); });
  });
}

/* ---------- Chat ---------- */
let chatConvs = [];
async function loadConvs() {
  const [convs, members, last, reads] = await Promise.all([
    run(sb.from('conversations').select('*')),
    run(sb.from('conversation_members').select('*')),
    run(sb.from('messages').select('conversation_id, sender_id, content, created_at').order('created_at', { ascending: false }).limit(300)),
    run(sb.from('chat_reads').select('*').eq('user_id', me.id)),
  ]);
  chatConvs = convs.map((c) => {
    const msgs = last.filter((m) => m.conversation_id === c.id);
    const read = reads.find((x) => x.conversation_id === c.id)?.last_read_at || '1970-01-01';
    const other = c.kind === 'direct' ? members.find((m) => m.conversation_id === c.id && m.user_id !== me.id)?.user_id : null;
    return { ...c, other, title: c.kind === 'group' ? c.title || 'Stallchat' : c.kind === 'horse' ? `Team ${horse(c.horse_id)?.name || ''}: ${members.filter((m) => m.conversation_id === c.id && m.user_id !== me.id).map((m) => pname(m.user_id)).join(', ')}` : pname(other), last: msgs[0], unread: msgs.filter((m) => m.created_at > read && m.sender_id !== me.id).length };
  }).sort((a, b) => (a.kind === 'group' ? -1 : b.kind === 'group' ? 1 : (b.last?.created_at || '').localeCompare(a.last?.created_at || '')));
  return chatConvs;
}
function setTaskBadge(n) { const b = $('#taskBadge'); if (!b) return; b.hidden = !n; b.textContent = n > 9 ? '9+' : n; }
function setDutyBadge(n) { const b = $('#dutyBadge'); if (!b) return; b.hidden = !n; b.textContent = n > 9 ? '9+' : n; }
// Freie Dienste am kommenden Wochenende, bei denen meine Antwort fehlt (und ich nicht abwesend bin)
async function refreshDutyBadge() {
  if (!me || isGuest() || !S.slots) return;
  const fri = nextFriday();
  const slots = S.slots.filter((s) => s.active).map((s) => ({ ...s, date: addDays(fri, s.weekday - 5) }));
  const dates = [...new Set(slots.map((s) => s.date))];
  if (!dates.length) return setDutyBadge(0);
  const [v, a, ab] = await Promise.all([
    sb.from('duty_votes').select('slot_id, date, user_id').in('date', dates).eq('user_id', me.id),
    sb.from('duty_assignments').select('slot_id, date, user_id').in('date', dates),
    sb.from('absences').select('start_date, end_date').eq('user_id', me.id).lte('start_date', addDays(fri, 2)).gte('end_date', fri),
  ]);
  const votes = v.data || [], asg = a.data || [], abs = ab.data || [];
  const n = slots.filter((s) => !asg.some((x) => x.slot_id === s.id && x.date === s.date)
    && !votes.some((x) => x.slot_id === s.id && x.date === s.date)
    && !abs.some((x) => x.start_date <= s.date && x.end_date >= s.date)).length;
  setDutyBadge(n);
}
async function refreshTaskBadge() {
  if (!me) return;
  const { data } = await sb.from('tasks').select('self_signup, people_needed, task_assignees(user_id)').eq('status', 'offen').eq('self_signup', true);
  setTaskBadge((data || []).filter((x) => x.task_assignees.length < x.people_needed && !x.task_assignees.some((a) => a.user_id === me.id)).length);
}
async function refreshChatBadge() {
  try {
    await loadConvs();
    const n = chatConvs.reduce((s, c) => s + c.unread, 0);
    const b = $('#chatBadge'); b.hidden = !n; b.textContent = n > 9 ? '9+' : n;
    if (navigator.setAppBadge) n ? navigator.setAppBadge(n).catch(() => {}) : navigator.clearAppBadge().catch(() => {});
  } catch (e) { /* still */ }
}
ROUTES.chat = async (cid) => {
  if (cid) return chatView(cid);
  head('Chat', 'Gruppe und Einzelchats');
  await loadConvs();
  view.innerHTML = `<div class="card" style="margin-top:14px"><div class="list">${chatConvs.map((c) => `<a href="#chat/${c.id}" class="row" style="text-decoration:none;color:inherit">
      ${c.kind === 'group' ? '<span class="avatar" style="background:var(--green);color:#fff">#</span>' : c.kind === 'horse' ? `<span class="avatar" aria-hidden="true">${horse(c.horse_id) ? horseTilePic(horse(c.horse_id)) : 'P'}</span>` : avatar(c.other)}
      <div class="grow"><div class="row spread"><b>${esc(c.title)}</b><span class="tiny muted">${c.last ? (dayOfTs(c.last.created_at) === today() ? fmtTime(c.last.created_at) : fmtDay(dayOfTs(c.last.created_at))) : ''}</span></div>
      <div class="small muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${c.last ? esc((c.last.sender_id === me.id ? 'Du: ' : c.kind === 'group' ? pname(c.last.sender_id) + ': ' : '') + c.last.content) : 'Noch keine Nachrichten'}</div></div>
      ${c.unread ? `<span class="tag warn">${c.unread}</span>` : ''}</a>`).join('')}</div></div>
    ${isGuest() ? `<button class="btn block" id="gTeam" style="margin-top:4px">Nachricht an das Team von ${esc(horse(me.guest_horse_id)?.name || '')}</button>` : `${S.horses.some((h) => guestsOf(h.id).some((g) => g.active)) ? `<h2>Pferde-Teams</h2><div class="card"><div class="list">${S.horses.filter((h) => guestsOf(h.id).some((g) => g.active)).map((h) => `<button class="row" data-hteam="${h.id}" style="width:100%;background:none;border:0;text-align:left;cursor:pointer"><span class="avatar" aria-hidden="true">${horseTilePic(h)}</span><span class="grow"><b>${esc(h.name)}</b><div class="small muted">${esc(guestsOf(h.id).filter((g) => g.active).map((g) => g.display_name).join(', '))}${h.owner_id ? ' + ' + esc(pname(h.owner_id)) : ''}</div></span></button>`).join('')}</div></div>` : ''}`}
    <h2>Nachricht an …</h2><div class="card"><div class="list">${S.people.filter((p) => p.active && p.id !== me.id).sort((a, b) => (a.role === 'guest') - (b.role === 'guest') || a.display_name.localeCompare(b.display_name)).map((p) => `<button class="row" data-dm="${p.id}" style="width:100%;background:none;border:0;text-align:left;cursor:pointer">${avatar(p.id)}<span class="grow">${esc(p.display_name)}${p.role === 'guest' ? `<div class="tiny muted">Gast${horse(p.guest_horse_id) ? ' bei ' + esc(horse(p.guest_horse_id).name) : ''}</div>` : ''}</span></button>`).join('') || '<p class="empty">Noch keine weiteren Personen.</p>'}</div></div>`;
  $('#gTeam')?.addEventListener('click', () => openHorseChat(me.guest_horse_id));
  $$('[data-hteam]').forEach((b) => (b.onclick = () => openHorseChat(b.dataset.hteam)));
  $$('[data-dm]').forEach((b) => (b.onclick = async () => { const id = await run(sb.rpc('open_direct_chat', { other: b.dataset.dm })); location.hash = '#chat/' + id; }));
};
async function chatView(cid) {
  if (!chatConvs.length) await loadConvs();
  const c = chatConvs.find((x) => x.id === cid);
  head(c ? (c.kind === 'horse' ? `Team ${horse(c.horse_id)?.name || ''}` : c.title) : 'Chat', c?.kind === 'group' ? `${active().length} Mitglieder` : c?.kind === 'horse' ? c.title.split(': ').slice(1).join(': ') : 'Einzelchat');
  const msgs = (await run(sb.from('messages').select('*').eq('conversation_id', cid).order('created_at', { ascending: false }).limit(150))).reverse();
  view.innerHTML = `<div class="chatview"><a href="#chat" class="small" style="margin:12px 0 6px;display:inline-block">‹ Alle Chats</a><div class="msgs" id="msgs"></div>
    <form class="composer" id="cf"><textarea id="ct" rows="1" placeholder="Nachricht" aria-label="Nachricht" required></textarea><button class="btn" aria-label="Senden"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3 20 21 12 3 4v6l12 2-12 2z"/></svg></button></form></div>`;
  const box = $('#msgs');
  let lastDay = '';
  const add = (m) => {
    if (box.querySelector(`[data-id="${m.id}"]`)) return;
    const d = dayOfTs(m.created_at);
    if (d !== lastDay) { box.insertAdjacentHTML('beforeend', `<div class="daysep">${fmtDay(d, 1)}</div>`); lastDay = d; }
    const mine = m.sender_id === me.id;
    box.insertAdjacentHTML('beforeend', `<div class="msg ${mine ? 'me' : ''}" data-id="${m.id}">${!mine && c?.kind !== 'direct' ? `<span class="who">${esc(pname(m.sender_id))}</span>` : ''}${esc(m.content)}<time>${fmtTime(m.created_at)}</time></div><div class="reacts ${mine ? 'me' : ''}" data-r="${m.id}"></div>`);
  };
  msgs.forEach(add);
  // Reaktionen laden und anzeigen; Tippen auf eine Nachricht öffnet die Auswahl
  const reacts = {};
  if (msgs.length) { const { data } = await sb.from('message_reactions').select('*').in('message_id', msgs.map((m) => m.id)); (data || []).forEach((r) => (reacts[r.message_id] ??= []).push(r)); }
  const paintR = (mid) => { const el = box.querySelector(`[data-r="${mid}"]`); if (!el) return; const rs = reacts[mid] || []; const by = {};
    rs.forEach((r) => (by[r.emoji] ??= []).push(r.user_id));
    el.innerHTML = Object.entries(by).map(([e, us]) => `<button class="react ${us.includes(me.id) ? 'on' : ''}" data-re="${mid}|${e}" title="${esc(us.map(pname).join(', '))}">${e} ${us.length}</button>`).join(''); };
  msgs.forEach((m) => paintR(m.id));
  const toggleR = async (mid, e) => {
    const mine = (reacts[mid] || []).find((r) => r.user_id === me.id && r.emoji === e);
    if (mine) { reacts[mid] = reacts[mid].filter((r) => r !== mine); paintR(mid); await sb.from('message_reactions').delete().eq('message_id', mid).eq('user_id', me.id).eq('emoji', e); }
    else { (reacts[mid] ??= []).push({ message_id: mid, user_id: me.id, emoji: e }); paintR(mid); await sb.from('message_reactions').insert({ message_id: mid, emoji: e }); }
  };
  box.addEventListener('click', (ev) => {
    const chip = ev.target.closest('[data-re]');
    if (chip) { const [mid, e] = chip.dataset.re.split('|'); return toggleR(mid, e); }
    const pick = ev.target.closest('[data-pick]');
    if (pick) { const [mid, e] = pick.dataset.pick.split('|'); box.querySelectorAll('.rpick').forEach((x) => x.remove()); return toggleR(mid, e); }
    const bubble = ev.target.closest('.msg');
    box.querySelectorAll('.rpick').forEach((x) => x.remove());
    if (!bubble) return;
    bubble.insertAdjacentHTML('afterend', `<div class="rpick ${bubble.classList.contains('me') ? 'me' : ''}">${['❤️', '🐴', '😂', '👍', '🥕'].map((e) => `<button data-pick="${bubble.dataset.id}|${e}" aria-label="Reagieren mit ${e}">${e}</button>`).join('')}</div>`);
  });
  chatView.onReact = (ev, r) => { if (!box.isConnected || !box.querySelector(`[data-r="${r.message_id}"]`)) return;
    if (ev === 'INSERT' && !(reacts[r.message_id] || []).some((x) => x.user_id === r.user_id && x.emoji === r.emoji)) (reacts[r.message_id] ??= []).push(r);
    if (ev === 'DELETE') reacts[r.message_id] = (reacts[r.message_id] || []).filter((x) => !(x.user_id === r.user_id && x.emoji === r.emoji));
    paintR(r.message_id); };
  if (!msgs.length) box.innerHTML = '<p class="empty" style="text-align:center">Noch keine Nachrichten. Schreib die erste!</p>';
  const toBottom = () => window.scrollTo(0, document.body.scrollHeight);
  toBottom();
  markRead(cid);
  const ta = $('#ct');
  ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; };
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !/Mobi/.test(navigator.userAgent)) { e.preventDefault(); $('#cf').requestSubmit(); } };
  $('#cf').onsubmit = async (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (!text) return;
    ta.value = ''; ta.style.height = '';
    const m = await run(sb.from('messages').insert({ conversation_id: cid, content: text }).select().single());
    if (box.querySelector('.empty')) box.innerHTML = '';
    add(m); toBottom(); markRead(cid);
  };
  chatView.onMessage = (m) => { if (m.conversation_id === cid && current === 'chat/' + cid) { if (box.querySelector('.empty')) box.innerHTML = ''; add(m); toBottom(); markRead(cid); return true; } };
}
async function markRead(cid) {
  await sb.from('chat_reads').upsert({ conversation_id: cid, user_id: me.id, last_read_at: new Date().toISOString() });
  refreshChatBadge();
}

/* ---------- Echtzeit ---------- */
function listenRealtime() {
  sb.channel('app')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => { if (!chatView.onMessage?.(p.new)) refreshChatBadge(); if (current === 'chat') rerender(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'help_requests' }, () => { if (current === 'start') rerender(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'duty_assignments' }, () => { refreshDutyBadge(); if (current === 'dienste') rerender(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, (p) => chatView.onReact?.(p.eventType, p.eventType === 'DELETE' ? p.old : p.new))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'greetings' }, () => { if (current === 'start') rerender(); })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'thanks' }, (p) => { if (p.new.to_user === me?.id && current === 'start') renderKudos(); })
    .subscribe();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && me) { checkBadges(); refreshChatBadge(); refreshTaskBadge(); refreshDutyBadge(); if (['start', 'dienste', 'aufgaben'].includes(current)) rerender(); } });
}

/* ---------- Mehr ---------- */
ROUTES.mehr = async () => {
  head('Mehr', 'Alles rund um den Stall');
  const tile = (href, svg, t, s) => `<a class="tile" href="${href}">${svg}<b>${t}</b><small>${s}</small></a>`;
  const I = {
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    horse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M7 21v-6l-3-3 3-6 3-2 1 2 5 1 4 5-2 2-3-2-2 2v7"/></svg>',
    wish: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
    hof: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 20V9l9-5 9 5v11"/><path d="M8 20v-7h8v7M8 13l8 7M16 13l-8 7"/></svg>',
    team: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.5 3.2-5.5 6.5-5.5s6 2 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.6.2 4.2 2 4.5 4.5"/></svg>',
    me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 4-6 8-6s7.2 2 8 6"/></svg>',
  };
  view.innerHTML = `<div class="grid2" style="margin-top:14px">
    ${tile('#kalender', I.cal, 'Kalender', 'Termine & Abwesenheiten')}
    ${tile('#pferde', I.horse, 'Pferde', 'Fütterung & Training')}
    ${tile('#koppeln', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 20h18M4 20V9M20 20V9M4 12h16M4 16h16"/></svg>', 'Koppeln & Weiden', 'Wer steht wo?')}
    ${tile('#abzeichen', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><circle cx="12" cy="9" r="5.5"/><path d="m8.5 13.5-2 7 5.5-3 5.5 3-2-7"/></svg>', 'Abzeichen', 'Erfolge im Stall')}
    ${tile('#defekte', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3 2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3" stroke-linecap="round"/></svg>', 'Defekt melden', 'Kaputt? Prüfen?')}
    ${tile('#wuensche', I.wish, 'Wunschliste', 'Was der Stall braucht')}
    ${tile('#hof', I.hof, 'Hof', isAdmin() ? 'Miete, Futter, Mist, To-dos' : 'Miete, Futter & Mist')}
    ${isAdmin() ? tile('#team', I.team, 'Team', 'Konten verwalten') : ''}
    ${tile('#profil', I.me, 'Mein Profil', 'Push, Kalender, Passwort')}</div>`;
};

/* ---------- Kalender ---------- */
let calMonth = null, calSel = null;
ROUTES.kalender = async () => {
  head('Kalender', 'Termine, Dienste, Abwesenheiten');
  if (!calMonth) calMonth = today().slice(0, 7) + '-01';
  const first = calMonth, last = addDays(iso(new Date(parse(first).getFullYear(), parse(first).getMonth() + 1, 1)), -1);
  const [events, abs, duties, tasks, parts] = await Promise.all([
    run(sb.from('events').select('*').gte('starts_at', parse(addDays(first, -1)).toISOString()).lte('starts_at', parse(addDays(last, 1)).toISOString()).order('starts_at')),
    run(sb.from('absences').select('*').lte('start_date', last).gte('end_date', first)),
    run(sb.from('duty_assignments').select('*').gte('date', first).lte('date', last)),
    run(sb.from('tasks').select('*, task_assignees(user_id, permanent)').eq('status', 'offen').gte('due_date', first).lte('due_date', last)),
    run(sb.from('event_participants').select('*')),
  ]);
  const byDay = {};
  const pCount = (id) => { const n = parts.filter((p) => p.event_id === id).length; return n ? ` · ${n} dabei` : ''; };
  const put = (d, it) => { if (d >= first && d <= last) (byDay[d] ??= []).push(it); };
  events.forEach((e) => put(dayOfTs(e.starts_at), { k: 'event', sort: e.all_day ? '00' : fmtTime(e.starts_at), html: `<b>${esc(e.title)}</b>${e.horse_id ? ` <span class="tag">${esc(horse(e.horse_id)?.name || '')}</span>` : ''}<div class="small muted">${e.all_day ? 'ganztägig' : fmtTime(e.starts_at) + ' Uhr'}${e.location ? ' · ' + esc(e.location) : ''}${pCount(e.id)}</div>`, id: e.id }));
  duties.forEach((d) => { const s = S.slots.find((x) => x.id === d.slot_id); put(d.date, { k: 'duty', sort: String(s?.start_time || '').slice(0, 5), html: `<b>${esc(s?.label || 'Dienst')}</b>: ${esc(pname(d.user_id))}` }); });
  abs.forEach((a) => { for (let d = a.start_date < first ? first : a.start_date; d <= a.end_date && d <= last; d = addDays(d, 1)) put(d, { k: 'absence', sort: '01', html: `${esc(pname(a.user_id))} nicht im Stall${a.note ? ` <span class="small muted">· ${esc(a.note)}</span>` : ''}`, id: a.id, own: a.user_id === me.id }); });
  tasks.forEach((t) => put(t.due_date, { k: 'task', sort: '02', html: `Aufgabe: ${esc(t.title)}` }));
  const fm = parse(first);
  const lead = (fm.getDay() + 6) % 7;
  const cells = [];
  for (let i = -lead; i < 42 - lead; i++) { const d = addDays(first, i); if (i >= 0 && d > last && cells.length % 7 === 0) break; cells.push(d); }
  const days = Object.keys(byDay).sort();
  view.innerHTML = `<div class="card" style="margin-top:14px">
    <div class="row spread"><button class="btn ghost sm" id="cPrev" aria-label="Voriger Monat">‹</button><h3>${MON[fm.getMonth()]} ${fm.getFullYear()}</h3><button class="btn ghost sm" id="cNext" aria-label="Nächster Monat">›</button></div>
    <div class="month" style="margin-top:8px">${WDS.slice(1).map((w) => `<div class="h">${w}</div>`).join('')}${cells.map((d) => `<button class="${d.slice(0, 7) !== first.slice(0, 7) ? 'other' : ''} ${d === today() ? 'today' : ''}" data-day="${d}">${parse(d).getDate()}<span class="ds">${(byDay[d] || []).slice(0, 3).map((x) => `<i class="${x.k[0]}"></i>`).join('')}</span></button>`).join('')}</div></div>
  <div class="row"><button class="btn grow" id="cEv">Termin eintragen</button><button class="btn light grow" id="cAb">Ich bin weg</button></div>
  <div class="card agenda" style="margin-top:12px">${days.map((d) => `<div class="day ${d === today() ? 'today' : ''}" id="d-${d}"><b>${fmtDay(d, 1)}</b>${byDay[d].sort((a, b) => a.sort.localeCompare(b.sort)).map((it) => `<div class="item" ${it.k === 'event' ? `data-ev="${it.id}"` : it.k === 'absence' && (it.own || isAdmin()) ? `data-ab="${it.id}"` : ''}><span class="bar ${it.k}"></span><div class="grow">${it.html}</div></div>`).join('')}</div>`).join('') || '<p class="empty">In diesem Monat ist nichts eingetragen.</p>'}</div>
  <p class="hint">Tipp: Unter <a href="#profil">Mein Profil</a> kannst du den Stallkalender in deinem Handy-Kalender abonnieren.</p>`;
  $('#cPrev').onclick = () => { calMonth = iso(new Date(fm.getFullYear(), fm.getMonth() - 1, 1)); rerender(); };
  $('#cNext').onclick = () => { calMonth = iso(new Date(fm.getFullYear(), fm.getMonth() + 1, 1)); rerender(); };
  $$('[data-day]').forEach((b) => (b.onclick = () => { const el = $('#d-' + b.dataset.day); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); else eventForm(null, b.dataset.day); }));
  $('#cEv').onclick = () => eventForm();
  $('#cAb').onclick = absenceForm;
  $$('[data-ev]').forEach((b) => (b.onclick = () => eventDetail(events.find((e) => e.id === b.dataset.ev))));
  $$('[data-ab]').forEach((b) => (b.onclick = () => confirmSheet('Diese Abwesenheit löschen?', 'Löschen', async () => { await run(sb.from('absences').delete().eq('id', b.dataset.ab)); rerender(); })));
  if (calSel) { $('#d-' + calSel)?.scrollIntoView({ block: 'center' }); calSel = null; }
};
const ETYPES = { hufschmied: 'Hufschmied', tierarzt: 'Tierarzt', stall: 'Stall', training: 'Training / Unterricht', sonstiges: 'Sonstiges' };
function eventForm(e, day) {
  const editing = !!e;
  const canEdit = !e || isAdmin() || e.created_by === me.id;
  const d0 = e ? dayOfTs(e.starts_at) : day || today();
  const t0 = e && !e.all_day ? fmtTime(e.starts_at) : '10:00';
  sheet(editing ? (canEdit ? 'Termin bearbeiten' : e.title) : 'Neuer Termin', canEdit ? `<form id="ef">
    <div class="field"><label for="ety">Art</label><select id="ety" name="type">${Object.entries(ETYPES).map(([k, v]) => `<option value="${k}" ${e?.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="field"><label for="eti">Titel</label><input id="eti" name="title" required value="${esc(e?.title || '')}" placeholder="z. B. Hufschmied kommt"></div>
    <div class="grid2"><div class="field"><label for="eda">Datum</label><input id="eda" type="date" name="date" required value="${d0}"></div>
    <div class="field"><label for="eti2">Uhrzeit</label><input id="eti2" type="time" name="time" value="${t0}"></div></div>
    <label class="check"><input type="checkbox" name="all_day" ${e?.all_day ? 'checked' : ''}> ganztägig</label>
    <div class="field"><label for="eho">Pferd</label><select id="eho" name="horse_id">${horseOptions(e?.horse_id, 'alle / keins')}</select></div>
    <div class="field"><label for="elo">Ort</label><input id="elo" name="location" value="${esc(e?.location || '')}"></div>
    <div class="field"><label for="eno">Notiz</label><textarea id="eno" name="notes">${esc(e?.notes || '')}</textarea></div>
    <button class="btn block big">${editing ? 'Speichern' : 'Eintragen'}</button>
    ${!editing ? '<p class="hint">Alle bekommen eine Push-Nachricht und am Vortag um 18 Uhr eine Erinnerung.</p>' : '<br><button type="button" class="btn ghost block" id="edel" style="margin-top:8px">Termin löschen</button>'}</form>`
    : `<p>${esc(ETYPES[e.type])} · ${fmtDay(d0, 1)}${e.all_day ? '' : ', ' + t0 + ' Uhr'}</p>${e.location ? `<p>${esc(e.location)}</p>` : ''}${e.notes ? `<p>${esc(e.notes)}</p>` : ''}<p class="small muted">Eingetragen von ${esc(pname(e.created_by))}</p>`, (r, close) => {
    const f0 = $('#ef', r);
    if (!f0) return;
    f0.onsubmit = async (ev) => {
      ev.preventDefault();
      const f = formData(ev.target);
      const allDay = !!f.all_day;
      const start = allDay ? new Date(f.date + 'T12:00:00') : new Date(`${f.date}T${f.time || '10:00'}:00`);
      const row = { type: f.type, title: f.title.trim(), starts_at: start.toISOString(), ends_at: allDay ? null : new Date(start.getTime() + 36e5).toISOString(), all_day: allDay, horse_id: f.horse_id || null, location: f.location.trim() || null, notes: f.notes.trim() || null };
      if (editing) await run(sb.from('events').update(row).eq('id', e.id)); else await run(sb.from('events').insert(row));
      close(); calMonth = f.date.slice(0, 7) + '-01'; calSel = f.date; toast(editing ? 'Gespeichert.' : 'Eingetragen. Alle wissen Bescheid.');
      if (current === 'kalender') rerender(); else location.hash = '#kalender';
    };
    $('#edel', r)?.addEventListener('click', () => { close(); confirmSheet(`„${e.title}“ löschen?`, 'Löschen', async () => { await run(sb.from('events').delete().eq('id', e.id)); rerender(); }); });
  });
}
async function eventDetail(e) {
  const parts = await run(sb.from('event_participants').select('*').eq('event_id', e.id).order('created_at'));
  const canEdit = isAdmin() || e.created_by === me.id;
  const d0 = dayOfTs(e.starts_at);
  const myHorses = S.horses.filter((h) => h.owner_id === me.id);
  const withHorse = ['hufschmied', 'tierarzt', 'training'].includes(e.type);
  sheet(e.title, `<p style="margin-top:0"><span class="tag">${esc(ETYPES[e.type])}</span> ${fmtDay(d0, 1)}${e.all_day ? '' : ', ' + fmtTime(e.starts_at) + ' Uhr'}${e.horse_id ? ' · ' + esc(horse(e.horse_id)?.name || '') : ''}</p>
    ${e.location ? `<p>${esc(e.location)}</p>` : ''}${e.notes ? `<p>${esc(e.notes)}</p>` : ''}
    <h3 style="font-size:17px;margin:16px 0 6px">Dabei (${parts.length})</h3>
    <div class="list">${parts.map((p) => `<div class="row">${avatar(p.user_id, 1)}<span class="grow">${esc(pname(p.user_id))}${p.horse_id ? ` mit <b>${esc(horse(p.horse_id)?.name || '')}</b>` : ''}${p.note ? ` <span class="small muted">· ${esc(p.note)}</span>` : ''}</span>${p.user_id === me.id || isAdmin() ? `<button class="btn ghost sm" data-out="${p.id}">Austragen</button>` : ''}</div>`).join('') || '<p class="empty">Noch niemand eingetragen.</p>'}</div>
    <form id="jf" class="card soft" style="margin-top:12px">
      ${withHorse || myHorses.length ? `<div class="field"><label for="jh">Mit Pferd</label><select id="jh" name="horse_id">${horseOptions(withHorse ? myHorses[0]?.id : '', 'ohne Pferd')}</select></div>` : ''}
      <div class="field"><label for="jn">Notiz (optional)</label><input id="jn" name="note" placeholder="${e.type === 'hufschmied' ? 'z. B. nur vorne, Eisen ab' : 'z. B. komme etwas später'}"></div>
      <button class="btn block">Ich bin dabei</button></form>
    <p class="small muted">Eingetragen von ${esc(pname(e.created_by))}</p>
    ${canEdit ? '<button class="btn ghost block" id="eEdit">Termin bearbeiten</button>' : ''}`, (r, close) => {
    $('#jf', r).onsubmit = async (ev) => {
      ev.preventDefault();
      const f = formData(ev.target);
      const { error } = await sb.from('event_participants').insert({ event_id: e.id, horse_id: f.horse_id || null, note: f.note?.trim() || null });
      if (error) return toast(/duplicate|unique/i.test(error.message) ? 'Du bist schon eingetragen.' : error.message, true);
      close(); toast('Eingetragen.'); eventDetail(e); if (current === 'kalender') rerender();
    };
    $$('[data-out]', r).forEach((b) => (b.onclick = async () => { await run(sb.from('event_participants').delete().eq('id', b.dataset.out)); close(); eventDetail(e); if (current === 'kalender') rerender(); }));
    $('#eEdit', r)?.addEventListener('click', () => { close(); eventForm(e); });
  });
}
function absenceForm() {
  sheet('Ich bin nicht im Stall', `<form id="af"><div class="grid2"><div class="field"><label for="as">Von</label><input id="as" type="date" name="start_date" required value="${today()}"></div>
    <div class="field"><label for="ae">Bis</label><input id="ae" type="date" name="end_date" required value="${today()}"></div></div>
    <div class="field"><label for="an">Notiz (optional)</label><input id="an" name="note" placeholder="z. B. Urlaub, Vinci wird von Jessi versorgt"></div>
    <button class="btn block big">Eintragen</button><p class="hint">Die anderen sehen das im Kalender und bei der Dienstabstimmung.</p></form>`, (r, close) => {
    $('#af', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      if (f.end_date < f.start_date) return toast('„Bis“ liegt vor „Von“.', true);
      await run(sb.from('absences').insert({ start_date: f.start_date, end_date: f.end_date, note: f.note.trim() || null }));
      close(); toast('Eingetragen.'); rerender();
    };
  });
}

/* ---------- Pferde ---------- */
ROUTES.pferde = async () => {
  head('Pferde', `${S.horses.length} im Stall`);
  view.innerHTML = `<div class="horses" style="margin-top:14px">${S.horses.map(horseTile).join('')}</div>${isAdmin() ? '<button class="btn ghost block" id="hAdd" style="margin-top:14px">Pferd hinzufügen</button>' : ''}`;
  $('#hAdd')?.addEventListener('click', () => horseForm());
};
const ACTIVITIES = ['Dressur', 'Springen', 'Longieren', 'Gelände / Ausritt', 'Bodenarbeit', 'Doppellonge', 'Freilauf', 'Spazieren', 'Unterricht', 'Pause'];
const STATUS = ['Weide', 'Paddock', 'Box', 'Decke drauf', 'Ohne Decke', 'Fliegendecke', 'Fliegenmaske', 'Hat Heu', 'Gefüttert', 'Bitte schonen', 'In Behandlung'];
const HEALTH = {
  impfung: { n: 'Impfung', t: 'Impfung', w: 52 },
  wurmkur: { n: 'Wurmkur', t: 'Wurmkur / Kotprobe', w: 12 },
  zahnarzt: { n: 'Zahnarzt', t: 'Zahnkontrolle', w: 52 },
  hufschmied: { n: 'Hufschmied', t: 'Hufbearbeitung', w: 7 },
  physio: { n: 'Physio / Osteo', t: 'Physiotherapie', w: 12 },
  sonstiges: { n: 'Sonstiges', t: '', w: null },
};
const statusLine = (h) => (h.status_tags?.length || h.status_note ? `${h.status_tags.map((s) => `<span class="tag">${esc(s)}</span>`).join(' ')}${h.status_note ? ` <span class="small">${esc(h.status_note)}</span>` : ''}` : '');
function birthdayInfo(h) {
  if (!h.birthday) return null;
  const t = today(), md = h.birthday.slice(5);
  let next = `${t.slice(0, 4)}-${md}`;
  if (next < t) next = `${+t.slice(0, 4) + 1}-${md}`;
  return { isToday: next === t, next, inDays: daysBetween(t, next), age: +next.slice(0, 4) - +h.birthday.slice(0, 4) };
}
// Fortschritt zum Wochenziel und Serie (Wochen in Folge geschafft)
function trainingStats(log, goal) {
  const weekStart = (s) => addDays(s, 1 - isoWd(s));
  const cur = weekStart(today());
  const per = {};
  log.filter((l) => l.activity !== 'Pause').forEach((l) => { const w = weekStart(l.date); per[w] = (per[w] || 0) + 1; });
  const thisWeek = per[cur] || 0;
  let streak = 0;
  if (goal) {
    for (let w = addDays(cur, -7); (per[w] || 0) >= goal; w = addDays(w, -7)) streak++;
    if (thisWeek >= goal) streak++;
  }
  return { thisWeek, streak };
}
function ring(n, goal) {
  const p = goal ? Math.min(1, n / goal) : 0, r = 26, c = 2 * Math.PI * r;
  return `<svg width="68" height="68" viewBox="0 0 68 68" aria-hidden="true"><circle cx="34" cy="34" r="${r}" fill="none" stroke="var(--light)" stroke-width="8"/>
    <circle cx="34" cy="34" r="${r}" fill="none" stroke="${p >= 1 ? 'var(--ok)' : 'var(--green)'}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${c * p} ${c}" transform="rotate(-90 34 34)"/>
    <text x="34" y="39" text-anchor="middle" font-size="15" font-weight="700" fill="currentColor">${n}/${goal}</text></svg>`;
}

ROUTES.pferd = async (id) => {
  const h = horse(id);
  if (!h) { location.hash = '#pferde'; return; }
  const guest = isGuest(), mine = guest && me.guest_horse_id === h.id;
  const canEdit = !guest; // alle Mitglieder dürfen bei jedem Pferd eintragen, Gäste nur Training und Status
  const showPrivate = !guest || mine; // Status, Stalltage, Gesundheit, Training nur beim eigenen Pferd
  const canLog = canEdit || mine;
  const gs = guestsOf(h.id), activeGuests = gs.filter((g) => g.active);
  const canManageGuests = !guest && (isAdmin() || h.owner_id === me.id);
  head(h.name, [h.kind, h.breed].filter(Boolean).join(' · '));
  const [plan, log, health, contacts, care, changes] = await Promise.all([
    run(sb.from('training_plan').select('*').eq('horse_id', id).order('weekday').order('created_at')),
    run(sb.from('training_log').select('*').eq('horse_id', id).gte('date', addDays(today(), -7 * 27)).order('date', { ascending: false }).order('created_at', { ascending: false })),
    run(sb.from('horse_health').select('*').eq('horse_id', id).order('date', { ascending: false })),
    run(sb.from('horse_contacts').select('*').eq('horse_id', id).order('created_at')),
    run(sb.from('horse_care').select('*').eq('horse_id', id).order('weekday')),
    run(sb.from('horse_care_changes').select('*').eq('horse_id', id).gte('date', today()).lte('date', addDays(today(), 21)).order('date')),
  ]);
  const total = ['hay_morning', 'hay_noon', 'hay_evening'].reduce((s, k) => s + (+h[k] || 0), 0);
  const bd = birthdayInfo(h);
  const stats = trainingStats(log, h.training_goal);
  const owner = h.owner_id ? person(h.owner_id) : null;
  // Gesundheitspass: je Art/Titel nur der letzte Eintrag zählt für "nächstes Mal"
  const latest = [];
  const seen = new Set();
  health.forEach((x) => { const k = x.kind + '|' + x.title.toLowerCase(); if (!seen.has(k)) { seen.add(k); latest.push(x); } });
  const dueTag = (x) => {
    if (!x.next_due) return '';
    const n = daysBetween(today(), x.next_due);
    return n < 0 ? `<span class="tag warn">überfällig seit ${fmtDay(x.next_due)}</span>` : n <= 14 ? `<span class="tag warn">fällig ${fmtDay(x.next_due)}</span>` : `<span class="tag">nächstes Mal ${fmtDay(x.next_due)}</span>`;
  };
  const know = [['Leckerli', h.treats], ['Macken & Eigenheiten', h.quirks], ['Hat Angst vor', h.fears], ['Notfall', h.emergency]].filter((x) => x[1]);

  view.innerHTML = `<a href="#pferde" class="small" style="margin:12px 0 8px;display:inline-block">‹ Alle Pferde</a>
  ${bd?.isToday ? `<div class="card alert" style="background:#fdf0c8"><b>${esc(h.name)} hat heute Geburtstag!</b> ${bd.age > 0 ? `Wird ${bd.age}.` : ''}</div>` : ''}
  <div class="hero">${horsePic(h)}</div>
  ${canEdit ? `<label class="btn ghost block" style="margin-top:10px" for="photo">Foto ${h.photo_path ? 'ändern' : 'hochladen'}</label><input type="file" id="photo" accept="image/*" hidden>` : ''}

  ${showPrivate ? `<div class="card" style="margin-top:12px"><div class="row spread"><h3>Heute</h3><button class="btn light sm" id="stEdit">Status ändern</button></div>
    <div style="margin-top:8px">${statusLine(h) || '<span class="muted small">Kein Status gesetzt.</span>'}</div>
    ${h.status_at ? `<div class="tiny muted" style="margin-top:6px">${esc(pname(h.status_by))}, ${dayOfTs(h.status_at) === today() ? 'heute ' + fmtTime(h.status_at) : fmtDay(dayOfTs(h.status_at))}</div>` : ''}<div id="hKoppel" class="small" style="margin-top:6px"></div></div>` : '<div style="margin-top:12px"></div>'}

  <div class="card"><dl class="kv">
    <dt>Besitzer</dt><dd>${esc(owner ? owner.display_name : h.owner_name || '–')}${!owner && h.owner_name ? ' <span class="tag">noch ohne App</span>' : ''}${owner?.phone ? ` · <a href="tel:${esc(owner.phone)}">${esc(owner.phone)}</a>` : ''}</dd>
    ${h.breed ? `<dt>Rasse</dt><dd>${esc(h.breed)}</dd>` : ''}
    ${bd ? `<dt>Geburtstag</dt><dd>${parse(h.birthday).getDate()}. ${MON[parse(h.birthday).getMonth()]} ${h.birthday.slice(0, 4)}${bd.isToday ? '' : ` · in ${bd.inDays} Tagen wird ${esc(h.name)} ${bd.age}`}</dd>` : h.birth_year ? `<dt>Jahrgang</dt><dd>${h.birth_year} (${new Date().getFullYear() - h.birth_year} Jahre)</dd>` : ''}
    ${h.description ? `<dt>Aussehen</dt><dd>${esc(h.description)}</dd>` : ''}</dl>
    ${h.notes ? `<div class="card soft" style="margin:12px 0 0"><b class="small">Wichtig</b><div>${esc(h.notes)}</div></div>` : ''}
    ${canEdit ? '<button class="btn ghost sm" id="hEdit" style="margin-top:12px">Steckbrief bearbeiten</button>' : ''}</div>

  <h2>Das solltest du wissen</h2>
  <div class="card">${know.length ? `<dl class="kv">${know.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v).replace(/\n/g, '<br>')}</dd>`).join('')}</dl>` : `<p class="empty">${canEdit ? 'Trag ein, was eine Vertretung wissen muss: Leckerli, Macken, Angstmacher, Tierarzt-Nummer.' : 'Noch nichts eingetragen.'}</p>`}
    ${canEdit ? '<button class="btn ghost sm" id="kEdit" style="margin-top:12px">Bearbeiten</button>' : ''}</div>

  ${showPrivate ? `<div class="sectionhead"><h2>Stalltage</h2>${canEdit ? '<a href="#" id="careAdd">Eintragen</a>' : ''}</div>
  <div class="card week">${care.length ? [1, 2, 3, 4, 5, 6, 7].map((d) => { const es = care.filter((k) => k.weekday === d).sort((a, b) => DAYTIMES.indexOf(a.daytime) - DAYTIMES.indexOf(b.daytime)); return `<div class="d"><b>${WDS[d]}</b><div>${es.map((k) => { const w = careWho(k, contacts); return `<div class="row spread"><span><span class="muted small">${k.daytime}</span> ${esc(w.name)}${w.role ? ` <span class="tag">${esc(w.role)}</span>` : ''}${k.notes ? `<br><span class="small muted">${esc(k.notes)}</span>` : ''}</span>${canEdit ? `<button class="btn ghost sm" data-cdel="${k.id}" aria-label="Entfernen">×</button>` : ''}</div>`; }).join('') || '<span class="muted small">–</span>'}</div></div>`; }).join('')
    : `<p class="empty">${canEdit ? 'Wer kümmert sich an welchem Tag? Z. B. Mo abends du, Di abends deine Pflegebeteiligung. Das sehen alle auf der Startseite unter „Heute im Stall“.' : 'Noch keine festen Stalltage eingetragen.'}</p>`}</div>

  ${changes.length ? `<div class="card soft"><b class="small">Tausch & Änderungen</b>${changes.map((c) => { const w = careWho(c, contacts); return `<div class="row spread" style="margin-top:6px"><span>${fmtDay(c.date)} ${c.daytime}: <b>${esc(w.name)}</b>${c.notes ? ` <span class="small muted">· ${esc(c.notes)}</span>` : ''}</span>${canEdit ? `<button class="btn ghost sm" data-ccdel="${c.id}" aria-label="Entfernen">×</button>` : ''}</div>`; }).join('')}</div>` : ''}
  ${canEdit ? `<button class="btn light block" id="swapH" style="margin-bottom:12px">Tausch für ${esc(h.name)} eintragen</button>` : ''}` : ''}

  <div class="sectionhead"><h2>Vertretung & Kontakte</h2>${canEdit ? '<a href="#" id="cAdd">Hinzufügen</a>' : ''}</div>
  <div class="card">${contacts.length ? `<div class="list">${contacts.map((c) => { const ph = contactPhone(c); return `<div class="row top" ${canEdit ? `data-hc="${c.id}" style="cursor:pointer"` : ''}>${c.user_id ? avatar(c.user_id, 1) : `<span class="avatar sm" aria-hidden="true">${esc(initials(c.name))}</span>`}<div class="grow"><b>${esc(contactName(c))}</b> <span class="tag">${esc(ROLES[c.role])}</span>${c.notes ? `<div class="small muted">${esc(c.notes)}</div>` : ''}</div>${ph ? `<a class="btn light sm" href="tel:${esc(ph.replace(/[^+0-9]/g, ''))}">${esc(ph)}</a>` : ''}</div>`; }).join('')}</div>`
    : `<p class="empty">${canEdit ? 'Wer springt ein, wenn du nicht kannst? Trag Personen aus dem Stall oder von außen ein, z. B. eine Pflegebeteiligung mit Telefonnummer.' : 'Noch niemand eingetragen.'}</p>`}</div>

  ${!guest ? `<div class="sectionhead"><h2>Gastzugänge</h2>${canManageGuests && activeGuests.length < 2 ? '<a href="#" id="guestAdd">Gast anlegen</a>' : ''}</div>
  <div class="card">${gs.length ? `<div class="list">${gs.map((g) => `<div class="row" style="${g.active ? '' : 'opacity:.55'}">${avatar(g.id, 1)}<span class="grow"><b>${esc(g.display_name)}</b> ${g.active ? '' : '<span class="tag warn">gesperrt</span>'}${g.active && g.must_change_password ? ' <span class="tag">noch nicht angemeldet</span>' : ''}</span>${canManageGuests ? `<button class="btn ghost sm" data-guest="${g.id}">…</button>` : ''}</div>`).join('')}</div>`
    : `<p class="empty">${canManageGuests ? 'Für Pflegebeteiligungen: bis zu 2 Gäste mit eigenem Login. Sie sehen dieses Pferd, tragen Training ein, setzen den Status und bekommen Hilfe-Anfragen und Nachrichten zu diesem Pferd.' : 'Keine Gäste.'}</p>`}
    ${activeGuests.length && !(h.owner_id === me.id && false) ? `<button class="btn block" id="teamMsg" style="margin-top:10px">Nachricht an ${esc(activeGuests.map((g) => g.display_name).join(' und '))}${h.owner_id && h.owner_id !== me.id ? ` (${esc(pname(h.owner_id))} liest mit)` : ''}</button>` : ''}</div>` : ''}

  ${h.owner_id === me.id ? '<div id="costBox"></div>' : ''}
  ${!guest ? '<div id="docBox"></div>' : ''}

  <h2>Fütterung</h2>
  <div class="card"><div class="hay">
    <div><b>${fmtNum(h.hay_morning)}</b><span>Heu morgens</span></div><div><b>${fmtNum(h.hay_noon)}</b><span>mittags</span></div><div><b>${fmtNum(h.hay_evening)}</b><span>abends</span></div><div style="background:var(--green);color:#fff"><b>${total ? fmtNum(total) : '–'}</b><span style="color:#dfe6da">kg / Tag</span></div></div>
    <p style="margin:12px 0 0"><b class="small">Kraftfutter & Zusätze</b><br>${h.feed ? esc(h.feed).replace(/\n/g, '<br>') : '<span class="muted">nichts eingetragen</span>'}</p>
    ${canEdit ? '<button class="btn ghost sm" id="fEdit" style="margin-top:12px">Fütterung bearbeiten</button>' : ''}</div>

  ${showPrivate ? `<div class="sectionhead"><h2>Gesundheitspass</h2>${canEdit ? '<a href="#" id="gAdd">Eintragen</a>' : ''}</div>
  <div class="card">${latest.length ? `<div class="list">${latest.map((x) => `<div class="row top" data-hh="${x.id}" style="cursor:pointer"><div class="grow"><b>${esc(x.title)}</b>${x.title.toLowerCase() !== HEALTH[x.kind].n.toLowerCase() ? ` <span class="small muted">${esc(HEALTH[x.kind].n)}</span>` : ''}<div class="small muted">zuletzt ${fmtDay(x.date)}${x.interval_weeks ? ` · alle ${x.interval_weeks} Wochen` : ''}</div>${x.notes ? `<div class="small">${esc(x.notes)}</div>` : ''}</div>${dueTag(x)}</div>`).join('')}</div>` : `<p class="empty">${canEdit ? 'Trag Impfungen, Wurmkuren, Zahnarzt und Hufschmied ein. Die App erinnert dich rechtzeitig.' : 'Noch keine Einträge.'}</p>`}
    ${health.length > latest.length ? `<details style="margin-top:8px"><summary class="small">Ältere Einträge (${health.length - latest.length})</summary><div class="list">${health.filter((x) => !latest.includes(x)).map((x) => `<div class="small" data-hh="${x.id}">${fmtDay(x.date)} · ${esc(x.title)}</div>`).join('')}</div></details>` : ''}</div>

  ${showPrivate ? '<div id="hWeight"></div>' : ''}
  <div class="sectionhead"><h2>Trainingsplan</h2>${canEdit ? '<a href="#" id="pAdd">Eintrag hinzufügen</a>' : ''}</div>
  <div class="card week">${[1, 2, 3, 4, 5, 6, 7].map((d) => { const es = plan.filter((p) => p.weekday === d); return `<div class="d"><b>${WDS[d]}</b><div>${es.map((p) => `<div class="row spread"><span>${esc(p.activity)}${p.duration_min ? ` <span class="muted small">${p.duration_min} Min.</span>` : ''}${p.notes ? `<br><span class="small muted">${esc(p.notes)}</span>` : ''}</span>${canEdit ? `<button class="btn ghost sm" data-pdel="${p.id}" aria-label="Entfernen">×</button>` : ''}</div>`).join('') || '<span class="muted small">–</span>'}</div></div>`; }).join('')}</div>

  <div class="sectionhead"><h2>Trainingstagebuch</h2>${canLog ? '<a href="#" id="lAdd">Heute trainiert</a>' : ''}</div>
  <div class="card">
    ${h.training_goal ? `<div class="row" style="margin-bottom:10px">${ring(stats.thisWeek, h.training_goal)}<div class="grow"><b>${stats.thisWeek >= h.training_goal ? 'Wochenziel geschafft!' : `Noch ${h.training_goal - stats.thisWeek} bis zum Wochenziel`}</b>
      <div class="small muted">Ziel: ${h.training_goal}× pro Woche${stats.streak ? ` · <b style="color:var(--ok)">${stats.streak} ${stats.streak === 1 ? 'Woche' : 'Wochen'} in Folge</b>` : ''}</div></div>${canEdit ? '<button class="btn ghost sm" id="goalEdit">Ziel</button>' : ''}</div>`
      : `<div class="row spread" style="margin-bottom:6px"><span class="small muted">${stats.thisWeek} Einheiten diese Woche</span>${canEdit ? '<button class="btn light sm" id="goalEdit">Wochenziel setzen</button>' : ''}</div>`}
    <div class="list">${log.slice(0, 15).map((l) => `<div class="row top"><div class="grow"><b>${esc(l.activity)}</b>${l.duration_min ? ` <span class="small muted">${l.duration_min} Min.</span>` : ''}<div class="small muted">${fmtDay(l.date)} · ${esc(pname(l.author_id))}</div>${l.notes ? `<div class="small">${esc(l.notes)}</div>` : ''}</div>${canEdit || (mine && l.author_id === me.id) ? `<button class="btn ghost sm" data-ldel="${l.id}" aria-label="Löschen">×</button>` : ''}</div>`).join('') || '<p class="empty">Noch keine Einträge.</p>'}</div></div>` : ''}
  ${canEdit ? `<button class="btn light block" id="hTask">Aufgabe für ${esc(h.name)} anlegen</button>` : ''}`;

  if (bd?.isToday) { const k = 'bday-' + h.id + today(); try { if (!sessionStorage.getItem(k)) { sessionStorage.setItem(k, 1); celebrate('regen'); } } catch { /* egal */ } }
  $('#hTask')?.addEventListener('click', () => taskForm(null, { category: 'pferd' }));
  $('#stEdit')?.addEventListener('click', () => statusForm(h));
  $('#teamMsg')?.addEventListener('click', () => openHorseChat(h.id));
  if ($('#costBox')) renderCosts(h);
  renderDocs(h); renderHorseKoppel(h); renderWeight(h, canLog);
  $('#guestAdd')?.addEventListener('click', (e) => { e.preventDefault(); guestForm(h); });
  $$('[data-guest]').forEach((b) => (b.onclick = () => guestManage(gs.find((g) => g.id === b.dataset.guest))));
  if (canLog) {
    $('#lAdd')?.addEventListener('click', (e) => { e.preventDefault(); trainingForm(h, 'log'); });
    $$('[data-ldel]').forEach((b) => (b.onclick = () => confirmSheet('Eintrag löschen?', 'Löschen', async () => { await run(sb.from('training_log').delete().eq('id', b.dataset.ldel)); rerender(); })));
  }
  if (!$('#swapH')) return;
  $('#swapH').onclick = async () => swapForm(await run(sb.from('horse_contacts').select('id, horse_id, user_id, name, role')), h.id);
  $$('[data-ccdel]').forEach((b) => (b.onclick = async () => { const { error } = await sb.from('horse_care_changes').delete().eq('id', b.dataset.ccdel); if (error) return toast(error.message, true); rerender(); }));
  if (!canEdit) return;
  $('#photo').onchange = (e) => uploadPhoto(h, e.target.files[0]);
  $('#hEdit').onclick = () => horseForm(h);
  $('#kEdit').onclick = () => knowForm(h);
  $('#cAdd').onclick = (e) => { e.preventDefault(); contactForm(h); };
  $('#careAdd').onclick = (e) => { e.preventDefault(); careForm(h, contacts); };
  $$('[data-cdel]').forEach((b) => (b.onclick = async () => { await run(sb.from('horse_care').delete().eq('id', b.dataset.cdel)); rerender(); }));
  $$('[data-hc]').forEach((b) => (b.onclick = (e) => { if (e.target.closest('a')) return; contactForm(h, contacts.find((c) => c.id === b.dataset.hc)); }));
  $('#fEdit').onclick = () => feedForm(h);
  $('#gAdd').onclick = (e) => { e.preventDefault(); healthForm(h); };
  $$('[data-hh]').forEach((b) => (b.onclick = () => healthForm(h, health.find((x) => x.id === b.dataset.hh))));
  $('#goalEdit').onclick = () => goalForm(h);
  $('#pAdd').onclick = (e) => { e.preventDefault(); trainingForm(h, 'plan'); };
  $('#lAdd').onclick = (e) => { e.preventDefault(); trainingForm(h, 'log'); };
  $$('[data-pdel]').forEach((b) => (b.onclick = async () => { await run(sb.from('training_plan').delete().eq('id', b.dataset.pdel)); rerender(); }));
  $$('[data-ldel]').forEach((b) => (b.onclick = () => confirmSheet('Eintrag löschen?', 'Löschen', async () => { await run(sb.from('training_log').delete().eq('id', b.dataset.ldel)); rerender(); })));
};
function guestForm(h) {
  const pw = genPw();
  sheet(`Gast für ${h.name}`, `<form id="gfm"><p class="small muted" style="margin-top:0">Zum Beispiel für eine Pflegebeteiligung. Gäste sehen ${esc(h.name)} und für den Notfall Fütterung und Kontakte aller Pferde. Dienste, Aufgaben, Hof und den Stallchat sehen sie nicht.</p>
    <div class="field"><label for="gn2">Name</label><input id="gn2" name="display_name" required placeholder="z. B. Lena"></div>
    <div class="field"><label for="ge2">E-Mail-Adresse</label><input id="ge2" name="email" type="email" required autocomplete="off"></div>
    <div class="field"><label for="gp2">Startpasswort</label><input id="gp2" name="password" value="${pw}" minlength="8" required></div>
    <button class="btn block big">Gastzugang anlegen</button></form>`, (r, close) => {
    $('#gfm', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      await adminCall({ action: 'create_guest', horse_id: h.id, display_name: f.display_name, email: f.email, password: f.password });
      close();
      const msg = `Hallo ${f.display_name}! Du hast jetzt einen Gastzugang für ${h.name} in unserer Stall-App: ${location.origin + location.pathname}\nE-Mail: ${f.email.trim().toLowerCase()}\nStartpasswort: ${f.password}\nÖffne den Link, füge die App zum Home-Bildschirm hinzu und melde dich an.`;
      sheet('Gastzugang angelegt', `<p>Schick ${esc(f.display_name)} diese Nachricht:</p><textarea id="msgG" style="min-height:170px">${esc(msg)}</textarea>
        <div class="row" style="margin-top:10px"><button class="btn grow" id="cpG">Kopieren</button><a class="btn light grow" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">WhatsApp</a></div>`, (r2) => {
        $('#cpG', r2).onclick = async () => { try { await navigator.clipboard.writeText(msg); toast('Kopiert.'); } catch { $('#msgG', r2).select(); } };
      });
      await loadBase(); rerender();
    };
  });
}
function guestManage(g) {
  sheet(g.display_name, `<div class="stack"><button class="btn ghost block" id="gpr">Passwort zurücksetzen</button>
    <button class="btn ${g.active ? 'warn' : ''} block" id="gact">${g.active ? 'Gastzugang sperren' : 'Wieder freischalten'}</button></div>
    <p class="hint">${g.active ? 'Gesperrte Gäste können sich nicht mehr anmelden. Der Platz wird frei für einen neuen Gast.' : 'Pro Pferd sind höchstens 2 Gäste gleichzeitig freigeschaltet.'}</p>`, (r, close) => {
    $('#gpr', r).onclick = async () => { const pw = genPw(); await adminCall({ action: 'reset_password', user_id: g.id, password: pw }); close(); sheet('Neues Passwort', `<p>Das neue Startpasswort für ${esc(g.display_name)}:</p><p style="font-size:24px;font-weight:700">${esc(pw)}</p>`); await loadBase(); rerender(); };
    $('#gact', r).onclick = async () => { await adminCall({ action: 'set_active', user_id: g.id, active: !g.active }); close(); toast(g.active ? 'Gesperrt.' : 'Freigeschaltet.'); await loadBase(); rerender(); };
  });
}
/* ---------- Kosten je Pferd (nur Besitzerin) ---------- */
const COSTCAT = { kraftfutter: 'Kraftfutter', heu: 'Heu', einstreu: 'Stroh & Einstreu', tierarzt: 'Tierarzt', hufschmied: 'Hufschmied', ausruestung: 'Ausrüstung', versicherung: 'Versicherung', stallmiete: 'Stallmiete', training: 'Training & Unterricht', sonstiges: 'Sonstiges' };
const eur = (v) => (+v).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const eur0 = (v) => (+v).toLocaleString('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
let costMonth = null;
// Feste monatliche Kosten bis heute anlegen (doppelte verhindert die Datenbank)
async function genCostRec(h, recs) {
  const rows = [], t = today();
  for (const r of recs) {
    let d = parse(r.start_date.slice(0, 8) + '01');
    for (let i = 0; i < 120; i++) {
      const date = iso(new Date(d.getFullYear(), d.getMonth(), r.day));
      if (date > t || (r.stop_date && date > r.stop_date)) break;
      if (date >= r.start_date) rows.push({ horse_id: h.id, date, category: r.category, amount: r.amount, note: r.note, rec_id: r.id });
      d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    }
  }
  if (rows.length) await sb.from('horse_costs').upsert(rows, { onConflict: 'rec_id,date', ignoreDuplicates: true });
}
async function renderCosts(h) {
  const box = $('#costBox');
  if (!costMonth) costMonth = today().slice(0, 7);
  const recs = await run(sb.from('horse_cost_rec').select('*').eq('horse_id', h.id).order('created_at'));
  await genCostRec(h, recs.filter((r) => !r.stop_date || r.stop_date >= r.start_date));
  const since = iso(new Date(parse(today()).getFullYear(), parse(today()).getMonth() - 11, 1));
  const all = await run(sb.from('horse_costs').select('*').eq('horse_id', h.id).gte('date', since < costMonth + '-01' ? since : costMonth + '-01').order('date', { ascending: false }));
  if (!box.isConnected) return; // Seite wurde inzwischen gewechselt
  const inMonth = (m) => all.filter((c) => c.date.startsWith(m));
  const sum = (xs) => xs.reduce((a, c) => a + +c.amount, 0);
  const cur = inMonth(costMonth), total = sum(cur);
  const pm = iso(new Date(+costMonth.slice(0, 4), +costMonth.slice(5) - 2, 1)).slice(0, 7), prev = sum(inMonth(pm));
  const byCat = Object.entries(cur.reduce((o, c) => ((o[c.category] = (o[c.category] || 0) + +c.amount), o), {})).sort((a, b) => b[1] - a[1]);
  const months = Array.from({ length: 12 }, (_, i) => iso(new Date(parse(today()).getFullYear(), parse(today()).getMonth() - 11 + i, 1)).slice(0, 7));
  const msum = months.map((m) => sum(inMonth(m))), maxM = Math.max(1, ...msum);
  const filled = msum.filter((v) => v > 0), avg = filled.length ? filled.reduce((a, b) => a + b, 0) / filled.length : 0;
  const mlabel = (m) => `${MON[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
  box.innerHTML = `<div class="sectionhead"><h2>Kosten</h2><a href="#" id="costAdd">Eintragen</a></div>
  <div class="card"><div class="row spread"><button class="btn ghost sm" id="cmPrev" aria-label="Voriger Monat">‹</button><b>${mlabel(costMonth)}</b><button class="btn ghost sm" id="cmNext" aria-label="Nächster Monat" ${costMonth >= today().slice(0, 7) ? 'disabled' : ''}>›</button></div>
    <div style="text-align:center;margin:10px 0 4px"><div style="font-size:34px;font-weight:700;font-variant-numeric:tabular-nums">${eur(total)}</div>
      <div class="small muted">${prev ? `${total >= prev ? '+' : '−'}${eur0(Math.abs(total - prev))} zum Vormonat` : 'nur du siehst diese Zahlen'}</div></div>
    ${byCat.length ? `<div style="margin-top:10px">${byCat.map(([k, v]) => `<div style="margin:6px 0"><div class="row spread small"><span>${esc(COSTCAT[k] || k)}</span><b style="font-variant-numeric:tabular-nums">${eur(v)}</b></div><div style="height:8px;background:var(--light);border-radius:4px"><div style="height:100%;width:${(v / total) * 100}%;background:var(--green);border-radius:4px"></div></div></div>`).join('')}</div>` : '<p class="empty" style="text-align:center">In diesem Monat ist noch nichts eingetragen.</p>'}
    <details style="margin-top:10px"><summary class="small">Einzelne Einträge (${cur.length})</summary><div class="list">${cur.map((c) => `<div class="row"><div class="grow"><b>${esc(COSTCAT[c.category] || c.category)}</b> <span class="small muted">${fmtDay(c.date)}${c.rec_id ? ' · monatlich' : ''}</span>${c.note ? `<div class="small">${esc(c.note)}</div>` : ''}</div><b style="font-variant-numeric:tabular-nums">${eur(c.amount)}</b><button class="btn ghost sm" data-cdel2="${c.id}" aria-label="Löschen">×</button></div>`).join('') || '<p class="empty">Keine.</p>'}</div></details></div>
  <div class="card"><b class="small">Letzte 12 Monate</b>${avg ? `<span class="small muted"> · Ø ${eur0(avg)} pro Monat</span>` : ''}
    <div style="display:grid;grid-template-columns:repeat(12,1fr);gap:4px;align-items:end;height:90px;margin-top:10px">${months.map((m, i) => `<button data-cm="${m}" title="${mlabel(m)}: ${eur(msum[i])}" aria-label="${mlabel(m)}: ${eur(msum[i])}" style="height:${Math.max(3, (msum[i] / maxM) * 100)}%;background:${m === costMonth ? 'var(--green)' : 'var(--sage)'};opacity:${msum[i] ? 1 : 0.35};border:0;border-radius:3px 3px 0 0;padding:0;cursor:pointer;min-height:0"></button>`).join('')}</div>
    <div style="display:grid;grid-template-columns:repeat(12,1fr);gap:4px;margin-top:4px">${months.map((m) => `<span class="tiny muted" style="text-align:center">${MON[+m.slice(5) - 1].slice(0, 1)}</span>`).join('')}</div></div>
  ${recs.length ? `<div class="card soft"><b class="small">Feste monatliche Kosten</b>${recs.map((r) => `<div class="row" style="margin-top:6px"><span class="grow">${esc(COSTCAT[r.category] || r.category)}${r.note ? ` <span class="small muted">· ${esc(r.note)}</span>` : ''}<br><span class="tiny muted">jeden ${r.day}. ${r.stop_date ? `· beendet ${fmtDay(r.stop_date)}` : ''}</span></span><b>${eur(r.amount)}</b>${r.stop_date ? '' : `<button class="btn ghost sm" data-rstop="${r.id}">beenden</button>`}</div>`).join('')}</div>` : ''}`;
  const shift = (n) => { costMonth = iso(new Date(+costMonth.slice(0, 4), +costMonth.slice(5) - 1 + n, 1)).slice(0, 7); renderCosts(h); };
  $('#cmPrev', box).onclick = () => shift(-1);
  $('#cmNext', box).onclick = () => shift(1);
  $$('[data-cm]', box).forEach((b) => (b.onclick = () => { costMonth = b.dataset.cm; renderCosts(h); }));
  $('#costAdd', box).onclick = (e) => { e.preventDefault(); costForm(h); };
  $$('[data-cdel2]', box).forEach((b) => (b.onclick = () => confirmSheet('Diesen Eintrag löschen?', 'Löschen', async () => { await run(sb.from('horse_costs').delete().eq('id', b.dataset.cdel2)); renderCosts(h); })));
  $$('[data-rstop]', box).forEach((b) => (b.onclick = () => confirmSheet('Feste Kosten beenden? Ab dem nächsten Monat werden sie nicht mehr eingetragen.', 'Beenden', async () => { await run(sb.from('horse_cost_rec').update({ stop_date: today() }).eq('id', b.dataset.rstop)); renderCosts(h); })));
}
function costForm(h) {
  sheet(`Kosten für ${h.name}`, `<form id="cf3">
    <div class="field"><label>Wofür?</label><div class="chips" style="flex-wrap:wrap">${Object.entries(COSTCAT).map(([k, v], i) => `<label class="chip"><input type="radio" name="category" value="${k}" ${i === 0 ? 'checked' : ''} style="width:16px;height:16px"> ${v}</label>`).join('')}</div></div>
    <div class="grid2"><div class="field"><label for="ca">Betrag €</label><input id="ca" name="amount" inputmode="decimal" required placeholder="z. B. 38,90"></div>
    <div class="field"><label for="cd">Datum</label><input id="cd" name="date" type="date" value="${today()}"></div></div>
    <div class="field"><label for="cn3">Notiz (optional)</label><input id="cn3" name="note" placeholder="z. B. 2 Sack Müsli, Raiffeisen"></div>
    <label class="check"><input type="checkbox" name="monthly"> Jeden Monat (z. B. Stallmiete, Versicherung)</label>
    <button class="btn block big" style="margin-top:10px">Speichern</button></form>`, (r, close) => {
    $('#cf3', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target), amount = num(f.amount);
      if (!(amount > 0)) return toast('Bitte einen Betrag eingeben.', true);
      const date = f.date || today();
      if (f.monthly) await run(sb.from('horse_cost_rec').insert({ horse_id: h.id, category: f.category, amount, note: f.note.trim() || null, day: Math.min(28, +date.slice(8)), start_date: date }));
      else await run(sb.from('horse_costs').insert({ horse_id: h.id, category: f.category, amount, note: f.note.trim() || null, date }));
      close(); costMonth = date.slice(0, 7); toast(f.monthly ? 'Gespeichert. Wird jetzt jeden Monat eingetragen.' : 'Gespeichert.'); renderCosts(h);
    };
  });
}
function statusForm(h) {
  sheet(`${h.name} heute`, `<form id="sf"><div class="chips" style="flex-wrap:wrap">${STATUS.map((s) => `<label class="chip"><input type="checkbox" name="tag" value="${esc(s)}" ${h.status_tags?.includes(s) ? 'checked' : ''} style="width:16px;height:16px"> ${esc(s)}</label>`).join('')}</div>
    <div class="field" style="margin-top:12px"><label for="sn">Notiz</label><input id="sn" name="note" value="${esc(h.status_note || '')}" placeholder="z. B. hat nur die Hälfte gefressen"></div>
    <button class="btn block big">Speichern</button><button type="button" class="btn ghost block" id="sClr" style="margin-top:8px">Status leeren</button></form>`, (r, close) => {
    const save = async (tags, note) => { await run(sb.rpc('set_horse_status', { h: h.id, tags, note })); await loadBase(); close(); toast('Status gespeichert.'); rerender(); };
    $('#sf', r).onsubmit = (e) => { e.preventDefault(); save($$('[name=tag]:checked', r).map((c) => c.value), $('#sn', r).value); };
    $('#sClr', r).onclick = () => save([], '');
  });
}
function swapForm(contacts, horseId) {
  const ext = contacts.filter((c) => !c.user_id);
  sheet('Tausch eintragen', `<form id="swf">
    <p class="small muted" style="margin-top:0">Gilt nur für diesen einen Termin. Der feste Wochenplan bleibt, wie er ist.</p>
    <div class="field"><label>Wann?</label><div class="chips" id="swd"><button type="button" class="chip on" data-d="${today()}">Heute</button><button type="button" class="chip" data-d="${addDays(today(), 1)}">Morgen</button><input type="date" id="swdate" name="date" value="${today()}" style="width:auto;min-height:36px;padding:4px 10px"></div></div>
    <div class="field"><div class="chips">${DAYTIMES.map((t, i) => `<label class="chip"><input type="radio" name="daytime" value="${t}" ${i === (new Date().getHours() < 12 ? 0 : 2) ? 'checked' : ''} style="width:16px;height:16px"> ${t}</label>`).join('')}</div></div>
    <div class="field"><label>Welche Pferde?</label><div class="chips" style="flex-wrap:wrap">${S.horses.map((h) => `<label class="chip"><input type="checkbox" name="horse" value="${h.id}" ${h.id === horseId ? 'checked' : ''} style="width:16px;height:16px"> ${esc(h.name)}</label>`).join('')}</div></div>
    <div class="field"><label for="sww">Wer kümmert sich?</label><select id="sww" name="who">
      <optgroup label="Aus dem Stall">${active().map((p) => `<option value="u:${p.id}" ${p.id === me.id ? 'selected' : ''}>${esc(p.display_name)}</option>`).join('')}</optgroup>
      ${S.people.some((p) => p.role === 'guest' && p.active) ? `<optgroup label="Gäste">${S.people.filter((p) => p.role === 'guest' && p.active).map((g) => `<option value="u:${g.id}">${esc(g.display_name)} (Gast bei ${esc(horse(g.guest_horse_id)?.name || '')})</option>`).join('')}</optgroup>` : ''}
      ${ext.length ? `<optgroup label="Von außen">${ext.map((c) => `<option value="c:${c.id}" data-h="${c.horse_id}">${esc(c.name)} (${esc(ROLES[c.role])}, ${esc(horse(c.horse_id)?.name || '')})</option>`).join('')}</optgroup>` : ''}</select></div>
    <div class="field"><label for="swn">Notiz</label><input id="swn" name="notes" placeholder="z. B. getauscht mit Aileen, dafür macht sie Samstag"></div>
    <button class="btn block big">Eintragen</button><p class="hint">Wer übernimmt und wem das Pferd gehört, bekommt eine Nachricht.</p></form>`, (r, close) => {
    $$('[data-d]', r).forEach((b) => (b.onclick = () => { $('#swdate', r).value = b.dataset.d; $$('[data-d]', r).forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#swf', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      const horses = $$('[name=horse]:checked', r).map((c) => c.value);
      if (!horses.length) return toast('Bitte mindestens ein Pferd wählen.', true);
      const [kind, id] = f.who.split(':');
      if (kind === 'c') { const c = contacts.find((x) => x.id === id); if (horses.some((hid) => hid !== c.horse_id)) return toast(`${c.name} ist nur bei ${horse(c.horse_id)?.name} als Kontakt eingetragen.`, true); }
      const rows = horses.map((horse_id) => ({ horse_id, date: f.date || today(), daytime: f.daytime, user_id: kind === 'u' ? id : null, contact_id: kind === 'c' ? id : null, notes: f.notes.trim() || null }));
      // bestehende Änderung für denselben Termin ersetzen
      for (const x of rows) await sb.from('horse_care_changes').delete().eq('horse_id', x.horse_id).eq('date', x.date).eq('daytime', x.daytime);
      await run(sb.from('horse_care_changes').insert(rows));
      close(); toast('Tausch eingetragen.'); rerender();
    };
  });
}
function careForm(h, contacts) {
  const ext = contacts.filter((c) => !c.user_id);
  sheet(`Stalltage für ${h.name}`, `<form id="kf3">
    <div class="field"><label>An welchen Tagen?</label><div class="chips" style="flex-wrap:wrap">${[1, 2, 3, 4, 5, 6, 7].map((d) => `<label class="chip"><input type="checkbox" name="wd" value="${d}" style="width:16px;height:16px"> ${WDS[d]}</label>`).join('')}</div></div>
    <div class="field"><label>Wann?</label><div class="chips">${DAYTIMES.map((t, i) => `<label class="chip"><input type="radio" name="daytime" value="${t}" ${i === 2 ? 'checked' : ''} style="width:16px;height:16px"> ${t}</label>`).join('')}</div></div>
    <div class="field"><label for="kw">Wer?</label><select id="kw" name="who">
      <optgroup label="Aus dem Stall">${active().map((p) => `<option value="u:${p.id}" ${p.id === (h.owner_id || me.id) ? 'selected' : ''}>${esc(p.display_name)}</option>`).join('')}</optgroup>
      ${guestsOf(h.id).filter((g) => g.active).length ? `<optgroup label="Gäste">${guestsOf(h.id).filter((g) => g.active).map((g) => `<option value="u:${g.id}">${esc(g.display_name)} (Gast)</option>`).join('')}</optgroup>` : ''}
      ${ext.length ? `<optgroup label="Kontakte von außen">${ext.map((c) => `<option value="c:${c.id}">${esc(c.name)} (${esc(ROLES[c.role])})</option>`).join('')}</optgroup>` : ''}</select>
      ${ext.length ? '' : '<div class="hint">Pflegebeteiligung oder Partner zuerst unter „Vertretung & Kontakte“ anlegen, dann stehen sie hier zur Auswahl.</div>'}</div>
    <div class="field"><label for="kn">Notiz</label><input id="kn" name="notes" placeholder="z. B. reitet, füttert nur Kraftfutter"></div>
    <button class="btn block big">Eintragen</button></form>`, (r, close) => {
    $('#kf3', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      const days = $$('[name=wd]:checked', r).map((c) => +c.value);
      if (!days.length) return toast('Bitte mindestens einen Tag wählen.', true);
      const [kind, id] = f.who.split(':');
      await run(sb.from('horse_care').insert(days.map((weekday) => ({ horse_id: h.id, weekday, daytime: f.daytime, user_id: kind === 'u' ? id : null, contact_id: kind === 'c' ? id : null, notes: f.notes.trim() || null }))));
      close(); toast('Eingetragen.'); rerender();
    };
  });
}
function contactForm(h, c) {
  const editing = !!c;
  c = c || { role: 'vertretung' };
  const ext = editing && !c.user_id;
  sheet(editing ? 'Kontakt bearbeiten' : 'Vertretung & Kontakt', `<form id="cf2">
    <div class="field"><label for="cr">Rolle</label><select id="cr" name="role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${c.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <label class="check"><input type="radio" name="src" value="app" ${ext ? '' : 'checked'}> Person aus dem Stall</label>
    <label class="check"><input type="radio" name="src" value="ext" ${ext ? 'checked' : ''}> Jemand von außen</label>
    <div class="field" id="cApp" style="margin-top:8px"><select name="user_id" aria-label="Person">${peopleOptions(c.user_id, 'Person wählen')}</select></div>
    <div id="cExt" style="margin-top:8px"><div class="field"><label for="cn">Name</label><input id="cn" name="name" value="${esc(c.name || '')}" placeholder="z. B. Lena (Pflegebeteiligung)"></div>
      <div class="field"><label for="cp">Telefon</label><input id="cp" name="phone" type="tel" value="${esc(c.phone || '')}"></div></div>
    <div class="field"><label for="cno">Notiz</label><input id="cno" name="notes" value="${esc(c.notes || '')}" placeholder="z. B. reitet Di und Do, kann füttern"></div>
    <button class="btn block big">Speichern</button>
    <p class="hint">Vertretungen aus dem Stall bekommen eine Nachricht, wenn du eine Abwesenheit einträgst. Telefonnummern sehen alle im Stall. Frag Personen von außen vorher, ob das in Ordnung ist.</p>
    ${editing ? '<button type="button" class="btn ghost block" id="cdel">Entfernen</button>' : ''}</form>`, (r, close) => {
    const sync = () => { const app = $('[name=src]:checked', r).value === 'app'; $('#cApp', r).hidden = !app; $('#cExt', r).hidden = app; };
    $$('[name=src]', r).forEach((x) => (x.onchange = sync)); sync();
    $('#cf2', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      const app = f.src === 'app';
      if (app && !f.user_id) return toast('Bitte eine Person wählen.', true);
      if (!app && !f.name.trim()) return toast('Bitte einen Namen eintragen.', true);
      const row = { horse_id: h.id, role: f.role, user_id: app ? f.user_id : null, name: app ? null : f.name.trim(), phone: app ? null : f.phone.trim() || null, notes: f.notes.trim() || null };
      if (editing) await run(sb.from('horse_contacts').update(row).eq('id', c.id)); else await run(sb.from('horse_contacts').insert(row));
      close(); toast('Gespeichert.'); rerender();
    };
    $('#cdel', r)?.addEventListener('click', async () => { await run(sb.from('horse_contacts').delete().eq('id', c.id)); close(); rerender(); });
  });
}
function knowForm(h) {
  sheet('Das solltest du wissen', `<form id="kf">
    <div class="field"><label for="kt">Leckerli</label><input id="kt" name="treats" value="${esc(h.treats || '')}" placeholder="z. B. liebt Bananen, keine Äpfel"></div>
    <div class="field"><label for="kq">Macken & Eigenheiten</label><textarea id="kq" name="quirks" placeholder="z. B. lässt sich links schlecht die Hufe geben">${esc(h.quirks || '')}</textarea></div>
    <div class="field"><label for="kf2">Hat Angst vor</label><input id="kf2" name="fears" value="${esc(h.fears || '')}" placeholder="z. B. Planen, Traktor"></div>
    <div class="field"><label for="ke">Notfall</label><textarea id="ke" name="emergency" placeholder="z. B. Tierärztin Dr. Lange 0171 …, bei Kolik sofort anrufen">${esc(h.emergency || '')}</textarea></div>
    <button class="btn block big">Speichern</button></form>`, (r, close) => {
    $('#kf', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      await run(sb.from('horses').update({ treats: f.treats.trim() || null, quirks: f.quirks.trim() || null, fears: f.fears.trim() || null, emergency: f.emergency.trim() || null }).eq('id', h.id));
      await loadBase(); close(); toast('Gespeichert.'); rerender();
    };
  });
}
function healthForm(h, x) {
  const editing = !!x;
  x = x || { kind: 'impfung', title: HEALTH.impfung.t, date: today(), interval_weeks: HEALTH.impfung.w };
  const calc = (d, w) => (d && w ? addDays(d, w * 7) : '');
  sheet(editing ? x.title : 'Gesundheitspass', `<form id="gf">
    <div class="field"><label for="gk">Art</label><select id="gk" name="kind">${Object.entries(HEALTH).map(([k, v]) => `<option value="${k}" ${x.kind === k ? 'selected' : ''}>${v.n}</option>`).join('')}</select></div>
    <div class="field"><label for="gt">Bezeichnung</label><input id="gt" name="title" required value="${esc(x.title)}"></div>
    <div class="grid2"><div class="field"><label for="gd">Gemacht am</label><input id="gd" type="date" name="date" required value="${x.date}"></div>
    <div class="field"><label for="gw">Wiederholen alle … Wochen</label><input id="gw" name="interval_weeks" inputmode="numeric" value="${x.interval_weeks || ''}"></div></div>
    <div class="field"><label for="gn">Nächstes Mal fällig</label><input id="gn" type="date" name="next_due" value="${x.next_due || calc(x.date, x.interval_weeks)}"></div>
    <div class="field"><label for="gno">Notiz</label><input id="gno" name="notes" value="${esc(x.notes || '')}" placeholder="z. B. Präparat, Tierarzt, Ergebnis"></div>
    <button class="btn block big">${editing ? 'Speichern' : 'Eintragen'}</button>
    <p class="hint">Du bekommst 14 Tage vorher, am Vortag und am Tag selbst eine Erinnerung. Das Datum erscheint auch in deinem abonnierten Kalender.</p>
    ${editing ? '<button type="button" class="btn ghost block" id="gdel">Eintrag löschen</button>' : ''}</form>`, (r, close) => {
    const upd = () => { const w = parseInt($('#gw', r).value); if (w) $('#gn', r).value = calc($('#gd', r).value, w); };
    $('#gk', r).onchange = () => { const v = HEALTH[$('#gk', r).value]; if (v.t) $('#gt', r).value = v.t; $('#gw', r).value = v.w || ''; upd(); };
    $('#gd', r).onchange = upd; $('#gw', r).oninput = upd;
    $('#gf', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      const row = { horse_id: h.id, kind: f.kind, title: f.title.trim(), date: f.date, interval_weeks: parseInt(f.interval_weeks) || null, next_due: f.next_due || null, notes: f.notes.trim() || null };
      if (editing) await run(sb.from('horse_health').update(row).eq('id', x.id)); else await run(sb.from('horse_health').insert(row));
      close(); toast('Gespeichert.'); rerender();
    };
    $('#gdel', r)?.addEventListener('click', () => { close(); confirmSheet('Eintrag löschen?', 'Löschen', async () => { await run(sb.from('horse_health').delete().eq('id', x.id)); rerender(); }); });
  });
}
function goalForm(h) {
  sheet('Wochenziel', `<p class="small muted" style="margin-top:0">Wie oft möchtest du ${esc(h.name)} pro Woche bewegen? Pausentage zählen nicht mit.</p>
    <div class="chips" style="flex-wrap:wrap">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button class="chip ${h.training_goal === n ? 'on' : ''}" data-g="${n}">${n}×</button>`).join('')}</div>
    <button class="btn ghost block" data-g="0" style="margin-top:12px">Kein Ziel</button>`, (r, close) => {
    $$('[data-g]', r).forEach((b) => (b.onclick = async () => { await run(sb.from('horses').update({ training_goal: +b.dataset.g || null }).eq('id', h.id)); await loadBase(); close(); rerender(); }));
  });
}
async function uploadPhoto(h, file) {
  if (!file) return;
  toast('Foto wird hochgeladen …');
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return toast('Das Bild konnte nicht gelesen werden.', true);
  const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
  const ts = Math.min(1, 400 / Math.max(img.width, img.height)), t = document.createElement('canvas');
  t.width = Math.round(img.width * ts); t.height = Math.round(img.height * ts);
  t.getContext('2d').drawImage(img, 0, 0, t.width, t.height);
  const thumb = await new Promise((r) => t.toBlob(r, 'image/jpeg', 0.8));
  const stamp = Date.now(), path = `${h.id}/foto-${stamp}.jpg`, tpath = `${h.id}/vorschau-foto-${stamp}.jpg`;
  await run(sb.storage.from('pferde').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '2592000' }));
  await run(sb.storage.from('pferde').upload(tpath, thumb, { contentType: 'image/jpeg', cacheControl: '2592000' }));
  const old = [h.photo_path, h.thumb_path].filter(Boolean);
  await run(sb.from('horses').update({ photo_path: path, thumb_path: tpath }).eq('id', h.id));
  if (old.length) sb.storage.from('pferde').remove(old);
  await loadBase(); toast('Foto gespeichert.'); rerender();
}
function horseForm(h) {
  const editing = !!h;
  h = h || { name: '', kind: 'Pferd' };
  sheet(editing ? 'Steckbrief' : 'Neues Pferd', `<form id="hf2">
    <div class="field"><label for="hn">Name</label><input id="hn" name="name" required value="${esc(h.name)}"></div>
    <div class="grid2"><div class="field"><label for="hk">Art</label><select id="hk" name="kind">${['Pferd', 'Pony', 'Kleinpferd', 'Esel'].map((k) => `<option ${h.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
    <div class="field"><label for="hbd">Geburtstag</label><input id="hbd" type="date" name="birthday" value="${esc(h.birthday || '')}"></div></div>
    ${h.birthday ? '' : `<div class="field"><label for="hy">Oder nur Jahrgang</label><input id="hy" name="birth_year" inputmode="numeric" value="${h.birth_year || ''}"></div>`}
    <div class="field"><label for="hb">Rasse</label><input id="hb" name="breed" value="${esc(h.breed || '')}"></div>
    <div class="field"><label for="hd">Aussehen</label><input id="hd" name="description" value="${esc(h.description || '')}" placeholder="z. B. Dunkelbraun, Stern"></div>
    ${isAdmin() ? `<div class="grid2"><div class="field"><label for="ho">Besitzer (App-Konto)</label><select id="ho" name="owner_id">${peopleOptions(h.owner_id, 'noch kein Konto')}</select></div>
    <div class="field"><label for="hon">oder Name</label><input id="hon" name="owner_name" value="${esc(h.owner_name || '')}" placeholder="z. B. Anni"></div></div>
    <p class="hint" style="margin-top:-4px">Hat die Person noch kein Konto, trag den Namen ein. Beim Anlegen ihres Kontos wird das Pferd automatisch verknüpft.</p>` : ''}
    <div class="field"><label for="hno">Wichtig für alle</label><textarea id="hno" name="notes" placeholder="Allergien, Medikamente, Decke, Eigenheiten …">${esc(h.notes || '')}</textarea></div>
    <button class="btn block big">Speichern</button>${editing && isAdmin() ? '<br><button type="button" class="btn ghost block" id="hdel" style="margin-top:8px">Pferd entfernen</button>' : ''}</form>`, (r, close) => {
    $('#hf2', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      const row = { name: f.name.trim(), kind: f.kind, birthday: f.birthday || null, birth_year: f.birthday ? +f.birthday.slice(0, 4) : parseInt(f.birth_year) || null, breed: f.breed.trim() || null, description: f.description.trim() || null, notes: f.notes.trim() || null };
      if (isAdmin()) { row.owner_id = f.owner_id || null; row.owner_name = f.owner_name.trim() || null; }
      if (editing) await run(sb.from('horses').update(row).eq('id', h.id)); else await run(sb.from('horses').insert(row));
      await loadBase(); close(); toast('Gespeichert.'); rerender();
    };
    $('#hdel', r)?.addEventListener('click', () => { close(); confirmSheet(`${h.name} mit Trainingsplan und Tagebuch entfernen?`, 'Entfernen', async () => { await run(sb.from('horses').delete().eq('id', h.id)); await loadBase(); location.hash = '#pferde'; }); });
  });
}
function feedForm(h) {
  sheet(`Fütterung ${h.name}`, `<form id="ff"><label>Heu in kg</label><div class="grid2" style="grid-template-columns:repeat(3,minmax(0,1fr))">
    ${[['hay_morning', 'morgens'], ['hay_noon', 'mittags'], ['hay_evening', 'abends']].map(([k, l]) => `<div class="field"><input name="${k}" inputmode="decimal" value="${h[k] == null ? '' : fmtNum(h[k])}" aria-label="Heu ${l}"><span class="tiny muted">${l}</span></div>`).join('')}</div>
    <div class="field"><label for="ffe">Kraftfutter & Zusätze</label><textarea id="ffe" name="feed" placeholder="z. B. morgens 1 Becher Müsli, abends Mineralfutter">${esc(h.feed || '')}</textarea></div>
    <button class="btn block big">Speichern</button></form>`, (r, close) => {
    $('#ff', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      await run(sb.from('horses').update({ hay_morning: num(f.hay_morning), hay_noon: num(f.hay_noon), hay_evening: num(f.hay_evening), feed: f.feed.trim() || null }).eq('id', h.id));
      await loadBase(); close(); toast('Gespeichert.'); rerender();
    };
  });
}
function trainingForm(h, mode) {
  const plan = mode === 'plan';
  sheet(plan ? 'Trainingsplan' : 'Training eintragen', `<form id="trf">
    ${plan ? `<div class="field"><label for="twd">Wochentag</label><select id="twd" name="weekday">${[1, 2, 3, 4, 5, 6, 7].map((d) => `<option value="${d}" ${d === isoWd(today()) ? 'selected' : ''}>${WD[d]}</option>`).join('')}</select></div>`
      : `<div class="field"><label for="tda">Datum</label><input id="tda" type="date" name="date" value="${today()}"></div>`}
    <div class="field"><label>Was?</label><div class="chips" style="flex-wrap:wrap">${ACTIVITIES.map((a, i) => `<label class="chip"><input type="radio" name="activity" value="${esc(a)}" ${i === 0 ? 'checked' : ''} style="width:16px;height:16px"> ${esc(a)}</label>`).join('')}</div></div>
    <div class="field"><label for="tmi">Dauer in Minuten</label><input id="tmi" name="duration_min" inputmode="numeric" placeholder="z. B. 45"></div>
    <div class="field"><label for="tno">Notiz</label><input id="tno" name="notes" placeholder="${plan ? 'z. B. mit Stangen' : 'z. B. lief gut, links noch steif'}"></div>
    <button class="btn block big">Speichern</button></form>`, (r, close) => {
    $('#trf', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      const row = { horse_id: h.id, activity: f.activity, duration_min: parseInt(f.duration_min) || null, notes: f.notes.trim() || null };
      if (plan) row.weekday = +f.weekday; else row.date = f.date || today();
      await run(sb.from(plan ? 'training_plan' : 'training_log').insert(row));
      close(); toast('Gespeichert.'); rerender();
      if (!plan) setTimeout(() => checkBadges(true), 1500);
    };
  });
}

/* ---------- Defekte ---------- */
const PLACES = ['Heulager', 'Stallgasse', 'Box', 'Sattelkammer', 'Paddock', 'Weide / Zaun', 'Wasser / Tränke', 'Strom / Licht', 'Reitplatz', 'Mistplatz', 'Tor / Weg', 'Sonstiges'];
const URG = { sofort: 'Gefährlich, sofort', bald: 'Bald', irgendwann: 'Irgendwann' };
let defFilter = 'offen';
ROUTES.defekte = async () => {
  head('Defekte', 'Kaputt oder zu prüfen');
  const all = await run(sb.from('defects').select('*').order('created_at', { ascending: false }).limit(100));
  const open = all.filter((d) => d.status !== 'erledigt').sort((a, b) => ['sofort', 'bald', 'irgendwann'].indexOf(a.urgency) - ['sofort', 'bald', 'irgendwann'].indexOf(b.urgency));
  const done = all.filter((d) => d.status === 'erledigt');
  const paths = all.map((d) => d.photo_path).filter(Boolean);
  const urls = {};
  if (paths.length) { const { data } = await sb.storage.from('defekte').createSignedUrls(paths, 3600); (data || []).forEach((x) => (urls[x.path] = x.signedUrl)); }
  const card = (d) => `<div class="card ${d.urgency === 'sofort' && d.status !== 'erledigt' ? 'alert' : ''}">
    <div class="row spread top"><div class="grow"><b>${esc(d.title)}</b><div class="small muted">${esc(d.location)} · ${esc(pname(d.reported_by))}, ${fmtDay(dayOfTs(d.created_at))}</div></div>
      <span class="tag ${d.status === 'erledigt' ? 'ok' : d.urgency === 'sofort' ? 'warn' : ''}">${d.status === 'erledigt' ? 'erledigt' : d.status === 'in_arbeit' ? 'in Arbeit' : esc(URG[d.urgency])}</span></div>
    ${d.description ? `<p class="small" style="margin:8px 0 0">${esc(d.description)}</p>` : ''}
    ${d.photo_path && urls[d.photo_path] ? `<img src="${esc(urls[d.photo_path])}" alt="Foto vom Defekt" style="width:100%;max-height:260px;object-fit:cover;border-radius:12px;margin-top:10px">` : ''}
    ${d.status === 'in_arbeit' ? `<p class="small" style="margin:8px 0 0"><b>${esc(pname(d.handled_by))}</b> kümmert sich.</p>` : ''}
    ${d.status === 'erledigt' ? `<p class="small muted" style="margin:8px 0 0">Behoben von ${esc(pname(d.handled_by))}${d.resolved_at ? ', ' + fmtDay(dayOfTs(d.resolved_at)) : ''}</p>` : `
    <div class="row wrap" style="margin-top:10px">${d.status === 'gemeldet' ? `<button class="btn light sm" data-dwork="${d.id}">Ich kümmere mich</button>` : ''}<button class="btn sm" data-ddone="${d.id}">Erledigt</button>${isAdmin() ? `<button class="btn ghost sm" data-dtask="${d.id}">Als Aufgabe</button>` : ''}${isAdmin() || d.reported_by === me.id ? `<button class="btn ghost sm" data-ddel="${d.id}" aria-label="Löschen">×</button>` : ''}</div>`}</div>`;
  view.innerHTML = `<button class="btn big block" id="defNew" style="margin-top:14px">Defekt melden</button>
    <div class="chips" style="margin:14px 0 10px"><button class="chip ${defFilter === 'offen' ? 'on' : ''}" data-df="offen">Offen <span class="muted">${open.length}</span></button><button class="chip ${defFilter === 'erledigt' ? 'on' : ''}" data-df="erledigt">Erledigt <span class="muted">${done.length}</span></button></div>
    ${(defFilter === 'offen' ? open : done).map(card).join('') || `<p class="empty">${defFilter === 'offen' ? 'Alles heil. Sehr schön!' : 'Noch nichts repariert.'}</p>`}`;
  $('#defNew').onclick = () => defectForm();
  $$('[data-df]').forEach((b) => (b.onclick = () => { defFilter = b.dataset.df; rerender(); }));
  $$('[data-dwork]').forEach((b) => (b.onclick = async () => { await run(sb.from('defects').update({ status: 'in_arbeit', handled_by: me.id }).eq('id', b.dataset.dwork)); toast('Danke! Alle sehen, dass du dich kümmerst.'); rerender(); }));
  $$('[data-ddone]').forEach((b) => (b.onclick = async () => {
    const d = all.find((x) => x.id === b.dataset.ddone);
    await run(sb.from('defects').update({ status: 'erledigt', handled_by: d.handled_by || me.id, resolved_at: new Date().toISOString() }).eq('id', d.id));
    celebrate(); toast('Repariert. Danke dir!'); rerender();
  }));
  $$('[data-dtask]').forEach((b) => (b.onclick = () => { const d = all.find((x) => x.id === b.dataset.dtask); taskForm(null, { category: 'hof', title: `${d.title} (${d.location})`, description: d.description || '' }); }));
  $$('[data-ddel]').forEach((b) => (b.onclick = () => confirmSheet('Meldung löschen?', 'Löschen', async () => { await run(sb.from('defects').delete().eq('id', b.dataset.ddel)); rerender(); })));
};
function defectForm() {
  sheet('Defekt melden', `<form id="dfm">
    <div class="field"><label for="dt">Was ist kaputt oder muss geprüft werden?</label><input id="dt" name="title" required placeholder="z. B. Treppe zum Heulager gebrochen"></div>
    <div class="field"><label for="dl">Wo?</label><select id="dl" name="location">${PLACES.map((p) => `<option>${p}</option>`).join('')}</select></div>
    <div class="field"><label>Wie dringend?</label><div class="chips" style="flex-wrap:wrap">${Object.entries(URG).map(([k, v]) => `<label class="chip"><input type="radio" name="urgency" value="${k}" ${k === 'bald' ? 'checked' : ''} style="width:16px;height:16px"> ${v}</label>`).join('')}</div>
      <div class="hint">„Gefährlich, sofort“ schickt allen eine Push-Nachricht und zeigt eine Warnung auf der Startseite.</div></div>
    <div class="field"><label for="dd">Details (optional)</label><textarea id="dd" name="description" placeholder="z. B. dritte Stufe lose, bitte nicht betreten"></textarea></div>
    <label class="btn ghost block" for="dph" id="dphl">Foto hinzufügen (optional)</label><input type="file" id="dph" accept="image/*" hidden>
    <button class="btn block big" style="margin-top:12px">Melden</button></form>`, (r, close) => {
    let file = null;
    $('#dph', r).onchange = (e) => { file = e.target.files[0]; $('#dphl', r).textContent = file ? 'Foto ausgewählt' : 'Foto hinzufügen (optional)'; };
    $('#dfm', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      let photo_path = null;
      if (file) {
        const img = await createImageBitmap(file).catch(() => null);
        if (img) {
          const sc = Math.min(1, 1200 / Math.max(img.width, img.height)), c = document.createElement('canvas');
          c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
          photo_path = `${me.id}/defekt-${Date.now()}.jpg`;
          await run(sb.storage.from('defekte').upload(photo_path, blob, { contentType: 'image/jpeg' }));
        }
      }
      await run(sb.from('defects').insert({ title: f.title.trim(), location: f.location, urgency: f.urgency, description: f.description.trim() || null, photo_path }));
      close(); toast(f.urgency === 'sofort' ? 'Gemeldet. Alle wurden gewarnt.' : 'Gemeldet. Danke!');
      if (current === 'defekte') rerender(); else location.hash = '#defekte';
    };
  });
}

/* ---------- Geburtstage mit Glückwünschen ---------- */
const GREETS = ['Alles Gute zum Geburtstag! 🎉', 'Hab einen wunderschönen Tag! 🌸', 'Ein Leckerli extra für dich! 🥕', 'Happy Birthday! 🐴'];
async function renderBirthdays(horses, people) {
  const box = $('#bdayBox'); if (!box || (!horses.length && !people.length)) return;
  const y = new Date().getFullYear();
  const { data } = await sb.from('greetings').select('*').eq('year', y);
  if (!box.isConnected) return;
  const gs = data || [];
  const forT = (k, id) => gs.filter((g) => g[k] === id);
  const list = (arr) => arr.length ? `<div style="margin-top:8px">${arr.map((g) => `<div class="small" style="margin-top:4px"><b>${esc(pname(g.from_user))}:</b> ${esc(g.message)}</div>`).join('')}</div>` : '';
  const card = (inner) => `<div class="card" style="margin-top:14px;background:#fdf0c8;border-color:transparent;color:#4a3b12">${inner}</div>`;
  const mineUnseen = [];
  box.innerHTML = [
    ...people.map((p) => { const arr = forT('to_user', p.id);
      if (p.id === me.id) { mineUnseen.push(...arr.filter((g) => !g.seen)); return card(`<b style="font-size:18px">Alles Gute zum Geburtstag, ${esc(me.display_name)}! 🎂</b><div class="small">${arr.length ? `${arr.length} ${arr.length === 1 ? 'Glückwunsch' : 'Glückwünsche'} aus dem Stall:` : 'Der ganze Stall wünscht dir einen schönen Tag.'}</div>${list(arr)}`); }
      const done = arr.some((g) => g.from_user === me.id);
      return card(`<b>${esc(p.display_name)} hat heute Geburtstag! 🎂</b><div class="small">${arr.length ? `Schon ${arr.length} ${arr.length === 1 ? 'Glückwunsch' : 'Glückwünsche'}.` : 'Sei die Erste, die gratuliert!'}</div>
        ${done ? '<div class="small" style="margin-top:8px"><b>Du hast gratuliert ✓</b></div>' : `<button class="btn sm" style="margin-top:10px" data-greet="u|${p.id}">Gratulieren 🎉</button>`}`); }),
    ...horses.map((h) => { const arr = forT('to_horse', h.id), b = birthdayInfo(h);
      if (h.owner_id === me.id) { mineUnseen.push(...arr.filter((g) => !g.seen)); return card(`<b style="font-size:18px">${esc(h.name)} hat heute Geburtstag! 🎂</b><div class="small">${b?.age > 0 ? `Wird ${b.age}. ` : ''}${arr.length ? `${arr.length} ${arr.length === 1 ? 'Glückwunsch' : 'Glückwünsche'} für ${esc(h.name)}:` : 'Ein Leckerli zur Feier?'}</div>${list(arr)}`); }
      const done = arr.some((g) => g.from_user === me.id);
      return card(`<b>${esc(h.name)} hat heute Geburtstag! 🎂</b><div class="small">${b?.age > 0 ? `Wird ${b.age}. ` : ''}${arr.length ? `Schon ${arr.length} ${arr.length === 1 ? 'Glückwunsch' : 'Glückwünsche'}.` : ''}</div>
        ${done ? '<div class="small" style="margin-top:8px"><b>Du hast gratuliert ✓</b></div>' : `<button class="btn sm" style="margin-top:10px" data-greet="h|${h.id}">Gratulieren 🎉</button>`}`); }),
  ].join('');
  $$('[data-greet]', box).forEach((btn) => (btn.onclick = () => { const [k, id] = btn.dataset.greet.split('|'); greetForm(k === 'u' ? { to_user: id, name: pname(id) } : { to_horse: id, name: horse(id)?.name }); }));
  // Konfetti beim Geburtstagskind: bei neuen Glückwünschen, sonst einmal pro Tag
  const k = 'ponyhof.bday.' + today();
  let shown = false; try { shown = !!sessionStorage.getItem(k); } catch { /* egal */ }
  if (mineUnseen.length) {
    celebrate('konfetti'); toast(`${[...new Set(mineUnseen.map((g) => pname(g.from_user)))].join(', ')} ${mineUnseen.length === 1 ? 'gratuliert' : 'gratulieren'}! 🎉`);
    await sb.from('greetings').update({ seen: true }).in('id', mineUnseen.map((g) => g.id));
  } else if (!shown && (people.length || horses.length)) celebrate(people.some((p) => p.id === me.id) || horses.some((h) => h.owner_id === me.id) ? 'konfetti' : 'regen');
  try { sessionStorage.setItem(k, 1); } catch { /* egal */ }
}
function greetForm(t) {
  sheet(`${t.name} gratulieren`, `<form id="gf5"><div class="chips" style="flex-wrap:wrap">${GREETS.map((g, i) => `<button type="button" class="chip" data-g="${i}">${esc(g)}</button>`).join('')}</div>
    <div class="field" style="margin-top:12px"><label for="gm5">Dein Glückwunsch</label><textarea id="gm5" name="message" maxlength="300" required placeholder="Oder schreib etwas Eigenes …"></textarea></div>
    <button class="btn block big">Konfetti schicken 🎉</button></form>`, (r, close) => {
    $$('[data-g]', r).forEach((b) => (b.onclick = () => { $('#gm5', r).value = GREETS[+b.dataset.g]; }));
    $('#gf5', r).onsubmit = async (e) => {
      e.preventDefault();
      const message = $('#gm5', r).value.trim(); if (!message) return;
      const { error } = await sb.from('greetings').insert({ to_user: t.to_user || null, to_horse: t.to_horse || null, message });
      if (error) return toast(/duplicate|unique/i.test(error.message) ? 'Du hast schon gratuliert.' : error.message, true);
      close(); celebrate('konfetti'); toast(`Dein Glückwunsch ist unterwegs zu ${t.name}!`); rerender();
    };
  });
}

/* ---------- Danke-Herzen ---------- */
let sentThanks = new Set();
async function loadSentThanks() { const { data } = await sb.from('thanks').select('kind, ref').eq('from_user', me.id); sentThanks = new Set((data || []).map((x) => x.kind + '|' + x.ref)); }
const thankBtn = (kind, ref, to, label) => sentThanks.has(kind + '|' + ref) ? '<span class="tiny" style="color:var(--warn)">❤️ Danke gesagt</span>' : `<button class="btn ghost sm" style="min-height:30px;padding:2px 10px" data-thank="${kind}|${ref}|${to}" data-label="${esc(label || '')}">❤️ Danke</button>`;
function bindThanks(root) {
  $$('[data-thank]', root).forEach((b) => (b.onclick = async () => {
    const [kind, ref, to_user] = b.dataset.thank.split('|');
    const { error } = await sb.from('thanks').insert({ kind, ref, to_user, label: b.dataset.label || null });
    if (error && !/duplicate|unique/i.test(error.message)) return toast(error.message, true);
    sentThanks.add(kind + '|' + ref);
    b.outerHTML = '<span class="tiny" style="color:var(--warn)">❤️ Danke gesagt</span>';
    celebrate('herzen'); toast(`${pname(to_user)} bekommt dein Danke.`);
  }));
}
async function renderKudos() {
  const box = $('#kudosBox'); if (!box) return;
  const t = today(), since = addDays(t, -3);
  const [tasks, duties, inbox] = await Promise.all([
    sb.from('tasks').select('id, title, done_by, done_at').eq('status', 'erledigt').gte('done_at', parse(since).toISOString()).order('done_at', { ascending: false }).limit(20),
    sb.from('duty_assignments').select('slot_id, date, user_id').gte('date', since).lt('date', t),
    sb.from('thanks').select('*').eq('to_user', me.id).eq('seen', false),
    loadSentThanks(),
  ]);
  if (!box.isConnected) return;
  const items = [
    ...(duties.data || []).filter((d) => d.user_id !== me.id).map((d) => ({ kind: 'duty', ref: `${d.slot_id}|${d.date}`.replace('|', '_'), to: d.user_id, label: `${S.slots.find((x) => x.id === d.slot_id)?.label || 'Dienst'} am ${fmtDay(d.date)}`, when: d.date })),
    ...(tasks.data || []).filter((x) => x.done_by && x.done_by !== me.id).map((x) => ({ kind: 'task', ref: x.id, to: x.done_by, label: x.title, when: dayOfTs(x.done_at) })),
  ].sort((a, b) => b.when.localeCompare(a.when)).slice(0, 5);
  box.innerHTML = items.length ? `<div class="sectionhead"><h2>Kürzlich erledigt</h2></div><div class="card"><div class="list">${items.map((x) => `<div class="row">${avatar(x.to, 1)}<span class="grow small"><b>${esc(pname(x.to))}</b> · ${esc(x.label)}</span>${thankBtn(x.kind, x.ref, x.to, x.label)}</div>`).join('')}</div></div>` : '';
  bindThanks(box);
  const got = inbox.data || [];
  if (got.length) {
    celebrate('herzen');
    toast(`${[...new Set(got.map((x) => pname(x.from_user)))].join(', ')} ${got.length === 1 ? 'sagt' : 'sagen'} Danke ❤️`);
    await sb.from('thanks').update({ seen: true }).in('id', got.map((x) => x.id));
  }
}

/* ---------- Jahreszeiten-Effekte im Kopfbereich ---------- */
const fxOn = () => { try { return localStorage.getItem('ponyhof.fx') !== 'off'; } catch { return true; } };
function seasonFx() {
  if (!fxOn() || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const hd = $('header.app'); if (!hd || hd.querySelector('canvas.fx')) return;
  const mo = new Date().getMonth();
  const kind = [11, 0, 1].includes(mo) ? 'schnee' : [2, 3, 4].includes(mo) ? 'blueten' : [8, 9, 10].includes(mo) ? 'laub' : 'sommer';
  const c = document.createElement('canvas'); c.className = 'fx';
  c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;border-radius:inherit;transition:opacity 1.5s';
  hd.style.position = 'relative'; hd.style.overflow = 'hidden'; hd.prepend(c);
  $$('.row', hd).forEach((x) => { x.style.position = 'relative'; x.style.zIndex = 1; });
  const W = hd.clientWidth, H = hd.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
  c.width = W * dpr; c.height = H * dpr; const g = c.getContext('2d'); g.scale(dpr, dpr);
  const R = (a, b) => a + Math.random() * (b - a);
  const cols = { schnee: ['#ffffff'], blueten: ['#ffd1dc', '#ffe4ec', '#ffffff'], laub: ['#d98c3a', '#c0612b', '#e3b448', '#9b4a1f'], sommer: ['#fff3a8', '#ffe066'] }[kind];
  const ps = Array.from({ length: kind === 'schnee' ? 40 : 22 }, () => ({ x: R(0, W), y: R(-H, H), r: kind === 'schnee' ? R(1.2, 3) : R(3, 6), vy: kind === 'sommer' ? R(-.2, .2) : R(.3, 1), vx: R(-.3, .3), a: R(0, 6.3), va: R(-.03, .03), col: cols[Math.floor(Math.random() * cols.length)], ph: R(0, 6.3) }));
  let t = 0; const t0 = performance.now();
  const step = () => {
    if (!c.isConnected) return;
    const el = performance.now() - t0;
    t++; g.clearRect(0, 0, W, H);
    for (const p of ps) {
      p.y += p.vy; p.x += p.vx + Math.sin((t + p.ph * 50) / 40) * .3; p.a += p.va;
      if (p.y > H + 8) { p.y = -8; p.x = R(0, W); } if (p.x < -8) p.x = W + 8; if (p.x > W + 8) p.x = -8;
      g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.fillStyle = p.col;
      if (kind === 'schnee') { g.globalAlpha = .85; g.beginPath(); g.arc(0, 0, p.r, 0, 6.3); g.fill(); }
      else if (kind === 'sommer') { g.globalAlpha = .35 + .35 * Math.sin(t / 20 + p.ph); g.beginPath(); g.arc(0, 0, p.r * .6, 0, 6.3); g.fill(); if (p.y < 0 || p.y > H) p.vy *= -1; }
      else if (kind === 'blueten') { g.globalAlpha = .9; for (let i = 0; i < 5; i++) { g.rotate(1.2566); g.beginPath(); g.ellipse(0, p.r * .55, p.r * .35, p.r * .55, 0, 0, 6.3); g.fill(); } }
      else { g.globalAlpha = .9; g.beginPath(); g.ellipse(0, 0, p.r, p.r * .5, 0, 0, 6.3); g.fill(); }
      g.restore();
    }
    if (el > 14000) c.style.opacity = '0';
    if (el > 16000) { c.remove(); return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- Festtage: Weihnachtsvideo 24.–31.12.2026, Neujahrsfeuerwerk den ganzen 1. Januar ---------- */
const onceFx = (k) => { try { if (localStorage.getItem(k)) return false; localStorage.setItem(k, '1'); return true; } catch { return false; } };
async function renderFest() {
  const box = $('#festBox'); if (!box) return;
  const t = today();
  if (t >= '2026-12-24' && t <= '2026-12-31') {
    box.innerHTML = `<div class="card fest"><div class="fest-title">Frohe Festtage 🫶🏻</div>
      <video id="festVid" controls playsinline preload="none"></video>
      <div class="fest-sub">Vom ganzen Ponyhof. Antippen und Ton an!</div></div>`;
    const { data } = await sb.storage.from('hof').createSignedUrls(['weihnachten-2026.mp4', 'weihnachten-2026.jpg'], 24 * 3600);
    if (!box.isConnected) return;
    const [v, p] = data || [];
    if (!v?.signedUrl) { box.innerHTML = ''; return; }
    const vid = $('#festVid');
    if (p?.signedUrl) vid.poster = p.signedUrl;
    vid.src = v.signedUrl;
    if (onceFx('ponyhof.fest.weihnachten2026.' + me.id)) setTimeout(() => celebrate('herzen'), 600);
  } else if (t.slice(5) === '01-01') {
    box.innerHTML = `<div class="card fest neujahr"><canvas id="festSky"></canvas>
      <div class="fest-over"><div class="fest-title">Frohes neues Jahr ${t.slice(0, 4)}! 🎆</div>
      <div class="fest-sub">Auf ein schönes Stalljahr mit euch und euren Pferden.</div></div></div>`;
    newYearSky($('#festSky'));
    if (onceFx('ponyhof.fest.neujahr' + t.slice(0, 4) + '.' + me.id)) setTimeout(() => celebrate('raketen'), 500);
  }
}
function newYearSky(c) {
  const W = c.clientWidth, H = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
  c.width = W * dpr; c.height = H * dpr;
  const g = c.getContext('2d'); g.scale(dpr, dpr);
  const R = (x, y) => x + Math.random() * (y - x);
  const COLORS = ['#ffd23f', '#ff7a45', '#ff4f81', '#6ee28a', '#5cc8ff', '#c38bff', '#ffffff'];
  const stars = Array.from({ length: 45 }, () => ({ x: R(0, W), y: R(0, H * .8), r: R(.4, 1.3), ph: R(0, 6.3) }));
  const sky = () => { g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(12,18,34,.28)'; g.fillRect(0, 0, W, H); };
  g.fillStyle = '#0c1222'; g.fillRect(0, 0, W, H);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { // ruhiges Standbild statt Animation
    stars.forEach((s) => { g.fillStyle = '#fff'; g.globalAlpha = .7; g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.3); g.fill(); });
    return;
  }
  const rockets = [], parts = [];
  let last = performance.now(), next = 0;
  const step = (now) => {
    if (!c.isConnected) return;
    const dt = Math.min(3, (now - last) / 16.7); last = now;
    sky();
    for (const s of stars) { g.globalAlpha = .35 + .35 * Math.sin(now / 600 + s.ph); g.fillStyle = '#fff'; g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.3); g.fill(); }
    g.globalAlpha = 1;
    if (now > next) { // neue Rakete alle 0,5–1,4 s
      rockets.push({ x: R(W * .12, W * .88), y: H + 4, vy: -R(H / 30, H / 23), vx: R(-.6, .6), boom: R(H * .15, H * .5), col: COLORS[Math.floor(Math.random() * COLORS.length)] });
      next = now + R(500, 1400);
    }
    g.globalCompositeOperation = 'lighter';
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.x += r.vx * dt; r.y += r.vy * dt; r.vy += .1 * dt;
      g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(r.x, r.y, 1.8, 0, 6.3); g.fill();
      if (r.y <= r.boom || r.vy >= 0) {
        const n = Math.floor(R(45, 75)), sp = R(2.2, 3.6), col2 = COLORS[Math.floor(Math.random() * COLORS.length)];
        for (let k = 0; k < n; k++) { const ang = (k / n) * 6.283, v = R(sp * .5, sp); parts.push({ x: r.x, y: r.y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, life: R(45, 75), max: 75, col: k % 3 ? r.col : col2 }); }
        rockets.splice(i, 1);
      }
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.vx *= Math.pow(.96, dt); p.vy = p.vy * Math.pow(.96, dt) + .045 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      g.globalAlpha = Math.max(0, p.life / p.max); g.fillStyle = p.col; g.beginPath(); g.arc(p.x, p.y, 1.9, 0, 6.3); g.fill();
    }
    g.globalAlpha = 1;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- Mein Pferd im Mittelpunkt ---------- */
function myHorse() {
  if (!me || isGuest()) return null;
  const own = S.horses.filter((h) => h.owner_id === me.id);
  return own.find((h) => h.id === me.avatar_horse_id) || own[0] || null;
}
async function renderMyHorse(h) {
  const box = $('#myHorse'); if (!box) return;
  const t = today(), nowIso = new Date().toISOString();
  const [uses, pads, ev, hh, plan, chg, contacts] = await Promise.all([
    sb.from('paddock_use').select('*').eq('horse_id', h.id).lte('date_from', t).or(`date_to.is.null,date_to.gte.${t}`),
    sb.from('paddocks').select('id, name'),
    sb.from('events').select('*').eq('horse_id', h.id).gte('starts_at', nowIso).order('starts_at').limit(1),
    sb.from('horse_health').select('title, next_due').eq('horse_id', h.id).gte('next_due', t).order('next_due').limit(1),
    sb.from('horse_care').select('*').eq('horse_id', h.id).eq('weekday', isoWd(t)),
    sb.from('horse_care_changes').select('*').eq('horse_id', h.id).eq('date', t),
    sb.from('horse_contacts').select('id, horse_id, user_id, name, role').eq('horse_id', h.id),
  ]);
  if (!box.isConnected) return; // Seite wurde inzwischen gewechselt
  const care = [...(plan.data || []).filter((k) => !(chg.data || []).some((c) => c.daytime === k.daytime)), ...(chg.data || []).map((c) => ({ ...c, swapped: true }))]
    .sort((a, b) => DAYTIMES.indexOf(a.daytime) - DAYTIMES.indexOf(b.daytime));
  const e = (ev.data || [])[0], x = (hh.data || [])[0];
  const lines = [
    (uses.data || []).length ? `Koppel: <b>${(uses.data || []).map((u) => esc((pads.data || []).find((p) => p.id === u.paddock_id)?.name || '')).join(', ')}</b>` : '',
    care.length ? care.map((k) => `${k.daytime}: <b>${esc(careWho(k, contacts.data || []).name)}</b>${k.swapped ? ' (getauscht)' : ''}`).join(' · ') : '',
    e ? `Nächster Termin: <b>${esc(e.title)}</b>, ${fmtDay(dayOfTs(e.starts_at))}${e.all_day ? '' : ' ' + fmtTime(e.starts_at)}` : '',
    x ? `${esc(x.title)} fällig ${fmtDay(x.next_due)}` : '',
  ].filter(Boolean);
  box.innerHTML = `<div class="card" style="padding:0;overflow:hidden;margin-top:14px">
    <a href="#pferd/${h.id}" style="display:block;position:relative;height:190px;background:var(--light);color:#fff;text-decoration:none">
      <div style="position:absolute;inset:0;display:grid;place-items:center;font-family:var(--serif);font-size:64px;color:var(--green)">${h.photo_path && S.photoUrls[h.photo_path] ? `<img src="${esc(S.photoUrls[h.photo_path])}" alt="" style="width:100%;height:100%;object-fit:cover">` : esc(h.name[0])}</div>
      <div style="position:absolute;left:0;right:0;bottom:0;padding:28px 16px 12px;background:linear-gradient(transparent,rgba(0,0,0,.65))"><div style="font-family:var(--serif);font-size:28px">${esc(h.name)}</div><div class="small">${statusLine(h).replace(/class="tag"/g, 'class="tag" style="background:rgba(255,255,255,.85);color:#2f362d"') || 'Kein Status für heute'}</div></div></a>
    <div style="padding:12px 16px 14px">${lines.map((l) => `<div class="small" style="margin:3px 0">${l}</div>`).join('') || '<div class="small muted">Für heute ist nichts geplant.</div>'}
      <div class="row wrap" style="margin-top:10px"><button class="btn light sm" id="mhStatus">Status ändern</button><button class="btn light sm" id="mhTrain">Heute trainiert</button></div></div></div>`;
  $('#mhStatus', box).onclick = () => statusForm(h);
  $('#mhTrain', box).onclick = () => trainingForm(h, 'log');
}
async function renderSupWarn() {
  const el = $('#supWarn'); if (!el) return;
  const { data } = await sb.from('supplies').select('name, lasts_until, remind_days').not('lasts_until', 'is', null);
  const t = today();
  const low = (data || []).filter((x) => x.lasts_until && daysBetween(t, x.lasts_until) <= x.remind_days);
  el.innerHTML = low.length ? `<a href="#hof" class="card alert" style="display:block;margin-top:12px;color:inherit;text-decoration:none">${low.map((x) => { const d = daysBetween(t, x.lasts_until); return `<b>${esc(x.name)}</b> ${d < 0 ? 'ist laut Schätzung aufgebraucht' : d === 0 ? 'reicht nur noch heute' : `reicht noch ca. ${d} ${d === 1 ? 'Tag' : 'Tage'}`}`; }).join('<br>')}<div class="small muted">Bestellen oder Schätzung aktualisieren</div></a>` : '';
}

/* ---------- Abzeichen ---------- */
const BADGES = [
  { key: 'duties', icon: 'D', tiers: [[1, 'Erster Dienst'], [10, 'Zuverlässig'], [25, 'Stall-Herz'], [50, 'Stall-Legende'], [100, 'Diamant-Dienst']], unit: 'Dienste' },
  { key: 'morning', icon: 'M', tiers: [[3, 'Früher Vogel'], [10, 'Morgentau']], unit: 'Morgendienste' },
  { key: 'tasks', icon: 'A', tiers: [[1, 'Anpacken'], [10, 'Fleißiges Pferdchen'], [30, 'Arbeitstier'], [75, 'Hofgeist'], [150, 'Diamant-Hand']], unit: 'erledigte Aufgaben' },
  { key: 'goalWeeks', icon: 'Z', tiers: [[1, 'Ziel erreicht'], [4, 'Am Ball'], [12, 'Trainingsplan-Profi'], [26, 'Halbes Jahr top'], [52, 'Ganzes Jahr top']], unit: 'Wochen mit erreichtem Trainingsziel' },
  { key: 'bestStreak', icon: 'S', tiers: [[2, 'Zwei in Folge'], [4, 'Monatsserie'], [8, 'Unaufhaltsam'], [16, 'Eiserne Serie']], unit: 'Wochen am Stück das Ziel erreicht' },
  { key: 'trainings', icon: 'T', tiers: [[10, 'Im Sattel'], [50, 'Trainingsfleiß'], [100, 'Profi'], [200, 'Olympia-reif']], unit: 'Trainingseinheiten' },
  { key: 'helps', icon: 'H', tiers: [[1, 'Helfende Hand'], [5, 'Rettung in der Not'], [15, 'Engel des Stalls']], unit: 'übernommene Hilfe-Anfragen' },
  { key: 'fixes', icon: 'R', tiers: [[1, 'Werkzeugkiste'], [5, 'Reparatur-Profi']], unit: 'reparierte Defekte' },
  { key: 'hof', icon: 'B', tiers: [[1, 'Hofbuch'], [10, 'Hof-Profi']], unit: 'Hof-Einträge' },
  { key: 'msgs', icon: 'C', tiers: [[50, 'Plaudertasche'], [250, 'Stallfunk']], unit: 'Chatnachrichten' },
];
const TIERCOL = ['#b0793f', '#9aa3ab', '#d4a72c', '#4f9a9c', '#6a4c93'];
async function gatherStats(year) {
  const t = today();
  const [da, td, tl, hr, df, hl, ms] = await Promise.all([
    sb.from('duty_assignments').select('user_id, date, slot_id').lte('date', t).limit(5000),
    sb.from('tasks').select('done_by, title, done_at').eq('status', 'erledigt').limit(5000),
    sb.from('training_log').select('author_id, date, activity, duration_min, horse_id').limit(5000),
    sb.from('help_requests').select('taken_by, taken_at').eq('status', 'übernommen').limit(5000),
    sb.from('defects').select('handled_by, resolved_at').eq('status', 'erledigt').limit(5000),
    sb.from('hof_log').select('created_by, date').limit(5000),
    sb.from('messages').select('sender_id, created_at').limit(10000),
  ]);
  const inYear = (d) => !year || String(d || '').startsWith(String(year));
  const st = {};
  const g = (id) => (st[id] ??= { duties: 0, morning: 0, tasks: 0, trainings: 0, helps: 0, fixes: 0, hof: 0, msgs: 0, minutes: 0, goalWeeks: 0, bestStreak: 0, slotCount: {}, taskCount: {}, actCount: {} });
  (da.data || []).filter((x) => inYear(x.date)).forEach((x) => { const s = g(x.user_id); s.duties++; const sl = S.slots.find((y) => y.id === x.slot_id); if (sl) { s.slotCount[sl.label] = (s.slotCount[sl.label] || 0) + 1; if (String(sl.start_time) < '12') s.morning++; } });
  (td.data || []).filter((x) => x.done_by && inYear(x.done_at)).forEach((x) => { const s = g(x.done_by); s.tasks++; s.taskCount[x.title] = (s.taskCount[x.title] || 0) + 1; });
  (tl.data || []).filter((x) => x.author_id && inYear(x.date) && x.activity !== 'Pause').forEach((x) => { const s = g(x.author_id); s.trainings++; s.minutes += x.duration_min || 0; s.actCount[x.activity] = (s.actCount[x.activity] || 0) + 1; });
  (hr.data || []).filter((x) => x.taken_by && inYear(x.taken_at)).forEach((x) => g(x.taken_by).helps++);
  (df.data || []).filter((x) => x.handled_by && inYear(x.resolved_at)).forEach((x) => g(x.handled_by).fixes++);
  (hl.data || []).filter((x) => x.created_by && inYear(x.date)).forEach((x) => g(x.created_by).hof++);
  (ms.data || []).filter((x) => inYear(x.created_at)).forEach((x) => g(x.sender_id).msgs++);
  // Trainingsziele: Wochen, in denen das Wochenziel eines Pferdes erreicht wurde, zählen für die Besitzerin
  const weekStart = (d) => addDays(d, 1 - isoWd(d));
  const curWeek = weekStart(today());
  S.horses.filter((h) => h.owner_id && h.training_goal).forEach((h) => {
    const per = {};
    (tl.data || []).filter((x) => x.horse_id === h.id && x.activity !== 'Pause' && inYear(x.date)).forEach((x) => { const w = weekStart(x.date); per[w] = (per[w] || 0) + 1; });
    const weeks = Object.keys(per).filter((w) => per[w] >= h.training_goal && (w < curWeek || per[w] >= h.training_goal)).sort();
    const s = g(h.owner_id);
    s.goalWeeks += weeks.length;
    let run = 0, best = 0, prev = null;
    weeks.forEach((w) => { run = prev && addDays(prev, 7) === w ? run + 1 : 1; best = Math.max(best, run); prev = w; });
    s.bestStreak = Math.max(s.bestStreak, best);
  });
  return st;
}
// Einzahl für „1 Dienst“, „1 erledigte Aufgabe“ usw.
const UNIT1 = { 'Dienste': 'Dienst', 'Morgendienste': 'Morgendienst', 'erledigte Aufgaben': 'erledigte Aufgabe', 'Wochen mit erreichtem Trainingsziel': 'Woche mit erreichtem Trainingsziel', 'Wochen am Stück das Ziel erreicht': 'Woche das Ziel erreicht', 'Trainingseinheiten': 'Trainingseinheit' };
const unitN = (n, u) => (n === 1 && UNIT1[u]) || u;
function badgesOf(s) {
  const out = [];
  if (!s) return out;
  BADGES.forEach((b) => { b.tiers.forEach(([n, name], i) => { if ((s[b.key] || 0) >= n) out.push({ key: b.key + i, name, tier: i, icon: b.icon, desc: `${n} ${unitN(n, b.unit)}` }); }); });
  return out;
}
function nextGoals(s) {
  return BADGES.map((b) => { const v = (s && s[b.key]) || 0; const nxt = b.tiers.find(([n]) => v < n); return nxt ? { name: nxt[1], left: nxt[0] - v, unit: unitN(nxt[0] - v, b.unit), pct: v / nxt[0] } : null; }).filter(Boolean).sort((a, b) => b.pct - a.pct).slice(0, 3);
}
const medal = (b, big) => `<span title="${esc(b.name)}: ${esc(b.desc)}" style="display:inline-flex;flex-direction:column;align-items:center;gap:4px;width:${big ? 86 : 64}px;text-align:center"><span style="width:${big ? 52 : 40}px;height:${big ? 52 : 40}px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 35% 28%,rgba(255,255,255,.65) 0,rgba(255,255,255,0) 45%),${TIERCOL[b.tier]};border:2px solid rgba(255,255,255,.85);color:#fff;text-shadow:0 1px 1px rgba(0,0,0,.35);font-family:var(--serif);font-size:${big ? 22 : 17}px;box-shadow:inset 0 -3px 0 rgba(0,0,0,.18),0 2px 6px rgba(0,0,0,.25)">${b.icon}</span><span class="tiny" style="line-height:1.2">${esc(b.name)}</span></span>`;
async function renderMyBadges() {
  const box = $('#myBadges'); if (!box) return;
  const st = await gatherStats(null), s = st[me.id], bs = badgesOf(s), goals = nextGoals(s);
  box.innerHTML = `<h2>Meine Abzeichen</h2><div class="card">${bs.length ? `<div style="display:flex;flex-wrap:wrap;gap:12px 6px">${bs.map((b) => medal(b, true)).join('')}</div>` : '<p class="empty">Noch keine Abzeichen. Übernimm einen Dienst oder erledige eine Aufgabe!</p>'}
    ${goals.length ? `<div style="margin-top:12px"><b class="small">Als Nächstes</b>${goals.map((g) => `<div style="margin-top:6px"><div class="row spread small"><span>${esc(g.name)}</span><span class="muted">noch ${g.left} ${esc(g.unit)}</span></div><div style="height:6px;background:var(--light);border-radius:3px"><div style="height:100%;width:${Math.round(g.pct * 100)}%;background:var(--green);border-radius:3px"></div></div></div>`).join('')}</div>` : ''}
    <a href="#abzeichen" class="small" style="display:inline-block;margin-top:10px">Abzeichen der anderen ansehen</a></div>`;
}
let badgeCheckAt = 0;
async function checkBadges(force) {
  if (!me) return;
  if (!force && Date.now() - badgeCheckAt < 60000) return;
  badgeCheckAt = Date.now();
  try {
    const st = await gatherStats(null), all = badgesOf(st[me.id]), mine = all.map((b) => b.key);
    const k = 'ponyhof.abzeichen2.' + me.id, seenRaw = localStorage.getItem(k);
    const seen = seenRaw == null ? null : JSON.parse(seenRaw);
    const fresh = seen == null ? all : all.filter((b) => !seen.includes(b.key));
    localStorage.setItem(k, JSON.stringify(mine));
    if (fresh.length) badgeAward(fresh, seen == null, nextGoals(st[me.id]));
  } catch { /* egal */ }
}
// Großes Abzeichen mit Glanz für die Verleihung
const bigMedal = (b) => `<div class="award-medal" style="--mc:${TIERCOL[b.tier]}"><span>${b.icon}</span></div>`;
function badgeAward(fresh, first, goals) {
  if (document.querySelector('.award')) return;
  const one = fresh.length === 1, b = fresh[fresh.length - 1];
  const title = first ? (one ? 'Dein Abzeichen' : `Du hast schon ${fresh.length} Abzeichen!`) : one ? 'Neues Abzeichen!' : `${fresh.length} neue Abzeichen!`;
  const goal = (goals || [])[0];
  const { root, close } = sheet(title, `<div class="award" style="text-align:center">
    ${one ? `${bigMedal(b)}<div style="font-family:var(--serif);font-size:26px;margin-top:14px">${esc(b.name)}</div><div class="muted" style="margin-top:2px">${esc(b.desc)}</div>`
      : `<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:14px 8px;margin:6px 0 4px">${fresh.map((x) => medal(x, true)).join('')}</div>`}
    ${goal ? `<p class="small muted" style="margin:16px 0 0">Als Nächstes: <b style="color:var(--text)">${esc(goal.name)}</b>, noch ${goal.left} ${esc(goal.unit)}</p>` : ''}
    <div class="grid2" style="margin-top:18px"><button class="btn light" id="awShare">${isGuest() ? `Mit Team ${esc(horse(me.guest_horse_id)?.name || '')} teilen` : 'Im Stallchat teilen'}</button><button class="btn" data-close>Super!</button></div></div>`);
  celebrate('konfetti');
  $('#awShare', root).onclick = async () => {
    // Gäste sehen den Stallchat nicht: sie teilen im Team-Chat ihres Pferdes
    const g = isGuest() ? (me.guest_horse_id ? [{ id: await run(sb.rpc('open_horse_chat', { h: me.guest_horse_id })) }] : [])
      : await run(sb.from('conversations').select('id').eq('kind', 'group').limit(1));
    if (!g[0]) return toast('Kein Chat gefunden.', true);
    const names = fresh.map((x) => `„${x.name}“ (${x.desc})`).join(', ');
    await run(sb.from('messages').insert({ conversation_id: g[0].id, content: `🏅 Ich habe ${one ? 'das Abzeichen' : 'die Abzeichen'} ${names} bekommen!` }));
    close(); toast('Geteilt.');
  };
}
ROUTES.abzeichen = async () => {
  head('Abzeichen', 'Erfolge im Stall');
  const st = await gatherStats(null);
  const people = S.people.filter((p) => p.active).map((p) => ({ p, bs: badgesOf(st[p.id]) })).sort((a, b) => b.bs.length - a.bs.length);
  view.innerHTML = `${people.map(({ p, bs }) => `<div class="card" style="margin-top:12px"><div class="row">${avatar(p.id)}<b class="grow">${esc(p.display_name)}</b><span class="small muted">${bs.length} ${bs.length === 1 ? 'Abzeichen' : 'Abzeichen'}</span></div>
    ${bs.length ? `<div style="display:flex;flex-wrap:wrap;gap:10px 4px;margin-top:10px">${bs.map((b) => medal(b)).join('')}</div>` : '<p class="empty" style="margin:8px 0 0">Noch keine.</p>'}</div>`).join('')}
  <details class="card"><summary class="small"><b>Welche Abzeichen gibt es?</b></summary>${BADGES.map((b) => `<div class="small" style="margin-top:8px"><b>${esc(b.unit)}:</b> ${b.tiers.map(([n, name], i) => `<span style="color:${TIERCOL[i]};font-weight:700">●</span> ${esc(name)} (${n})`).join(' · ')}</div>`).join('')}</details>`;
};

/* ---------- Stalljahr (Jahresauswertung) ---------- */
// Der Jahresrückblick ist vom 1. Dezember bis 31. Januar zu sehen
const wrapTime = () => [11, 0].includes(new Date().getMonth());
const wrapYear = () => (new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear());
async function showWrapped() {
  const y = wrapYear(), h = myHorse();
  toast('Dein Stalljahr wird zusammengestellt …');
  const [st, costs, parts] = await Promise.all([
    gatherStats(y),
    h ? sb.from('horse_costs').select('amount, category, date').eq('horse_id', h.id).gte('date', `${y}-01-01`).lte('date', `${y}-12-31`) : { data: [] },
    sb.from('event_participants').select('created_at').eq('user_id', me.id),
  ]);
  const s = st[me.id] || { goalWeeks: 0, bestStreak: 0, duties: 0, morning: 0, tasks: 0, trainings: 0, helps: 0, fixes: 0, hof: 0, msgs: 0, minutes: 0, slotCount: {}, taskCount: {}, actCount: {} };
  const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0];
  const cost = (costs.data || []).reduce((a, c) => a + +c.amount, 0);
  const costTop = top((costs.data || []).reduce((o, c) => ((o[c.category] = (o[c.category] || 0) + +c.amount), o), {}));
  const joined = (parts.data || []).filter((x) => String(x.created_at).startsWith(String(y))).length;
  const allB = badgesOf((await gatherStats(null))[me.id]);
  const bg = ['linear-gradient(160deg,#344b3b,#1d2a21)', 'linear-gradient(160deg,#80634c,#3d2c1f)', 'linear-gradient(160deg,#2f6f8f,#1b3442)', 'linear-gradient(160deg,#6a4c93,#2c1f3d)', 'linear-gradient(160deg,#b5462f,#4a1d14)', 'linear-gradient(160deg,#c08a2b,#4d3711)'];
  const big = (v) => `<div style="font-size:72px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums">${v}</div>`;
  const slides = [
    `<div class="small" style="opacity:.8;letter-spacing:.08em">DEIN STALLJAHR ${y}</div><div style="font-family:var(--serif);font-size:40px;line-height:1.1;margin:14px 0">${esc(me.display_name)}${h ? ` &amp; ${esc(h.name)}` : ''}</div>${h && h.photo_path && S.photoUrls[h.photo_path] ? `<img src="${esc(S.photoUrls[h.photo_path])}" alt="" style="width:180px;height:180px;object-fit:cover;border-radius:50%;border:4px solid rgba(255,255,255,.6)">` : ''}<p style="opacity:.85">Tippe, um weiterzublättern.</p>`,
    s.duties ? `<p>Du hast</p>${big(s.duties)}<p style="font-size:20px">Stalldienste gemacht.</p>${top(s.slotCount) ? `<p style="opacity:.85">Am häufigsten: ${esc(top(s.slotCount)[0])}${s.morning ? `, davon ${s.morning}× früh am Morgen` : ''}.</p>` : ''}` : '',
    s.tasks ? `<p>Du hast</p>${big(s.tasks)}<p style="font-size:20px">Aufgaben erledigt.</p>${top(s.taskCount) ? `<p style="opacity:.85">Deine Lieblingsaufgabe: ${esc(top(s.taskCount)[0])} (${top(s.taskCount)[1]}×)</p>` : ''}` : '',
    s.trainings ? `<p>${h ? esc(h.name) + ' und du' : 'Du'}: </p>${big(s.trainings)}<p style="font-size:20px">Trainingseinheiten${s.minutes ? `, zusammen ${Math.round(s.minutes / 60)} Stunden` : ''}.</p>${top(s.actCount) ? `<p style="opacity:.85">Am liebsten: ${esc(top(s.actCount)[0])}</p>` : ''}` : '',
    s.helps || joined ? `${s.helps ? `<p>Du bist</p>${big(s.helps)}<p style="font-size:20px">Mal eingesprungen, als jemand Hilfe brauchte.</p>` : ''}${joined ? `<p style="opacity:.85">Und bei ${joined} ${joined === 1 ? 'Termin' : 'Terminen'} warst du dabei.</p>` : ''}` : '',
    s.msgs ? `<p>Im Chat:</p>${big(s.msgs)}<p style="font-size:20px">Nachrichten von dir.</p><p style="opacity:.85">${s.msgs > 100 ? 'Der Stallfunk dankt!' : 'Kurz und knackig.'}</p>` : '',
    cost ? `<p>${esc(h.name)} hat dich dieses Jahr</p>${big(Math.round(cost).toLocaleString('de-DE') + ' €')}<p style="font-size:20px">gekostet.</p>${costTop ? `<p style="opacity:.85">Größter Posten: ${esc(COSTCAT[costTop[0]] || costTop[0])}. Und jeder Euro hat sich gelohnt.</p>` : ''}` : '',
    allB.length ? `<p>Deine Abzeichen</p><div style="display:flex;flex-wrap:wrap;gap:12px 6px;justify-content:center;margin:16px 0;color:#fff">${allB.map((b) => medal(b, true)).join('')}</div>` : '',
    `<div style="font-family:var(--serif);font-size:34px;line-height:1.15">Danke für dein Stalljahr ${y}!</div><p style="font-size:18px;opacity:.9;margin-top:16px">Ohne dich wäre der Stall nur halb so schön.${h ? ` ${esc(h.name)} sagt: Mehr Leckerli ${y + 1}!` : ''}</p><button class="btn" id="wrapClose" style="margin-top:20px;background:#fff;color:#2f362d">Schließen</button>`,
  ].filter(Boolean);
  const ov = document.createElement('div');
  ov.id = 'wrapOv';
  ov.style.cssText = 'position:fixed;inset:0;z-index:80;color:#fff;display:flex;flex-direction:column;padding:calc(env(safe-area-inset-top) + 14px) 22px calc(env(safe-area-inset-bottom) + 22px);transition:background .4s';
  document.body.append(ov);
  let i = 0;
  const paint = () => {
    ov.style.background = bg[i % bg.length];
    ov.innerHTML = `<div style="display:flex;gap:4px">${slides.map((_, j) => `<span style="flex:1;height:3px;border-radius:2px;background:rgba(255,255,255,${j <= i ? .95 : .3})"></span>`).join('')}</div>
      <button aria-label="Schließen" id="wrapX" style="align-self:flex-end;background:none;border:0;color:#fff;font-size:28px;min-height:44px;cursor:pointer">×</button>
      <div style="flex:1;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;font-size:17px">${slides[i]}</div>`;
    $('#wrapX', ov).onclick = (e) => { e.stopPropagation(); ov.remove(); };
    $('#wrapClose', ov)?.addEventListener('click', (e) => { e.stopPropagation(); ov.remove(); });
    if (i === slides.length - 1) celebrate('feuerwerk');
  };
  ov.onclick = (e) => { if (e.clientX < innerWidth / 3) i = Math.max(0, i - 1); else if (i < slides.length - 1) i++; else return; paint(); };
  paint();
}

/* ---------- Koppeln & Weiden ---------- */
const PKIND = { weide: 'Weide', paddock: 'Paddock', auslauf: 'Auslauf', sonstiges: 'Fläche' };
const PSTAT = { frei: 'nutzbar', ruhe: 'Ruhepause', gesperrt: 'gesperrt' };
const DT = { ganztags: 'ganztags', morgens: 'morgens', nachmittags: 'nachmittags', nachts: 'nachts' };
const usesToday = (uses, t) => uses.filter((u) => u.date_from <= t && (!u.date_to || u.date_to >= t));
ROUTES.koppeln = async () => {
  head('Koppeln & Weiden', 'Wer steht wo?');
  const t = today();
  const [pads, uses] = await Promise.all([
    run(sb.from('paddocks').select('*').order('sort').order('name')),
    run(sb.from('paddock_use').select('*').or(`date_to.is.null,date_to.gte.${t}`).order('date_from')),
  ]);
  const now = usesToday(uses, t);
  const nowhere = S.horses.filter((h) => !now.some((u) => u.horse_id === h.id));
  view.innerHTML = `<div class="card" style="margin-top:14px"><b>Heute</b>
    <div class="list" style="margin-top:6px">${S.horses.map((h) => { const us = now.filter((u) => u.horse_id === h.id); return `<div class="row"><span class="avatar sm" aria-hidden="true">${horseTilePic(h)}</span><b class="grow">${esc(h.name)}</b><span class="small ${us.length ? '' : 'muted'}">${us.length ? us.map((u) => `${esc(pads.find((p) => p.id === u.paddock_id)?.name || '')} <span class="muted">${DT[u.daytime]}</span>`).join(', ') : 'nicht eingeteilt'}</span></div>`; }).join('')}</div></div>
  ${pads.map((p) => { const here = now.filter((u) => u.paddock_id === p.id), next = uses.filter((u) => u.paddock_id === p.id && u.date_from > t);
    return `<div class="card"><div class="row spread"><h3>${esc(p.name)} <span class="tag">${PKIND[p.kind]}</span></h3><button class="tag ${p.status === 'frei' ? 'ok' : 'warn'}" data-pstat="${p.id}" style="border:0;cursor:pointer">${PSTAT[p.status]}</button></div>
      ${p.status_note ? `<p class="small" style="margin:6px 0 0">${esc(p.status_note)}</p>` : ''}
      <div class="list" style="margin-top:6px">${here.map((u) => `<div class="row"><span class="grow"><b>${esc(horse(u.horse_id)?.name || '')}</b> <span class="small muted">${DT[u.daytime]}${u.date_to ? ` · bis ${fmtDay(u.date_to)}` : ''}${u.note ? ` · ${esc(u.note)}` : ''}</span></span><button class="btn ghost sm" data-uend="${u.id}">runter</button></div>`).join('') || '<p class="empty">Gerade kein Pferd hier.</p>'}
        ${next.map((u) => `<div class="small muted">ab ${fmtDay(u.date_from)}: ${esc(horse(u.horse_id)?.name || '')} (${DT[u.daytime]})${u.note ? ` · ${esc(u.note)}` : ''} <a href="#" data-udel="${u.id}">löschen</a></div>`).join('')}</div>
      <div class="row wrap" style="margin-top:10px"><button class="btn light sm" data-padd="${p.id}" ${p.status === 'gesperrt' ? 'disabled' : ''}>Pferde einteilen</button>${isAdmin() ? `<button class="btn ghost sm" data-pedit="${p.id}">Bearbeiten</button>` : ''}</div></div>`; }).join('') || '<p class="empty">Noch keine Koppeln angelegt.</p>'}
  ${isAdmin() ? '<button class="btn ghost block" id="padNew">Koppel / Weide anlegen</button>' : ''}
  ${nowhere.length && pads.length ? `<p class="hint">Ohne Koppel heute: ${esc(nowhere.map((h) => h.name).join(', '))}</p>` : ''}`;
  $$('[data-padd]').forEach((b) => (b.onclick = () => paddockUseForm(pads.find((p) => p.id === b.dataset.padd))));
  $$('[data-pstat]').forEach((b) => (b.onclick = () => paddockStatusForm(pads.find((p) => p.id === b.dataset.pstat))));
  $$('[data-pedit]').forEach((b) => (b.onclick = () => paddockForm(pads.find((p) => p.id === b.dataset.pedit))));
  $('#padNew')?.addEventListener('click', () => paddockForm());
  $$('[data-uend]').forEach((b) => (b.onclick = async () => {
    const u = uses.find((x) => x.id === b.dataset.uend);
    if (u.date_from >= t) await run(sb.from('paddock_use').delete().eq('id', u.id));
    else await run(sb.from('paddock_use').update({ date_to: addDays(t, -1) }).eq('id', u.id));
    toast(`${horse(u.horse_id)?.name || 'Pferd'} ist ausgetragen.`); rerender();
  }));
  $$('[data-udel]').forEach((a) => (a.onclick = async (e) => { e.preventDefault(); await run(sb.from('paddock_use').delete().eq('id', a.dataset.udel)); rerender(); }));
};
function paddockForm(p) {
  const editing = !!p; p = p || { name: '', kind: 'weide' };
  sheet(editing ? p.name : 'Neue Koppel / Weide', `<form id="pf3"><div class="field"><label for="pn3">Name</label><input id="pn3" name="name" required value="${esc(p.name)}" placeholder="z. B. Große Weide, Paddock hinten"></div>
    <div class="field"><label for="pk3">Art</label><select id="pk3" name="kind">${Object.entries(PKIND).map(([k, v]) => `<option value="${k}" ${p.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <button class="btn block big">Speichern</button>${editing ? '<button type="button" class="btn ghost block" id="pdel3" style="margin-top:8px">Löschen</button>' : ''}</form>`, (r, close) => {
    $('#pf3', r).onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); const row = { name: f.name.trim(), kind: f.kind };
      if (editing) await run(sb.from('paddocks').update(row).eq('id', p.id)); else await run(sb.from('paddocks').insert(row)); close(); rerender(); };
    $('#pdel3', r)?.addEventListener('click', () => { close(); confirmSheet(`„${p.name}“ mit allen Einteilungen löschen?`, 'Löschen', async () => { await run(sb.from('paddocks').delete().eq('id', p.id)); rerender(); }); });
  });
}
function paddockStatusForm(p) {
  sheet(p.name, `<form id="ps3"><div class="chips">${Object.entries(PSTAT).map(([k, v]) => `<label class="chip"><input type="radio" name="status" value="${k}" ${p.status === k ? 'checked' : ''} style="width:16px;height:16px"> ${v}</label>`).join('')}</div>
    <div class="field" style="margin-top:12px"><label for="psn">Hinweis</label><input id="psn" name="status_note" value="${esc(p.status_note || '')}" placeholder="z. B. nass, nachgesät, Zaun kaputt"></div>
    <button class="btn block big">Speichern</button></form>`, (r, close) => {
    $('#ps3', r).onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); await run(sb.from('paddocks').update({ status: f.status, status_note: f.status_note.trim() || null }).eq('id', p.id)); close(); rerender(); };
  });
}
function paddockUseForm(p) {
  sheet(`${p.name}: Pferde einteilen`, `<form id="pu3"><div class="field"><label>Welche Pferde?</label><div class="chips" style="flex-wrap:wrap">${S.horses.map((h) => `<label class="chip"><input type="checkbox" name="horse" value="${h.id}" style="width:16px;height:16px"> ${esc(h.name)}</label>`).join('')}</div></div>
    <div class="field"><label>Wann am Tag?</label><div class="chips" style="flex-wrap:wrap">${Object.entries(DT).map(([k, v], i) => `<label class="chip"><input type="radio" name="daytime" value="${k}" ${i === 0 ? 'checked' : ''} style="width:16px;height:16px"> ${v}</label>`).join('')}</div></div>
    <div class="grid2"><div class="field"><label for="puf">Ab</label><input id="puf" name="date_from" type="date" value="${today()}"></div><div class="field"><label for="put">Bis (leer = bis auf Weiteres)</label><input id="put" name="date_to" type="date"></div></div>
    <div class="field"><label for="pun">Notiz</label><input id="pun" name="note" placeholder="z. B. Anweiden 30 Minuten, mit Fressbremse"></div>
    <button class="btn block big">Einteilen</button></form>`, (r, close) => {
    $('#pu3', r).onsubmit = async (e) => {
      e.preventDefault(); const f = formData(e.target); const hs = $$('[name=horse]:checked', r).map((c) => c.value);
      if (!hs.length) return toast('Bitte mindestens ein Pferd wählen.', true);
      if (f.date_to && f.date_to < f.date_from) return toast('„Bis“ liegt vor „Ab“.', true);
      await run(sb.from('paddock_use').insert(hs.map((horse_id) => ({ paddock_id: p.id, horse_id, daytime: f.daytime, date_from: f.date_from || today(), date_to: f.date_to || null, note: f.note.trim() || null }))));
      close(); toast('Eingeteilt.'); rerender();
    };
  });
}
async function renderHorseKoppel(h) {
  const el = $('#hKoppel'); if (!el) return;
  const t = today();
  const [uses, pads] = await Promise.all([sb.from('paddock_use').select('*').eq('horse_id', h.id).or(`date_to.is.null,date_to.gte.${t}`).order('date_from'), sb.from('paddocks').select('id, name, status').order('sort').order('name')]);
  if (!el.isConnected) return;
  const P = pads.data || [], all = uses.data || [];
  const pn = (u) => esc(P.find((p) => p.id === u.paddock_id)?.name || 'Koppel');
  const now = all.filter((u) => u.date_from <= t), later = all.filter((u) => u.date_from > t);
  const canEdit = !isGuest();
  const line = (u, soon) => `<div class="row" style="gap:8px;margin-top:4px"><span class="grow">${soon ? `Ab ${fmtDay(u.date_from)}: ` : 'Koppel heute: '}<b>${pn(u)}</b> <span class="muted">${DT[u.daytime]}${u.date_to ? ` · bis ${fmtDay(u.date_to)}` : ''}${u.note ? ' · ' + esc(u.note) : ''}</span></span>${canEdit ? `<button class="btn sm light" data-kend="${u.id}">${soon ? 'Löschen' : 'Beenden'}</button>` : ''}</div>`;
  el.innerHTML = now.map((u) => line(u, false)).join('') + later.map((u) => line(u, true)).join('')
    + (canEdit && P.length ? `<button class="btn sm light" id="kAdd" style="margin-top:8px">Koppel eintragen</button>` : '')
    + (canEdit && !P.length ? `<p class="hint">Noch keine Koppeln angelegt. Das geht unter Mehr → Koppeln.</p>` : '');
  $('#kAdd', el)?.addEventListener('click', () => horseKoppelForm(h, P));
  $$('[data-kend]', el).forEach((b) => (b.onclick = async () => {
    const u = all.find((x) => x.id === b.dataset.kend);
    if (u.date_from >= t) await run(sb.from('paddock_use').delete().eq('id', u.id));
    else await run(sb.from('paddock_use').update({ date_to: addDays(t, -1) }).eq('id', u.id));
    toast(u.date_from >= t ? 'Gelöscht.' : 'Beendet.'); renderHorseKoppel(h);
  }));
}
function horseKoppelForm(h, P) {
  sheet(`${h.name}: Koppel eintragen`, `<form id="hk3"><div class="field"><label>Welche Koppel?</label><div class="chips" style="flex-wrap:wrap">${P.map((p, i) => `<label class="chip"><input type="radio" name="paddock" value="${p.id}" ${i === 0 ? 'checked' : ''} style="width:16px;height:16px"> ${esc(p.name)}${p.status && p.status !== 'frei' ? ` <span class="tag warn">${p.status === 'ruhe' ? 'Ruhephase' : 'gesperrt'}</span>` : ''}</label>`).join('')}</div></div>
    <div class="field"><label>Wann am Tag?</label><div class="chips" style="flex-wrap:wrap">${Object.entries(DT).map(([k, v], i) => `<label class="chip"><input type="radio" name="daytime" value="${k}" ${i === 0 ? 'checked' : ''} style="width:16px;height:16px"> ${v}</label>`).join('')}</div></div>
    <div class="field"><label>Wie lange?</label><div class="chips" style="flex-wrap:wrap"><label class="chip"><input type="radio" name="dur" value="heute" checked style="width:16px;height:16px"> Nur heute</label><label class="chip"><input type="radio" name="dur" value="offen" style="width:16px;height:16px"> Bis auf Weiteres</label><label class="chip"><input type="radio" name="dur" value="frei" style="width:16px;height:16px"> Zeitraum wählen</label></div></div>
    <div class="grid2" id="hkDates" hidden><div class="field"><label for="hkf">Ab</label><input id="hkf" name="date_from" type="date" value="${today()}"></div><div class="field"><label for="hkt">Bis</label><input id="hkt" name="date_to" type="date"></div></div>
    <div class="field"><label for="hkn">Notiz</label><input id="hkn" name="note" placeholder="z. B. mit Fabius, Fressbremse, 2 Stunden"></div>
    <button class="btn block big">Eintragen</button></form>`, (r, close) => {
    $$('[name=dur]', r).forEach((x) => (x.onchange = () => ($('#hkDates', r).hidden = $('[name=dur]:checked', r).value !== 'frei')));
    $('#hk3', r).onsubmit = async (e) => {
      e.preventDefault(); const f = formData(e.target); const d = $('[name=dur]:checked', r).value;
      const from = d === 'frei' ? (f.date_from || today()) : today();
      const to = d === 'heute' ? today() : d === 'frei' ? (f.date_to || null) : null;
      if (to && to < from) return toast('„Bis“ liegt vor „Ab“.', true);
      await run(sb.from('paddock_use').insert({ paddock_id: $('[name=paddock]:checked', r).value, horse_id: h.id, daytime: $('[name=daytime]:checked', r).value, date_from: from, date_to: to, note: f.note.trim() || null }));
      close(); toast('Eingetragen.'); renderHorseKoppel(h);
    };
  });
}

/* ---------- Gewicht ---------- */
const WMETH = { waage: 'Waage', massband: 'Maßband', geschaetzt: 'geschätzt' };
const kgFmt = (v) => (+v).toLocaleString('de-DE', { maximumFractionDigits: 1 });
function weightChart(ws) {
  const pts = ws.slice(0, 12).reverse();
  if (pts.length < 2) return '';
  const W = 320, H = 90, P = 10, vals = pts.map((w) => +w.kg);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 10) { const m = (hi + lo) / 2; lo = m - 5; hi = m + 5; }
  const t0 = parse(pts[0].date).getTime(), t1 = parse(pts[pts.length - 1].date).getTime() || t0 + 1;
  const xy = pts.map((w) => [P + ((parse(w.date).getTime() - t0) / Math.max(1, t1 - t0)) * (W - 2 * P), P + (1 - (+w.kg - lo) / (hi - lo)) * (H - 2 * P)]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Gewichtsverlauf" style="width:100%;height:auto;margin-top:10px;overflow:visible">
    <path d="${line} L${xy[xy.length - 1][0].toFixed(1)},${H} L${xy[0][0].toFixed(1)},${H} Z" fill="var(--sage)" opacity=".18"/>
    <path d="${line}" fill="none" stroke="var(--green)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
    ${xy.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="var(--card)" stroke="var(--green)" stroke-width="2"/>`).join('')}
  </svg><div class="row spread tiny muted"><span>${fmtDay(pts[0].date)}</span><span>${fmtDay(pts[pts.length - 1].date)}</span></div>`;
}
async function renderWeight(h, canLog) {
  const box = $('#hWeight'); if (!box) return;
  const ws = await run(sb.from('horse_weights').select('*').eq('horse_id', h.id).order('date', { ascending: false }).order('created_at', { ascending: false }).limit(200));
  if (!box.isConnected) return;
  const last = ws[0], prev = ws[1];
  const diff = last && prev ? +last.kg - +prev.kg : null;
  const canDel = (w) => !isGuest() || w.author_id === me.id;
  const row = (w) => `<div class="row" style="gap:8px"><span class="grow"><b>${kgFmt(w.kg)} kg</b> <span class="muted small">${fmtDay(w.date)} · ${WMETH[w.method]}${w.note ? ' · ' + esc(w.note) : ''}</span></span>${canDel(w) ? `<button class="btn sm light" data-wdel="${w.id}" aria-label="Eintrag löschen">Löschen</button>` : ''}</div>`;
  box.innerHTML = `<div class="sectionhead"><h2>Gewicht</h2>${canLog ? '<a href="#" id="wAdd">Gewicht eintragen</a>' : ''}</div>
  <div class="card">${last ? `<div class="row" style="align-items:baseline;gap:10px;flex-wrap:wrap"><span style="font-family:var(--serif);font-size:34px;line-height:1">${kgFmt(last.kg)} kg</span>
      <span class="small muted">${fmtDay(last.date)} · ${WMETH[last.method]}</span>
      ${diff != null ? `<span class="tag">${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${kgFmt(Math.abs(diff))} kg seit ${fmtDay(prev.date)}</span>` : ''}</div>
    ${weightChart(ws)}
    <div class="list" style="margin-top:8px">${ws.slice(0, 5).map(row).join('')}</div>
    ${ws.length > 5 ? `<details style="margin-top:4px"><summary class="small">Ältere Einträge (${ws.length - 5})</summary><div class="list">${ws.slice(5).map(row).join('')}</div></details>` : ''}`
    : `<p class="empty" style="margin:0">Noch kein Gewicht eingetragen.</p>${canLog ? '<button class="btn light sm" id="wAdd2" style="margin-top:10px">Gewicht eintragen</button>' : ''}`}</div>`;
  const open = (e) => { e?.preventDefault(); weightForm(h, last, canLog); };
  $('#wAdd', box)?.addEventListener('click', open);
  $('#wAdd2', box)?.addEventListener('click', open);
  $$('[data-wdel]', box).forEach((b) => (b.onclick = () => confirmSheet('Diesen Gewichtseintrag löschen?', 'Löschen', async () => { await run(sb.from('horse_weights').delete().eq('id', b.dataset.wdel)); renderWeight(h, canLog); })));
}
function weightForm(h, last, canLog) {
  sheet(`${h.name}: Gewicht eintragen`, `<form id="wf3">
    <div class="grid2"><div class="field"><label for="wfd">Datum</label><input id="wfd" name="date" type="date" value="${today()}" max="${today()}" required></div>
    <div class="field"><label for="wfk">Gewicht in kg</label><input id="wfk" name="kg" inputmode="decimal" placeholder="${last ? kgFmt(last.kg) : 'z. B. 520'}" required></div></div>
    <div class="field"><label>Wie ermittelt?</label><div class="chips" style="flex-wrap:wrap">${Object.entries(WMETH).map(([k, v], i) => `<label class="chip"><input type="radio" name="method" value="${k}" ${i === 0 ? 'checked' : ''} style="width:16px;height:16px"> ${v}</label>`).join('')}</div></div>
    <div id="wfMb" hidden class="card soft" style="margin-bottom:12px"><p class="small" style="margin:0 0 8px">Mit dem Maßband ausrechnen (Faustformel):</p>
      <div class="grid2"><div class="field" style="margin:0"><label for="wfu">Brustumfang (cm)</label><input id="wfu" inputmode="decimal" placeholder="z. B. 190"></div>
      <div class="field" style="margin:0"><label for="wfl">Rumpflänge (cm)</label><input id="wfl" inputmode="decimal" placeholder="z. B. 160"></div></div>
      <p class="hint" style="margin-bottom:0">Brustumfang direkt hinter dem Widerrist messen, Rumpflänge vom Buggelenk bis zum Sitzbeinhöcker.</p></div>
    <div class="field"><label for="wfn">Notiz</label><input id="wfn" name="note" maxlength="300" placeholder="z. B. nach dem Winter, mit Decke gewogen"></div>
    <button class="btn block big">Speichern</button></form>`, (r, close) => {
    const num = (v) => parseFloat(String(v).replace(',', '.'));
    const calc = () => { const u = num($('#wfu', r).value), l = num($('#wfl', r).value); if (u > 0 && l > 0) $('#wfk', r).value = kgFmt(Math.round((u * u * l) / 11880)); };
    $$('[name=method]', r).forEach((x) => (x.onchange = () => ($('#wfMb', r).hidden = $('[name=method]:checked', r).value !== 'massband')));
    $('#wfu', r).oninput = calc; $('#wfl', r).oninput = calc;
    $('#wf3', r).onsubmit = async (e) => {
      e.preventDefault(); const f = formData(e.target); const kg = num(f.kg);
      if (!(kg >= 30 && kg <= 1500)) return toast('Bitte ein Gewicht zwischen 30 und 1500 kg eingeben.', true);
      await run(sb.from('horse_weights').insert({ horse_id: h.id, date: f.date || today(), kg: Math.round(kg * 10) / 10, method: $('[name=method]:checked', r).value, note: f.note.trim() || null }));
      close(); toast('Gewicht gespeichert.'); renderWeight(h, canLog);
    };
  });
}

/* ---------- Vorräte ---------- */
async function renderSupplies() {
  const box = $('#supBox'); if (!box) return;
  const sup = await run(sb.from('supplies').select('*').order('sort').order('name'));
  const t = today();
  box.innerHTML = `<div class="card"><div class="row spread"><h3>Vorräte</h3>${isAdmin() ? '<a href="#" id="supNew" class="small">Hinzufügen</a>' : ''}</div>
    <p class="small muted" style="margin:4px 0 8px">Schätzt einfach, wie lange es noch reicht. Die App erinnert alle rechtzeitig.</p>
    <div class="list">${sup.map((x) => { const d = x.lasts_until ? daysBetween(t, x.lasts_until) : null; const warn = d != null && d <= x.remind_days;
      return `<div class="row"><div class="grow"><b>${esc(x.name)}</b><div class="small ${warn ? '' : 'muted'}" ${warn ? 'style="color:var(--warn);font-weight:600"' : ''}>${d == null ? 'keine Schätzung' : d < 0 ? `aufgebraucht seit ${fmtDay(x.lasts_until)}?` : d === 0 ? 'reicht nur noch heute' : `reicht noch ca. ${d < 14 ? `${d} Tage` : `${Math.round(d / 7)} Wochen`} (bis ${fmtDay(x.lasts_until)})`}</div>
        ${x.updated_at && x.lasts_until ? `<div class="tiny muted">geschätzt von ${esc(pname(x.updated_by))}, ${fmtDay(dayOfTs(x.updated_at))}${x.note ? ' · ' + esc(x.note) : ''}</div>` : ''}</div><button class="btn light sm" data-sup="${x.id}">Schätzen</button></div>`; }).join('') || '<p class="empty">Keine Vorräte angelegt.</p>'}</div></div>`;
  $$('[data-sup]', box).forEach((b) => (b.onclick = () => supplyForm(sup.find((x) => x.id === b.dataset.sup))));
  $('#supNew')?.addEventListener('click', (e) => { e.preventDefault(); sheet('Vorrat hinzufügen', `<form id="sn4"><div class="field"><label for="sn5">Name</label><input id="sn5" name="name" required placeholder="z. B. Kraftfutter Gemeinschaft"></div><button class="btn block big">Hinzufügen</button></form>`, (r, close) => {
    $('#sn4', r).onsubmit = async (ev) => { ev.preventDefault(); await run(sb.from('supplies').insert({ name: formData(ev.target).name.trim(), sort: sup.length + 1 })); close(); renderSupplies(); };
  }); });
}
function supplyForm(x) {
  const opts = [['1 Woche', 7], ['2 Wochen', 14], ['3 Wochen', 21], ['1 Monat', 30], ['6 Wochen', 42], ['2 Monate', 60], ['3 Monate', 91]];
  sheet(`${x.name}: Wie lange reicht es noch?`, `<form id="sf4"><div class="chips" style="flex-wrap:wrap">${opts.map(([l, d]) => `<button type="button" class="chip" data-d="${d}">${l}</button>`).join('')}</div>
    <div class="field" style="margin-top:12px"><label for="su1">Reicht ungefähr bis</label><input id="su1" name="lasts_until" type="date" value="${esc(x.lasts_until || '')}"></div>
    <div class="field"><label for="su2">Erinnern</label><select id="su2" name="remind_days">${[[3, '3 Tage vorher'], [7, '1 Woche vorher'], [14, '2 Wochen vorher'], [21, '3 Wochen vorher']].map(([d, l]) => `<option value="${d}" ${x.remind_days === d ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="field"><label for="su3">Notiz</label><input id="su3" name="note" value="${esc(x.note || '')}" placeholder="z. B. noch 4 Rundballen in der Scheune"></div>
    <button class="btn block big">Speichern</button>${x.lasts_until ? '<button type="button" class="btn ghost block" id="su4" style="margin-top:8px">Schätzung löschen</button>' : ''}
    <p class="hint">Alle bekommen um 18 Uhr eine Erinnerung, wenn es so weit ist, und noch einmal am letzten Tag.</p></form>`, (r, close) => {
    $$('[data-d]', r).forEach((b) => (b.onclick = () => { $('#su1', r).value = addDays(today(), +b.dataset.d); $$('[data-d]', r).forEach((y) => y.classList.toggle('on', y === b)); }));
    const save = async (row) => { await run(sb.from('supplies').update({ ...row, updated_by: me.id, updated_at: new Date().toISOString() }).eq('id', x.id)); close(); toast('Gespeichert.'); renderSupplies(); };
    $('#sf4', r).onsubmit = (e) => { e.preventDefault(); const f = formData(e.target); if (!f.lasts_until) return toast('Bitte eine Dauer wählen.', true); save({ lasts_until: f.lasts_until, remind_days: +f.remind_days, note: f.note.trim() || null }); };
    $('#su4', r)?.addEventListener('click', () => save({ lasts_until: null, note: null }));
  });
}

/* ---------- Dokumente je Pferd ---------- */
const DKIND = { equidenpass: 'Equidenpass', impfpass: 'Impfpass', versicherung: 'Versicherung', roentgen: 'Röntgen / Befund', befund: 'Tierarzt-Bericht', kaufvertrag: 'Kaufvertrag', sonstiges: 'Sonstiges' };
async function renderDocs(h) {
  const box = $('#docBox'); if (!box) return;
  const canDoc = isAdmin() || h.owner_id === me.id;
  const docs = await run(sb.from('horse_docs').select('*').eq('horse_id', h.id).order('created_at', { ascending: false }));
  if (!canDoc && !docs.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="sectionhead"><h2>Dokumente</h2>${canDoc ? '<a href="#" id="docAdd">Hinzufügen</a>' : ''}</div>
  <div class="card">${docs.length ? `<div class="list">${docs.map((d) => `<div class="row"><button class="grow" data-dopen="${d.id}" style="background:none;border:0;text-align:left;cursor:pointer;padding:0;color:inherit"><b>${esc(d.title)}</b><div class="small muted">${esc(DKIND[d.kind])} · ${d.mime === 'application/pdf' ? 'PDF' : 'Bild'}${d.size ? ` · ${Math.max(1, Math.round(d.size / 1024))} KB` : ''}${d.shared ? ' · für alle sichtbar' : ' · nur für dich'}</div></button>${canDoc ? `<button class="btn ghost sm" data-ddel2="${d.id}" aria-label="Löschen">×</button>` : ''}</div>`).join('')}</div>`
    : '<p class="empty">Hier kannst du Equidenpass, Impfpass, Versicherungsschein oder Befunde ablegen, als Foto oder PDF.</p>'}</div>`;
  $('#docAdd')?.addEventListener('click', (e) => { e.preventDefault(); docForm(h); });
  $$('[data-dopen]', box).forEach((b) => (b.onclick = async () => {
    const d = docs.find((x) => x.id === b.dataset.dopen);
    const { data, error } = await sb.storage.from('dokumente').createSignedUrl(d.path, 600);
    if (error) return toast('Das Dokument konnte nicht geöffnet werden.', true);
    window.open(data.signedUrl, '_blank', 'noopener');
  }));
  $$('[data-ddel2]', box).forEach((b) => (b.onclick = () => confirmSheet('Dokument löschen?', 'Löschen', async () => {
    const d = docs.find((x) => x.id === b.dataset.ddel2);
    await sb.storage.from('dokumente').remove([d.path]); await run(sb.from('horse_docs').delete().eq('id', d.id)); renderDocs(h);
  })));
}
function docForm(h) {
  sheet(`Dokument für ${h.name}`, `<form id="df4"><label class="btn light block" for="dfile" id="dfl">Datei oder Foto auswählen</label><input type="file" id="dfile" accept="application/pdf,image/*" hidden>
    <div class="field" style="margin-top:12px"><label for="dt4">Titel</label><input id="dt4" name="title" required placeholder="z. B. Impfpass 2026"></div>
    <div class="field"><label for="dk4">Art</label><select id="dk4" name="kind">${Object.entries(DKIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
    <label class="check"><input type="checkbox" name="shared"> Für alle im Stall sichtbar (z. B. für den Notfall)</label>
    <button class="btn block big" style="margin-top:10px">Hochladen</button><p class="hint">PDF oder Foto, bis 10 MB. Ohne Häkchen sieht nur ihr als Besitzerin und die Admin das Dokument.</p></form>`, (r, close) => {
    let file = null;
    $('#dfile', r).onchange = (e) => { file = e.target.files[0]; if (file) { $('#dfl', r).textContent = file.name; if (!$('#dt4', r).value) $('#dt4', r).value = file.name.replace(/\.[^.]+$/, ''); } };
    $('#df4', r).onsubmit = async (e) => {
      e.preventDefault(); const f = formData(e.target);
      if (!file) return toast('Bitte eine Datei auswählen.', true);
      let blob = file, mime = file.type || 'application/pdf';
      if (mime.startsWith('image/') && file.size > 1500000) {
        const img = await createImageBitmap(file).catch(() => null);
        if (img) { const sc = Math.min(1, 2200 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85)); mime = 'image/jpeg'; }
      }
      if (blob.size > 10485760) return toast('Die Datei ist größer als 10 MB.', true);
      const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg';
      const path = `${h.id}/${Date.now()}.${ext}`;
      toast('Wird hochgeladen …');
      await run(sb.storage.from('dokumente').upload(path, blob, { contentType: mime }));
      await run(sb.from('horse_docs').insert({ horse_id: h.id, title: f.title.trim(), kind: f.kind, path, mime, size: blob.size, shared: !!f.shared }));
      close(); toast('Dokument gespeichert.'); renderDocs(h);
    };
  });
}

/* ---------- Wunschliste ---------- */
ROUTES.wuensche = async () => {
  head('Wunschliste', 'Was der Stall braucht');
  const ws = await run(sb.from('wishes').select('*').order('status').order('created_at', { ascending: false }));
  const prio = { dringend: 0, normal: 1, irgendwann: 2 };
  const open = ws.filter((w) => w.status === 'offen').sort((a, b) => prio[a.priority] - prio[b.priority]);
  const done = ws.filter((w) => w.status === 'erledigt').slice(0, 15);
  const row = (w) => `<div class="row top"><div class="grow"><b ${w.status === 'erledigt' ? 'style="text-decoration:line-through;color:var(--muted)"' : ''}>${esc(w.title)}</b> ${w.priority !== 'normal' && w.status === 'offen' ? `<span class="tag ${w.priority === 'dringend' ? 'warn' : ''}">${w.priority}</span>` : ''}
    ${w.notes ? `<div class="small">${esc(w.notes)}</div>` : ''}<div class="tiny muted">${esc(pname(w.created_by))} · ${fmtDay(dayOfTs(w.created_at))}</div></div>
    ${isAdmin() || w.created_by === me.id ? `<button class="btn ${w.status === 'offen' ? 'light' : 'ghost'} sm" data-wdone="${w.id}" data-s="${w.status}">${w.status === 'offen' ? 'Erledigt' : 'Wieder offen'}</button><button class="btn ghost sm" data-wdel="${w.id}" aria-label="Löschen">×</button>` : ''}</div>`;
  view.innerHTML = `<form id="wf" class="card" style="margin-top:14px"><div class="field"><label for="wt">Was fehlt oder wäre schön?</label><input id="wt" name="title" required placeholder="z. B. neue Heunetze, Licht in der Sattelkammer"></div>
    <div class="grid2"><select name="priority" aria-label="Wie wichtig"><option value="normal">normal</option><option value="dringend">dringend</option><option value="irgendwann">irgendwann</option></select><button class="btn">Hinzufügen</button></div>
    <input name="notes" placeholder="Notiz, Link oder Preis (optional)" style="margin-top:10px" aria-label="Notiz"></form>
    <div class="card"><div class="list">${open.map(row).join('') || '<p class="empty">Keine offenen Wünsche.</p>'}</div></div>
    ${done.length ? `<h2>Erledigt</h2><div class="card"><div class="list">${done.map(row).join('')}</div></div>` : ''}`;
  $('#wf').onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); await run(sb.from('wishes').insert({ title: f.title.trim(), priority: f.priority, notes: f.notes.trim() || null })); rerender(); };
  $$('[data-wdone]').forEach((b) => (b.onclick = async () => { await run(sb.from('wishes').update({ status: b.dataset.s === 'offen' ? 'erledigt' : 'offen' }).eq('id', b.dataset.wdone)); rerender(); }));
  $$('[data-wdel]').forEach((b) => (b.onclick = () => confirmSheet('Wunsch löschen?', 'Löschen', async () => { await run(sb.from('wishes').delete().eq('id', b.dataset.wdel)); rerender(); })));
};

/* ---------- Hof ---------- */
let rentMonth = null;
ROUTES.hof = async () => {
  head('Hof', 'Miete, Futter, Mist und To-dos');
  if (!rentMonth) rentMonth = today().slice(0, 7);
  const [log, tasks, rent] = await Promise.all([
    run(sb.from('hof_log').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }).limit(100)),
    run(sb.from('tasks').select('*, task_assignees(user_id, permanent)').eq('category', 'hof').eq('status', 'offen').order('due_date', { nullsFirst: false })),
    run(sb.from('rent_payments').select('*').eq('month', rentMonth)),
  ]);
  taskCache = tasks;
  const rm = parse(rentMonth + '-01');
  const rentBox = isAdmin() ? `<div class="card"><div class="row spread"><button class="btn ghost sm" id="rPrev" aria-label="Voriger Monat">‹</button><h3>Stallmiete ${MON[rm.getMonth()]}</h3><button class="btn ghost sm" id="rNext" aria-label="Nächster Monat">›</button></div>
    <p class="small muted">${rent.length} von ${active().length} bezahlt. Wer abgehakt ist, bekommt keine Erinnerung. Die kommt 2 Tage vor Monatsende um 18 Uhr.</p>
    ${active().map((p) => { const r = rent.find((x) => x.user_id === p.id); return `<label class="check"><input type="checkbox" data-rent="${p.id}" ${r ? 'checked' : ''}> <span class="grow">${esc(p.display_name)}</span>${r ? `<span class="tiny muted">${fmtDay(dayOfTs(r.paid_at))}</span>` : ''}</label>`; }).join('')}</div>`
    : `<div class="card"><h3>Stallmiete ${MON[rm.getMonth()]}</h3><p class="small" style="margin:6px 0 0">${rent.some((x) => x.user_id === me.id) ? 'Bei dir als bezahlt eingetragen. Danke!' : 'Noch nicht als bezahlt eingetragen.'}</p></div>`;
  const stat = (kind) => {
    const xs = log.filter((x) => x.kind === kind);
    if (!xs.length) return { last: null };
    const gaps = xs.slice(0, 6).map((x, i, a) => (i ? daysBetween(x.date, a[i - 1].date) : null)).filter((g) => g > 0);
    const avg = gaps.length ? Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length) : null;
    return { last: xs[0], avg, next: avg ? addDays(xs[0].date, avg) : null };
  };
  const F = stat('futter'), M = stat('mist');
  const box = (title, s, kind) => `<div class="card"><div class="row spread"><h3>${title}</h3><button class="btn sm" data-add="${kind}">Eintragen</button></div>
    ${s.last ? `<p style="margin:8px 0 0"><b>${ago(s.last.date)}</b> <span class="muted">(${fmtDay(s.last.date)})</span><br><span class="small">${esc([s.last.title, s.last.amount, s.last.supplier].filter(Boolean).join(' · '))}${s.last.cost ? ` · ${(+s.last.cost).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })}` : ''}</span></p>
    ${s.avg ? `<p class="small muted" style="margin:6px 0 0">Im Schnitt alle ${s.avg} Tage. Nächstes Mal etwa ${fmtDay(s.next, 1)}${s.next < today() ? ' <b style="color:var(--warn)">(überfällig)</b>' : ''}.</p>` : ''}` : '<p class="empty">Noch nichts eingetragen.</p>'}</div>`;
  view.innerHTML = `<div style="margin-top:14px"><div id="supBox"></div>${rentBox}${box('Futterbestellung', F, 'futter')}${box('Mistabholung', M, 'mist')}</div>
    <div class="sectionhead"><h2>Hof-To-dos</h2><a href="#" id="hofTask">Neu</a></div>
    <div class="card"><div class="list">${tasks.map(taskRow).join('') || '<p class="empty">Keine offenen Hof-Aufgaben.</p>'}</div></div>
    <h2>Verlauf</h2><div class="card"><div class="list">${log.slice(0, 30).map((x) => `<div class="row top"><span class="tag">${{ futter: 'Futter', mist: 'Mist', sonstiges: 'Sonstiges' }[x.kind]}</span><div class="grow"><b>${esc(x.title)}</b>${x.amount ? ` · ${esc(x.amount)}` : ''}<div class="small muted">${fmtDay(x.date)}${x.supplier ? ' · ' + esc(x.supplier) : ''}${x.cost ? ' · ' + (+x.cost).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }) : ''}</div>${x.notes ? `<div class="small">${esc(x.notes)}</div>` : ''}</div>${isAdmin() || x.created_by === me.id ? `<button class="btn ghost sm" data-hdel="${x.id}" aria-label="Löschen">×</button>` : ''}</div>`).join('') || '<p class="empty">Noch leer.</p>'}</div></div>
    <button class="btn ghost block" data-add="sonstiges">Sonstiges eintragen (z. B. Reparatur)</button>`;
  bindTasks(view); renderSupplies();
  $('#rPrev')?.addEventListener('click', () => { rentMonth = iso(new Date(rm.getFullYear(), rm.getMonth() - 1, 1)).slice(0, 7); rerender(); });
  $('#rNext')?.addEventListener('click', () => { rentMonth = iso(new Date(rm.getFullYear(), rm.getMonth() + 1, 1)).slice(0, 7); rerender(); });
  $$('[data-rent]').forEach((c) => (c.onchange = async () => {
    if (c.checked) await run(sb.from('rent_payments').insert({ month: rentMonth, user_id: c.dataset.rent }));
    else await run(sb.from('rent_payments').delete().eq('month', rentMonth).eq('user_id', c.dataset.rent));
    rerender();
  }));
  $('#hofTask')?.addEventListener('click', (e) => { e.preventDefault(); taskForm(null, { category: 'hof' }); });
  $$('[data-add]').forEach((b) => (b.onclick = () => hofForm(b.dataset.add)));
  $$('[data-hdel]').forEach((b) => (b.onclick = () => confirmSheet('Eintrag löschen?', 'Löschen', async () => { await run(sb.from('hof_log').delete().eq('id', b.dataset.hdel)); rerender(); })));
};
function hofForm(kind) {
  const futter = kind === 'futter', mist = kind === 'mist';
  sheet(futter ? 'Futter bestellt' : mist ? 'Mist abgeholt' : 'Hof-Eintrag', `<form id="hof">
    <div class="field"><label for="hda">Datum</label><input id="hda" type="date" name="date" value="${today()}"></div>
    <div class="field"><label for="hti">${futter ? 'Was?' : 'Titel'}</label>${futter ? `<select id="hti" name="title">${['Heu', 'Stroh', 'Heu und Stroh', 'Kraftfutter', 'Mineralfutter', 'Einstreu', 'Sonstiges'].map((x) => `<option>${x}</option>`).join('')}</select>` : `<input id="hti" name="title" required value="${mist ? 'Mist abgeholt' : ''}">`}</div>
    ${!mist ? `<div class="grid2"><div class="field"><label for="ham">Menge</label><input id="ham" name="amount" placeholder="${futter ? 'z. B. 20 Rundballen' : ''}"></div><div class="field"><label for="hco">Kosten €</label><input id="hco" name="cost" inputmode="decimal"></div></div>` : ''}
    <div class="field"><label for="hsu">${futter ? 'Lieferant' : mist ? 'Wer hat abgeholt?' : 'Firma / Person'}</label><input id="hsu" name="supplier"></div>
    <div class="field"><label for="hno2">Notiz</label><input id="hno2" name="notes"></div>
    <button class="btn block big">Speichern</button></form>`, (r, close) => {
    $('#hof', r).onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      await run(sb.from('hof_log').insert({ kind, date: f.date || today(), title: f.title.trim(), amount: f.amount?.trim() || null, cost: num(f.cost), supplier: f.supplier.trim() || null, notes: f.notes.trim() || null }));
      close(); toast('Gespeichert.'); rerender();
    };
  });
}

/* ---------- Team (Admin) ---------- */
async function adminCall(body) {
  const { data: { session } } = await sb.auth.getSession();
  const res = await fetch(`${CFG.url}/functions/v1/admin-users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: CFG.anonKey }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { toast(j.error || 'Das hat nicht geklappt.', true); throw new Error(j.error); }
  return j;
}
const genPw = () => { const w = ['Heu', 'Hafer', 'Stroh', 'Huf', 'Zaum', 'Sattel', 'Wiese', 'Stall', 'Mähne', 'Fohlen']; const a = new Uint32Array(3); crypto.getRandomValues(a); return `${w[a[0] % 10]}${w[a[1] % 10]}${1000 + (a[2] % 9000)}`; };
ROUTES.team = async () => {
  if (!isAdmin()) { location.hash = '#mehr'; return; }
  head('Team', `${active().length} aktive Mitglieder`);
  await loadBase();
  view.innerHTML = `<button class="btn block big" id="tAdd" style="margin-top:14px">Person hinzufügen</button>
  <div class="card" style="margin-top:12px"><div class="list">${S.people.map((p) => {
    const hs = S.horses.filter((h) => h.owner_id === p.id).map((h) => h.name);
    return `<div class="row top" style="${p.active ? '' : 'opacity:.55'}">${avatar(p.id)}<div class="grow"><b>${esc(p.display_name)}</b> ${p.role === 'admin' ? '<span class="tag">Admin</span>' : p.role === 'guest' ? `<span class="tag">Gast · ${esc(horse(p.guest_horse_id)?.name || '–')}</span>` : ''} ${p.active ? '' : '<span class="tag warn">gesperrt</span>'} ${p.must_change_password && p.active ? '<span class="tag">noch nicht angemeldet</span>' : ''}
      <div class="small muted" style="overflow-wrap:anywhere">${esc(p.email || '')}${hs.length ? ' · ' + esc(hs.join(', ')) : ''}</div></div>${p.id !== me.id ? `<button class="btn ghost sm" data-p="${p.id}">…</button>` : ''}</div>`;
  }).join('')}</div></div>
  <p class="hint">Neue Personen bekommen ein Startpasswort von dir, z. B. per WhatsApp. Beim ersten Anmelden legen sie ein eigenes Passwort fest. Die App-Adresse zum Teilen: <b style="overflow-wrap:anywhere">${esc(location.origin + location.pathname)}</b></p>`;
  $('#tAdd').onclick = () => {
    const pw = genPw();
    sheet('Person hinzufügen', `<form id="pa"><div class="field"><label for="pn">Name</label><input id="pn" name="display_name" required placeholder="z. B. Jessi"></div>
      <div class="field"><label for="pe">E-Mail-Adresse</label><input id="pe" name="email" type="email" required autocomplete="off"></div>
      <div class="field"><label for="pp">Startpasswort</label><input id="pp" name="password" value="${pw}" minlength="8" required></div>
      <div class="field"><label for="ph">Pferd</label><select id="ph" name="horse_id">${horseOptions(null, 'keins / später')}</select></div>
      <label class="check"><input type="checkbox" name="admin"> Darf auch verwalten (Admin)</label>
      <button class="btn block big" style="margin-top:10px">Konto anlegen</button></form>`, (r, close) => {
      $('#pa', r).onsubmit = async (e) => {
        e.preventDefault();
        const f = formData(e.target);
        await adminCall({ action: 'create', display_name: f.display_name, email: f.email, password: f.password, horse_id: f.horse_id || null, role: f.admin ? 'admin' : 'member' });
        close();
        const msg = `Hallo ${f.display_name}! Du hast jetzt Zugang zu unserer Stall-App: ${location.origin + location.pathname}\nE-Mail: ${f.email.trim().toLowerCase()}\nStartpasswort: ${f.password}\nÖffne den Link, füge die App zum Home-Bildschirm hinzu und melde dich an.`;
        sheet('Konto angelegt', `<p>Schick ${esc(f.display_name)} diese Nachricht:</p><textarea id="msgT" style="min-height:170px">${esc(msg)}</textarea>
          <div class="row" style="margin-top:10px"><button class="btn grow" id="cp">Kopieren</button><a class="btn light grow" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">WhatsApp</a></div>`, (r2) => {
          $('#cp', r2).onclick = async () => { try { await navigator.clipboard.writeText(msg); toast('Kopiert.'); } catch { $('#msgT', r2).select(); } };
        });
        rerender();
      };
    });
  };
  $$('[data-p]').forEach((b) => (b.onclick = () => {
    const p = person(b.dataset.p);
    sheet(p.display_name, `<div class="stack">
      <button class="btn ghost block" id="pr">Passwort zurücksetzen</button>
      ${p.role === 'guest' ? '' : `<button class="btn ghost block" id="pro">${p.role === 'admin' ? 'Admin-Rechte entziehen' : 'Zum Admin machen'}</button>`}
      <button class="btn ${p.active ? 'warn' : ''} block" id="pa2">${p.active ? 'Konto sperren' : 'Konto entsperren'}</button></div>`, (r, close) => {
      $('#pr', r).onclick = async () => { const pw = genPw(); await adminCall({ action: 'reset_password', user_id: p.id, password: pw }); close(); sheet('Neues Passwort', `<p>Das neue Startpasswort für ${esc(p.display_name)}:</p><p style="font-size:24px;font-weight:700">${esc(pw)}</p><p class="hint">Beim nächsten Anmelden muss ein eigenes Passwort festgelegt werden.</p>`); rerender(); };
      $('#pro', r)?.addEventListener('click', async () => { await run(sb.from('profiles').update({ role: p.role === 'admin' ? 'member' : 'admin' }).eq('id', p.id)); close(); rerender(); });
      if (false) $('#pro', r).onclick = async () => { await run(sb.from('profiles').update({ role: p.role === 'admin' ? 'member' : 'admin' }).eq('id', p.id)); close(); rerender(); };
      $('#pa2', r).onclick = async () => { await adminCall({ action: 'set_active', user_id: p.id, active: !p.active }); close(); toast(p.active ? 'Gesperrt. Die Person kann sich nicht mehr anmelden.' : 'Entsperrt.'); rerender(); };
    });
  }));
};

/* ---------- Profil ---------- */
ROUTES.profil = async () => {
  head('Mein Profil', me.email || '');
  const token = await run(sb.rpc('my_calendar_token'));
  const https = `${CFG.url}/functions/v1/calendar?token=${token}`;
  const webcal = https.replace(/^https:/, 'webcal:');
  view.innerHTML = `${pushState(true)}
  <h2>Profilbild & Farbe</h2><div class="card"><div class="row">${avatar(me.id).replace('class="avatar"', 'class="avatar" style="width:56px;height:56px;font-size:19px;' + avatarStyle(me.id) + '"')}<div class="grow small muted">So sehen dich die anderen bei Diensten, Aufgaben und im Chat.</div></div>
    <label style="margin-top:14px">Lieblingsfarbe</label><div class="chips" style="flex-wrap:wrap">${COLORS_P.map((c) => `<button class="chip" data-col="${c}" aria-label="Farbe" style="background:${c};border-color:${c};width:40px;height:40px;padding:0;${me.color === c ? 'box-shadow:0 0 0 3px var(--cream),0 0 0 5px ' + c : ''}"></button>`).join('')}</div>
    <label style="margin-top:14px">Bild</label><div class="stack">
    ${S.horses.filter((h) => h.owner_id === me.id && h.photo_path).map((h) => `<button class="btn light block" data-avh="${h.id}">Foto von ${esc(h.name)} verwenden</button>`).join('')}
    <label class="btn light block" for="avf" style="color:var(--green)">Eigenes Bild hochladen</label><input type="file" id="avf" accept="image/*" hidden>
    ${me.avatar_path || me.avatar_horse_id ? '<button class="btn ghost block" id="avClr">Bild entfernen (nur Initialen)</button>' : ''}</div></div>
  <div id="myBadges"></div>
  ${wrapTime() ? `<button class="btn light block" id="wrapBtn2" style="margin-top:12px">Mein Stalljahr ${wrapYear()} ansehen</button>` : ''}
  <h2>Meine Daten</h2><form id="mf" class="card"><div class="field"><label for="mn">Name</label><input id="mn" name="display_name" required value="${esc(me.display_name)}"></div>
    <div class="field"><label for="mp">Telefon (für Notfälle, sehen alle im Stall)</label><input id="mp" name="phone" type="tel" value="${esc(me.phone || '')}"></div>
    <div class="field"><label for="mb">Geburtstag</label><input id="mb" name="birthday" type="date" value="${esc(me.birthday || '')}"><div class="hint">Die anderen sehen nur Tag und Monat und bekommen an deinem Geburtstag eine Erinnerung.</div></div><button class="btn">Speichern</button></form>
  <label class="check" style="margin-top:14px"><input type="checkbox" id="fxToggle" ${fxOn() ? 'checked' : ''}> Jahreszeiten-Effekte auf der Startseite (Schnee, Blüten, Laub)</label>
  ${isGuest() ? '' : `<h2>Im Handy-Kalender anzeigen</h2><div class="card"><p style="margin-top:0">Termine, deine Dienste, deine Aufgaben und Abwesenheiten erscheinen automatisch in deinem Kalender und bleiben aktuell.</p>
    <a class="btn block" href="${esc(webcal)}">iPhone: Kalender abonnieren</a>
    <button class="btn light block" id="calCopy" style="margin-top:8px">Link kopieren (Google / Android)</button>
    <details style="margin-top:10px"><summary class="small">So geht's bei Android / Google</summary><p class="small">Link kopieren → am Computer <b>calendar.google.com</b> öffnen → links bei „Weitere Kalender“ auf + → „Per URL“ → Link einfügen. Danach erscheint er auf dem Handy in der Google-Kalender-App (ggf. dort unter Einstellungen den Kalender „Ponyhof“ einschalten).</p></details>
    <p class="hint">Der Link ist persönlich. Wenn du ihn aus Versehen geteilt hast: <a href="#" id="calNew">neuen Link erzeugen</a>.</p></div>`}
  <h2>Passwort ändern</h2><form id="pwf" class="card"><div class="field"><label for="np">Neues Passwort</label><input id="np" name="p" type="password" minlength="8" autocomplete="new-password" required></div><button class="btn">Ändern</button></form>
  <button class="btn ghost block" id="logout" style="margin-top:16px">Abmelden</button>
  <p class="hint" style="text-align:center">Ponyhof Manager</p>`;
  bindPushBox(view);
  $('#fxToggle').onchange = (e) => { try { localStorage.setItem('ponyhof.fx', e.target.checked ? 'on' : 'off'); } catch { /* egal */ } toast(e.target.checked ? 'Effekte an.' : 'Effekte aus.'); };
  renderMyBadges(); $('#wrapBtn2')?.addEventListener('click', showWrapped);
  const setMe = async (row) => { await run(sb.from('profiles').update(row).eq('id', me.id)); await loadBase(); paintMe(); rerender(); };
  $$('[data-col]').forEach((b) => (b.onclick = () => setMe({ color: b.dataset.col })));
  $$('[data-avh]').forEach((b) => (b.onclick = () => setMe({ avatar_horse_id: b.dataset.avh, avatar_path: null })));
  $('#avClr')?.addEventListener('click', () => setMe({ avatar_horse_id: null, avatar_path: null }));
  $('#avf').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const img = await createImageBitmap(file).catch(() => null);
    if (!img) return toast('Das Bild konnte nicht gelesen werden.', true);
    const size = Math.min(img.width, img.height), c = document.createElement('canvas');
    c.width = c.height = 400;
    c.getContext('2d').drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, 400, 400);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    const path = `${me.id}/bild-${Date.now()}.jpg`;
    await run(sb.storage.from('avatare').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '2592000' }));
    const old = me.avatar_path;
    await setMe({ avatar_path: path, avatar_horse_id: null });
    if (old) sb.storage.from('avatare').remove([old]);
    toast('Profilbild gespeichert.');
  };
  $('#mf').onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); await run(sb.from('profiles').update({ display_name: f.display_name.trim(), phone: f.phone.trim() || null, birthday: f.birthday || null }).eq('id', me.id)); await loadBase(); paintMe(); toast('Gespeichert.'); };
  if ($('#calCopy')) $('#calCopy').onclick = async () => { try { await navigator.clipboard.writeText(https); toast('Link kopiert.'); } catch { sheet('Kalender-Link', `<textarea style="min-height:120px">${esc(https)}</textarea>`); } };
  if ($('#calNew')) $('#calNew').onclick = (e) => { e.preventDefault(); confirmSheet('Der alte Link funktioniert danach nicht mehr. Du musst den Kalender neu abonnieren.', 'Neuen Link erzeugen', async () => { await run(sb.rpc('renew_calendar_token')); rerender(); }); };
  $('#pwf').onsubmit = async (e) => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: formData(e.target).p }); if (error) return toast(error.message, true); e.target.reset(); toast('Passwort geändert.'); };
  $('#logout').onclick = async () => { await unsubscribePush(); await sb.auth.signOut(); };
};

/* ---------- Push ---------- */
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function pushState(always) {
  if (isIOS && !standalone()) return `<div class="card soft" style="margin-top:14px"><b>Tipp: App auf den Home-Bildschirm</b><p class="small" style="margin:4px 0 0">Damit du Push-Nachrichten bekommst, tippe in Safari auf Teilen und dann auf „Zum Home-Bildschirm“. Öffne die App danach über das neue Symbol.</p></div>`;
  if (!pushSupported()) return always ? '<div class="card soft" style="margin-top:14px">Dieses Gerät unterstützt keine Push-Nachrichten.</div>' : '';
  const p = Notification.permission;
  if (p === 'granted') return always ? `<div class="card soft" style="margin-top:14px"><div class="row spread"><span><b>Benachrichtigungen sind an</b></span><button class="btn ghost sm" id="pushTest">Test senden</button></div></div>` : '';
  if (p === 'denied') return always ? '<div class="card alert" style="margin-top:14px">Benachrichtigungen sind blockiert. Erlaube sie in den Einstellungen deines Handys für diese App.</div>' : '';
  return `<div class="card soft" style="margin-top:14px"><div class="row"><div class="grow"><b>Benachrichtigungen einschalten</b><div class="small muted">für Hilfe-Anfragen, Chat und Dienst-Erinnerungen</div></div><button class="btn sm" id="pushOn">Einschalten</button></div></div>`;
}
function bindPushBox(root) {
  $('#pushOn', root)?.addEventListener('click', async () => {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return toast('Benachrichtigungen wurden nicht erlaubt.', true);
    await syncPushSubscription(true);
    toast('Benachrichtigungen sind an.'); rerender();
  });
  $('#pushTest', root)?.addEventListener('click', async () => {
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification('Ponyhof', { body: 'So sehen Benachrichtigungen aus.', icon: 'icon-192.png', badge: 'icon-192.png' });
    await syncPushSubscription(true);
  });
}
function b64ToUint8(b) { const p = '='.repeat((4 - (b.length % 4)) % 4); const s = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...s].map((c) => c.charCodeAt(0))); }
async function syncPushSubscription(force) {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(CFG.vapidPublicKey) });
    const j = sub.toJSON();
    await sb.from('push_subscriptions').delete().eq('endpoint', j.endpoint);
    const { error } = await sb.from('push_subscriptions').insert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
    if (error && force) toast('Push konnte nicht gespeichert werden: ' + error.message, true);
  } catch (e) { if (force) toast('Push konnte nicht eingeschaltet werden.', true); console.warn(e); }
}
async function unsubscribePush() {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) { await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
  } catch (e) { /* egal */ }
}

/* ---------- Service Worker & Start ---------- */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.url) location.hash = e.data.url; });
}
start();
}
