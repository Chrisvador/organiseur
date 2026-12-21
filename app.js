/* Mon organiseur — voyages, achats, cadeaux et listes du foyer.
   Données dans Supabase (projet Perso, tables org_*), même foyer et mêmes comptes que la cave, les recettes et Mes chats.
   Passerelles (lecture et écriture) : liste de courses et magasins des recettes (rec_courses, rec_magasins),
   vins à racheter de la cave (cave_achats, cave_vins, cave_mouvements, cave_cavistes), stocks de Mes chats (chat_produits, chat_mouvements). */
(() => {
'use strict';
const SB_URL = 'https://istppmzkpkwgxpyafcfw.supabase.co';
const SB_KEY = 'sb_publishable_ZPXa_NiEzsUTt-D1iMQC9g_lRQoBRtk';
const sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'organiseur-auth-perso' } });
const APPS = { cave: 'https://chrisvador.github.io/cave/', recettes: 'https://chrisvador.github.io/recettes/', chats: 'https://chrisvador.github.io/chats/' };

/* ---------- utilitaires ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lsg = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const lss = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const today = () => new Date().toLocaleDateString('sv-SE');
const annee = () => new Date().getFullYear();
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MOISL = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const fmtDate = d => { if (!d) return '—'; const [y, m, j] = d.split('-').map(Number); return `${j} ${MOIS[m - 1]} ${y}`; };
const fmtCourt = d => { if (!d) return ''; const [, m, j] = d.split('-').map(Number); return `${j} ${MOIS[m - 1]}`; };
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
const plur = (n, s, p) => `${n} ${Math.abs(n) > 1 ? (p || s + 's') : s}`;
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const num = v => { if (v == null) return null; const s = String(v).replace(/\s/g, '').replace(',', '.'); if (s === '') return null; const n = parseFloat(s); return isNaN(n) ? null : n; };
const val = id => { const e = $(id); if (!e) return null; const v = e.value.trim(); return v === '' ? null : v; };
const nval = id => num(val(id));
const eur = n => n == null || n === '' ? '' : Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: Number(n) % 1 ? 2 : 0 });
const fmtNum = n => n == null ? '' : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const qte = (q, u) => q == null ? (u || '') : `${fmtNum(q)}${u ? ' ' + u : ''}`;
const by = k => (a, b) => String(a[k] ?? '').localeCompare(String(b[k] ?? ''), 'fr');
const uniq = a => [...new Set(a.filter(Boolean))];

const I_CLOSE = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const I_BACK = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M15 5l-7 7 7 7"/></svg>';
const I_EDIT = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>';
const I_COPY = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/></svg>';
const I_SHARE = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3v13M7 8l5-5 5 5"/><path d="M5 12v8h14v-8"/></svg>';

/* ---------- état ---------- */
let me = null, foyer = null, membres = [];
let ON = [], VY = [], VT = [], SA = [], AF = [], LI = [], AC = [], CA = [], EL = [], IDE = [];      // organiseur
let MAG = [], RC = [], CVA = [], CVV = [], CVS = [], PD = [];                           // passerelles : recettes, cave, chats
let PV = [], PZ = [], MB = [];                                                          // carnet de plongée : voyages, zones, mes carnets
let view = lsg('og-view', null);
let boutF = lsg('og-bout', null);
let voySub = 'avenir', achSub = 'acheter', srcF = 'tous', cadSub = 'prep', persF = null, histAn = null, histQ = '', masquerFaits = lsg('og-mf', {});
let lastSac = {};
const CACHE = 'og-cache';
let toastT;
function toast(msg, ms = 2800) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms); }
const fail = e => { console.warn(e); toast((e && e.message) || 'Erreur'); };

/* ---------- base de données ---------- */
let ecr = 0, seqE = 0, gesteT = 0;            // écritures en cours, compteur d'écritures, dernier toucher
const suivi = async fn => { ecr++; seqE++; try { return await fn(); } finally { ecr--; } };
document.addEventListener('pointerdown', () => { gesteT = Date.now(); }, { capture: true, passive: true });
const ins = (...a) => suivi(() => ins_(...a)), insMany = (...a) => suivi(() => insMany_(...a)), upd = (...a) => suivi(() => upd_(...a)), del = (...a) => suivi(() => del_(...a));
async function ins_(t, row) { const r = await sb.from(t).insert({ foyer_id: foyer.id, ...row }).select().single(); if (r.error) throw r.error; return r.data; }
async function insMany_(t, rows) { if (!rows.length) return []; const r = await sb.from(t).insert(rows.map(x => ({ foyer_id: foyer.id, ...x }))).select(); if (r.error) throw r.error; return r.data; }
async function upd_(t, id, patch) { const r = await sb.from(t).update(patch).eq('id', id).select().single(); if (r.error) throw r.error; return r.data; }
async function del_(t, id) { const r = await sb.from(t).delete().eq('id', id); if (r.error) throw r.error; }
const rep = (arr, row) => arr.some(x => x.id === row.id) ? arr.map(x => x.id === row.id ? row : x) : [...arr, row];

function saveCache() { lss(CACHE, { uid: me && me.id, foyer, membres, ON, VY, VT, SA, AF, LI, AC, CA, EL, IDE, MAG, RC, CVA, CVV, CVS, PD, PV, PZ, MB }); }
async function load() {
  const seq0 = seqE;
  const q = (t, sel = '*') => sb.from(t).select(sel);
  const res = await Promise.all([
    q('foyer_membres'), q('org_onglets').order('ordre'), q('org_voyages').order('date_debut', { ascending: true, nullsFirst: false }),
    q('org_voyage_taches').order('ordre').order('created_at'), q('org_sacs').order('ordre').order('created_at'), q('org_affaires').order('ordre').order('created_at'),
    q('org_listes').order('created_at', { ascending: false }), q('org_achats').order('created_at'), q('org_cadeaux').order('created_at', { ascending: false }),
    q('org_elements').order('ordre').order('created_at'), q('org_idees').order('created_at', { ascending: false }),
    q('rec_magasins').order('ordre').order('created_at'), q('rec_courses').order('created_at'),
    q('cave_achats').order('created_at', { ascending: false }).limit(500), q('cave_vins', 'id,nom,domaine,millesime,quantite,couleur,caviste_id'), q('cave_cavistes').order('nom'),
    q('chat_produits').eq('actif', true).order('nom'),
    q('docs', 'carnet_id,doc_id,data,updated_at').eq('collection', 'voyages'), q('docs', 'carnet_id,doc_id,data').eq('collection', 'zones'), q('membres', 'carnet_id,role').eq('user_id', me.id)]);
  const [m, on, vy, vt, sa, af, li, ac, ca, el, ide, mag, rc, cva, cvv, cvs, pd, pv, pz, mb] = res;
  const orgErr = [on, vy, vt, sa, af, li, ac, ca, el, m].find(x => x.error);
  if (orgErr) { console.warn(orgErr.error); if (!ON.length) toast('Chargement impossible : ' + orgErr.error.message); return; }
  if (ON.length && (ecr || seqE !== seq0)) { clearTimeout(rtT); rtT = setTimeout(rafraichir, 700); return; }   // modifié entre-temps : on relira
  membres = m.data; ON = on.data; VY = vy.data; VT = vt.data; SA = sa.data; AF = af.data; LI = li.data; AC = ac.data; CA = ca.data; EL = el.data; IDE = ide.error ? IDE : ide.data;
  // passerelles : une app absente ne bloque pas l'organiseur
  MAG = mag.error ? MAG : mag.data; RC = rc.error ? RC : rc.data;
  CVA = cva.error ? CVA : cva.data; CVV = cvv.error ? CVV : cvv.data; CVS = cvs.error ? CVS : cvs.data; PD = pd.error ? PD : pd.data;
  PV = pv.error ? PV : pv.data; PZ = pz.error ? PZ : pz.data; MB = mb.error ? MB : mb.data;
  if (!ON.length) await ongletsParDefaut();
  await syncDatesPlongee();
  saveCache(); render(); lienEntrant(); lienIdee();
}
async function ongletsParDefaut() {
  try { ON = await insMany('org_onglets', [
    { nom: 'Voyages', icone: '✈️', type: 'voyages', ordre: 0 }, { nom: 'Achats', icone: '🛒', type: 'achats', ordre: 1 },
    { nom: 'Cadeaux', icone: '🎁', type: 'cadeaux', ordre: 2 }, { nom: 'Idées', icone: '💡', type: 'idees', ordre: 3 }]); ON.sort((a, b) => a.ordre - b.ordre); } catch (e) { fail(e); }
}

/* ---------- cases à cocher : effet immédiat à l'écran, enregistrement en arrière-plan ---------- */
const files = {};
let renduT = null;
function bascule(b) { const row = b.closest('.co'), on = !row.classList.contains('done'); row.classList.toggle('done', on); b.textContent = on ? '✓' : ''; return on; }
// enregistre dans l'ordre des touchers, élément par élément ; en cas d'échec on relit la base
function enFile(cle, fn) {
  saveCache(); ecr++; seqE++;
  files[cle] = (files[cle] || Promise.resolve()).then(fn).catch(e => { fail(e); clearTimeout(rtT); rtT = setTimeout(rafraichir, 1500); }).finally(() => { ecr--; });
}
// redessine un peu après le dernier toucher, pour ne pas déplacer les lignes sous le doigt
function planRendu(fn, delai = 900) { clearTimeout(renduT); renduT = setTimeout(() => { if (Date.now() - gesteT < delai) planRendu(fn, delai); else fn(); }, delai); }
const planVoyage = id => planRendu(() => { if (sheetKey === 'voy:' + id) openVoyage(id); });
const local = (arr, id, patch) => arr.map(x => x.id === id ? { ...x, ...patch } : x);
function cocheTache(id, on) { const patch = { fait: on, fait_le: on ? today() : null }; VT = local(VT, id, patch); enFile('t' + id, () => upd('org_voyage_taches', id, patch)); }
function cochePrep(p, pid, on) {
  const maj = d => ({ ...d, prep: pvPrep(d).map(y => y.id === pid ? { ...y, ok: on } : y) });
  PV = PV.map(x => pvKey(x) === pvKey(p) ? { ...x, data: maj(x.data) } : x); enFile('p' + pvKey(p), () => pvSave(p, maj));
}

/* ---------- navigation par onglets ---------- */
const onglets = () => ON.filter(o => o.visible).sort((a, b) => a.ordre - b.ordre);
const onglet = () => ON.find(o => o.id === view && o.visible) || onglets()[0];
function paintNav() {
  const cur = onglet();
  $('nav').innerHTML = onglets().map(o => `<button data-v="${o.id}" aria-current="${cur && o.id === cur.id ? 'page' : 'false'}"><span class="ni" aria-hidden="true">${esc(o.icone || '📋')}</span><span class="nl">${esc(o.nom)}</span>${badge(o)}</button>`).join('');
  $('nav').querySelectorAll('button').forEach(b => b.onclick = () => { view = b.dataset.v; lss('og-view', view); $('scroller').scrollTop = 0; render(); });
}
function badge(o) {
  const n = o.type === 'achats' ? aAcheter().length : o.type === 'idees' ? IDE.filter(ideeDue).length : o.type === 'liste' ? EL.filter(e => e.onglet_id === o.id && !e.fait).length : 0;
  return n ? `<span class="nbadge">${n}</span>` : '';
}
function render() {
  if (!foyer) return;
  $('sub').hidden = true;   // pas de nom de foyer en en-tête (il vient de Mes chats)
  const o = onglet(); paintNav();
  const el = $('view'), fab = $('addBtn');
  fab.hidden = true;
  if (!o) { $('title').textContent = 'Mon organiseur'; el.innerHTML = '<div class="empty">Aucun onglet visible : ouvrez les Réglages pour en afficher ou en créer.</div>'; return; }
  $('title').textContent = o.nom;
  if (o.type === 'voyages') { renderVoyages(el); fabSet('Voyage', () => voyageForm()); }
  else if (o.type === 'achats') { renderAchats(el); if (achSub === 'acheter') fabSet('Article', () => nouvelAchatForm()); if (achSub === 'listes') fabSet('Liste', () => listeForm()); if (achSub === 'boutiques') fabSet('Boutique', () => boutiqueForm()); }
  else if (o.type === 'cadeaux') { renderCadeaux(el); fabSet('Cadeau', () => cadeauForm()); }
  else if (o.type === 'idees') { renderIdees(el); fabSet('Idée', () => ideeForm({ categorie: ideeCat, pour: quiF || null }, true)); }
  else { renderListe(el, o); fabSet('Ajouter', () => elementForm(o, { groupe: lsg('og-grp-' + o.id, '') || null, pour: quiF || null })); }
}
function fabSet(txt, fn) { $('addTxt').textContent = txt; $('addBtn').hidden = false; $('addBtn').onclick = fn; }
const seg = (id, opts, cur) => `<div class="seg subseg" id="${id}" role="group">${opts.map(([k, l]) => `<button type="button" data-k="${k}" aria-pressed="${k === cur}">${l}</button>`).join('')}</div>`;
const bindSeg = (id, fn) => document.querySelectorAll(`#${id} button`).forEach(b => b.onclick = () => fn(b.dataset.k));

/* ---------- personne concernée (« pour ») et filtre par personne ---------- */
let quiF = lsg('og-qui', null);               // null = tout le monde
const plusieurs = () => membres.length > 1;
const prenom = uid => uid ? ((membres.find(m => m.user_id === uid) || {}).prenom || 'Membre') : 'Foyer';
// un élément « pour tout le foyer » (pour vide) reste visible quel que soit le filtre
const quiOk = x => !quiF || !x || !x.pour || x.pour === quiF;
// secret : visible seulement par son auteur (la base de données refuse aux autres de le lire)
const peutSecret = x => !x || !x.id || !x.created_by || x.created_by === me.id;
const chkSecret = (id, x) => peutSecret(x) ? `<label class="check"><input type="checkbox" id="${id}"${x && x.secret ? ' checked' : ''}><span>🔒 Secret — visible seulement par moi</span></label>` : '';
const lireSecret = (id, x) => $(id) ? $(id).checked : !!(x && x.secret);
const cadenas = x => x && x.secret ? '<span title="Secret : visible seulement par moi" aria-label="secret"> 🔒</span>' : '';
const pastille = x => cadenas(x) + (plusieurs() && x && 'pour' in x ? `<span class="src ${x.pour === (me && me.id) ? 'org' : x.pour ? 'cadeau' : 'recettes'}">${esc(prenom(x.pour))}</span>` : '');
function quiBar() {
  if (!plusieurs()) return '';
  if (quiF && !membres.some(m => m.user_id === quiF)) quiF = null;
  return `<div class="chips qui" role="group" aria-label="Pour qui">${[[null, '👥 Tout le monde'], ...membres.map(m => [m.user_id, '👤 ' + (m.prenom || 'Membre') + (m.user_id === me.id ? ' (moi)' : '')])]
    .map(([id, l]) => `<button class="chip" data-qf="${id || ''}" aria-pressed="${(quiF || null) === id}">${esc(l)}</button>`).join('')}</div>`;
}
function bindQui(refresh) {
  document.querySelectorAll('[data-qf]').forEach(b => b.onclick = () => { quiF = b.dataset.qf || null; lss('og-qui', quiF); refresh(); });
}
const selQui = (id, cur) => plusieurs() ? fld('Pour', `<select id="${id}"><option value=""${!cur ? ' selected' : ''}>👥 Tout le foyer</option>${membres.map(m => `<option value="${m.user_id}"${m.user_id === cur ? ' selected' : ''}>${esc((m.prenom || 'Membre') + (m.user_id === me.id ? ' (moi)' : ''))}</option>`).join('')}</select>`, 'Par défaut : tout le foyer') : '';
const lireQui = (id, defaut) => $(id) ? ($(id).value || null) : defaut;

/* ---------- fiche (panneau) ---------- */
let sheetKey = null;
function openSheet(title, body, { back = null, actions = '', key = null } = {}) {
  const s = $('sheet'), old = s.querySelector('.panel'), keep = key && key === sheetKey && old ? old.scrollTop : 0;
  sheetKey = key;
  s.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="panel-head">
    ${back ? `<button class="iconbtn" id="shBack" aria-label="Retour">${I_BACK}</button>` : ''}<h2>${esc(title)}</h2>${actions}
    <button class="iconbtn" id="shClose" aria-label="Fermer">${I_CLOSE}</button></div><div class="panel-body">${body}</div></div>`;
  s.hidden = false; document.body.style.overflow = 'hidden';
  if (keep) s.querySelector('.panel').scrollTop = keep;
  $('shClose').onclick = closeSheet;
  if (back) $('shBack').onclick = back;
  s.onclick = e => { if (e.target === s) closeSheet(); };
}
function closeSheet() { sheetKey = null; $('sheet').hidden = true; $('sheet').innerHTML = ''; document.body.style.overflow = ''; render(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('sheet').hidden) closeSheet(); });
function confirmer(titre, texte, bouton, fn, back) {
  openSheet(titre, `<p style="margin-top:0">${texte}</p><div class="foot"><button class="btn" id="cNo">Annuler</button><button class="btn pri" id="cYes" style="background:var(--red);border-color:var(--red)">${esc(bouton)}</button></div>`, { back });
  $('cNo').onclick = back || closeSheet;
  $('cYes').onclick = async () => { $('cYes').disabled = true; try { await fn(); } catch (e) { fail(e); $('cYes').disabled = false; } };
}
const opts = (list, cur, vide = '—') => `<option value="">${vide}</option>` + list.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
const dlist = (id, list) => `<datalist id="${id}">${uniq(list).map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
const fld = (label, inner, small = '') => `<label class="field"><span>${label}</span>${inner}${small ? `<small>${small}</small>` : ''}</label>`;
const inp = (id, v, extra = '') => `<input id="${id}" value="${esc(v ?? '')}" ${extra}>`;
const inpNum = (id, v, ph = '') => `<input id="${id}" type="text" inputmode="decimal" value="${v == null ? '' : esc(String(v).replace('.', ','))}" placeholder="${ph}">`;
const lnk = u => u ? `<a class="lien" href="${esc(/^https?:/.test(u) ? u : 'https://' + u)}" target="_blank" rel="noopener">${esc(u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48))}</a>` : '';

/* ================= VOYAGES ================= */
const CAT_T = { transport: '✈️ Transport', hebergement: '🏨 Hébergement', voiture: '🚗 Voiture & transferts', admin: '🛂 Papiers & assurances', sante: '💊 Santé', activites: '🤿 Activités', argent: '💶 Argent', maison: '🏠 Maison & animaux', autre: '📌 Autre' };
const SUGG_T = [['Réserver le vol', 'transport'], ['Réserver l\'hébergement', 'hebergement'], ['Louer une voiture', 'voiture'], ['Réserver le parking / transfert aéroport', 'voiture'],
  ['Vérifier les passeports', 'admin'], ['Assurance voyage', 'admin'], ['Visa / ESTA / autorisation', 'admin'], ['Enregistrement en ligne', 'transport'],
  ['Réserver les plongées', 'activites'], ['Garde des chats', 'maison'], ['Prévenir les voisins / relever le courrier', 'maison'], ['Devises / carte bancaire', 'argent'],
  ['Pharmacie de voyage', 'sante'], ['Imprimer les réservations', 'admin']];
const DEFAUT_T = ['Réserver le vol', 'Réserver l\'hébergement', 'Vérifier les passeports', 'Assurance voyage', 'Garde des chats', 'Enregistrement en ligne'];
const CAT_A = ['Vêtements', 'Toilette', 'Électronique', 'Papiers', 'Santé', 'Plongée', 'Loisirs', 'Divers'];
const SUGG_A = [['Passeport', 'Papiers'], ['Carte d\'identité', 'Papiers'], ['Permis de conduire', 'Papiers'], ['Carte bancaire', 'Papiers'], ['Chargeur téléphone', 'Électronique'],
  ['Adaptateur prise', 'Électronique'], ['Batterie externe', 'Électronique'], ['Écouteurs', 'Électronique'], ['Trousse de toilette', 'Toilette'], ['Crème solaire', 'Toilette'],
  ['Médicaments', 'Santé'], ['Lunettes de soleil', 'Divers'], ['Maillot de bain', 'Vêtements'], ['Pyjama', 'Vêtements'], ['Sous-vêtements', 'Vêtements'],
  ['Chapeau / casquette', 'Vêtements'], ['Gourde', 'Divers']];

const taches = vid => VT.filter(t => t.voyage_id === vid);
const sacs = vid => SA.filter(s => s.voyage_id === vid).sort((a, b) => a.ordre - b.ordre || a.created_at.localeCompare(b.created_at));
const affaires = vid => AF.filter(a => a.voyage_id === vid);
const voyage = id => VY.find(v => v.id === id);
const passe = v => !v.modele && (v.archive || (v.date_fin || v.date_debut) && (v.date_fin || v.date_debut) < today());
function datesTxt(v) {
  if (!v.date_debut) return v.modele ? 'Modèle' : 'Dates à définir';
  const [a, b] = [v.date_debut, v.date_fin];
  if (!b || a === b) return fmtDate(a);
  const [ya, ma] = a.split('-'), [yb, mb] = b.split('-');
  return ya === yb ? (ma === mb ? `${+a.slice(8)} → ${fmtDate(b)}` : `${fmtCourt(a)} → ${fmtDate(b)}`) : `${fmtDate(a)} → ${fmtDate(b)}`;
}
function quand(v) {
  if (v.modele || !v.date_debut) return '';
  const d = daysBetween(today(), v.date_debut), f = v.date_fin ? daysBetween(today(), v.date_fin) : d;
  if (d > 1) return `<span class="tag">dans ${d} j</span>`;
  if (d === 1) return '<span class="tag now">demain</span>';
  if (d <= 0 && f >= 0) return '<span class="tag now">en cours</span>';
  return '';
}

/* ---------- passerelle avec le carnet de plongée (table docs, collection « voyages ») ---------- */
const PLONGEE_URL = 'https://chrisvador.github.io/plongee/';
const PREP_DEF_P = ['Parking aéroport', 'Vols', 'Hôtel aéroport', 'Voiture de location', 'Hébergement sur place', 'Stinapa', 'Dive Friends'];
const MAT_PLONGEE = ['Ordinateur de plongée + câble', 'Masque + antibuée', 'Palmes + chaussons', 'Combinaison', 'Détendeur', 'Gilet stab', 'Lampe + chargeur', 'Parachute de palier',
  'Cartes PADI', 'Carnet de plongée', 'Certificat médical plongée', 'Assurance plongée (DAN)', 'Gouttes auriculaires', 'Crème solaire « reef safe »'];
const pvKey = p => p.carnet_id + '|' + p.doc_id;
const pvOf = v => v && v.plongee_doc ? PV.find(p => p.carnet_id === v.plongee_carnet && p.doc_id === v.plongee_doc) || null : null;
const pvLie = p => VY.find(v => v.plongee_carnet === p.carnet_id && v.plongee_doc === p.doc_id);
const pvDeb = d => [...(d.etapes || []).map(e => e.du), ...(d.vols || []).map(f => f.date)].filter(Boolean).sort()[0] || null;
const pvFin = d => [...(d.etapes || []).map(e => e.au), ...(d.vols || []).map(f => f.date)].filter(Boolean).sort().at(-1) || null;
const pvPrep = d => Array.isArray(d.prep) ? d.prep : PREP_DEF_P.map((l, i) => ({ id: 'd' + i, label: l, ok: false, note: '' }));
const zoneNom = id => ({ bonaire: 'Bonaire', polynesie: 'Polynésie' })[id] || ((PZ.find(z => z.doc_id === id) || {}).data || {}).nom || id || '';
const pvDest = d => uniq((d.etapes || []).map(e => e.lieu)).join(', ') || zoneNom(d.zone);
const zonesListe = () => uniq(['bonaire', 'polynesie', ...PZ.filter(z => !(z.data || {}).deleted).map(z => z.doc_id)]).map(id => [id, zoneNom(id)]);
const carnetEcriture = () => (MB.find(m => m.role === 'proprietaire' || m.role === 'editeur') || {}).carnet_id || null;
const lienPlongee = p => PLONGEE_URL + '#voyage=' + encodeURIComponent(p.doc_id);
const pvAVenir = p => !(pvFin(p.data) && pvFin(p.data) < today());
const pvSave = (p, fn) => suivi(() => pvSave_(p, fn));
async function pvSave_(p, fn) {   // relit le voyage dans le carnet, applique la modification, enregistre (le carnet voit le changement)
  const r = await sb.from('docs').select('data').eq('carnet_id', p.carnet_id).eq('collection', 'voyages').eq('doc_id', p.doc_id).single();
  if (r.error) throw r.error;
  const data = fn(JSON.parse(JSON.stringify(r.data.data || {})));
  const u = await sb.from('docs').upsert({ carnet_id: p.carnet_id, collection: 'voyages', doc_id: p.doc_id, data, updated_at: new Date().toISOString() }).select('carnet_id,doc_id,data,updated_at').single();
  if (u.error) throw u.error;
  PV = PV.map(x => pvKey(x) === pvKey(p) ? u.data : x); saveCache(); return u.data;
}
async function syncDatesPlongee() {   // les dates du carnet (étapes et vols) font foi
  for (const v of VY) { const p = pvOf(v); if (!p) continue; const d1 = pvDeb(p.data), d2 = pvFin(p.data);
    if (d1 && (d1 !== v.date_debut || d2 !== v.date_fin)) { try { VY = rep(VY, await upd('org_voyages', v.id, { date_debut: d1, date_fin: d2 })); } catch (e) { console.warn(e); } } }
}
async function ajouterSacPlongee(v) {
  let s = sacs(v.id).find(x => /plong/i.test(x.nom));
  if (!s) { s = await ins('org_sacs', { voyage_id: v.id, nom: 'Sac plongée', ordre: sacs(v.id).length }); SA = [...SA, s]; }
  const have = new Set(affaires(v.id).map(a => norm(a.nom)));
  AF = [...AF, ...await insMany('org_affaires', MAT_PLONGEE.filter(n => !have.has(norm(n))).map((n, i) => ({ voyage_id: v.id, sac_id: s.id, nom: n, quantite: 1, categorie: 'Plongée', ordre: 100 + i })))];
  saveCache();
}
async function importerPlongee(p, sac) {
  const d = p.data || {};
  const nv = await ins('org_voyages', { nom: d.nom || 'Voyage plongée', destination: pvDest(d), date_debut: pvDeb(d), date_fin: pvFin(d), plongee_carnet: p.carnet_id, plongee_doc: p.doc_id });
  VY = rep(VY, nv); if (sac) await ajouterSacPlongee(nv); saveCache(); return nv;
}
function importPlongeeForm(cible) {
  const L = PV.filter(p => !pvLie(p)).sort((a, b) => pvAVenir(b) - pvAVenir(a) || (pvDeb(b.data) || '').localeCompare(pvDeb(a.data) || ''));
  if (!L.length) { toast("Tous les voyages du carnet de plongée sont déjà dans l'organiseur"); return; }
  openSheet('Depuis le carnet de plongée', `<p class="mini" style="margin-top:0">Le voyage importé reste lié au carnet : dates, étapes et vols viennent du carnet, et ses préparatifs se cochent des deux côtés.</p>
    <label class="check" style="margin-bottom:12px"><input type="checkbox" id="ip_sac" checked><span>Ajouter un « Sac plongée » avec le matériel habituel</span></label>
    <div class="colist">${L.map(p => { const d = p.data || {}, a = pvAVenir(p);
      return `<div class="co ro"${cible && pvKey(cible) === pvKey(p) ? ' style="outline:2px solid var(--acc);outline-offset:-2px"' : ''}><span style="font-size:22px">🤿</span><div class="cbody"><div><b>${esc(d.nom || p.doc_id)}</b>${a ? '' : ' <small style="display:inline">· passé</small>'}</div>
        <small>${esc([pvDest(d), pvDeb(d) && (fmtDate(pvDeb(d)) + (pvFin(d) && pvFin(d) !== pvDeb(d) ? ' → ' + fmtDate(pvFin(d)) : ''))].filter(Boolean).join(' · '))}</small></div>
        <button class="btn sm pri" data-ip="${esc(pvKey(p))}">Importer</button></div>`; }).join('')}</div>`);
  document.querySelectorAll('[data-ip]').forEach(b => b.onclick = async () => {
    b.disabled = true; const p = PV.find(x => pvKey(x) === b.dataset.ip);
    try { const nv = await importerPlongee(p, $('ip_sac').checked); voySub = passe(nv) ? 'passes' : 'avenir'; openVoyage(nv.id, 'prep'); toast('Voyage importé du carnet de plongée'); } catch (e) { fail(e); b.disabled = false; }
  });
}
function lierForm(v) {
  const libres = PV.filter(p => !pvLie(p)), cw = carnetEcriture();
  openSheet('Lier au carnet de plongée', `<form class="f" id="fp">
    ${libres.length ? fld('Voyage du carnet', `<select id="p_ex">${opts(libres.map(p => [pvKey(p), (p.data.nom || p.doc_id) + (pvDeb(p.data) ? ' (' + fmtDate(pvDeb(p.data)) + ')' : '')]), '', 'Créer un nouveau voyage dans le carnet')}</select>`) : ''}
    <div id="p_newF">${cw ? fld('Zone de plongée', `<select id="p_z">${zonesListe().map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('')}</select>`,
      `Le voyage est créé dans le carnet avec une étape « ${esc(v.destination || v.nom)} »${v.date_debut ? ' du ' + fmtDate(v.date_debut) + ' au ' + fmtDate(v.date_fin || v.date_debut) : ''}. Complète ensuite étapes et vols dans le carnet.`)
      : '<p class="status">Ton compte ne peut pas écrire dans le carnet de plongée.</p>'}</div>
    <p class="err" id="p_err"></p><div class="foot"><button class="btn pri" type="submit">Lier</button></div></form>`, { back: () => openVoyage(v.id, 'infos') });
  const paint = () => { if ($('p_ex')) $('p_newF').hidden = !!$('p_ex').value; };
  if ($('p_ex')) { $('p_ex').onchange = paint; paint(); }
  $('fp').onsubmit = async e => {
    e.preventDefault();
    try {
      let p = $('p_ex') && $('p_ex').value ? PV.find(x => pvKey(x) === $('p_ex').value) : null;
      if (!p) {
        if (!cw) { $('p_err').textContent = 'Écriture impossible dans le carnet de plongée.'; return; }
        const z = $('p_z').value; let id = 'v-' + z + '-' + (v.date_debut || today()); if (PV.some(x => x.doc_id === id)) id += '-' + Date.now().toString(36);
        const data = { nom: v.nom, zone: z, etapes: [{ lieu: v.destination || zoneNom(z), du: v.date_debut || '', au: v.date_fin || v.date_debut || '', heb: '', plongee: true }], vols: [], check: {}, prep: [] };
        const u = await sb.from('docs').insert({ carnet_id: cw, collection: 'voyages', doc_id: id, data, updated_at: new Date().toISOString() }).select('carnet_id,doc_id,data,updated_at').single();
        if (u.error) throw u.error; PV = [...PV, u.data]; p = u.data;
      }
      VY = rep(VY, await upd('org_voyages', v.id, { plongee_carnet: p.carnet_id, plongee_doc: p.doc_id }));
      await syncDatesPlongee(); saveCache(); openVoyage(v.id, 'infos'); toast('Voyage lié au carnet de plongée');
    } catch (err) { $('p_err').textContent = err.message; }
  };
}
function prepPlongeeForm(v, pid) {
  const pv = pvOf(v), x = pv && pvPrep(pv.data).find(y => y.id === pid); if (!x) return openVoyage(v.id);
  openSheet('Préparatif du carnet', `<form class="f" id="fpp"><p class="status" style="margin:0">🤿 Ligne du carnet de plongée : modifiée aussi dans le carnet.</p>
    ${fld('Intitulé', inp('pp_l', x.label, 'required maxlength="80"'))}
    ${fld('À faire avant le', `<input type="date" id="pp_e" value="${esc(x.echeance || '')}">`, 'Facultatif')}
    ${fld('Note', inp('pp_n', x.note, 'maxlength="300"'))}
    <label class="check"><input type="checkbox" id="pp_ok"${x.ok ? ' checked' : ''}><span>Fait</span></label>
    <div class="foot"><a class="btn" href="${esc(lienPlongee(pv))}" target="_blank" rel="noopener">Ouvrir le carnet</a><span class="spacer"></span><button class="btn pri" type="submit">Enregistrer</button></div></form>`, { back: () => openVoyage(v.id) });
  $('fpp').onsubmit = async e => {
    e.preventDefault(); const label = val('pp_l'), note = val('pp_n') || '', ok = $('pp_ok').checked;
    const echeance = val('pp_e');
    try { await pvSave(pv, d => ({ ...d, prep: pvPrep(d).map(y => { if (y.id !== pid) return y; const z = { ...y, label, note, ok }; if (echeance) z.echeance = echeance; else delete z.echeance; return z; }) })); openVoyage(v.id); } catch (err) { fail(err); }
  };
}
let lienTraite = false;
function lienEntrant() {   // …/organiseur/#plongee=<id du voyage dans le carnet>
  if (lienTraite) return; const m = location.hash.match(/^#plongee=(.+)$/); if (!m) return;
  lienTraite = true; history.replaceState(null, '', location.pathname + location.search);
  const id = decodeURIComponent(m[1]), ov = ON.find(o => o.type === 'voyages');
  if (ov) { view = ov.id; lss('og-view', view); render(); }
  const v = VY.find(x => x.plongee_doc === id); if (v) { openVoyage(v.id, 'prep'); return; }
  const p = PV.find(x => x.doc_id === id); if (p) importPlongeeForm(p); else toast('Voyage du carnet introuvable');
}

function renderVoyages(el) {
  const avenir = VY.filter(v => !v.modele && !passe(v)).sort((a, b) => (a.date_debut || '9999').localeCompare(b.date_debut || '9999'));
  const passes = VY.filter(passe).sort((a, b) => (b.date_debut || '').localeCompare(a.date_debut || ''));
  const modeles = VY.filter(v => v.modele).sort(by('nom'));
  const afaire = avenir.flatMap(tachesU).filter(u => !u.fait);
  if (voySub === 'afaire') {
    el.innerHTML = seg('vSeg', [['afaire', `À faire (${afaire.length})`], ['avenir', `À venir (${avenir.length})`], ['passes', `Passés (${passes.length})`], ['modeles', `Modèles (${modeles.length})`]], voySub)
      + quiBar() + (afaire.length ? `<p class="mini" style="margin-top:0">Toutes les choses à faire des voyages à venir, de la plus urgente à la moins pressée. Coche directement ici.</p>${parDate(afaire, u => ligneU(u, { voyageNom: avenir.length > 1, global: true }), { faits: false })}`
        : '<div class="empty">Rien à faire pour les voyages à venir.</div>');
    bindSeg('vSeg', k => { voySub = k; render(); }); bindQui(render);
    el.querySelectorAll('[data-tk],[data-ppk]').forEach(b => b.onclick = e => {
      e.stopPropagation(); const v = voyage(b.closest('.co').dataset.vo), on = bascule(b);
      if (b.dataset.tk) cocheTache(b.dataset.tk, on); else cochePrep(pvOf(v), b.dataset.ppk, on);
      planRendu(render);
    });
    el.querySelectorAll('.co').forEach(d => d.onclick = e => { if (e.target.closest('.cbox')) return;
      const id = d.dataset.ta || d.dataset.pp, u = afaire.find(y => y.id === id); if (!u) return;
      voyTab = 'prep'; if (u.src === 'org') { openVoyage(u.v.id, 'prep'); tacheForm(u.v, u.x); } else { openVoyage(u.v.id, 'prep'); prepPlongeeForm(u.v, u.id); } });
    return;
  }
  const list = { avenir, passes, modeles }[voySub];
  const libres = PV.filter(p => !pvLie(p)), libresAV = libres.filter(pvAVenir);
  el.innerHTML = seg('vSeg', [['afaire', `À faire (${afaire.length})`], ['avenir', `À venir (${avenir.length})`], ['passes', `Passés (${passes.length})`], ['modeles', `Modèles (${modeles.length})`]], voySub)
    + (voySub !== 'modeles' && libres.length ? `<div class="hint" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px"><span style="flex:1;min-width:200px">🤿 ${libresAV.length
        ? `<b>${plur(libresAV.length, 'voyage')} à venir</b> du carnet de plongée ${libresAV.length > 1 ? 'ne sont' : "n'est"} pas encore ici${libresAV.length < 4 ? ' : ' + esc(libresAV.map(p => p.data.nom).join(', ')) : ''}.`
        : `${plur(libres.length, 'voyage passé', 'voyages passés')} du carnet de plongée ${libres.length > 1 ? 'peuvent' : 'peut'} être importé${libres.length > 1 ? 's' : ''}.`}</span><button class="btn sm" id="vImpP">Importer</button></div>` : '')
    + (list.length ? `<div class="grid">${list.map(vcard).join('')}</div>`
      : `<div class="empty">${voySub === 'modeles' ? '<p>Un modèle sert de point de départ : préparatifs et bagages types (ex. « Séjour plongée », « Week-end »).</p><p>Crée un voyage et coche « C\'est un modèle », ou transforme un voyage existant.</p>'
        : voySub === 'passes' ? 'Aucun voyage passé.' : '<p>Aucun voyage prévu.</p><button class="btn pri" id="vNew">Nouveau voyage</button>'}</div>`);
  bindSeg('vSeg', k => { voySub = k; render(); });
  if ($('vNew')) $('vNew').onclick = () => voyageForm();
  if ($('vImpP')) $('vImpP').onclick = () => importPlongeeForm();
  el.querySelectorAll('[data-vy]').forEach(b => b.onclick = () => openVoyage(b.dataset.vy));
}
function vcard(v) {
  const pv = pvOf(v), pp = pv ? pvPrep(pv.data) : [];
  const t = [...taches(v.id), ...pp.map(x => ({ fait: x.ok }))], a = affaires(v.id), tf = t.filter(x => x.fait).length, ae = a.filter(x => x.emballe).length;
  const pct = t.length + a.length ? Math.round(100 * (tf + ae) / (t.length + a.length)) : 0;
  const retard = t.filter(x => !x.fait && x.echeance && x.echeance < today()).length;
  return `<button class="card vcard" data-vy="${v.id}"><div class="vh"><span class="ve">${v.modele ? '🧳' : '✈️'}</span><div style="flex:1;min-width:0"><h3>${esc(v.nom)}</h3>
    <div class="vd">${esc([v.destination, datesTxt(v)].filter(Boolean).join(' · '))}</div></div></div>
    <div class="tags">${quand(v)}${v.modele ? '<span class="tag mod">modèle</span>' : ''}${pv ? '<span class="tag">🤿 carnet</span>' : ''}${retard ? `<span class="tag late">${plur(retard, 'tâche')} en retard</span>` : ''}</div>
    <div class="vs"><span>✅ ${tf}/${t.length} préparatifs</span><span>🧳 ${ae}/${a.length} affaires</span></div>
    ${t.length + a.length && !v.modele ? `<div class="prog"><i style="width:${pct}%"></i></div>` : ''}</button>`;
}

function voyageForm(v) {
  const n = !v; v = v || { voyageurs: membres.map(m => m.prenom).filter(Boolean).join(', ') };
  const sources = VY.filter(x => x.id !== v.id).sort((a, b) => b.modele - a.modele || (b.date_debut || '').localeCompare(a.date_debut || ''));
  openSheet(n ? 'Nouveau voyage' : 'Modifier le voyage', `<form class="f" id="fv">
    ${fld('Nom', inp('v_nom', v.nom, 'required placeholder="ex. Bonaire 2027"'))}
    ${fld('Destination', inp('v_dest', v.destination))}
    <div class="row2">${fld('Départ', `<input type="date" id="v_d1" value="${esc(v.date_debut || '')}">`)}${fld('Retour', `<input type="date" id="v_d2" value="${esc(v.date_fin || '')}">`)}</div>
    ${fld('Voyageurs', inp('v_qui', v.voyageurs))}
    ${fld('Notes', `<textarea id="v_notes">${esc(v.notes || '')}</textarea>`)}
    ${n ? `${fld('Partir d\'un modèle ou d\'un voyage', `<select id="v_src">${opts(sources.map(s => [s.id, (s.modele ? '🧳 ' : '') + s.nom + (s.date_debut ? ' (' + s.date_debut.slice(0, 4) + ')' : '')]), lsg('og-src', ''), 'Aucun (partir de zéro)')}</select>`)}
      <div class="chk" id="v_copy"><label class="check"><input type="checkbox" id="v_cp" checked><span>Reprendre les préparatifs (remis à faire)</span></label>
      <label class="check"><input type="checkbox" id="v_cb" checked><span>Reprendre les sacs et les affaires (remis à préparer)</span></label></div>
      <label class="check" id="v_defF"><input type="checkbox" id="v_def" checked><span>Ajouter les préparatifs courants (vol, hébergement, passeports, assurance, garde des chats…)</span></label>` : ''}
    <label class="check"><input type="checkbox" id="v_mod"${v.modele ? ' checked' : ''}><span>C'est un modèle (réutilisable, sans dates)</span></label>
    ${!n ? `<label class="check"><input type="checkbox" id="v_arch"${v.archive ? ' checked' : ''}><span>Archivé (classé dans les voyages passés)</span></label>` : ''}
    <p class="err" id="v_err"></p>
    <div class="foot">${!n ? '<button class="btn danger" type="button" id="v_del">Supprimer</button><span class="spacer"></span>' : ''}<button class="btn pri" type="submit">${n ? 'Créer' : 'Enregistrer'}</button></div></form>`,
    { back: n ? null : () => openVoyage(v.id, 'infos') });
  const paintSrc = () => { if (!$('v_src')) return; const s = !!$('v_src').value; $('v_copy').hidden = !s; $('v_defF').hidden = s; };
  if ($('v_src')) { $('v_src').onchange = paintSrc; paintSrc(); }
  $('fv').onsubmit = async e => {
    e.preventDefault();
    const row = { nom: val('v_nom'), destination: val('v_dest'), date_debut: val('v_d1'), date_fin: val('v_d2'), voyageurs: val('v_qui'), notes: val('v_notes'), modele: $('v_mod').checked };
    if (row.date_debut && row.date_fin && row.date_fin < row.date_debut) { $('v_err').textContent = 'Le retour est avant le départ.'; return; }
    if ($('v_arch')) row.archive = $('v_arch').checked;
    try {
      if (n) {
        const nv = await ins('org_voyages', row); VY = rep(VY, nv);
        const src = $('v_src').value; lss('og-src', src);
        if (src) await copierVoyage(src, nv.id, { prep: $('v_cp').checked, bag: $('v_cb').checked });
        else if ($('v_def').checked) VT = [...VT, ...await insMany('org_voyage_taches', DEFAUT_T.map((t, i) => ({ voyage_id: nv.id, titre: t, categorie: SUGG_T.find(s => s[0] === t)[1], ordre: i })))];
        voySub = nv.modele ? 'modeles' : 'avenir'; saveCache(); openVoyage(nv.id, 'prep');
      } else { VY = rep(VY, await upd('org_voyages', v.id, row)); saveCache(); openVoyage(v.id, 'infos'); }
    } catch (err) { $('v_err').textContent = err.message; }
  };
  if ($('v_del')) $('v_del').onclick = () => confirmer('Supprimer le voyage', `Supprimer « <b>${esc(v.nom)}</b> » avec ses préparatifs, sacs et affaires ?`, 'Supprimer', async () => {
    await del('org_voyages', v.id); VY = VY.filter(x => x.id !== v.id); VT = VT.filter(x => x.voyage_id !== v.id); SA = SA.filter(x => x.voyage_id !== v.id); AF = AF.filter(x => x.voyage_id !== v.id);
    saveCache(); closeSheet(); toast('Voyage supprimé');
  }, () => voyageForm(v));
}

async function copierVoyage(srcId, destId, { prep = true, bag = true, sacIds = null, sansAffectation = true } = {}) {
  if (prep) {
    const exist = new Set(taches(destId).map(t => norm(t.titre)));
    const rows = taches(srcId).filter(t => !exist.has(norm(t.titre))).map(t => ({ voyage_id: destId, titre: t.titre, categorie: t.categorie, lien: t.lien, note: t.note, ordre: t.ordre }));
    VT = [...VT, ...await insMany('org_voyage_taches', rows)];
  }
  if (bag) {
    const map = {};
    for (const s of sacs(srcId).filter(s => !sacIds || sacIds.includes(s.id))) {
      const meme = sacs(destId).find(d => norm(d.nom) === norm(s.nom));
      if (meme) map[s.id] = meme.id;
      else { const ns = await ins('org_sacs', { voyage_id: destId, nom: s.nom, proprietaire: s.proprietaire, ordre: s.ordre }); SA = [...SA, ns]; map[s.id] = ns.id; }
    }
    const rows = affaires(srcId).filter(a => a.sac_id ? map[a.sac_id] : sansAffectation)
      .map(a => ({ voyage_id: destId, sac_id: a.sac_id ? map[a.sac_id] : null, nom: a.nom, quantite: a.quantite, categorie: a.categorie, note: a.note, ordre: a.ordre }));
    AF = [...AF, ...await insMany('org_affaires', rows)];
  }
}

let voyTab = 'prep', prepVue = lsg('og-prepvue', 'cat');
// toutes les choses à faire d'un voyage, sous une même forme (organiseur + préparatifs du carnet de plongée)
function tachesU(v) {
  const pv = pvOf(v);
  return [...taches(v.id).filter(quiOk).map(x => ({ src: 'org', id: x.id, titre: x.titre, cat: CAT_T[x.categorie] ? x.categorie : 'autre', echeance: x.echeance, fait: x.fait, x, v })),
    ...(pv ? pvPrep(pv.data).map(x => ({ src: 'pl', id: x.id, titre: x.label, cat: 'plongee', echeance: x.echeance || null, fait: !!x.ok, x, v })) : [])];
}
const catLib = k => k === 'plongee' ? '🤿 Carnet de plongée' : CAT_T[k] || CAT_T.autre;
// regroupe par échéance : en retard, aujourd'hui, 7 jours, puis par mois ; sans date ; faits
function parDate(items, ligne, { faits = true } = {}) {
  const t = today(), j7 = new Date(Date.now() + 7 * 864e5).toLocaleDateString('sv-SE');
  const cle = u => u.fait ? 'z-fait' : !u.echeance ? 'y-sans' : u.echeance < t ? 'a-retard' : u.echeance === t ? 'b-jour' : u.echeance <= j7 ? 'c-sem' : 'd-' + u.echeance.slice(0, 7);
  const lib = k => ({ 'a-retard': '⚠︎ En retard', 'b-jour': "Aujourd'hui", 'c-sem': '7 prochains jours', 'y-sans': 'Sans date', 'z-fait': '✓ Fait' })[k] || (MOISL[+k.slice(7) - 1] + ' ' + k.slice(2, 6));
  const list = items.filter(u => faits || !u.fait).sort((a, b) => cle(a).localeCompare(cle(b)) || (a.echeance || '').localeCompare(b.echeance || '') || a.titre.localeCompare(b.titre, 'fr'));
  let h = '';
  for (const k of uniq(list.map(cle))) { const its = list.filter(u => cle(u) === k);
    h += `<h3 class="group"${k === 'a-retard' ? ' style="color:var(--red)"' : ''}>${lib(k)} <small>${its.length}</small></h3><div class="colist">${its.map(ligne).join('')}</div>`; }
  return h;
}
const quandTxt = d => { if (!d) return ''; const n = daysBetween(today(), d); return n === 0 ? "aujourd'hui" : n === 1 ? 'demain' : n === -1 ? 'hier' : n < 0 ? `il y a ${-n} j` : n <= 7 ? `dans ${n} j` : 'le ' + fmtCourt(d); };
// ligne d'une tâche (même attributs que la vue par catégorie, pour garder les mêmes actions)
function ligneU(u, { voyageNom = false, cat = true, global = false } = {}) {
  const late = !u.fait && u.echeance && u.echeance < today(), x = u.x;
  const info = [voyageNom && '✈️ ' + u.v.nom, cat && catLib(u.cat), u.echeance && (u.fait ? fmtCourt(u.echeance) : quandTxt(u.echeance)),
    u.src === 'org' && x.cout != null && eur(x.cout), u.src === 'org' && x.reference && 'réf. ' + x.reference, u.src === 'pl' ? x.note : x.note].filter(Boolean).join(' · ');
  const [d, k, del] = u.src === 'org' ? ['ta', 'tk', 'td'] : ['pp', 'ppk', 'ppd'];
  return `<div class="co${u.fait ? ' done' : ''}" data-${d}="${esc(u.id)}"${global ? ` data-vo="${u.v.id}"` : ''}><button class="cbox" data-${k}="${esc(u.id)}"aria-label="${u.fait ? 'Décocher' : 'Cocher'} ${esc(u.titre)}">${u.fait ? '✓' : ''}</button>
    <div class="cbody"><div>${esc(u.titre)}${u.src === 'org' ? pastille(x) : ''}</div>${info ? `<small${late ? ' style="color:var(--red)"' : ''}>${esc(info)}</small>` : ''}</div><span></span>
    ${global ? '<span></span>' : `<button class="cdel" data-${del}="${esc(u.id)}" aria-label="Supprimer ${esc(u.titre)}">✕</button>`}</div>`;
}
function openVoyage(id, tab) {
  const v = voyage(id); if (!v) return closeSheet();
  if (tab) voyTab = tab;
  const pv = pvOf(v), pp = pv ? pvPrep(pv.data) : [];
  const t = taches(id), a = affaires(id), budget = t.reduce((s, x) => s + (Number(x.cout) || 0), 0);
  const facts = `<div class="facts"><div class="fact"><span>Dates</span><strong>${esc(datesTxt(v))}</strong></div>
    ${v.destination ? `<div class="fact"><span>Destination</span><strong>${esc(v.destination)}</strong></div>` : ''}
    <div class="fact"><span>Préparatifs</span><strong>${t.filter(x => x.fait).length + pp.filter(x => x.ok).length}/${t.length + pp.length}</strong></div>
    ${pv ? `<div class="fact"><span>Carnet de plongée</span><strong><a class="lien" href="${esc(lienPlongee(pv))}" target="_blank" rel="noopener">🤿 Ouvrir</a></strong></div>` : ''}
    <div class="fact"><span>Affaires prêtes</span><strong>${a.filter(x => x.emballe).length}/${a.length}</strong></div>
    ${budget ? `<div class="fact"><span>Budget saisi</span><strong>${eur(budget)}</strong></div>` : ''}</div>`;
  let body = facts + seg('voTab', [['prep', 'Préparatifs'], ['bag', 'Bagages'], ['infos', 'Infos']], voyTab);
  body += voyTab === 'prep' ? prepHtml(v) : voyTab === 'bag' ? bagHtml(v) : infosHtml(v);
  openSheet(v.nom, body, { key: 'voy:' + id, actions: `<button class="iconbtn" id="voDup" aria-label="Dupliquer le voyage" title="Dupliquer">${I_COPY}</button><button class="iconbtn" id="voEdit" aria-label="Modifier le voyage" title="Modifier">${I_EDIT}</button>` });
  bindSeg('voTab', k => openVoyage(id, k));
  $('voEdit').onclick = () => voyageForm(v);
  $('voDup').onclick = () => dupliquerForm(v);
  bindQui(() => openVoyage(id));
  if (voyTab === 'prep') bindPrep(v); else if (voyTab === 'bag') bindBag(v); else bindInfos(v);
}

/* préparatifs */
function prepHtml(v) {
  const pv = pvOf(v), pp = pv ? pvPrep(pv.data) : [];
  const t = taches(v.id).filter(quiOk), have = new Set([...t.map(x => norm(x.titre)), ...pp.map(x => norm(x.label))]);
  const sugg = SUGG_T.filter(s => !have.has(norm(s[0])));
  const ligne = x => {
    const late = !x.fait && x.echeance && x.echeance < today();
    const info = [x.echeance && (late ? '⚠︎ ' : '') + 'avant le ' + fmtCourt(x.echeance), x.cout != null && eur(x.cout), x.reference && 'réf. ' + x.reference, x.fait && x.fait_le && 'fait le ' + fmtCourt(x.fait_le), x.note].filter(Boolean).join(' · ');
    return `<div class="co${x.fait ? ' done' : ''}" data-ta="${x.id}"><button class="cbox" data-tk="${x.id}" aria-label="${x.fait ? 'Décocher' : 'Cocher'} ${esc(x.titre)}">${x.fait ? '✓' : ''}</button>
      <div class="cbody"><div>${esc(x.titre)}${pastille(x)}</div>${info ? `<small${late ? ' style="color:var(--red)"' : ''}>${esc(info)}</small>` : ''}</div><span></span>
      <button class="cdel" data-td="${x.id}" aria-label="Supprimer ${esc(x.titre)}">✕</button></div>`;
  };
  let groupes = '';
  if (pv) groupes += `<h3 class="group">🤿 Carnet de plongée <small>${pp.filter(x => !x.ok).length ? plur(pp.filter(x => !x.ok).length, 'à faire', 'à faire') : pp.length ? 'tout est fait' : 'vide'} · synchronisé</small></h3>`
    + (pp.length ? `<div class="colist">${pp.map(x => `<div class="co${x.ok ? ' done' : ''}" data-pp="${esc(x.id)}"><button class="cbox" data-ppk="${esc(x.id)}" aria-label="${x.ok ? 'Décocher' : 'Cocher'} ${esc(x.label)}">${x.ok ? '✓' : ''}</button>
        <div class="cbody"><div>${esc(x.label)}</div>${x.note ? `<small>${esc(x.note)}</small>` : ''}</div><span></span><button class="cdel" data-ppd="${esc(x.id)}" aria-label="Supprimer ${esc(x.label)}">✕</button></div>`).join('')}</div>`
      : '<p class="mini">Aucun préparatif dans le carnet : choisis « 🤿 Carnet de plongée » dans la liste ci-dessus pour en ajouter.</p>');
  for (const [k, l] of Object.entries(CAT_T)) {
    const items = t.filter(x => (CAT_T[x.categorie] ? x.categorie : 'autre') === k).sort((a, b) => a.fait - b.fait || (a.echeance || '9').localeCompare(b.echeance || '9') || a.ordre - b.ordre);
    if (items.length) groupes += `<h3 class="group">${l} <small>${items.filter(x => !x.fait).length ? plur(items.filter(x => !x.fait).length, 'à faire', 'à faire') : 'tout est fait'}</small></h3><div class="colist">${items.map(ligne).join('')}</div>`;
  }
  if (prepVue === 'date') groupes = parDate(tachesU(v), u => ligneU(u));
  return `${seg('pvSeg', [['cat', 'Par catégorie'], ['date', 'Par date']], prepVue)}${quiBar()}
    <form class="addco" id="tAdd"><input id="tTxt" placeholder="Ajouter une chose à faire" autocomplete="off" aria-label="Nouvelle tâche">
      <input type="date" id="tDate" aria-label="À faire avant le (facultatif)" title="À faire avant le (facultatif)" style="flex:0 1 160px;min-width:140px">
      <select id="tCat" aria-label="Catégorie">${Object.entries(CAT_T).map(([k, l]) => `<option value="${k}"${k === lsg('og-tcat', 'transport') ? ' selected' : ''}>${l}</option>`).join('')}${pv ? `<option value="plongee"${lsg('og-tcat', '') === 'plongee' ? ' selected' : ''}>🤿 Carnet de plongée</option>` : ''}</select>
      <button class="btn pri" type="submit" aria-label="Ajouter">+</button></form>
    ${sugg.length && prepVue === 'cat' ? `<div class="qadd" aria-label="Suggestions">${sugg.map(s => `<button type="button" data-sg="${esc(s[0])}">+ ${esc(s[0])}</button>`).join('')}</div>` : ''}
    ${groupes || '<div class="empty">Aucun préparatif. Ajoute-en ci-dessus ou touche une suggestion.</div>'}`;
}
function bindPrep(v) {
  const pv = pvOf(v);
  bindSeg('pvSeg', k => { prepVue = k; lss('og-prepvue', k); openVoyage(v.id); });
  const add = async (titre, categorie, echeance = null) => {
    try {
      if (categorie === 'plongee' && pv) await pvSave(pv, d => ({ ...d, prep: [...pvPrep(d), { id: 'p' + Date.now().toString(36), label: titre.slice(0, 80), ok: false, note: '', ...(echeance ? { echeance } : {}) }] }));
      else VT = [...VT, await ins('org_voyage_taches', { voyage_id: v.id, titre, categorie, echeance, ordre: taches(v.id).length })];
      saveCache(); openVoyage(v.id);
    } catch (e) { fail(e); } };
  const majP = fn => pvSave(pvOf(v), d => ({ ...d, prep: fn(pvPrep(d).map(x => ({ ...x }))) })).then(() => openVoyage(v.id)).catch(fail);
  document.querySelectorAll('[data-ppk]').forEach(b => b.onclick = e => { e.stopPropagation(); cochePrep(pvOf(v), b.dataset.ppk, bascule(b)); planVoyage(v.id); });
  document.querySelectorAll('[data-ppd]').forEach(b => b.onclick = e => { e.stopPropagation(); majP(L => L.filter(x => x.id !== b.dataset.ppd)); });
  document.querySelectorAll('[data-pp]').forEach(d => d.onclick = e => { if (e.target.closest('.cbox,.cdel')) return; prepPlongeeForm(v, d.dataset.pp); });
  $('tAdd').onsubmit = e => { e.preventDefault(); const t = val('tTxt'); lss('og-tcat', $('tCat').value); if (t) add(t, $('tCat').value, val('tDate')); };
  document.querySelectorAll('[data-sg]').forEach(b => b.onclick = () => add(b.dataset.sg, SUGG_T.find(s => s[0] === b.dataset.sg)[1]));
  document.querySelectorAll('[data-tk]').forEach(b => b.onclick = e => { e.stopPropagation(); cocheTache(b.dataset.tk, bascule(b)); planVoyage(v.id); });
  document.querySelectorAll('[data-td]').forEach(b => b.onclick = async e => { e.stopPropagation(); try { await del('org_voyage_taches', b.dataset.td); VT = VT.filter(y => y.id !== b.dataset.td); saveCache(); openVoyage(v.id); } catch (err) { fail(err); } });
  document.querySelectorAll('[data-ta]').forEach(d => d.onclick = e => { if (e.target.closest('.cbox,.cdel')) return; tacheForm(v, VT.find(y => y.id === d.dataset.ta)); });
}
function tacheForm(v, x) {
  openSheet('Préparatif', `<form class="f" id="ft">
    ${fld('Quoi', inp('t_t', x.titre, 'required'))}
    ${selQui('t_q', x.pour === undefined ? null : x.pour)}
    <div class="row2">${fld('Catégorie', `<select id="t_c">${Object.entries(CAT_T).map(([k, l]) => `<option value="${k}"${k === x.categorie ? ' selected' : ''}>${l}</option>`).join('')}</select>`)}
      ${fld('À faire avant le', `<input type="date" id="t_e" value="${esc(x.echeance || '')}">`)}</div>
    <div class="row2">${fld('Coût (€)', inpNum('t_px', x.cout, 'Facultatif'))}${fld('N° de réservation', inp('t_ref', x.reference))}</div>
    ${fld('Lien', inp('t_l', x.lien, 'type="url" inputmode="url" placeholder="https://"'))}
    ${fld('Note', `<textarea id="t_n">${esc(x.note || '')}</textarea>`)}
    <label class="check"><input type="checkbox" id="t_f"${x.fait ? ' checked' : ''}><span>Fait</span></label>
    ${chkSecret('t_s', x)}
    <div class="foot"><button class="btn pri" type="submit">Enregistrer</button></div></form>`, { back: () => openVoyage(v.id) });
  $('ft').onsubmit = async e => {
    e.preventDefault(); const f = $('t_f').checked;
    try { VT = rep(VT, await upd('org_voyage_taches', x.id, { titre: val('t_t'), secret: lireSecret('t_s', x), pour: lireQui('t_q', x.pour), categorie: $('t_c').value, echeance: val('t_e'), cout: nval('t_px'), reference: val('t_ref'), lien: val('t_l'), note: val('t_n'), fait: f, fait_le: f ? (x.fait_le || today()) : null })); saveCache(); openVoyage(v.id); } catch (err) { fail(err); }
  };
}

/* bagages */
function bagHtml(v) {
  const S = sacs(v.id), A = affaires(v.id), cur = lastSac[v.id] && S.some(s => s.id === lastSac[v.id]) ? lastSac[v.id] : (S[0] || {}).id || '';
  const have = new Set(A.map(a => norm(a.nom)));
  const ligne = a => `<div class="co${a.emballe ? ' done' : ''}" data-af="${a.id}"><button class="cbox" data-ak="${a.id}" aria-label="${a.emballe ? 'Retirer' : 'Marquer prêt'} : ${esc(a.nom)}">${a.emballe ? '✓' : ''}</button>
    <div class="cbody"><div>${a.quantite > 1 ? `<b>${a.quantite} ×</b> ` : ''}${esc(a.nom)}</div>${a.categorie || a.note ? `<small>${esc([a.categorie, a.note].filter(Boolean).join(' · '))}</small>` : ''}</div>
    <select class="cmag" data-am="${a.id}" aria-label="Sac de ${esc(a.nom)}">${opts(S.map(s => [s.id, s.nom]), a.sac_id || '', 'Sans sac')}</select>
    <button class="cdel" data-ad="${a.id}" aria-label="Supprimer ${esc(a.nom)}">✕</button></div>`;
  const groupe = (s, items) => `<div class="sach"><h3 class="group" style="flex:1">${esc(s ? s.nom : 'Sans sac')}${s && s.proprietaire ? ` <small>${esc(s.proprietaire)}</small>` : ''} <small>${items.filter(x => x.emballe).length}/${items.length} prêts</small></h3>
    ${s ? `<button class="btn sm" data-se="${s.id}" aria-label="Modifier le sac ${esc(s.nom)}">${I_EDIT}</button>` : ''}</div>
    ${items.length ? `<div class="colist">${items.sort((a, b) => a.emballe - b.emballe || String(a.categorie || '').localeCompare(String(b.categorie || ''), 'fr') || a.nom.localeCompare(b.nom, 'fr')).map(ligne).join('')}</div>` : '<p class="mini">Sac vide.</p>'}`;
  let corps = S.map(s => groupe(s, A.filter(a => a.sac_id === s.id))).join('');
  const sans = A.filter(a => !a.sac_id || !S.some(s => s.id === a.sac_id)); if (sans.length) corps += groupe(null, sans);
  return `<div class="foot" style="justify-content:flex-start;margin:0 0 12px"><button class="btn sm" id="sNew">+ Sac</button><button class="btn sm" id="bImp">${I_COPY}Reprendre d'un autre voyage</button>
      ${A.some(a => a.emballe) ? '<button class="btn sm" id="bReset">Tout remettre à préparer</button>' : ''}<button class="btn sm" id="bShare">${I_SHARE}Partager</button><button class="btn sm" id="bPlong">🤿 Matériel de plongée</button></div>
    <form class="addco" id="aAdd"><input id="aTxt" placeholder="Ajouter une affaire (ex. 3 t-shirts)" autocomplete="off" aria-label="Nouvelle affaire">
      <select id="aSac" aria-label="Sac">${opts(S.map(s => [s.id, s.nom]), cur, 'Sans sac')}</select>
      <button class="btn pri" type="submit" aria-label="Ajouter">+</button></form>
    <div class="qadd">${SUGG_A.filter(s => !have.has(norm(s[0]))).map(s => `<button type="button" data-as="${esc(s[0])}">+ ${esc(s[0])}</button>`).join('')}</div>
    ${A.length || S.length ? corps : '<div class="empty"><p>Crée tes sacs (valise Chris, valise Véro, bagage cabine, sac de plongée…) puis ajoute les affaires.</p><p>Ou reprends les bagages d\'un voyage précédent ou d\'un modèle.</p></div>'}`;
}
function parseQte(t) { const m = t.match(/^(\d+)\s*(?:x|×)?\s+(.+)$/i); return m ? { q: parseInt(m[1], 10), nom: m[2].trim() } : { q: 1, nom: t.trim() }; }
function bindBag(v) {
  const add = async (texte, categorie) => {
    const { q, nom } = parseQte(texte), sac = $('aSac').value || null; lastSac[v.id] = sac;
    try { AF = [...AF, await ins('org_affaires', { voyage_id: v.id, sac_id: sac, nom, quantite: q, categorie, ordre: affaires(v.id).length })]; saveCache(); openVoyage(v.id); setTimeout(() => $('aTxt') && $('aTxt').focus(), 0); } catch (e) { fail(e); }
  };
  $('aAdd').onsubmit = e => { e.preventDefault(); const t = val('aTxt'); if (t) add(t, null); };
  $('aSac').onchange = () => { lastSac[v.id] = $('aSac').value; };
  document.querySelectorAll('[data-as]').forEach(b => b.onclick = () => add(b.dataset.as, SUGG_A.find(s => s[0] === b.dataset.as)[1]));
  document.querySelectorAll('[data-ak]').forEach(b => b.onclick = e => {
    e.stopPropagation(); const id = b.dataset.ak, emballe = bascule(b);
    AF = local(AF, id, { emballe }); enFile('a' + id, () => upd('org_affaires', id, { emballe })); planVoyage(v.id);
  });
  document.querySelectorAll('[data-am]').forEach(s => { s.onclick = e => e.stopPropagation(); s.onchange = async () => { try { AF = rep(AF, await upd('org_affaires', s.dataset.am, { sac_id: s.value || null })); saveCache(); openVoyage(v.id); } catch (err) { fail(err); } }; });
  document.querySelectorAll('[data-ad]').forEach(b => b.onclick = async e => { e.stopPropagation(); try { await del('org_affaires', b.dataset.ad); AF = AF.filter(y => y.id !== b.dataset.ad); saveCache(); openVoyage(v.id); } catch (err) { fail(err); } });
  document.querySelectorAll('[data-af]').forEach(d => d.onclick = e => { if (e.target.closest('.cbox,.cdel,select')) return; affaireForm(v, AF.find(y => y.id === d.dataset.af)); });
  document.querySelectorAll('[data-se]').forEach(b => b.onclick = () => sacForm(v, SA.find(s => s.id === b.dataset.se)));
  $('sNew').onclick = () => sacForm(v);
  $('bImp').onclick = () => importBagages(v);
  $('bPlong').onclick = async () => { try { await ajouterSacPlongee(v); openVoyage(v.id, 'bag'); toast('Matériel de plongée ajouté'); } catch (e) { fail(e); } };
  $('bShare').onclick = () => partagerTexte(v.nom + ' — bagages', sacs(v.id).concat([null]).map(s => {
    const it = affaires(v.id).filter(a => s ? a.sac_id === s.id : !a.sac_id); if (!it.length) return '';
    return `${s ? s.nom : 'Sans sac'}\n${it.map(a => `${a.emballe ? '☑' : '☐'} ${a.quantite > 1 ? a.quantite + ' × ' : ''}${a.nom}`).join('\n')}`;
  }).filter(Boolean).join('\n\n'));
  if ($('bReset')) $('bReset').onclick = async () => {
    const { error } = await sb.from('org_affaires').update({ emballe: false }).eq('voyage_id', v.id); if (error) return fail(error);
    AF = AF.map(a => a.voyage_id === v.id ? { ...a, emballe: false } : a); saveCache(); openVoyage(v.id);
  };
}
function sacForm(v, s) {
  const n = !s; s = s || {};
  openSheet(n ? 'Nouveau sac' : 'Sac', `<form class="f" id="fs">
    ${fld('Nom', inp('s_nom', s.nom, 'required placeholder="ex. Valise Chris, Bagage cabine, Sac plongée"'))}
    ${fld('À qui', inp('s_qui', s.proprietaire, 'list="dlQui"'))}${dlist('dlQui', membres.map(m => m.prenom).concat(SA.map(x => x.proprietaire)))}
    <div class="foot">${!n ? '<button class="btn danger" type="button" id="s_del">Supprimer le sac</button><span class="spacer"></span>' : ''}<button class="btn pri" type="submit">${n ? 'Créer' : 'Enregistrer'}</button></div></form>`, { back: () => openVoyage(v.id) });
  $('fs').onsubmit = async e => {
    e.preventDefault();
    try {
      const row = { nom: val('s_nom'), proprietaire: val('s_qui') };
      const r = n ? await ins('org_sacs', { ...row, voyage_id: v.id, ordre: sacs(v.id).length }) : await upd('org_sacs', s.id, row);
      SA = rep(SA, r); if (n) lastSac[v.id] = r.id; saveCache(); openVoyage(v.id, 'bag');
    } catch (err) { fail(err); }
  };
  if ($('s_del')) $('s_del').onclick = () => confirmer('Supprimer le sac', `Supprimer « <b>${esc(s.nom)}</b> » ? Ses affaires restent dans le voyage, « sans sac ».`, 'Supprimer', async () => {
    await del('org_sacs', s.id); SA = SA.filter(x => x.id !== s.id); AF = AF.map(a => a.sac_id === s.id ? { ...a, sac_id: null } : a); saveCache(); openVoyage(v.id, 'bag');
  }, () => sacForm(v, s));
}
function affaireForm(v, a) {
  openSheet('Affaire', `<form class="f" id="fa">
    <div class="row2">${fld('Quoi', inp('a_nom', a.nom, 'required'))}${fld('Quantité', `<input id="a_q" type="text" inputmode="numeric" value="${a.quantite}">`)}</div>
    <div class="row2">${fld('Sac', `<select id="a_s">${opts(sacs(v.id).map(s => [s.id, s.nom]), a.sac_id || '', 'Sans sac')}</select>`)}
      ${fld('Catégorie', inp('a_c', a.categorie, 'list="dlCatA"'))}</div>${dlist('dlCatA', CAT_A.concat(AF.map(x => x.categorie)))}
    ${fld('Note', inp('a_n', a.note))}
    <div class="foot"><button class="btn pri" type="submit">Enregistrer</button></div></form>`, { back: () => openVoyage(v.id) });
  $('fa').onsubmit = async e => {
    e.preventDefault();
    try { AF = rep(AF, await upd('org_affaires', a.id, { nom: val('a_nom'), quantite: Math.max(1, parseInt(val('a_q'), 10) || 1), sac_id: $('a_s').value || null, categorie: val('a_c'), note: val('a_n') })); saveCache(); openVoyage(v.id); } catch (err) { fail(err); }
  };
}
function importBagages(v) {
  const src = VY.filter(x => x.id !== v.id && (sacs(x.id).length || affaires(x.id).length)).sort((a, b) => b.modele - a.modele || (b.date_debut || '').localeCompare(a.date_debut || ''));
  if (!src.length) { toast('Aucun autre voyage avec des bagages'); return; }
  let cur = src[0].id;
  const paint = () => {
    const S = sacs(cur), sans = affaires(cur).filter(a => !a.sac_id).length;
    openSheet('Reprendre des bagages', `<form class="f" id="fi">
      ${fld('Depuis', `<select id="i_src">${src.map(s => `<option value="${s.id}"${s.id === cur ? ' selected' : ''}>${esc((s.modele ? '🧳 ' : '') + s.nom + (s.date_debut ? ' (' + s.date_debut.slice(0, 4) + ')' : ''))}</option>`).join('')}</select>`)}
      <div class="chk">${S.map(s => `<label class="check"><input type="checkbox" data-is="${s.id}" checked><span>${esc(s.nom)} <small class="mini">${plur(affaires(cur).filter(a => a.sac_id === s.id).length, 'affaire')}</small></span></label>`).join('')}
      ${sans ? `<label class="check"><input type="checkbox" id="i_sans" checked><span>Affaires sans sac <small class="mini">${sans}</small></span></label>` : ''}</div>
      <p class="status">Les affaires sont recopiées « à préparer ». Un sac du même nom est complété (sans doublon de sac).</p>
      <div class="foot"><button class="btn pri" type="submit">Reprendre</button></div></form>`, { back: () => openVoyage(v.id, 'bag') });
    $('i_src').onchange = () => { cur = $('i_src').value; paint(); };
    $('fi').onsubmit = async e => {
      e.preventDefault();
      const ids = [...document.querySelectorAll('[data-is]')].filter(c => c.checked).map(c => c.dataset.is);
      try { await copierVoyage(cur, v.id, { prep: false, bag: true, sacIds: ids, sansAffectation: !!($('i_sans') && $('i_sans').checked) }); saveCache(); openVoyage(v.id, 'bag'); toast('Bagages repris'); } catch (err) { fail(err); }
    };
  };
  paint();
}
function dupliquerForm(v) {
  openSheet('Dupliquer « ' + v.nom + ' »', `<form class="f" id="fd">
    ${fld('Nom du nouveau voyage', inp('d_nom', v.modele ? '' : v.nom.replace(/\s*\d{4}$/, '') + ' ' + (annee() + 1), 'required'))}
    ${fld('Destination', inp('d_dest', v.destination))}
    <div class="row2">${fld('Départ', '<input type="date" id="d_d1">')}${fld('Retour', '<input type="date" id="d_d2">')}</div>
    <div class="chk"><label class="check"><input type="checkbox" id="d_p" checked><span>Préparatifs (remis à faire)</span></label>
    <label class="check"><input type="checkbox" id="d_b" checked><span>Sacs et affaires (remis à préparer)</span></label>
    <label class="check"><input type="checkbox" id="d_m"><span>En faire un modèle</span></label></div>
    <div class="foot"><button class="btn pri" type="submit">Dupliquer</button></div></form>`, { back: () => openVoyage(v.id) });
  $('fd').onsubmit = async e => {
    e.preventDefault();
    try {
      const nv = await ins('org_voyages', { nom: val('d_nom'), destination: val('d_dest'), date_debut: val('d_d1'), date_fin: val('d_d2'), voyageurs: v.voyageurs, notes: v.notes, modele: $('d_m').checked });
      VY = rep(VY, nv); await copierVoyage(v.id, nv.id, { prep: $('d_p').checked, bag: $('d_b').checked });
      voySub = nv.modele ? 'modeles' : 'avenir'; saveCache(); openVoyage(nv.id, 'prep'); toast('Voyage dupliqué');
    } catch (err) { fail(err); }
  };
}
function infosHtml(v) {
  const t = taches(v.id).filter(x => x.cout != null || x.reference || x.lien), pv = pvOf(v), d = pv ? pv.data : null;
  const plongee = pv ? `<h3 class="group">🤿 Carnet de plongée <small>${esc(d.nom || '')}${d.zone ? ' · ' + esc(zoneNom(d.zone)) : ''}</small></h3>
    ${(d.etapes || []).length ? `<div class="colist">${d.etapes.slice().sort((a, b) => (a.du || '').localeCompare(b.du || '')).map(e => `<div class="co ro"><span class="mini">${fmtCourt(e.du)}<br>→ ${fmtCourt(e.au)}</span><div class="cbody"><div><b>${esc(e.lieu || '—')}</b>${e.plongee ? ' 🤿' : ''}</div>${e.heb ? `<small>🏨 ${esc(e.heb)}</small>` : ''}</div><span></span></div>`).join('')}</div>` : ''}
    ${(d.vols || []).length ? `<h3 class="group">✈️ Vols</h3><div class="colist">${d.vols.slice().sort((a, b) => ((a.date || '') + (a.heure || '')).localeCompare((b.date || '') + (b.heure || ''))).map(f => `<div class="co ro"><span class="mini">${fmtCourt(f.date)}${f.heure ? '<br>' + esc(f.heure) : ''}</span><div class="cbody"><div><b>${esc(f.de || '?')} → ${esc(f.a || '?')}</b></div>${f.ref ? `<small>${esc(f.ref)}</small>` : ''}</div><span></span></div>`).join('')}</div>` : ''}
    <p class="mini">Étapes, hébergements et vols se modifient dans le carnet ; les dates du voyage suivent automatiquement.</p>
    <div class="foot" style="justify-content:flex-start"><a class="btn" href="${esc(lienPlongee(pv))}" target="_blank" rel="noopener">🤿 Ouvrir dans le carnet</a><button class="btn" id="iDelier">Délier</button></div>`
    : `<div class="box" style="margin-top:14px"><h3>🤿 Carnet de plongée</h3><p>Relie ce voyage à celui du carnet de plongée : étapes, vols et préparatifs partagés.</p><button class="btn" id="iLier">Lier au carnet de plongée</button></div>`;
  return `${v.voyageurs ? `<div class="note"><b>Voyageurs</b>${esc(v.voyageurs)}</div>` : ''}
    ${v.notes ? `<div class="note"><b>Notes</b>${esc(v.notes)}</div>` : ''}
    ${t.length ? `<h3 class="group">Réservations et coûts</h3><div class="colist">${t.map(x => `<div class="co ro" data-ta="${x.id}"><span>${x.fait ? '✅' : '⏳'}</span><div class="cbody"><div>${esc(x.titre)}</div><small>${[x.reference && 'réf. ' + esc(x.reference), lnk(x.lien)].filter(Boolean).join(' · ')}</small></div><span class="px">${eur(x.cout)}</span></div>`).join('')}</div>` : ''}
    <div class="foot" style="justify-content:flex-start;margin-top:16px"><button class="btn" id="iEdit">${I_EDIT}Modifier</button><button class="btn" id="iDup">${I_COPY}Dupliquer</button>
      ${!v.modele ? `<button class="btn" id="iArch">${v.archive ? 'Désarchiver' : 'Archiver'}</button>` : ''}<button class="btn" id="iShare">${I_SHARE}Partager</button></div>
    ${v.modele ? '' : plongee}`;
}
function bindInfos(v) {
  $('iEdit').onclick = () => voyageForm(v); $('iDup').onclick = () => dupliquerForm(v);
  if ($('iLier')) $('iLier').onclick = () => lierForm(v);
  if ($('iDelier')) $('iDelier').onclick = () => confirmer('Délier du carnet', `Ne plus relier « <b>${esc(v.nom)}</b> » au carnet de plongée ? Rien n'est supprimé, ni ici ni dans le carnet.`, 'Délier', async () => {
    VY = rep(VY, await upd('org_voyages', v.id, { plongee_carnet: null, plongee_doc: null })); saveCache(); openVoyage(v.id, 'infos'); }, () => openVoyage(v.id, 'infos'));
  if ($('iArch')) $('iArch').onclick = async () => { try { VY = rep(VY, await upd('org_voyages', v.id, { archive: !v.archive })); saveCache(); openVoyage(v.id); } catch (e) { fail(e); } };
  document.querySelectorAll('[data-ta]').forEach(d => d.onclick = e => { if (e.target.closest('a')) return; tacheForm(v, VT.find(y => y.id === d.dataset.ta)); });
  $('iShare').onclick = () => partagerTexte(v.nom, [`${v.nom}${v.destination ? ' — ' + v.destination : ''}`, datesTxt(v), '',
    'Préparatifs :', ...taches(v.id).map(x => `${x.fait ? '☑' : '☐'} ${x.titre}${x.reference ? ' (réf. ' + x.reference + ')' : ''}${x.echeance && !x.fait ? ' — avant le ' + fmtCourt(x.echeance) : ''}`)].join('\n'));
}
async function partagerTexte(titre, txt) {
  try { if (navigator.share) await navigator.share({ title: titre, text: txt }); else { await navigator.clipboard.writeText(txt); toast('Copié dans le presse-papiers'); } } catch {}
}

/* ================= ACHATS ================= */
const magNom = id => (MAG.find(m => m.id === id) || {}).nom || '';
const cavNom = id => (CVS.find(c => c.id === id) || {}).nom || '';
const nomListe = l => (l && l.boutique_id && magNom(l.boutique_id)) || (l && l.nom) || '';
const listeNom = id => nomListe(LI.find(l => l.id === id));
const SRC = { org: 'Organiseur', recettes: 'Recettes', cave: 'Cave', chats: 'Mes chats' };
function stockEst(p) { return Math.max(0, Number(p.stock_ref) - Number(p.conso_jour) * Math.max(0, daysBetween(p.date_ref, today()))); }
const UNI = { kg: 'kg', sachet: 'sachets', boite: 'boîtes', piece: 'pièces', unite: 'unités', l: 'l' };
function chatsAlerte() {
  return PD.filter(p => Number(p.conso_jour) > 0 && Math.floor(stockEst(p) / Number(p.conso_jour)) <= (p.seuil_jours || 7));
}
// À acheter, toutes apps confondues : ce qui reste, plus ce qui est coché (ok) et pas encore vidé
const aAcheter = () => listeAchats().filter(x => !x.ok);
function listeAchats() {
  const out = [];
  for (const a of AC.filter(x => !x.fait || x.panier)) { const l = LI.find(y => y.id === a.liste_id); if (l && l.archive) continue;
    out.push({ src: 'org', ok: !!a.fait, id: a.id, nom: a.nom, q: qte(a.quantite, a.unite), g: a.boutique_id || (l && l.boutique_id) || null, info: [a.liste_id && '📋 ' + listeNom(a.liste_id), a.note, a.prix != null && eur(a.prix)], raw: a }); }
  for (const c of RC) out.push({ src: 'recettes', ok: !!c.coche, id: c.id, nom: c.nom, q: qte(c.quantite, c.unite), g: c.magasin_id || null, info: [c.note], raw: c });
  for (const c of CVA.filter(x => !x.fait)) { const v = CVV.find(y => y.id === c.vin_id); const m = magCave(c); out.push({ src: 'cave', ok: !!c.panier, id: c.id, nom: c.libelle, q: c.quantite > 1 ? c.quantite + ' btl' : '1 btl', g: m ? m.id : 'cave', info: [v && v.domaine && !norm(c.libelle).includes(norm(v.domaine)) ? v.domaine : null, c.note], raw: c }); }
  for (const p of chatsAlerte()) { const j = Math.floor(stockEst(p) / Number(p.conso_jour)), m = magFournisseur(p.fournisseur); out.push({ src: 'chats', ok: !!p.panier, id: p.id, nom: p.nom, q: '', g: m ? m.id : 'chats', info: [j <= 0 ? 'rupture estimée' : `reste ~${j} j`, !m && p.fournisseur], raw: p }); }
  return out;
}
const gNom = g => g === null ? 'Sans boutique' : g === 'cave' ? '🍷 Cave · sans caviste' : g === 'chats' ? '🐈 Chats · sans boutique' : (magIcone(MAG.find(m => m.id === g)) + ' ' + (magNom(g) || 'Boutique supprimée')).trim();
const magIcone = m => !m ? '' : m.caviste_id ? '🍷' : /animal/i.test(m.categorie || '') ? '🐈' : '';
const magCaviste = cid => cid ? MAG.find(m => m.caviste_id === cid) : null;
const magFournisseur = f => f ? MAG.find(m => norm(m.nom) === norm(f)) : null;
// boutique d'un vin à racheter : celle du caviste de la ligne, sinon celle du caviste habituel du vin
const magCave = c => { const v = CVV.find(y => y.id === c.vin_id); return magCaviste(c.caviste_id) || magCaviste(v && v.caviste_id) || null; };
// caviste correspondant à une boutique (créé dans la cave si besoin : la boutique devient caviste)
async function cavisteDe(magId) {
  if (!magId) return null; const m = MAG.find(x => x.id === magId); if (!m) return null;
  if (m.caviste_id) return m.caviste_id;
  const c = await ins('cave_cavistes', { nom: m.nom }); CVS = [...CVS, c];
  MAG = MAG.map(x => x.id === m.id ? { ...x, caviste_id: c.id } : x); return c.id;
}

function renderAchats(el) {
  const nb = aAcheter().length;
  const tete = seg('aSeg', [['acheter', `À acheter${nb ? ' (' + nb + ')' : ''}`], ['listes', 'Listes'], ['boutiques', 'Boutiques'], ['historique', 'Historique']], achSub);
  el.innerHTML = tete + '<div id="aBody"></div>';
  bindSeg('aSeg', k => { achSub = k; render(); });
  const b = $('aBody');
  if (achSub === 'acheter') renderAcheter(b); else if (achSub === 'listes') renderListes(b); else if (achSub === 'boutiques') renderBoutiques(b); else renderHisto(b);
}
function ligneAchat(x, { avecSrc = true } = {}) {
  const info = x.info.filter(Boolean).join(' · ');
  const cadeau = x.src === 'org' && CA.find(c => c.achat_id === x.id);
  return `<div class="co${x.ok ? ' done' : ''}" data-it="${x.src}:${x.id}"><button class="cbox" data-ck="${x.src}:${x.id}" aria-label="Acheté : ${esc(x.nom)}">${x.ok ? '✓' : ''}</button>
    <div class="cbody"><div>${x.q ? `<b>${esc(x.q)}</b> ` : ''}${esc(x.nom)}${x.src === 'org' ? pastille(x.raw) : ''}${avecSrc && x.src !== 'org' ? `<span class="src ${x.src}">${SRC[x.src]}</span>` : ''}${cadeau ? '<span class="src cadeau">Cadeau</span>' : ''}</div>${info ? `<small>${esc(info)}</small>` : ''}</div>
    <span></span>${x.src === 'chats' ? '<span></span>' : `<button class="cdel" data-dl="${x.src}:${x.id}" aria-label="Retirer ${esc(x.nom)}">✕</button>`}</div>`;
}
function renderAcheter(el) {
  const tousG = listeAchats().filter(x => x.src !== 'org' || quiOk(x.raw)), gs = [...new Set(tousG.map(x => x.g))];
  if (boutF !== null && !gs.includes(boutF === '_' ? null : boutF)) boutF = null;
  const all = tousG.filter(x => boutF === null || x.g === (boutF === '_' ? null : boutF)), items = all.filter(x => srcF === 'tous' || x.src === srcF);
  const cnt = k => all.filter(x => !x.ok).filter(x => k === 'tous' || x.src === k).length;
  const ordreG = [...MAG.map(m => m.id), 'cave', 'chats', null];
  let corps = '';
  for (const g of [...new Set(items.map(x => x.g))].sort((a, b) => ordreG.indexOf(a) - ordreG.indexOf(b))) {
    const its = items.filter(x => x.g === g).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    corps += `<h3 class="group">${esc(gNom(g))} <small>${its.some(x => !x.ok) ? plur(its.filter(x => !x.ok).length, 'article') : 'tout est coché'}</small></h3><div class="colist">${its.map(x => ligneAchat(x)).join('')}</div>`;
  }
  const selBout = gs.length > 1 ? `<div class="tools"><select class="search" id="acBq" aria-label="Filtrer par boutique" style="flex:1"><option value="">🏬 Toutes les boutiques (${tousG.filter(x => !x.ok).length})</option>${gs.slice().sort((a, b) => gNom(a).localeCompare(gNom(b), 'fr')).map(g => `<option value="${g === null ? '_' : esc(g)}"${(g === null ? '_' : g) === boutF ? ' selected' : ''}>${esc(gNom(g))} (${tousG.filter(x => x.g === g && !x.ok).length})</option>`).join('')}</select></div>` : '';
  el.innerHTML = quiBar() + selBout + `
    <div class="chips" role="group" aria-label="Origine">${[['tous', 'Tout'], ['org', '📋 Organiseur'], ['recettes', '🍳 Recettes'], ['cave', '🍷 Cave'], ['chats', '🐈 Chats']].map(([k, l]) => `<button class="chip" data-sf="${k}" aria-pressed="${srcF === k}">${l} <small>${cnt(k)}</small></button>`).join('')}</div>
    ${corps || `<div class="empty">${all.length ? 'Rien pour ce filtre.' : '<p>Rien à acheter pour l\'instant.</p><p>Cette liste regroupe tes achats, la liste de courses des recettes, les vins à racheter de la cave et les produits des chats bientôt épuisés.</p>'}</div>`}
    ${items.length ? `<div class="foot" style="margin-top:18px"><button class="btn" id="acShare">${I_SHARE}Partager la liste</button>${btnVider(items)}</div>` : ''}`;
  bindVider(items, null);
  el.querySelectorAll('[data-sf]').forEach(b => b.onclick = () => { srcF = b.dataset.sf; render(); }); bindQui(render);
  if ($('acBq')) $('acBq').onchange = () => { boutF = $('acBq').value || null; lss('og-bout', boutF); render(); };
  bindAchats(el, all);
  if ($('acShare')) $('acShare').onclick = () => partagerTexte('À acheter', [...new Set(items.map(x => x.g))]
    .map(g => `${gNom(g)}\n${items.filter(x => x.g === g).map(x => `${x.ok ? '☑' : '☐'} ${x.q ? x.q + ' ' : ''}${x.nom}`).join('\n')}`).join('\n\n'));
}
function parseArticle(t) {
  const m = t.match(/^(\d+(?:[.,]\d+)?)\s*(kg|g|l|cl|ml|btl|bouteilles?|x|×)?\s+(.+)$/i);
  if (!m) return { nom: t, quantite: null, unite: null };
  const u = (m[2] || '').toLowerCase();
  return { nom: m[3].trim(), quantite: num(m[1]), unite: ['x', '×', ''].includes(u) ? null : u };
}
async function ajouterAchat(t, dest, mag, extra = {}) {
  const a = parseArticle(t);
  if (dest === 'recettes') { RC = [...RC, await ins('rec_courses', { nom: a.nom, quantite: a.quantite, unite: a.unite, magasin_id: mag })]; toast('Ajouté à la liste de courses des recettes'); }
  else if (dest === 'cave') { CVA = [await ins('cave_achats', { libelle: a.nom, quantite: Math.max(1, Math.round(a.quantite || 1)), caviste_id: await cavisteDe(mag) }), ...CVA]; toast('Ajouté aux vins à racheter de la cave'); }
  else AC = [...AC, await ins('org_achats', { nom: a.nom, quantite: a.quantite, unite: a.unite, boutique_id: mag, ...extra })];
  saveCache();
}
function trouve(key, all) { const [src, id] = key.split(':'); return (all || listeAchats()).find(x => x.src === src && x.id === id); }
function bindAchats(el, all, retour) {
  el.querySelectorAll('[data-ck]').forEach(b => b.onclick = e => { e.stopPropagation(); const x = trouve(b.dataset.ck, all); if (x) cocherAchat(b, x, retour); });
  el.querySelectorAll('[data-dl]').forEach(b => b.onclick = e => { e.stopPropagation(); const x = trouve(b.dataset.dl, all); if (x) retirer(x, retour); });
  el.querySelectorAll('[data-it]').forEach(d => d.onclick = e => { if (e.target.closest('.cbox,.cdel,a')) return; const x = trouve(d.dataset.it, all); if (x) editerAchat(x, retour); });
}
// Cocher = dans le panier : reste barré dans la liste jusqu'à « Vider les cochés »
function cocherAchat(b, x, retour) {
  const on = bascule(b), id = x.id;
  if (x.src === 'org') {
    const patch = { fait: on, fait_le: on ? today() : null, panier: on }; AC = local(AC, id, patch); enFile('o' + id, () => upd('org_achats', id, patch));
    const c = CA.find(y => y.achat_id === id && y.statut === (on ? 'idee' : 'achete'));   // cadeau lié : suit la case
    if (c) { const pc = on ? { statut: 'achete', prix: c.prix ?? x.raw.prix ?? null } : { statut: 'idee' }; CA = local(CA, c.id, pc); enFile('o' + id, () => upd('org_cadeaux', c.id, pc)); }
  } else if (x.src === 'recettes') { RC = local(RC, id, { coche: on }); enFile('r' + id, () => upd('rec_courses', id, { coche: on })); }
  else if (x.src === 'cave') { CVA = local(CVA, id, { panier: on }); enFile('v' + id, () => upd('cave_achats', id, { panier: on })); }
  else { PD = local(PD, id, { panier: on }); enFile('c' + id, () => upd('chat_produits', id, { panier: on })); }
  const bv = $('acVide');   // le bouton suit tout de suite
  if (bv) { const n = $(retour ? 'sheet' : 'view').querySelectorAll('[data-it].done').length; bv.hidden = !n; bv.textContent = `Vider les cochés (${n})`; }
  const k = sheetKey; planRendu(() => { if (!retour) render(); else if (sheetKey === k) retour(); });
}
const btnVider = items => { const n = items.filter(x => x.ok).length; return `<button class="btn pri" id="acVide"${n ? '' : ' hidden'}>Vider les cochés (${n})</button>`; };
function bindVider(items, retour) {
  const cles = new Set(items.map(x => x.src + ':' + x.id));   // seulement ce qui est affiché (filtres compris), dans son état actuel
  if ($('acVide')) $('acVide').onclick = () => viderCoches(listeAchats().filter(x => x.ok && cles.has(x.src + ':' + x.id)), retour);
}
function viderCoches(X, retour) {
  if (!X.length) return;
  const vins = X.filter(x => x.src === 'cave'), pds = X.filter(x => x.src === 'chats'), fin = () => { saveCache(); if (retour) retour(); else closeSheet(); };
  const ids = src => X.filter(x => x.src === src).map(x => x.id);
  const simples = async () => {   // organiseur : reste dans l'historique ; courses : retirées, la base garde la trace dans l'historique
    await Promise.all(Object.values(files));   // cases encore en cours d'enregistrement
    const o = ids('org'), r = ids('recettes');
    if (o.length) { await suivi(async () => { const q = await sb.from('org_achats').update({ panier: false }).in('id', o); if (q.error) throw q.error; }); AC = AC.map(a => o.includes(a.id) ? { ...a, panier: false } : a); }
    if (r.length) { await suivi(async () => { const q = await sb.from('rec_courses').delete().in('id', r); if (q.error) throw q.error; }); RC = RC.filter(c => !r.includes(c.id)); clearTimeout(rtT); rtT = setTimeout(rafraichir, 500); }
  };
  if (!vins.length && !pds.length) { const b = $('acVide'); b.disabled = true; simples().then(() => { fin(); toast(`${plur(X.length, 'article')} ${X.length > 1 ? 'rangés' : 'rangé'} dans l'historique`); }).catch(e => { b.disabled = false; fail(e); }); return; }
  openSheet('Vider les cochés', `<form class="f" id="fvi">
    ${vins.length ? `<div class="box" style="margin:0"><h3>🍷 Bouteilles à ranger en cave</h3>${vins.map((x, i) => { const v = CVV.find(y => y.id === x.raw.vin_id);
      return v ? fld(esc(x.nom), `<input id="vi_v${i}" type="text" inputmode="numeric" value="${x.raw.quantite || 1}">`) : `<p class="mini">${esc(x.nom)} : pas dans la cave, l'achat est seulement marqué comme fait.</p>`; }).join('')}</div>` : ''}
    ${pds.length ? `<div class="box" style="margin:0"><h3>🐈 Quantités pour les chats</h3>${pds.map((x, i) => fld(`${esc(x.nom)} (${esc(UNI[x.raw.unite] || x.raw.unite || '')})`, inpNum('vi_c' + i, null, 'Quantité achetée'))).join('')}<p class="mini">Vide : le produit reste dans la liste, son stock n'est pas modifié.</p></div>` : ''}
    <p class="err" id="vi_err"></p><div class="foot"><button class="btn pri" type="submit" id="vi_ok">Vider les cochés</button></div></form>`, { back: retour || null });
  $('fvi').onsubmit = async e => {
    e.preventDefault(); $('vi_ok').disabled = true;
    const nv = vins.map((x, i) => $('vi_v' + i) ? Math.max(0, parseInt(val('vi_v' + i), 10) || 0) : 0), nc = pds.map((x, i) => nval('vi_c' + i));
    try {
      await simples();
      for (let i = 0; i < vins.length; i++) if (CVA.some(c => c.id === vins[i].id && !c.fait)) await rangerVin(vins[i].raw, nv[i]);
      for (let i = 0; i < pds.length; i++) if (nc[i] > 0 && PD.some(p => p.id === pds[i].id && p.panier)) await stockerChat(PD.find(p => p.id === pds[i].id), nc[i], null);
      fin(); toast('Liste vidée, stocks mis à jour');
    } catch (err) { saveCache(); if ($('vi_err')) { $('vi_err').textContent = err.message; $('vi_ok').disabled = false; } else fail(err); }
  };
}
// vin acheté : bouteilles remises en cave, ligne « à racheter » close, trace dans l'historique
async function rangerVin(a, n) {
  const v = CVV.find(y => y.id === a.vin_id), bq = (magCave(a) || {}).id || null;
  CVA = rep(CVA, await upd('cave_achats', a.id, { fait: true, fait_le: today(), panier: false }));   // d'abord, pour ne jamais compter deux fois
  if (v && n) {
    await ins('cave_mouvements', { vin_id: v.id, date: today(), quantite: n, commentaire: a.caviste_id ? `Racheté chez ${cavNom(a.caviste_id)}` : 'Racheté' });
    const r = await upd('cave_vins', v.id, { quantite: v.quantite + n, ...(a.caviste_id ? { caviste_id: a.caviste_id } : {}) });
    CVV = rep(CVV, { ...v, quantite: r.quantite, caviste_id: r.caviste_id });
  }
  AC = [...AC, await ins('org_achats', { nom: a.libelle, quantite: n || a.quantite, unite: 'btl', fait: true, fait_le: today(), origine: 'cave', origine_id: a.id, boutique_id: bq })];
}
// produit des chats acheté : stock mis à jour, trace dans l'historique
async function stockerChat(p, q, px) {
  const u = UNI[p.unite] || p.unite || '';
  PD = rep(PD, await upd('chat_produits', p.id, { stock_ref: +(stockEst(p) + q).toFixed(2), date_ref: today(), derniere_notif: null, panier: false }));
  await ins('chat_mouvements', { produit_id: p.id, type: 'achat', quantite: q, prix_eur: px, date: today() });
  AC = [...AC, await ins('org_achats', { nom: p.nom, quantite: q, unite: p.unite === 'kg' ? 'kg' : u, prix: px, fait: true, fait_le: today(), origine: 'chats', origine_id: p.id, boutique_id: (magFournisseur(p.fournisseur) || {}).id || null })];
}
function achatChat(x, retour) {
  const p = x.raw, u = UNI[p.unite] || p.unite || '';
  openSheet('Achat · ' + p.nom, `<form class="f" id="fc">
    ${fld('Boutique', `<select id="c_b">${opts(MAG.map(m => [m.id, m.nom]), (magFournisseur(p.fournisseur) || {}).id || '', '—')}</select>`, 'Enregistrée comme « où l\'acheter » dans Mes chats.')}
    <div class="row2">${fld(`Quantité achetée (${u})`, inpNum('c_q', null))}${fld('Prix total (€)', inpNum('c_px', null, 'Facultatif'))}</div>
    <p class="status">Stock estimé avant achat : ${fmtNum(stockEst(p))} ${esc(u)}. Le stock de Mes chats est mis à jour.</p><p class="err" id="c_err"></p>
    <div class="foot"><a class="btn" href="${APPS.chats}" target="_blank" rel="noopener">Ouvrir Mes chats</a><span class="spacer"></span><button class="btn pri" type="submit">Ajouter au stock</button></div></form>`, { back: retour || null });
  $('c_b').onchange = async () => {
    const m = MAG.find(x => x.id === $('c_b').value);
    try { PD = rep(PD, await upd('chat_produits', p.id, { fournisseur: m ? m.nom : null })); saveCache(); toast(m ? `${p.nom} → ${m.nom}` : 'Boutique retirée'); } catch (err) { fail(err); }
  };
  $('fc').onsubmit = async e => {
    e.preventDefault(); const q = nval('c_q'), px = nval('c_px');
    if (!q || q <= 0) { $('c_err').textContent = 'Indique la quantité achetée.'; return; }
    try {
      await stockerChat(PD.find(y => y.id === p.id) || p, q, px);
      saveCache(); toast('Stock des chats mis à jour'); if (retour) retour(); else closeSheet();
    } catch (err) { $('c_err').textContent = err.message; }
  };
}
async function retirer(x, retour) {
  const table = { org: 'org_achats', recettes: 'rec_courses', cave: 'cave_achats' }[x.src];
  const ou = { org: '', recettes: ' (et de la liste de courses des recettes)', cave: ' (et des vins à racheter de la cave)' }[x.src];
  confirmer('Retirer l\'article', `Retirer « <b>${esc(x.nom)}</b> »${ou} ?`, 'Retirer', async () => {
    await del(table, x.id);
    if (x.src === 'org') AC = AC.filter(y => y.id !== x.id); else if (x.src === 'recettes') RC = RC.filter(y => y.id !== x.id); else CVA = CVA.filter(y => y.id !== x.id);
    saveCache(); if (retour) retour(); else closeSheet();
  }, retour || null);
}
function editerAchat(x, retour) {
  if (x.src === 'org') return achatForm(x.raw, retour);
  if (x.src === 'chats') return achatChat(x, retour);
  if (x.src === 'recettes') {
    const c = x.raw;
    openSheet('Article des courses', `<form class="f" id="fe"><p class="status" style="margin:0">Article de la liste de courses des recettes : les changements y sont aussi visibles.</p>
      ${fld('Article', inp('e_nom', c.nom, 'required'))}
      <div class="row2">${fld('Quantité', inpNum('e_q', c.quantite))}${fld('Unité', inp('e_u', c.unite))}</div>
      ${fld('Magasin', `<select id="e_m">${opts(MAG.map(m => [m.id, m.nom]), c.magasin_id || '', 'Sans magasin')}</select>`)}
      ${fld('Note', inp('e_n', c.note))}
      <div class="foot"><a class="btn" href="${APPS.recettes}" target="_blank" rel="noopener">Ouvrir les recettes</a><span class="spacer"></span><button class="btn pri" type="submit">Enregistrer</button></div></form>`, { back: retour || null });
    $('fe').onsubmit = async e => { e.preventDefault(); try { RC = rep(RC, await upd('rec_courses', c.id, { nom: val('e_nom'), quantite: nval('e_q'), unite: val('e_u'), magasin_id: $('e_m').value || null, note: val('e_n') })); saveCache(); retour ? retour() : closeSheet(); } catch (err) { fail(err); } };
    return;
  }
  const c = x.raw;
  openSheet('Vin à racheter', `<form class="f" id="fe"><p class="status" style="margin:0">Ligne de la liste « à racheter » de la cave.</p>
    ${fld('Vin', inp('e_nom', c.libelle, 'required'))}
    <div class="row2">${fld('Bouteilles', `<input id="e_q" type="text" inputmode="numeric" value="${c.quantite || 1}">`)}${fld('Boutique', `<select id="e_cv">${opts(MAG.map(m => [m.id, m.nom]), (magCave(c) || {}).id || '', '—')}</select>`, 'Devient le caviste dans la cave.')}</div>
    ${fld('Note', inp('e_n', c.note))}
    <div class="foot"><a class="btn" href="${APPS.cave}" target="_blank" rel="noopener">Ouvrir la cave</a><span class="spacer"></span><button class="btn pri" type="submit">Enregistrer</button></div></form>`, { back: retour || null });
  $('fe').onsubmit = async e => { e.preventDefault(); try { CVA = rep(CVA, await upd('cave_achats', c.id, { libelle: val('e_nom'), quantite: Math.max(1, parseInt(val('e_q'), 10) || 1), caviste_id: await cavisteDe($('e_cv').value || null), note: val('e_n') })); saveCache(); retour ? retour() : closeSheet(); } catch (err) { fail(err); } };
}
function nouvelAchatForm() {
  let dest = lsg('og-dest', 'org');
  const bq = boutF && MAG.some(m => m.id === boutF) ? boutF : '';
  openSheet('Nouvel article', `<form class="f" id="fn">
    <div class="seg" id="n_dest" role="group">${[['org', '📋 Organiseur'], ['recettes', '🍳 Courses'], ['cave', '🍷 Vin (cave)']].map(([k, l]) => `<button type="button" data-d="${k}" aria-pressed="${k === dest}">${l}</button>`).join('')}</div>
    ${fld('Article', inp('n_nom', '', 'required autocomplete="off"'))}
    <div class="row2" id="n_qF">${fld('Quantité', inpNum('n_q', null))}<span id="n_uF">${fld('Unité', inp('n_u', '', 'list="dlUn" placeholder="kg, l, pièces…"'))}</span></div>${dlist('dlUn', ['kg', 'g', 'l', 'cl', 'pièces', 'boîtes', 'sachets', 'paquets'])}
    ${fld('Boutique', `<select id="n_b">${opts(MAG.map(m => [m.id, (magIcone(m) ? magIcone(m) + ' ' : '') + m.nom]), bq, '—')}</select>`)}
    <span id="n_orgF">${selQui('n_qui', quiF || null)}
      <div class="row2">${fld('Liste', `<select id="n_l">${opts(LI.filter(l => !l.archive).map(l => [l.id, nomListe(l)]), '', '—')}</select>`)}${fld('Prix (€)', inpNum('n_px', null))}</div>
      ${fld('Lien', inp('n_lien', '', 'type="url" inputmode="url" placeholder="https://"'))}</span>
    ${fld('Note', inp('n_n', ''))}
    <span id="n_sF">${chkSecret('n_s', null)}</span>
    <p class="status" id="n_info"></p>
    <div class="foot"><button class="btn" type="button" id="n_plus">Ajouter et continuer</button><span class="spacer"></span><button class="btn pri" type="submit">Ajouter</button></div></form>`);
  const paint = () => {
    document.querySelectorAll('#n_dest button').forEach(b => b.setAttribute('aria-pressed', b.dataset.d === dest));
    $('n_orgF').hidden = dest !== 'org'; $('n_sF').hidden = dest !== 'org'; $('n_uF').hidden = dest === 'cave';
    $('n_info').textContent = dest === 'recettes' ? 'Va dans la liste de courses des recettes.' : dest === 'cave' ? 'Va dans les vins à racheter de la cave (quantité en bouteilles ; la boutique devient le caviste).' : '';
  };
  document.querySelectorAll('#n_dest button').forEach(b => b.onclick = () => { dest = b.dataset.d; lss('og-dest', dest); paint(); });
  paint();
  const enregistrer = async () => {
    if (!$('fn').reportValidity()) return false;
    const nom = val('n_nom'), q = nval('n_q'), u = val('n_u'), mag = $('n_b').value || null, note = val('n_n');
    if (dest === 'recettes') RC = [...RC, await ins('rec_courses', { nom, quantite: q, unite: u, magasin_id: mag, note })];
    else if (dest === 'cave') CVA = [await ins('cave_achats', { libelle: nom, quantite: Math.max(1, Math.round(q || 1)), caviste_id: await cavisteDe(mag), note }), ...CVA];
    else AC = [...AC, await ins('org_achats', { nom, quantite: q, unite: u, boutique_id: mag, liste_id: $('n_l').value || null, prix: nval('n_px'), lien: val('n_lien'), note, pour: lireQui('n_qui', null), secret: lireSecret('n_s', null) })];
    saveCache(); return true;
  };
  $('fn').onsubmit = async e => { e.preventDefault(); try { if (await enregistrer()) closeSheet(); } catch (err) { fail(err); } };
  $('n_plus').onclick = async () => { try { if (await enregistrer()) { toast('Ajouté'); ['n_nom', 'n_q', 'n_u', 'n_px', 'n_lien', 'n_n'].forEach(k => { if ($(k)) $(k).value = ''; }); $('n_nom').focus(); } } catch (err) { fail(err); } };
  setTimeout(() => $('n_nom') && $('n_nom').focus(), 50);
}
function achatForm(a, retour, defauts = {}) {
  const n = !a; a = a || { ...defauts };
  const cadeau = a.id && CA.find(c => c.achat_id === a.id);
  openSheet(n ? 'Nouvel achat' : (a.fait ? 'Achat effectué' : 'À acheter'), `<form class="f" id="fo">
    ${a.origine && a.origine !== 'org' ? `<p class="status" style="margin:0">Trace d'un achat venant de : ${SRC[a.origine] || a.origine}.</p>` : ''}
    ${fld('Article', inp('o_nom', a.nom, 'required'))}
    ${selQui('o_q', a.pour === undefined ? null : a.pour)}
    <div class="row3">${fld('Quantité', inpNum('o_q', a.quantite))}${fld('Unité', inp('o_u', a.unite))}${fld('Prix (€)', inpNum('o_px', a.prix))}</div>
    <div class="row2">${fld('Boutique', `<select id="o_b">${opts(MAG.map(m => [m.id, m.nom]), a.boutique_id || '', '—')}</select>`)}
      ${fld('Liste', `<select id="o_l">${opts(LI.filter(l => !l.archive || l.id === a.liste_id).map(l => [l.id, nomListe(l)]), a.liste_id || '', '—')}</select>`)}</div>
    ${fld('Lien', inp('o_lien', a.lien, 'type="url" inputmode="url" placeholder="https://"'))}
    ${fld('Note', inp('o_n', a.note))}
    <label class="check"><input type="checkbox" id="o_f"${a.fait ? ' checked' : ''}><span>Acheté</span></label>
    ${chkSecret('o_s', a)}
    <div class="row2" id="o_dF"${a.fait ? '' : ' hidden'}>${fld('Acheté le', `<input type="date" id="o_d" value="${esc(a.fait_le || today())}">`)}</div>
    ${cadeau ? `<p class="status">🎁 Lié au cadeau : ${esc(cadeau.personne)} — ${esc(cadeau.objet)} (${esc(cadeau.occasion)} ${cadeau.annee || ''})</p>` : ''}
    <div class="foot">${!n ? '<button class="btn danger" type="button" id="o_del">Supprimer</button><span class="spacer"></span>' : ''}<button class="btn pri" type="submit">${n ? 'Ajouter' : 'Enregistrer'}</button></div></form>`, { back: retour || null });
  $('o_f').onchange = () => { $('o_dF').hidden = !$('o_f').checked; };
  $('fo').onsubmit = async e => {
    e.preventDefault(); const f = $('o_f').checked;
    const row = { nom: val('o_nom'), secret: lireSecret('o_s', a), pour: lireQui('o_q', a.pour ?? null), quantite: nval('o_q'), unite: val('o_u'), prix: nval('o_px'), boutique_id: $('o_b').value || null, liste_id: $('o_l').value || null, lien: val('o_lien'), note: val('o_n'), fait: f, fait_le: f ? val('o_d') || today() : null, panier: f && !!a.panier };
    try {
      const r = n ? await ins('org_achats', row) : await upd('org_achats', a.id, row); AC = rep(AC, r);
      if (cadeau && f && cadeau.statut === 'idee') CA = rep(CA, await upd('org_cadeaux', cadeau.id, { statut: 'achete', prix: cadeau.prix ?? row.prix }));
      saveCache(); retour ? retour() : closeSheet();
    } catch (err) { fail(err); }
  };
  if ($('o_del')) $('o_del').onclick = () => confirmer('Supprimer l\'achat', `Supprimer « <b>${esc(a.nom)}</b> » ?`, 'Supprimer', async () => {
    await del('org_achats', a.id); AC = AC.filter(y => y.id !== a.id); saveCache(); retour ? retour() : closeSheet();
  }, () => achatForm(a, retour));
}

/* listes */
function renderListes(el) {
  const act = LI.filter(l => !l.archive), arch = LI.filter(l => l.archive);
  const card = l => { const it = AC.filter(a => a.liste_id === l.id), r = it.filter(a => !a.fait).length;
    return `<button class="card vcard" data-li="${l.id}"><div class="vh"><span class="ve">${magIcone(MAG.find(m => m.id === l.boutique_id)) || '🏬'}</span><div style="flex:1;min-width:0"><h3>${esc(nomListe(l))}</h3>
      <div class="vd">${esc([l.echeance && 'pour le ' + fmtDate(l.echeance), l.notes].filter(Boolean).join(' · ') || ' ')}</div></div></div>
      <div class="vs"><span>${it.length ? (r ? plur(r, 'article') + ' à acheter' : 'tout est acheté') : 'vide'}</span>${it.some(a => a.prix) ? `<span>${eur(it.reduce((s, a) => s + (Number(a.prix) || 0), 0))}</span>` : ''}</div>
      ${it.length ? `<div class="prog"><i style="width:${Math.round(100 * (it.length - r) / it.length)}%"></i></div>` : ''}</button>`; };
  el.innerHTML = act.length ? `<div class="grid">${act.map(card).join('')}</div>` : '<div class="empty"><p>Une liste par boutique : choisis le magasin, puis ajoute ce qu\'il faut y acheter.</p><button class="btn pri" id="lNew">Nouvelle liste</button></div>';
  if (arch.length) el.innerHTML += `<h3 class="group">Archivées</h3><div class="grid">${arch.map(card).join('')}</div>`;
  if ($('lNew')) $('lNew').onclick = () => listeForm();
  el.querySelectorAll('[data-li]').forEach(b => b.onclick = () => openListe(b.dataset.li));
}
function openListe(id) {
  const l = LI.find(x => x.id === id); if (!l) return closeSheet();
  const it = AC.filter(a => a.liste_id === id), enCours = it.filter(a => !a.fait || a.panier), todo = it.filter(a => !a.fait), fait = it.filter(a => a.fait && !a.panier);
  const total = it.reduce((s, a) => s + (Number(a.prix) || 0), 0);
  const x = a => ({ src: 'org', ok: !!a.fait, id: a.id, nom: a.nom, q: qte(a.quantite, a.unite), g: null, info: [a.boutique_id && a.boutique_id !== l.boutique_id && magNom(a.boutique_id), a.note, a.prix != null && eur(a.prix)], raw: a });
  const faitL = a => `<div class="co done" data-fo="${a.id}"><button class="cbox" data-un="${a.id}" aria-label="Décocher ${esc(a.nom)}">✓</button><div class="cbody"><div>${a.quantite != null ? `<b>${esc(qte(a.quantite, a.unite))}</b> ` : ''}${esc(a.nom)}</div><small>${esc([a.fait_le && 'le ' + fmtCourt(a.fait_le), a.prix != null && eur(a.prix)].filter(Boolean).join(' · '))}</small></div><span></span><span></span></div>`;
  openSheet(nomListe(l), `${l.notes ? `<div class="note">${esc(l.notes)}</div>` : ''}
    <div class="sum">${l.echeance ? `<div class="fact"><span>Pour le</span><strong>${fmtDate(l.echeance)}</strong></div>` : ''}<div class="fact"><span>À acheter</span><strong>${todo.length}</strong></div>${total ? `<div class="fact"><span>Total</span><strong>${eur(total)}</strong></div>` : ''}</div>
    <form class="addco" id="lAdd"><input id="lTxt" placeholder="Ajouter un article" autocomplete="off" aria-label="Nouvel article"><button class="btn pri" type="submit" aria-label="Ajouter">+</button></form>
    ${enCours.length ? `<div class="colist">${enCours.map(a => ligneAchat(x(a), { avecSrc: false })).join('')}</div><div class="foot">${btnVider(enCours.map(x))}</div>` : '<p class="mini">Rien à acheter dans cette liste.</p>'}
    ${fait.length ? `<h3 class="group">Achetés</h3><div class="colist">${fait.map(faitL).join('')}</div>` : ''}
    <div class="foot" style="margin-top:16px;justify-content:flex-start"><button class="btn" id="lDup">${I_COPY}Dupliquer</button><button class="btn" id="lArch">${l.archive ? 'Désarchiver' : 'Archiver'}</button>
      <button class="btn" id="lShare">${I_SHARE}Partager</button><button class="btn danger" id="lDel">Supprimer</button></div>`,
    { key: 'li:' + id, actions: `<button class="iconbtn" id="lEdit" aria-label="Modifier la liste">${I_EDIT}</button>` });
  const back = () => openListe(id);
  $('lAdd').onsubmit = async e => { e.preventDefault(); const t = val('lTxt'); if (!t) return; try { await ajouterAchat(t, 'org', null, { liste_id: id }); openListe(id); setTimeout(() => $('lTxt') && $('lTxt').focus(), 0); } catch (err) { fail(err); } };
  bindAchats($('sheet'), enCours.map(x), back); bindVider(enCours.map(x), back);
  document.querySelectorAll('[data-un]').forEach(b => b.onclick = e => { e.stopPropagation(); const aid = b.dataset.un, patch = { fait: false, fait_le: null, panier: false };
    AC = local(AC, aid, patch); enFile('o' + aid, () => upd('org_achats', aid, patch)); openListe(id); });
  document.querySelectorAll('[data-fo]').forEach(d => d.onclick = e => { if (e.target.closest('.cbox')) return; achatForm(AC.find(a => a.id === d.dataset.fo), back); });
  $('lEdit').onclick = () => listeForm(l);
  $('lArch').onclick = async () => { try { LI = rep(LI, await upd('org_listes', id, { archive: !l.archive })); saveCache(); openListe(id); } catch (err) { fail(err); } };
  $('lShare').onclick = () => partagerTexte(nomListe(l), `${nomListe(l)}\n${todo.map(a => `☐ ${a.quantite != null ? qte(a.quantite, a.unite) + ' ' : ''}${a.nom}`).join('\n')}`);
  $('lDup').onclick = () => {
    openSheet('Dupliquer la liste', `<form class="f" id="fld">${fld('Boutique', `<select id="ld_b" required>${MAG.map(m => `<option value="${m.id}"${m.id === l.boutique_id ? ' selected' : ''}>${esc(m.nom)}</option>`).join('')}</select>`)}
      <p class="status">Les ${plur(it.length, 'article')} sont recopiés « à acheter », sans les prix.</p><div class="foot"><button class="btn pri" type="submit">Dupliquer</button></div></form>`, { back });
    $('fld').onsubmit = async e => {
      e.preventDefault();
      try {
        const b = $('ld_b').value; const nl = await ins('org_listes', { nom: magNom(b), boutique_id: b, notes: l.notes }); LI = [nl, ...LI];
        AC = [...AC, ...await insMany('org_achats', it.map(a => ({ liste_id: nl.id, nom: a.nom, quantite: a.quantite, unite: a.unite, boutique_id: a.boutique_id, lien: a.lien, note: a.note })))];
        saveCache(); openListe(nl.id); toast('Liste dupliquée');
      } catch (err) { fail(err); }
    };
  };
  $('lDel').onclick = () => confirmer('Supprimer la liste', `Supprimer la liste « <b>${esc(nomListe(l))}</b> » ? Les articles achetés restent dans l'historique ; les autres sont supprimés.`, 'Supprimer', async () => {
    const ids = todo.map(a => a.id); if (ids.length) { const r = await sb.from('org_achats').delete().in('id', ids); if (r.error) throw r.error; }
    await del('org_listes', id); LI = LI.filter(x => x.id !== id); AC = AC.filter(a => !ids.includes(a.id)).map(a => a.liste_id === id ? { ...a, liste_id: null } : a); saveCache(); closeSheet();
  }, back);
}
function listeForm(l) {
  const n = !l; l = l || {};
  openSheet(n ? 'Nouvelle liste' : 'Modifier la liste', `<form class="f" id="fl">
    ${fld('Boutique', `<select id="l_b" required><option value="">Choisir…</option>${MAG.map(m => `<option value="${m.id}"${m.id === l.boutique_id ? ' selected' : ''}>${esc((magIcone(m) ? magIcone(m) + ' ' : '') + m.nom)}</option>`).join('')}<option value="__new">+ Nouvelle boutique…</option></select>`)}
    <span id="l_newF" hidden>${fld('Nom de la nouvelle boutique', inp('l_new', ''))}</span>
    ${fld('Pour le', `<input type="date" id="l_e" value="${esc(l.echeance || '')}">`, 'Facultatif')}
    ${fld('Notes', `<textarea id="l_n">${esc(l.notes || '')}</textarea>`)}
    <div class="foot"><button class="btn pri" type="submit">${n ? 'Créer' : 'Enregistrer'}</button></div></form>`, { back: n ? null : () => openListe(l.id) });
  $('l_b').onchange = () => { $('l_newF').hidden = $('l_b').value !== '__new'; if (!$('l_newF').hidden) $('l_new').focus(); };
  $('fl').onsubmit = async e => {
    e.preventDefault();
    try {
      let b = $('l_b').value;
      if (b === '__new') { const nom = val('l_new'); if (!nom) { $('l_new').focus(); return; } const m = await ins('rec_magasins', { nom, ordre: MAG.length }); MAG = [...MAG, m]; b = m.id; }
      const row = { nom: magNom(b), boutique_id: b, echeance: val('l_e'), notes: val('l_n') };
      const r = n ? await ins('org_listes', row) : await upd('org_listes', l.id, row); LI = n ? [r, ...LI] : rep(LI, r); saveCache(); achSub = 'listes'; openListe(r.id);
    } catch (err) { fail(err); }
  };
}

/* boutiques (partagées avec les recettes) */
function renderBoutiques(el) {
  const stats = id => { const a = AC.filter(x => x.fait && x.boutique_id === id); return { n: a.length, t: a.reduce((s, x) => s + (Number(x.prix) || 0), 0) }; };
  const row = m => { const s = stats(m.id), r = aAcheter().filter(x => x.g === m.id).length;
    return `<div class="co ro" data-bq="${m.id}"><span style="font-size:20px">${magIcone(m) || '🏬'}</span><div class="cbody"><div><b>${esc(m.nom)}</b>${m.categorie ? ` <small style="display:inline">· ${esc(m.categorie)}</small>` : ''}</div>
      <small>${esc([r && plur(r, 'article') + ' à acheter', s.n && plur(s.n, 'achat'), m.site && m.site.replace(/^https?:\/\/(www\.)?/, '')].filter(Boolean).join(' · ') || 'Aucun achat')}</small></div><span class="px">${s.t ? eur(s.t) : ''}</span></div>`; };
  el.innerHTML = `<p class="mini" style="margin-top:0">Boutiques communes à toutes les apps : magasins des recettes, cavistes de la cave (🍷) et « où l'acheter » des chats (🐈).</p>
    ${MAG.length ? `<div class="colist">${MAG.map(row).join('')}</div>` : '<div class="empty"><p>Aucune boutique.</p><button class="btn pri" id="bNew">Nouvelle boutique</button></div>'}
`;
  if ($('bNew')) $('bNew').onclick = () => boutiqueForm();
  el.querySelectorAll('[data-bq]').forEach(d => d.onclick = () => boutiqueForm(MAG.find(m => m.id === d.dataset.bq)));
}
function boutiqueForm(m) {
  const n = !m; m = m || {};
  const cv = m.caviste_id && CVS.find(c => c.id === m.caviste_id);
  openSheet(n ? 'Nouvelle boutique' : m.nom, `<form class="f" id="fb">
    ${cv ? `<p class="status" style="margin:0">🍷 Caviste de la cave${cv.telephone || cv.email ? ' · ' + esc([cv.telephone, cv.email].filter(Boolean).join(' · ')) : ''} : le nom est partagé.</p>` : ''}
    ${fld('Nom', inp('b_nom', m.nom, 'required'))}
    ${fld('Catégorie', inp('b_cat', m.categorie, 'list="dlCatB" placeholder="ex. Supermarché, Bricolage, Mode…"'))}${dlist('dlCatB', ['Supermarché', 'Bricolage', 'Mode', 'Électronique', 'Animalerie', 'Pharmacie', 'En ligne', 'Jardinerie', 'Maison'].concat(MAG.map(x => x.categorie)))}
    ${fld('Site web', inp('b_site', m.site, 'type="url" inputmode="url" placeholder="https://"'))}
    ${fld('Notes', `<textarea id="b_n">${esc(m.notes || '')}</textarea>`, 'Adresse, horaires, carte de fidélité…')}
    <div class="foot">${!n ? '<button class="btn danger" type="button" id="b_del">Supprimer</button><span class="spacer"></span>' : ''}<button class="btn pri" type="submit">${n ? 'Créer' : 'Enregistrer'}</button></div></form>`);
  $('fb').onsubmit = async e => {
    e.preventDefault(); const row = { nom: val('b_nom'), categorie: val('b_cat'), site: val('b_site'), notes: val('b_n') };
    try { MAG = rep(MAG, n ? await ins('rec_magasins', { ...row, ordre: MAG.length }) : await upd('rec_magasins', m.id, row)); saveCache(); closeSheet(); } catch (err) { fail(err); }
  };
  if ($('b_del')) $('b_del').onclick = () => confirmer('Supprimer la boutique', `Supprimer « <b>${esc(m.nom)}</b> » ? Elle disparaît aussi des magasins des recettes ; les articles restent, sans boutique.`, 'Supprimer', async () => {
    await del('rec_magasins', m.id); MAG = MAG.filter(x => x.id !== m.id);
    const nul = k => x => x[k] === m.id ? { ...x, [k]: null } : x; AC = AC.map(nul('boutique_id')); RC = RC.map(nul('magasin_id')); LI = LI.map(nul('boutique_id')); CA = CA.map(nul('boutique_id'));
    saveCache(); closeSheet();
  }, () => boutiqueForm(m));
}

/* historique */
function renderHisto(el) {
  const faits = AC.filter(a => a.fait && a.fait_le).sort((a, b) => b.fait_le.localeCompare(a.fait_le) || b.created_at.localeCompare(a.created_at));
  const ans = uniq(faits.map(a => a.fait_le.slice(0, 4))).sort().reverse();
  if (histAn && !ans.includes(histAn)) histAn = null;
  const an = histAn || ans[0];
  const q = norm(histQ);
  const bqs = uniq(faits.filter(a => a.fait_le.startsWith(an || '')).map(a => a.boutique_id));
  const hb = boutF && bqs.includes(boutF) ? boutF : null;
  const list = faits.filter(a => a.fait_le.startsWith(an || '') && (!hb || a.boutique_id === hb) && (!q || norm([a.nom, a.note, magNom(a.boutique_id), listeNom(a.liste_id)].join(' ')).includes(q)));
  const tot = list.reduce((s, a) => s + (Number(a.prix) || 0), 0);
  let corps = '';
  for (const mo of uniq(list.map(a => a.fait_le.slice(0, 7)))) {
    const its = list.filter(a => a.fait_le.startsWith(mo)), t = its.reduce((s, a) => s + (Number(a.prix) || 0), 0);
    corps += `<h3 class="group">${MOISL[+mo.slice(5) - 1]} ${mo.slice(0, 4)} <small>${plur(its.length, 'achat')}${t ? ' · ' + eur(t) : ''}</small></h3><div class="colist">${its.map(a => {
      const cad = CA.find(c => c.achat_id === a.id);
      return `<div class="co ro" data-hi="${a.id}"><span class="mini">${fmtCourt(a.fait_le)}</span><div class="cbody"><div>${cadenas(a)}${a.quantite != null ? `<b>${esc(qte(a.quantite, a.unite))}</b> ` : ''}${esc(a.nom)}${a.origine && a.origine !== 'org' ? `<span class="src ${a.origine}">${SRC[a.origine] || a.origine}</span>` : ''}${cad ? '<span class="src cadeau">Cadeau</span>' : ''}</div>
        <small>${esc([magNom(a.boutique_id), a.liste_id && '📋 ' + listeNom(a.liste_id), a.note].filter(Boolean).join(' · ') || ' ')}</small></div><span class="px">${eur(a.prix)}</span></div>`; }).join('')}</div>`;
  }
  el.innerHTML = `<div class="tools"><input class="search" id="hQ" type="search" placeholder="Rechercher un achat…" value="${esc(histQ)}" aria-label="Rechercher">
    ${bqs.length > 1 ? `<select class="search" id="hBq" aria-label="Filtrer par boutique" style="flex:0 1 200px"><option value="">🏬 Toutes</option>${bqs.map(id => `<option value="${id}"${id === hb ? ' selected' : ''}>${esc(magNom(id))}</option>`).join('')}</select>` : ''}</div>
    ${ans.length ? `<div class="chips">${ans.map(y => `<button class="chip" data-an="${y}" aria-pressed="${y === an}">${y}</button>`).join('')}</div>
    <div class="sum"><div class="fact"><span>Achats ${an}</span><strong>${list.length}</strong></div><div class="fact"><span>Dépenses saisies</span><strong>${eur(tot) || '—'}</strong></div></div>` : ''}
    ${corps || `<div class="empty">${faits.length ? 'Aucun achat trouvé.' : 'L\'historique se remplit dès que tu coches un achat (y compris ceux des recettes, de la cave et des chats).'}</div>`}`;
  if ($('hBq')) $('hBq').onchange = () => { boutF = $('hBq').value || null; lss('og-bout', boutF); renderHisto(el); };
  $('hQ').oninput = () => { histQ = $('hQ').value; const p = $('hQ').selectionStart; renderHisto(el); $('hQ').focus(); $('hQ').setSelectionRange(p, p); };
  el.querySelectorAll('[data-an]').forEach(b => b.onclick = () => { histAn = b.dataset.an; renderHisto(el); });
  el.querySelectorAll('[data-hi]').forEach(d => d.onclick = () => achatForm(AC.find(a => a.id === d.dataset.hi)));
}

/* ================= CADEAUX ================= */
const OCC = { 'Noël': '🎄', 'Anniversaire': '🎂', 'Fête des mères': '💐', 'Fête des pères': '👔', 'Saint-Valentin': '❤️', 'Mariage': '💍', 'Naissance': '🍼', 'Pendaison de crémaillère': '🏡', 'Remerciement': '🙏' };
const occE = o => OCC[o] || '🎁';
const STAT = { idee: 'Idée', achete: 'Acheté', offert: 'Offert' };
const personnes = () => uniq(CA.map(c => c.personne).concat(membres.map(m => m.prenom))).sort((a, b) => a.localeCompare(b, 'fr'));
function ligneCadeau(c, { pers = true } = {}) {
  const st = c.sens === 'recu' ? '<span class="st recu">Reçu</span>' : `<span class="st ${c.statut}">${STAT[c.statut]}</span>`;
  const info = [c.sens === 'recu' ? 'de ' + c.personne : pers ? null : null, `${c.occasion}${c.annee ? ' ' + c.annee : ''}`, c.boutique_id && magNom(c.boutique_id), c.prix != null && eur(c.prix), c.note].filter(Boolean).join(' · ');
  return `<div class="gift" data-ca="${c.id}"><span class="ge">${occE(c.occasion)}</span><div style="min-width:0"><div>${pers && c.sens !== 'recu' ? `<b>${esc(c.personne)}</b> — ` : ''}${esc(c.objet)}${cadenas(c)}</div><small>${esc(info)}</small></div>${st}</div>`;
}
function renderCadeaux(el) {
  const prep = CA.filter(c => c.sens === 'offert' && c.statut !== 'offert');
  el.innerHTML = seg('cSeg', [['prep', `À préparer${prep.length ? ' (' + prep.length + ')' : ''}`], ['histo', 'Historique'], ['pers', 'Par personne']], cadSub) + '<div id="cBody"></div>';
  bindSeg('cSeg', k => { cadSub = k; render(); });
  const b = $('cBody');
  const groupes = (list, cle, titre) => { let h = ''; for (const k of uniq(list.map(cle))) { const its = list.filter(c => cle(c) === k); h += `<h3 class="group">${titre(k, its)}</h3><div class="colist">${its.map(c => ligneCadeau(c)).join('')}</div>`; } return h; };
  if (cadSub === 'prep') {
    const tri = prep.slice().sort((a, b) => (a.annee || 0) - (b.annee || 0) || (a.date || '').localeCompare(b.date || '') || a.occasion.localeCompare(b.occasion, 'fr') || a.personne.localeCompare(b.personne, 'fr'));
    b.innerHTML = tri.length ? groupes(tri, c => `${c.occasion} ${c.annee || ''}`.trim(), (k, its) => `${occE(its[0].occasion)} ${esc(k)} <small>${plur(its.filter(c => c.statut === 'idee').length, 'idée')} · ${plur(its.filter(c => c.statut === 'achete').length, 'acheté')}${its.some(c => c.prix) ? ' · ' + eur(its.reduce((s, c) => s + (Number(c.prix) || 0), 0)) : ''}</small>`)
      : '<div class="empty"><p>Aucune idée de cadeau en cours.</p><p>Note ici les idées pour Noël, les anniversaires… puis passe-les en « acheté » et « offert » : tout reste dans l\'historique.</p></div>';
  } else if (cadSub === 'histo') {
    const ps = personnes().filter(p => CA.some(c => c.personne === p));
    if (persF && !ps.includes(persF)) persF = null;
    const list = CA.filter(c => !persF || c.personne === persF).sort((a, b) => (b.annee || 0) - (a.annee || 0) || (b.date || '').localeCompare(a.date || '') || a.occasion.localeCompare(b.occasion, 'fr'));
    b.innerHTML = `<div class="chips"><button class="chip" data-pf="" aria-pressed="${!persF}">Tous</button>${ps.map(p => `<button class="chip" data-pf="${esc(p)}" aria-pressed="${persF === p}">${esc(p)} <small>${CA.filter(c => c.personne === p).length}</small></button>`).join('')}</div>`
      + (list.length ? groupes(list, c => `${c.occasion} ${c.annee || ''}`.trim(), (k, its) => `${occE(its[0].occasion)} ${esc(k)} <small>${plur(its.length, 'cadeau')}</small>`) : '<div class="empty">Aucun cadeau enregistré.</div>');
    b.querySelectorAll('[data-pf]').forEach(x => x.onclick = () => { persF = x.dataset.pf || null; render(); });
  } else {
    const ps = personnes().filter(p => CA.some(c => c.personne === p));
    b.innerHTML = ps.length ? ps.map(p => {
      const off = CA.filter(c => c.personne === p && c.sens === 'offert').sort((a, b) => (b.annee || 0) - (a.annee || 0)), rec = CA.filter(c => c.personne === p && c.sens === 'recu');
      const tot = off.filter(c => c.statut !== 'idee').reduce((s, c) => s + (Number(c.prix) || 0), 0);
      return `<h3 class="group">${esc(p)} <small>${plur(off.filter(c => c.statut !== 'idee').length, 'offert')}${rec.length ? ' · ' + plur(rec.length, 'reçu') : ''}${tot ? ' · ' + eur(tot) : ''}</small></h3><div class="colist">${off.concat(rec).slice(0, 6).map(c => ligneCadeau(c, { pers: false })).join('')}</div>`;
    }).join('') : '<div class="empty">Aucun cadeau enregistré.</div>';
  }
  el.querySelectorAll('[data-ca]').forEach(d => d.onclick = () => cadeauForm(CA.find(c => c.id === d.dataset.ca)));
}
function cadeauForm(c, defauts = {}) {
  const n = !c, mois = new Date().getMonth();
  c = c || { sens: 'offert', statut: 'idee', occasion: mois >= 9 ? 'Noël' : 'Anniversaire', annee: annee(), personne: persF || '', ...defauts };
  let sens = c.sens;
  openSheet(n ? 'Nouveau cadeau' : 'Cadeau', `<form class="f" id="fg">
    <div class="seg" id="g_sens" role="group"><button type="button" data-s="offert" aria-pressed="${sens === 'offert'}">🎁 À offrir / offert</button><button type="button" data-s="recu" aria-pressed="${sens === 'recu'}">📥 Reçu</button></div>
    <div class="row2">${fld('<span id="g_pl">' + (sens === 'recu' ? 'De la part de' : 'Pour') + '</span>', inp('g_p', c.personne, 'required list="dlPers" autocomplete="off"'))}
      ${fld('Occasion', inp('g_o', c.occasion, 'required list="dlOcc"'))}</div>${dlist('dlPers', personnes())}${dlist('dlOcc', Object.keys(OCC).concat(CA.map(x => x.occasion)))}
    <div id="g_deja"></div>
    ${fld('Cadeau', inp('g_obj', c.objet, 'required placeholder="ex. Sac à main"'))}
    <div class="row3">${fld('Année', `<input id="g_an" type="text" inputmode="numeric" value="${c.annee || ''}">`)}${fld('Date', `<input type="date" id="g_d" value="${esc(c.date || '')}">`)}
      <span id="g_stF">${fld('Statut', `<select id="g_st">${Object.entries(STAT).map(([k, l]) => `<option value="${k}"${k === c.statut ? ' selected' : ''}>${l}</option>`).join('')}</select>`)}</span></div>
    <div class="row2">${fld('Prix (€)', inpNum('g_px', c.prix))}${fld('Boutique', `<select id="g_b">${opts(MAG.map(m => [m.id, m.nom]), c.boutique_id || '', '—')}</select>`)}</div>
    ${fld('Lien', inp('g_l', c.lien, 'type="url" inputmode="url" placeholder="https://"'))}
    ${fld('Note', `<textarea id="g_n" placeholder="Taille, couleur, où le trouver…">${esc(c.note || '')}</textarea>`)}
    ${chkSecret('g_s', c)}
    ${c.achat_id && AC.some(a => a.id === c.achat_id) ? `<p class="status">🛒 Dans les achats : ${AC.find(a => a.id === c.achat_id).fait ? 'acheté' : 'à acheter'}.</p>` : ''}
    <div class="foot">${!n ? '<button class="btn danger" type="button" id="g_del">Supprimer</button><button class="btn" type="button" id="g_dup">Reprendre l\'an prochain</button><span class="spacer"></span>' : ''}
      <button class="btn" type="button" id="g_ach"${c.achat_id || sens === 'recu' ? ' hidden' : ''}>🛒 Ajouter aux achats</button><button class="btn pri" type="submit">${n ? 'Ajouter' : 'Enregistrer'}</button></div></form>`);
  const paintDeja = () => {
    const p = norm($('g_p').value); if (!p) { $('g_deja').innerHTML = ''; return; }
    const d = CA.filter(x => x.id !== c.id && norm(x.personne) === p && x.sens === 'offert' && x.statut !== 'idee').sort((a, b) => (b.annee || 0) - (a.annee || 0)).slice(0, 6);
    $('g_deja').innerHTML = d.length && sens === 'offert' ? `<div class="deja"><b>Déjà offert à ${esc($('g_p').value)}</b><ul>${d.map(x => `<li>${esc(x.objet)} — ${esc(x.occasion)} ${x.annee || ''}</li>`).join('')}</ul></div>` : '';
  };
  const paintSens = () => { $('g_pl').textContent = sens === 'recu' ? 'De la part de' : 'Pour'; $('g_stF').hidden = sens === 'recu'; $('g_ach').hidden = !!c.achat_id || sens === 'recu'; paintDeja(); };
  document.querySelectorAll('#g_sens button').forEach(b => b.onclick = () => { sens = b.dataset.s; document.querySelectorAll('#g_sens button').forEach(x => x.setAttribute('aria-pressed', x === b)); paintSens(); });
  let secretTouche = !!c.id;
  if ($('g_s')) $('g_s').onchange = () => { secretTouche = true; };
  const autoSecret = () => { if (secretTouche || !$('g_s') || sens !== 'offert') return;
    const p = norm($('g_p').value); $('g_s').checked = !!p && membres.some(m => m.user_id !== me.id && norm(m.prenom) === p); };
  $('g_p').oninput = () => { paintDeja(); autoSecret(); }; paintSens(); autoSecret();
  const lire = () => ({ sens, secret: lireSecret('g_s', c), personne: val('g_p'), occasion: val('g_o') || 'Autre', objet: val('g_obj'), annee: parseInt(val('g_an'), 10) || null, date: val('g_d'),
    statut: sens === 'recu' ? 'offert' : $('g_st').value, prix: nval('g_px'), boutique_id: $('g_b').value || null, lien: val('g_l'), note: val('g_n') });
  const enregistrer = async row => { const r = n || !c.id ? await ins('org_cadeaux', row) : await upd('org_cadeaux', c.id, row); CA = rep(CA, r); c = r; return r; };
  $('fg').onsubmit = async e => {
    e.preventDefault();
    try {
      const r = await enregistrer(lire());
      if (r.achat_id) { const a = AC.find(x => x.id === r.achat_id); if (a && !a.fait && r.statut !== 'idee') AC = rep(AC, await upd('org_achats', a.id, { fait: true, fait_le: today(), prix: a.prix ?? r.prix })); }
      saveCache(); closeSheet();
    } catch (err) { fail(err); }
  };
  $('g_ach').onclick = async () => {
    if (!$('fg').reportValidity()) return;
    try {
      const r = await enregistrer(lire());
      const a = await ins('org_achats', { nom: `Cadeau ${r.personne} : ${r.objet}`, secret: !!r.secret, prix: r.prix, boutique_id: r.boutique_id, lien: r.lien, note: `${r.occasion} ${r.annee || ''}`.trim() });
      AC = [...AC, a]; CA = rep(CA, await upd('org_cadeaux', r.id, { achat_id: a.id })); saveCache(); closeSheet(); toast('Ajouté à la liste d\'achats');
    } catch (err) { fail(err); }
  };
  if ($('g_dup')) $('g_dup').onclick = () => cadeauForm(null, { personne: c.personne, occasion: c.occasion, annee: (c.annee || annee()) + 1, objet: '', note: `Idée reprise de ${c.occasion} ${c.annee || ''} : ${c.objet}` });
  if ($('g_del')) $('g_del').onclick = () => confirmer('Supprimer le cadeau', `Supprimer « <b>${esc(c.objet)}</b> » (${esc(c.personne)}) ?`, 'Supprimer', async () => { await del('org_cadeaux', c.id); CA = CA.filter(x => x.id !== c.id); saveCache(); closeSheet(); }, () => cadeauForm(c));
}

/* ================= ONGLETS PERSONNALISÉS ================= */
function renderListe(el, o) {
  const E = EL.filter(e => e.onglet_id === o.id && quiOk(e)), mf = !!masquerFaits[o.id];
  const vis = E.filter(e => !mf || !e.fait);
  const groupes = uniq(E.map(e => e.groupe)).sort((a, b) => a.localeCompare(b, 'fr'));
  const ligne = x => `<div class="co${x.fait ? ' done' : ''}" data-el="${x.id}"><button class="cbox" data-ek="${x.id}" aria-label="${x.fait ? 'Décocher' : 'Cocher'} ${esc(x.titre)}">${x.fait ? '✓' : ''}</button>
    <div class="cbody"><div>${esc(x.titre)}${pastille(x)}</div>${x.date || x.montant != null || x.note || x.lien ? `<small>${esc([x.date && fmtDate(x.date), x.montant != null && eur(x.montant), x.note].filter(Boolean).join(' · '))}${x.lien ? ' · 🔗' : ''}</small>` : ''}</div>
    <span></span><button class="cdel" data-ed="${x.id}" aria-label="Supprimer ${esc(x.titre)}">✕</button></div>`;
  let corps = '';
  for (const g of [...groupes, null]) {
    const its = vis.filter(e => (e.groupe || null) === g).sort((a, b) => a.fait - b.fait || (a.date || '9').localeCompare(b.date || '9') || a.ordre - b.ordre);
    if (its.length) corps += `${groupes.length ? `<h3 class="group">${esc(g || 'Divers')} <small>${its.filter(e => !e.fait).length}/${its.length}</small></h3>` : ''}<div class="colist">${its.map(ligne).join('')}</div>`;
  }
  const nf = E.filter(e => e.fait).length;
  el.innerHTML = quiBar() + `
    ${corps || `<div class="empty">${E.length ? 'Tout est fait 🎉' : `Onglet vide. Touche « + Ajouter » en bas pour créer un élément.`}</div>`}
    ${E.length ? `<div class="foot" style="margin-top:16px">${nf ? `<button class="btn" id="eMf">${mf ? 'Afficher' : 'Masquer'} les faits (${nf})</button><button class="btn" id="eReset">Tout décocher</button><button class="btn pri" id="eVide">Vider les cochés (${nf})</button>` : ''}<button class="btn" id="eShare">${I_SHARE}Partager</button></div>` : ''}`;
  bindQui(render);
  el.querySelectorAll('[data-ek]').forEach(b => b.onclick = e => {
    e.stopPropagation(); const id = b.dataset.ek, on = bascule(b), patch = { fait: on, fait_le: on ? today() : null };
    EL = local(EL, id, patch); enFile('e' + id, () => upd('org_elements', id, patch)); planRendu(render);
  });
  el.querySelectorAll('[data-ed]').forEach(b => b.onclick = async e => { e.stopPropagation(); try { await del('org_elements', b.dataset.ed); EL = EL.filter(y => y.id !== b.dataset.ed); saveCache(); render(); } catch (err) { fail(err); } });
  el.querySelectorAll('[data-el]').forEach(d => d.onclick = e => { if (e.target.closest('.cbox,.cdel')) return; elementForm(o, EL.find(y => y.id === d.dataset.el)); });
  if ($('eMf')) $('eMf').onclick = () => { masquerFaits[o.id] = !mf; lss('og-mf', masquerFaits); render(); };
  if ($('eVide')) $('eVide').onclick = () => { const ids = E.filter(e => e.fait).map(e => e.id);
    confirmer('Vider les cochés', `Supprimer définitivement ${ids.length > 1 ? `les <b>${ids.length}</b> éléments cochés` : "l'élément coché"} de « ${esc(o.nom)} » ?`, 'Vider', async () => {
      await suivi(async () => { const r = await sb.from('org_elements').delete().in('id', ids); if (r.error) throw r.error; });
      EL = EL.filter(e => !ids.includes(e.id)); saveCache(); closeSheet(); }); };
  if ($('eReset')) $('eReset').onclick = async () => { const { error } = await sb.from('org_elements').update({ fait: false, fait_le: null }).eq('onglet_id', o.id); if (error) return fail(error); EL = EL.map(x => x.onglet_id === o.id ? { ...x, fait: false, fait_le: null } : x); saveCache(); render(); };
  if ($('eShare')) $('eShare').onclick = () => partagerTexte(o.nom, [...groupes, null].map(g => { const its = E.filter(e => (e.groupe || null) === g); return its.length ? `${groupes.length ? (g || 'Divers') + '\n' : ''}${its.map(e => `${e.fait ? '☑' : '☐'} ${e.titre}`).join('\n')}` : ''; }).filter(Boolean).join('\n\n'));
}
function elementForm(o, x) {
  const n = !x.id;
  openSheet(n ? 'Ajouter · ' + o.nom : o.nom, `<form class="f" id="fe">
    ${fld('Élément', inp('e_t', x.titre, 'required'))}
    ${selQui('e_q', x.pour === undefined ? null : x.pour)}
    <div class="row2">${fld('Rubrique', selRub('e_g', o, x.groupe))}${fld('Date', `<input type="date" id="e_d" value="${esc(x.date || '')}">`)}</div>
    <div class="row2">${fld('Montant (€)', inpNum('e_m', x.montant))}${fld('Lien', inp('e_l', x.lien, 'type="url" inputmode="url"'))}</div>
    ${x.lien ? `<p style="margin:0">${lnk(x.lien)}</p>` : ''}
    ${fld('Note', `<textarea id="e_n">${esc(x.note || '')}</textarea>`)}
    <label class="check"><input type="checkbox" id="e_f"${x.fait ? ' checked' : ''}><span>Fait</span></label>
    ${chkSecret('e_s', x)}
    <div class="foot"><button class="btn pri" type="submit">Enregistrer</button></div></form>`);
  bindRub('e_g', o, () => elementForm(o, (x.id && EL.find(y => y.id === x.id)) || x));
  $('fe').onsubmit = async e => {
    e.preventDefault(); const f = $('e_f').checked;
    try { const g = await lireRub('e_g', o); if (n) lss('og-grp-' + o.id, g || '');
      const row = { titre: val('e_t'), secret: lireSecret('e_s', x), pour: lireQui('e_q', x.pour), groupe: g, date: val('e_d'), montant: nval('e_m'), lien: val('e_l'), note: val('e_n'), fait: f, fait_le: f ? x.fait_le || today() : null };
      EL = rep(EL, n ? await ins('org_elements', { ...row, onglet_id: o.id, ordre: EL.filter(y => y.onglet_id === o.id).length }) : await upd('org_elements', x.id, row)); saveCache(); closeSheet(); } catch (err) { fail(err); }
  };
}

/* ================= RÉGLAGES ================= */
/* ================= IDÉES (avec rappel à une date) ================= */
const CAT_I = ['Cadeau', 'Sortie', 'Voyage', 'Maison', 'Travaux', 'Recette', 'Achat', 'Lecture / film', 'Autre'];
let ideeSub = 'actives', ideeCat = null;
const heureDefaut = () => String((foyer && foyer.heure_rappel) || '08:00').slice(0, 5);
const ideeDue = i => i.statut === 'active' && i.rappel_le && (i.rappel_le < today() || (i.rappel_le === today() && (i.rappel_heure ? i.rappel_heure.slice(0, 5) : heureDefaut()) <= new Date().toTimeString().slice(0, 5)));
const rappelTxt = i => i.rappel_le ? `🔔 ${quandTxt(i.rappel_le)}${i.rappel_heure ? ' à ' + i.rappel_heure.slice(0, 5).replace(':', ' h ') : ''}${i.rappel_pour === 'foyer' ? ' · foyer' : ''}` : '';
function ligneIdee(i) {
  const due = ideeDue(i);
  const info = [i.categorie, i.statut === 'faite' ? (i.faite_le ? 'faite le ' + fmtCourt(i.faite_le) : 'faite') : rappelTxt(i), i.note].filter(Boolean).join(' · ');
  return `<div class="co${i.statut === 'faite' ? ' done' : ''}" data-id="${i.id}"><button class="cbox" data-ik="${i.id}" aria-label="${i.statut === 'faite' ? 'Réactiver' : 'Marquer comme faite'} : ${esc(i.titre)}">${i.statut === 'faite' ? '✓' : ''}</button>
    <div class="cbody"><div>${esc(i.titre)}${pastille(i)}</div>${info ? `<small${due ? ' style="color:var(--red)"' : ''}>${esc(info)}</small>` : ''}</div><span></span>
    <button class="cdel" data-ix="${i.id}" aria-label="Supprimer ${esc(i.titre)}">✕</button></div>`;
}
function renderIdees(el) {
  const act = IDE.filter(i => i.statut === 'active'), faites = IDE.filter(i => i.statut === 'faite');
  const cats = uniq(IDE.map(i => i.categorie)).sort((a, b) => a.localeCompare(b, 'fr'));
  if (ideeCat && !cats.includes(ideeCat)) ideeCat = null;
  const f = l => l.filter(i => (!ideeCat || i.categorie === ideeCat) && quiOk(i));
  let corps = '';
  if (ideeSub === 'actives') {
    const L = f(act), dues = L.filter(ideeDue).sort((a, b) => a.rappel_le.localeCompare(b.rappel_le));
    const prochaines = L.filter(i => i.rappel_le && !ideeDue(i)).sort((a, b) => (a.rappel_le + (a.rappel_heure || '')).localeCompare(b.rappel_le + (b.rappel_heure || '')));
    const sans = L.filter(i => !i.rappel_le).sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (dues.length) corps += `<h3 class="group" style="color:var(--red)">🔔 À revoir maintenant <small>${dues.length}</small></h3><div class="colist">${dues.map(ligneIdee).join('')}</div>`;
    if (prochaines.length) corps += `<h3 class="group">Prochains rappels <small>${prochaines.length}</small></h3><div class="colist">${prochaines.map(ligneIdee).join('')}</div>`;
    if (sans.length) corps += `<h3 class="group">Sans rappel <small>${sans.length}</small></h3><div class="colist">${sans.map(ligneIdee).join('')}</div>`;
  } else corps = f(faites).length ? `<div class="colist">${f(faites).sort((a, b) => (b.faite_le || '').localeCompare(a.faite_le || '')).map(ligneIdee).join('')}</div>` : '';
  el.innerHTML = seg('iSeg', [['actives', `Idées (${act.filter(quiOk).length})`], ['faites', `Faites (${faites.filter(quiOk).length})`]], ideeSub) + quiBar()
    + `<div class="chips">${cats.length ? `<button class="chip" data-ic="" aria-pressed="${!ideeCat}">Toutes</button>${cats.map(c => `<button class="chip" data-ic="${esc(c)}" aria-pressed="${ideeCat === c}">${esc(c)}</button>`).join('')}` : ''}<button class="chip" id="iGer" title="Gérer les catégories">⚙︎ Catégories</button></div>`
    + (corps || `<div class="empty">${ideeSub === 'actives' ? "<p>Touche « + Idée » en bas pour noter une idée, avec catégorie, note et rappel à une date.</p><p>Le rappel arrive en notification (à activer dans les Réglages).</p>" : 'Aucune idée faite.'}</div>`);
  bindSeg('iSeg', k => { ideeSub = k; render(); }); bindQui(render);
  el.querySelectorAll('[data-ic]').forEach(b => b.onclick = () => { ideeCat = b.dataset.ic || null; render(); });
  $('iGer').onclick = () => gererRubriques(ongletIdees(), closeSheet);
  el.querySelectorAll('[data-ik]').forEach(b => b.onclick = e => {
    e.stopPropagation(); const id = b.dataset.ik, on = bascule(b), patch = { statut: on ? 'faite' : 'active', faite_le: on ? today() : null };
    IDE = local(IDE, id, patch); enFile('i' + id, () => upd('org_idees', id, patch)); planRendu(render);
  });
  el.querySelectorAll('[data-ix]').forEach(b => b.onclick = e => { e.stopPropagation(); const i = IDE.find(x => x.id === b.dataset.ix);
    confirmer("Supprimer l'idée", `Supprimer « <b>${esc(i.titre)}</b> » ?`, 'Supprimer', async () => { await del('org_idees', i.id); IDE = IDE.filter(x => x.id !== i.id); saveCache(); closeSheet(); }); });
  el.querySelectorAll('[data-id]').forEach(d => d.onclick = e => { if (e.target.closest('.cbox,.cdel')) return; ideeForm(IDE.find(x => x.id === d.dataset.id)); });
}
const plusJours = n => new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE');
async function ideeForm(i, nouvelle = false) {
  i = i || {};
  let pour = i.rappel_pour || 'moi';
  const sub = await currentSub().catch(() => null);
  openSheet(nouvelle ? 'Nouvelle idée' : 'Idée', `<form class="f" id="fi">
    ${fld('Idée', inp('i_t', i.titre, 'required'))}
    ${selQui('i_q', i.pour === undefined ? null : i.pour)}
    ${fld('Catégorie', selRub('i_c', ongletIdees(), i.categorie))}
    ${fld('Note', `<textarea id="i_n" placeholder="Détails, adresse, prix…">${esc(i.note || '')}</textarea>`)}
    ${fld('Lien', inp('i_l', i.lien, 'type="url" inputmode="url" placeholder="https://"'))}${i.lien ? `<p style="margin:0">${lnk(i.lien)}</p>` : ''}
    <div class="box" style="margin:4px 0 0"><h3>🔔 Rappel</h3>
      <div class="qadd" style="margin:0 0 10px">${[['Demain', 1], ['Dans 1 semaine', 7], ['Dans 1 mois', 30], ['Dans 3 mois', 91], ['Dans 1 an', 365]].map(([l, n]) => `<button type="button" data-rj="${n}">${l}</button>`).join('')}<button type="button" data-rj="">Aucun</button></div>
      <div class="row2">${fld('Le', `<input type="date" id="i_d" value="${esc(i.rappel_le || '')}">`)}${fld('À', `<input type="time" id="i_h" value="${esc((i.rappel_heure || '').slice(0, 5))}">`, `Vide : ${heureDefaut().replace(':', ' h ')}`)}</div>
      <div class="seg" id="i_pour" role="group" style="margin-top:8px"><button type="button" data-p="moi" aria-pressed="${pour === 'moi'}">${plusieurs() ? 'Prévenir la personne' : 'Me prévenir'}</button><button type="button" data-p="foyer" aria-pressed="${pour === 'foyer'}">Prévenir tout le foyer</button></div>
      ${i.rappel_envoye_le ? `<p class="status">Rappel envoyé le ${fmtDate(i.rappel_envoye_le.slice(0, 10))}. Change la date pour être rappelé à nouveau.</p>` : ''}
      ${!sub ? '<p class="status">⚠︎ Notifications pas activées sur cet appareil : Réglages → Notifications.</p>' : ''}</div>
    <label class="check"><input type="checkbox" id="i_f"${i.statut === 'faite' ? ' checked' : ''}><span>Faite</span></label>
    ${chkSecret('i_s', i)}
    <div class="foot" style="justify-content:flex-start"><button class="btn" type="button" id="i_ach">🛒 Aux achats</button><button class="btn" type="button" id="i_cad">🎁 En cadeau</button>
      <span class="spacer"></span><button class="btn pri" type="submit">Enregistrer</button></div></form>`);
  document.querySelectorAll('[data-rj]').forEach(b => b.onclick = () => { $('i_d').value = b.dataset.rj ? plusJours(+b.dataset.rj) : ''; if (!b.dataset.rj) $('i_h').value = ''; });
  document.querySelectorAll('#i_pour button').forEach(b => b.onclick = () => { pour = b.dataset.p; document.querySelectorAll('#i_pour button').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  bindRub('i_c', ongletIdees(), () => ideeForm((i.id && IDE.find(x => x.id === i.id)) || i, !i.id));
  const lire = () => { const f = $('i_f').checked; return { titre: val('i_t'), secret: lireSecret('i_s', i), pour: lireQui('i_q', i.pour ?? null), note: val('i_n'), lien: val('i_l'), rappel_le: val('i_d'), rappel_heure: val('i_h'), rappel_pour: pour,
    statut: f ? 'faite' : 'active', faite_le: f ? (i.faite_le || today()) : null }; };
  const sauver = async () => { if (!$('fi').reportValidity()) return null; const row = { ...lire(), categorie: await lireRub('i_c', ongletIdees()) }; const r = i.id ? await upd('org_idees', i.id, row) : await ins('org_idees', row); i = r; IDE = rep(IDE, r); saveCache(); return r; };
  $('fi').onsubmit = async e => { e.preventDefault(); try { const r = await sauver(); if (r) { closeSheet(); if (r.rappel_le && !sub) toast('Pense à activer les notifications dans les Réglages'); } } catch (err) { fail(err); } };
  $('i_ach').onclick = async () => { try { const r = await sauver(); if (!r) return; await ajouterAchat(r.titre, 'org', null, { note: r.note, lien: r.lien, secret: !!r.secret }); toast("Ajouté à la liste d'achats"); closeSheet(); } catch (err) { fail(err); } };
  $('i_cad').onclick = async () => { try { const r = await sauver(); if (!r) return; cadeauForm(null, { objet: r.titre, note: r.note, lien: r.lien, secret: !!r.secret }); } catch (err) { fail(err); } };
}

/* ---------- notifications (rappels des idées) ---------- */
const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map(c => c.charCodeAt(0))); };
const swReady = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error("Service de l'app pas encore prêt, réessayez dans un instant.")), 4000))]);
async function currentSub() { if (!pushOk()) return null; try { const reg = await navigator.serviceWorker.getRegistration(); return reg ? await reg.pushManager.getSubscription() : null; } catch { return null; } }
async function enablePush() {
  if (!pushOk()) throw new Error(isIOS && !standalone() ? "Sur iPhone/iPad, ajoute d'abord l'app à l'écran d'accueil (Partager → Sur l'écran d'accueil), puis ouvre-la depuis l'icône." : 'Ce navigateur ne gère pas les notifications.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error("Notifications refusées : autorise-les dans les réglages de l'appareil pour « Organiseur ».");
  const { data: key, error } = await sb.rpc('vapid_public'); if (error || !key) throw error || new Error('Clé de notification introuvable');
  const reg = await swReady();
  let s = await reg.pushManager.getSubscription();
  if (!s) s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
  const j = s.toJSON(), dev = isIOS ? (/iPhone/.test(navigator.userAgent) ? 'iPhone' : 'iPad') : /Android/.test(navigator.userAgent) ? 'Android' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'Ordinateur';
  const r = await sb.from('org_push_abonnements').upsert({ endpoint: j.endpoint, user_id: me.id, p256dh: j.keys.p256dh, auth: j.keys.auth, appareil: dev }); if (r.error) throw r.error;
}
async function disablePush() { const s = await currentSub(); if (!s) return; await sb.from('org_push_abonnements').delete().eq('endpoint', s.endpoint); await s.unsubscribe(); }
async function boxNotifs() {
  const s = await currentSub().catch(() => null);
  return `<div class="box"><h3>🔔 Notifications sur cet appareil</h3>
    <p>${s ? 'Activées : les rappels de tes idées arrivent ici.' : 'Pour recevoir les rappels des idées à la date choisie.'}
    ${!pushOk() && isIOS && !standalone() ? "<br><b>Sur iPhone/iPad :</b> Partager → « Sur l'écran d'accueil », puis ouvre l'app depuis l'icône pour activer." : ''}</p>
    <div class="foot" style="justify-content:flex-start">${s ? '<button class="btn" id="pTest">Envoyer un test</button><button class="btn danger" id="pOff">Désactiver</button>' : '<button class="btn pri" id="pOn">Activer les notifications</button>'}</div>
    <p class="status" id="pSt"></p></div>`;
}
function bindNotifs() {
  const st = m => { if ($('pSt')) $('pSt').textContent = m; };
  if ($('pOn')) $('pOn').onclick = async () => { st('Activation…'); try { await enablePush(); openSettings(); toast('Notifications activées'); } catch (e) { st(e.message); } };
  if ($('pOff')) $('pOff').onclick = async () => { try { await disablePush(); openSettings(); } catch (e) { st(e.message); } };
  if ($('pTest')) $('pTest').onclick = async () => { st('Envoi…'); const { data, error } = await sb.functions.invoke('organiseur-rappels', { body: {} });
    st(error ? 'Échec : ' + error.message : data && data.envoyees ? 'Notification envoyée.' : "Aucun appareil n'a reçu la notification."); };
}
let ideeLien = false;
function lienIdee() {   // ouverture depuis une notification : …/organiseur/#idee=<id>
  const m = location.hash.match(/^#idee=(.+)$/); if (!m || ideeLien) return; ideeLien = true;
  history.replaceState(null, '', location.pathname + location.search);
  const o = ON.find(x => x.type === 'idees'); if (o) { view = o.id; lss('og-view', view); render(); }
  const i = IDE.find(x => x.id === m[1]); if (i) ideeForm(i);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.url) { const h = new URL(e.data.url).hash; if (h) { location.hash = h; ideeLien = false; lienIdee(); } } });

/* ---------- rubriques (listes libres) et catégories (idées) : liste de choix gérée ---------- */
const ongletIdees = () => ON.find(o => o.type === 'idees');
const rubUsees = o => o.type === 'idees' ? IDE.map(i => i.categorie) : EL.filter(e => e.onglet_id === o.id).map(e => e.groupe);
const rubriquesDe = o => !o ? [] : uniq([...(Array.isArray(o.rubriques) ? o.rubriques : o.type === 'idees' ? CAT_I : []), ...rubUsees(o)]).sort((a, b) => a.localeCompare(b, 'fr'));
const rubMot = o => o && o.type === 'idees' ? 'catégorie' : 'rubrique';
// liste de choix : rubriques existantes, « + Nouvelle… » et « Gérer la liste… »
function selRub(id, o, cur, { vide = 'Sans ' + rubMot(o), style = '' } = {}) {
  const L = rubriquesDe(o);
  return `<select id="${id}" aria-label="${rubMot(o)}"${style ? ` style="${style}"` : ''}><option value="">${esc(vide)}</option>${L.map(r => `<option value="${esc(r)}"${r === cur ? ' selected' : ''}>${esc(r)}</option>`).join('')}
    <option value="__new">+ Nouvelle ${rubMot(o)}…</option><option value="__gerer">⚙︎ Gérer la liste…</option></select>
    <input id="${id}_new" placeholder="Nouvelle ${rubMot(o)}" hidden${style ? ` style="${style}"` : ''} aria-label="Nouvelle ${rubMot(o)}">`;
}
// branche la liste de choix ; « Gérer » ouvre la gestion puis revient par retour()
function bindRub(id, o, retour) {
  const s = $(id), n = $(id + '_new'); let prec = s.value;
  s.onchange = () => {
    if (s.value === '__gerer') { s.value = prec; gererRubriques(o, retour); return; }
    n.hidden = s.value !== '__new'; if (!n.hidden) n.focus(); else prec = s.value;
  };
}
// valeur choisie ; une nouvelle rubrique est ajoutée à la liste de l'onglet
async function lireRub(id, o) {
  const s = $(id); if (s.value !== '__new') return s.value || null;
  const v = ($(id + '_new').value || '').trim(); if (!v) return null;
  if (!rubriquesDe(o).some(r => norm(r) === norm(v))) await majRubriques(o, [...rubriquesDe(o), v]);
  return rubriquesDe(o).find(r => norm(r) === norm(v)) || v;
}
async function majRubriques(o, liste) { ON = rep(ON, await upd('org_onglets', o.id, { rubriques: uniq(liste) })); saveCache(); return ON.find(x => x.id === o.id); }
function gererRubriques(o, retour) {
  o = ON.find(x => x.id === o.id) || o;
  const L = rubriquesDe(o), mot = rubMot(o), Mot = mot[0].toUpperCase() + mot.slice(1);
  const nb = r => rubUsees(o).filter(x => x === r).length;
  const back = retour || closeSheet;
  openSheet(`${Mot}s · ${o.nom}`, `<p class="mini" style="margin-top:0">Renomme ou supprime. Supprimer une ${mot} ne supprime pas ce qu'elle contient : ces éléments passent « sans ${mot} ».</p>
    ${L.length ? L.map((r, i) => `<div class="tabrow"><input data-rn="${i}" value="${esc(r)}" aria-label="Nom de la ${mot}" style="flex:1;min-width:150px"><span class="mini">${nb(r) ? plur(nb(r), 'élément') : 'vide'}</span>
      <button class="iconbtn" data-rd="${i}" aria-label="Supprimer ${esc(r)}" title="Supprimer">🗑</button></div>`).join('') : `<p class="mini">Aucune ${mot}.</p>`}
    <form class="addco" id="rNew" style="margin-top:10px"><input id="rNom" placeholder="Nouvelle ${mot}" aria-label="Nouvelle ${mot}"><button class="btn pri" type="submit">Ajouter</button></form>
    <div class="foot"><button class="btn pri" type="button" id="rOk">Terminé</button></div>`, { back });
  const table = o.type === 'idees' ? ['org_idees', 'categorie'] : ['org_elements', 'groupe'];
  const remplacer = async (ancien, nouveau) => {
    let q = sb.from(table[0]).update({ [table[1]]: nouveau }).eq(table[1], ancien);
    q = o.type === 'idees' ? q.eq('foyer_id', foyer.id) : q.eq('onglet_id', o.id);
    const { error } = await q; if (error) throw error;
    if (o.type === 'idees') IDE = IDE.map(i => i.categorie === ancien ? { ...i, categorie: nouveau } : i);
    else EL = EL.map(e => e.onglet_id === o.id && e.groupe === ancien ? { ...e, groupe: nouveau } : e);
    if (o.type === 'idees' && ideeCat === ancien) ideeCat = nouveau;
  };
  document.querySelectorAll('[data-rn]').forEach(inpt => inpt.onchange = async () => {
    const ancien = L[+inpt.dataset.rn], nouveau = inpt.value.trim();
    if (!nouveau || nouveau === ancien) { inpt.value = ancien; return; }
    try { await remplacer(ancien, nouveau); await majRubriques(o, L.map(r => r === ancien ? nouveau : r)); saveCache(); gererRubriques(o, retour); toast('Renommée'); } catch (e) { fail(e); }
  });
  document.querySelectorAll('[data-rd]').forEach(b => b.onclick = () => {
    const r = L[+b.dataset.rd], n = nb(r);
    const go = async () => { await remplacer(r, null); await majRubriques(o, L.filter(x => x !== r)); saveCache(); gererRubriques(o, retour); };
    if (!n) go().catch(fail);
    else confirmer(`Supprimer la ${mot}`, `Supprimer « <b>${esc(r)}</b> » ? Ses ${plur(n, 'élément')} restent, sans ${mot}.`, 'Supprimer', go, () => gererRubriques(o, retour));
  });
  $('rNew').onsubmit = async e => { e.preventDefault(); const v = val('rNom'); if (!v || L.some(r => norm(r) === norm(v))) return;
    try { await majRubriques(o, [...L, v]); gererRubriques(o, retour); } catch (err) { fail(err); } };
  $('rOk').onclick = back;
}

const TYPES = { voyages: 'Voyages', achats: 'Achats', cadeaux: 'Cadeaux', idees: 'Idées', liste: 'Liste libre' };
async function openSettings() {
  const notifs = await boxNotifs();
  const moi = membres.find(m => m.user_id === me.id) || {};
  const ons = ON.slice().sort((a, b) => a.ordre - b.ordre);
  openSheet('Réglages', `
    ${notifs}
    <div class="box"><h3>Onglets</h3><p>Renomme, change l'icône (un emoji), masque ou réordonne. Les onglets « Liste libre » servent à tout le reste : bricolage, idées de sorties, entretien de la maison…</p>
      ${ons.map((o, i) => `<div class="tabrow" data-on="${o.id}"><input class="em" data-k="icone" value="${esc(o.icone || '')}" aria-label="Icône de ${esc(o.nom)}" maxlength="4">
        <input data-k="nom" value="${esc(o.nom)}" aria-label="Nom de l'onglet" title="${TYPES[o.type]}">
        <label title="Visible"><input type="checkbox" data-k="visible"${o.visible ? ' checked' : ''}> vu</label>
        <span><button class="iconbtn" data-up="${o.id}" aria-label="Monter"${i ? '' : ' disabled'}>↑</button><button class="iconbtn" data-dn="${o.id}" aria-label="Descendre"${i < ons.length - 1 ? '' : ' disabled'}>↓</button></span>
        ${o.type === 'liste' ? `<span><button class="iconbtn" data-od="${o.id}" aria-label="Dupliquer ${esc(o.nom)}" title="Dupliquer">⧉</button><button class="iconbtn" data-ox="${o.id}" aria-label="Supprimer ${esc(o.nom)}" title="Supprimer">🗑</button></span>` : '<span class="mini">' + TYPES[o.type] + '</span>'}</div>`).join('')}
      <form class="addco" id="oNew" style="margin-top:10px"><input id="oIc" class="em" style="max-width:64px;text-align:center" placeholder="📋" maxlength="4" aria-label="Icône"><input id="oNom" placeholder="Nouvel onglet (ex. Bricolage)" aria-label="Nom du nouvel onglet">
        <select id="oType" aria-label="Type">${['liste', 'idees', 'voyages', 'achats', 'cadeaux'].filter(t => t === 'liste' || !ON.some(o => o.type === t)).map(t => `<option value="${t}">${TYPES[t]}</option>`).join('')}</select><button class="btn pri" type="submit">Ajouter</button></form></div>
    <div class="box"><h3>Applications reliées</h3><p>Les achats lisent et mettent à jour la liste de courses et les magasins des recettes, les vins à racheter de la cave et les stocks de Mes chats.</p>
      <div class="foot" style="justify-content:flex-start"><a class="btn" href="${APPS.cave}" target="_blank" rel="noopener">🍷 Cave</a><a class="btn" href="${APPS.recettes}" target="_blank" rel="noopener">🍳 Recettes</a><a class="btn" href="${APPS.chats}" target="_blank" rel="noopener">🐈 Mes chats</a></div></div>
    <div class="box"><h3>Foyer : ${esc(foyer.nom)}</h3>
      <p>Membres : ${membres.map(m => esc(m.prenom || 'Sans prénom') + (m.user_id === me.id ? ' (vous)' : '')).join(', ')}</p>
      <p>Même foyer que la cave, les recettes et Mes chats. Pour inviter quelqu'un : il se connecte (ou crée son compte), choisit « Rejoindre avec un code » et saisit :</p>
      <div class="code">${esc(foyer.code)}</div></div>
    <div class="box"><h3>Mon compte</h3>
      <label class="field"><span>Mon prénom</span><input id="mPrenom" value="${esc(moi.prenom)}"></label>
      <p style="margin-top:10px">${esc(me.email)}</p>
      <div class="foot" style="justify-content:flex-start"><button class="btn danger" id="logout">Se déconnecter</button></div></div>`, { key: 'set' });
  document.querySelectorAll('[data-on] input').forEach(i => i.onchange = async () => {
    const id = i.closest('[data-on]').dataset.on, k = i.dataset.k, v = k === 'visible' ? i.checked : i.value.trim() || null;
    if (k === 'nom' && !v) { i.value = ON.find(o => o.id === id).nom; return; }
    try { ON = rep(ON, await upd('org_onglets', id, { [k]: v })); saveCache(); paintNav(); } catch (e) { fail(e); }
  });
  const bouger = async (id, d) => {
    const l = ON.slice().sort((a, b) => a.ordre - b.ordre), i = l.findIndex(o => o.id === id), j = i + d; if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    try { for (let k = 0; k < l.length; k++) if (l[k].ordre !== k) ON = rep(ON, await upd('org_onglets', l[k].id, { ordre: k })); saveCache(); paintNav(); openSettings(); } catch (e) { fail(e); }
  };
  document.querySelectorAll('[data-up]').forEach(b => b.onclick = () => bouger(b.dataset.up, -1));
  document.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => bouger(b.dataset.dn, 1));
  document.querySelectorAll('[data-ox]').forEach(b => b.onclick = () => { const o = ON.find(x => x.id === b.dataset.ox);
    confirmer('Supprimer l\'onglet', `Supprimer l'onglet « <b>${esc(o.nom)}</b> » et ses ${plur(EL.filter(e => e.onglet_id === o.id).length, 'élément')} ?`, 'Supprimer', async () => {
      await del('org_onglets', o.id); ON = ON.filter(x => x.id !== o.id); EL = EL.filter(e => e.onglet_id !== o.id); saveCache(); openSettings(); paintNav();
    }, openSettings); });
  document.querySelectorAll('[data-od]').forEach(b => b.onclick = async () => { const o = ON.find(x => x.id === b.dataset.od);
    try { const no = await ins('org_onglets', { nom: o.nom + ' (copie)', icone: o.icone, type: 'liste', ordre: ON.length }); ON = [...ON, no];
      EL = [...EL, ...await insMany('org_elements', EL.filter(e => e.onglet_id === o.id).map(e => ({ onglet_id: no.id, titre: e.titre, groupe: e.groupe, note: e.note, montant: e.montant, lien: e.lien, ordre: e.ordre })))];
      saveCache(); openSettings(); paintNav(); toast('Onglet dupliqué (éléments décochés)'); } catch (e) { fail(e); } });
  $('oNew').onsubmit = async e => {
    e.preventDefault(); const t = $('oType').value, nom = val('oNom') || (t !== 'liste' ? TYPES[t] : null); if (!nom) return;
    try { const no = await ins('org_onglets', { nom, icone: val('oIc') || { liste: '📋', idees: '💡', voyages: '✈️', achats: '🛒', cadeaux: '🎁' }[t], type: t, ordre: ON.length }); ON = [...ON, no]; view = no.id; lss('og-view', view); saveCache(); closeSheet(); }
    catch (err) { fail(err); }
  };
  $('mPrenom').onchange = async () => { const v = $('mPrenom').value.trim() || null; const { error } = await sb.from('foyer_membres').update({ prenom: v }).eq('foyer_id', foyer.id).eq('user_id', me.id); if (error) return fail(error); membres = membres.map(m => m.user_id === me.id ? { ...m, prenom: v } : m); saveCache(); };
  bindNotifs();
  $('logout').onclick = async () => { await sb.auth.signOut(); localStorage.removeItem(CACHE); location.reload(); };
}

/* ---------- temps réel : tout changement fait dans une app du foyer arrive ici tout de suite ---------- */
const TABLES_RT = ['org_idees', 'org_onglets', 'org_voyages', 'org_voyage_taches', 'org_sacs', 'org_affaires', 'org_listes', 'org_achats', 'org_cadeaux', 'org_elements',
  'rec_magasins', 'rec_courses', 'cave_achats', 'cave_vins', 'cave_cavistes', 'chat_produits', 'docs'];
let rtCh = null, rtT = null;
function tempsReel() {
  if (rtCh || !foyer) return;
  rtCh = sb.channel('organiseur-' + foyer.id);
  TABLES_RT.forEach(t => rtCh.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => { clearTimeout(rtT); rtT = setTimeout(rafraichir, 400); }));
  rtCh.subscribe();
}
async function rafraichir() {
  if (document.hidden) return;
  if (ecr || Date.now() - gesteT < 1200) { rtT = setTimeout(rafraichir, 500); return; }   // pas pendant qu'on coche
  const a = document.activeElement;
  if (a && $('sheet').contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox') { rtT = setTimeout(rafraichir, 1500); return; }   // pas pendant une saisie
  await load();
  if (!sheetKey) return;
  const [k, id] = sheetKey.split(':');
  if (k === 'voy' && voyage(id)) openVoyage(id); else if (k === 'li' && LI.some(l => l.id === id)) openListe(id);
}

/* ---------- foyer ---------- */
let onbMode = 'creer';
document.querySelectorAll('#onbForm .seg button').forEach(b => b.onclick = () => {
  onbMode = b.dataset.o; document.querySelectorAll('#onbForm .seg button').forEach(x => x.setAttribute('aria-pressed', x === b));
  $('onbNomF').hidden = onbMode !== 'creer'; $('onbCodeF').hidden = onbMode === 'creer';
});
$('onbOut').onclick = async () => { await sb.auth.signOut(); location.reload(); };
$('onbForm').onsubmit = async e => {
  e.preventDefault(); $('onbErr').textContent = ''; $('onbGo').disabled = true;
  try {
    const prenom = $('onbPrenom').value.trim();
    const r = onbMode === 'creer' ? await sb.rpc('creer_foyer', { p_nom: $('onbNom').value.trim(), p_prenom: prenom })
      : await sb.rpc('rejoindre_foyer', { p_code: $('onbCode').value.trim(), p_prenom: prenom });
    if (r.error) throw r.error;
    await enter();
  } catch (err) { $('onbErr').textContent = /Code inconnu/.test(err.message) ? 'Code inconnu : vérifiez-le auprès du membre qui vous invite.' : err.message; }
  finally { $('onbGo').disabled = false; }
};
async function enter() {
  const { data, error } = await sb.from('foyers').select('*').limit(1);
  if (error) { if (foyer) return showApp(); toast('Pas de réseau'); return; }
  if (!data.length) { $('auth').hidden = true; $('app').hidden = true; $('nav').hidden = true; $('onb').hidden = false; return; }
  foyer = data[0]; showApp(); await load(); tempsReel();
}
function showApp() { $('auth').hidden = true; $('onb').hidden = true; $('app').hidden = false; $('nav').hidden = false; render(); }

/* ---------- connexion ---------- */
let mode = 'login';
function paintMode() {
  const L = { login: ['Mon organiseur', 'Se connecter', 'Créer un compte', true], signup: ['Créer un compte', 'Créer le compte', "J'ai déjà un compte", false],
    reset: ['Mot de passe oublié', 'Envoyer le lien', 'Retour', false], newpw: ['Nouveau mot de passe', 'Enregistrer', '', false] }[mode];
  $('authTitle').textContent = L[0]; $('authGo').textContent = L[1]; $('authAlt').textContent = L[2]; $('authAlt').hidden = !L[2];
  $('authForgot').hidden = !L[3]; $('authEmailF').hidden = mode === 'newpw'; $('authPwF').hidden = mode === 'reset';
  $('authPw').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
}
function showLogin(m) { $('app').hidden = true; $('nav').hidden = true; $('onb').hidden = true; $('auth').hidden = false; $('authErr').textContent = m || ''; paintMode(); }
$('authAlt').onclick = () => { mode = mode === 'login' ? 'signup' : 'login'; $('authErr').textContent = ''; paintMode(); };
$('authForgot').onclick = () => { mode = 'reset'; $('authErr').textContent = ''; paintMode(); };
$('authForm').onsubmit = async e => {
  e.preventDefault();
  const email = $('authEmail').value.trim().toLowerCase(), pw = $('authPw').value, err = $('authErr'), go = $('authGo');
  err.textContent = ''; go.disabled = true;
  try {
    const back = location.origin + location.pathname;
    if (mode === 'login') { const { data, error } = await sb.auth.signInWithPassword({ email, password: pw }); if (error) throw error; if (data.session) start(data.session); }
    else if (mode === 'signup') {
      if (pw.length < 8) throw new Error("Choisissez un mot de passe d'au moins 8 caractères.");
      const { data, error } = await sb.auth.signUp({ email, password: pw, options: { emailRedirectTo: back } }); if (error) throw error;
      if (data.session) start(data.session);
      else { mode = 'login'; paintMode(); err.textContent = 'Compte créé. Confirmez via le lien reçu par e-mail, puis connectez-vous.'; }
    } else if (mode === 'reset') {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: back }); if (error) throw error;
      mode = 'login'; paintMode(); err.textContent = 'E-mail envoyé. Suivez le lien pour choisir un nouveau mot de passe.';
    } else if (mode === 'newpw') {
      if (pw.length < 8) throw new Error('Au moins 8 caractères.');
      const { error } = await sb.auth.updateUser({ password: pw }); if (error) throw error;
      mode = 'login'; const { data } = await sb.auth.getSession(); if (data.session) start(data.session);
    }
  } catch (e2) {
    const m = e2 && e2.message || '';
    err.textContent = /invalid login/i.test(m) ? 'E-mail ou mot de passe incorrect.' : /not confirmed/i.test(m) ? 'Adresse pas encore confirmée : ouvrez le lien reçu par e-mail.'
      : /already registered/i.test(m) ? 'Ce compte existe déjà : connectez-vous.' : /rate limit/i.test(m) ? 'Trop de tentatives, réessayez dans quelques minutes.'
      : /fetch|network/i.test(m) ? 'Pas de réseau.' : (m || 'Erreur inattendue.');
  } finally { go.disabled = false; }
};
function start(session) {
  if (me && me.id === session.user.id) return;
  me = session.user;
  const c = lsg(CACHE, null);
  if (c && c.uid === me.id && c.foyer) { ({ foyer, membres = [], ON = [], VY = [], VT = [], SA = [], AF = [], LI = [], AC = [], CA = [], EL = [], IDE = [], MAG = [], RC = [], CVA = [], CVV = [], CVS = [], PD = [], PV = [], PZ = [], MB = [] } = c); showApp(); }
  enter();
}
// au retour dans l'app, on relit tout (les autres apps ont pu changer la liste de courses, la cave ou les stocks)
document.addEventListener('visibilitychange', () => { if (!document.hidden && me && foyer && $('sheet').hidden) load(); });
sb.auth.onAuthStateChange((ev, session) => {
  if (ev === 'PASSWORD_RECOVERY') { mode = 'newpw'; showLogin('Choisissez votre nouveau mot de passe.'); return; }
  if (ev === 'SIGNED_IN' && session) start(session);
});
sb.auth.getSession().then(({ data }) => { if (data.session) start(data.session); else if (mode !== 'newpw') showLogin(); });

$('acctBtn').onclick = openSettings;
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
})();
