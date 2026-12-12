'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

const ICONS = {
  error: '✖', check: '⚠', auto: '✓', validated: '✓',
  corrected: '✎', rejected: '⊘', escalated: '⇪'
};
const STATUS_WORDS = {
  error: 'erreur de règle', check: 'à vérifier', auto: 'auto',
  validated: 'validé', corrected: 'corrigé', rejected: 'rejeté'
};

const state = {
  docs: JSON.parse(JSON.stringify(DOCUMENTS)),
  docIndex: 0,
  currentFieldId: null,
  order: [],
  expandedAuto: false,
  tab: 'fields',
  search: { query: '', hits: [], pos: -1 },
  preloaded: false,
  editing: null,
  modal: null
};

/* ---------- utilitaires ---------- */
function doc() { return state.docs[state.docIndex]; }
function fieldById(id) { return doc().fields.find(f => f.id === id); }
function money(str) {
  const n = parseFloat(String(str).replace(/[^\d,.-]/g, '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function confBand(c) { return c >= 0.9 ? 'hi' : c >= 0.6 ? 'mid' : 'low'; }
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._h);
  toast._h = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- règles métier (simulation) ---------- */
function recomputeRules(d) {
  const total = d.fields.find(f => f.id === 'total_ttc');
  const sum = d.fields.find(f => f.id === 'sous_total');
  if (!total || !sum) return;
  const a = money(total.value);
  const b = money(sum.value);
  const ok = a !== null && b !== null && Math.abs(a - b) < 0.005;
  if (!ok) {
    const ecart = (a !== null && b !== null) ? Math.abs(a - b).toFixed(2).replace('.', ',') : '—';
    total.status = 'error';
    total.rules = [{
      code: 'SUM_LINES',
      message: `Total ≠ somme des lignes : écart de ${ecart} €`,
      related: [sum.id, 'tva']
    }];
  } else if (total.status === 'error') {
    total.status = 'validated';
    total.rules = [];
  }
}

/* ---------- ordre de navigation par risque ---------- */
function buildOrder() {
  const d = doc();
  const errs = [], checks = [], autos = [], done = [];
  for (const f of d.fields) {
    if (f.status === 'error' || f.status === 'rejected') errs.push(f.id);
    else if (f.status === 'check') checks.push(f.id);
    else if (f.status === 'auto') autos.push(f.id);
    else done.push(f.id);
  }
  state.order = [...errs, ...checks, ...(state.expandedAuto ? autos : []), ...done];
}

/* ---------- rendu : entête ---------- */
function renderHeader() {
  const d = doc();
  const fullTitle = `${d.id} — ${d.docName}`;
  $('#queue-pos').textContent = `Dossier ${state.docIndex + 1}/${state.docs.length}`;
  const titleEl = $('#doc-title');
  titleEl.textContent = fullTitle;
  titleEl.title = fullTitle;
  const badges = [];
  if (d.escalated) badges.push('<span class="badge escalated">⇪ escaladé</span>');
  if (d.simulated) badges.push('<span class="badge" title="Extraction simulée — branchement API à venir">⚙ simulation</span>');
  if (d.docStatus) badges.push(`<span class="badge">${d.docStatus}</span>`);
  $('#doc-badges').innerHTML = badges.join('');
  updateNextChip();
}

function updateNextChip() {
  const chip = $('#next-chip');
  const next = state.docs[state.docIndex + 1];
  if (!next) {
    chip.textContent = 'Fin de file';
    chip.classList.remove('ready');
  } else if (state.preloaded) {
    chip.textContent = `⚡ Préchargé : ${next.id}`;
    chip.classList.add('ready');
  } else {
    chip.textContent = `⏳ Préchargement : ${next.id}…`;
    chip.classList.remove('ready');
  }
  chip.title = chip.textContent + (next ? ` — ${next.docName}` : '');
}

function schedulePreload() {
  state.preloaded = false;
  updateNextChip();
  if (state.docIndex >= state.docs.length - 1) return;
  setTimeout(() => { state.preloaded = true; updateNextChip(); }, 900);
}

/* ---------- rendu : document ---------- */
function renderViewer() {
  const d = doc();
  const v = $('#viewer');
  v.innerHTML = '';
  d.pages.forEach((p, pi) => {
    const page = document.createElement('div');
    page.className = 'paper';
    page.dataset.page = pi;
    p.blocks.forEach((b, bi) => {
      const bl = document.createElement('div');
      bl.className = 'block';
      bl.style.left = b.x + '%';
      bl.style.top = b.y + '%';
      bl.style.width = b.w + '%';
      bl.textContent = b.t;
      bl.dataset.page = pi;
      bl.dataset.block = bi;
      bl.title = 'Cliquer pour copier depuis l\'OCR';
      page.appendChild(bl);
    });
    d.fields.forEach(f => {
      if (f.page !== pi || !f.bbox) return;
      const bb = document.createElement('div');
      bb.className = 'bbox st-' + f.status;
      const [x, y, w, h] = f.bbox;
      bb.style.left = x + '%';
      bb.style.top = y + '%';
      bb.style.width = w + '%';
      bb.style.height = h + '%';
      bb.dataset.field = f.id;
      bb.setAttribute('role', 'button');
      bb.setAttribute('aria-label', `${f.label} : ${f.value} (${STATUS_WORDS[f.status]})`);
      bb.innerHTML = `<span class="tag">${ICONS[f.status]} ${f.label}</span>`;
      page.appendChild(bb);
    });
    const pn = document.createElement('div');
    pn.className = 'page-num';
    pn.textContent = `Page ${pi + 1}/${d.pages.length}`;
    page.appendChild(pn);
    v.appendChild(page);
  });
  applySearchMarks();
}

function gotoField(id, scrollPage = true) {
  state.currentFieldId = id;
  $$('.bbox').forEach(b => b.classList.toggle('current', b.dataset.field === id));
  $$('.frow').forEach(r => r.classList.toggle('current', r.dataset.field === id));
  const f = fieldById(id);
  if (!f) return;
  if (scrollPage) {
    const page = $(`.paper[data-page="${f.page}"]`);
    if (page) $('#viewer').scrollTo({ top: page.offsetTop - 16, behavior: 'smooth' });
  }
  const row = $(`.frow[data-field="${id}"]`);
  if (row) row.scrollIntoView({ block: 'nearest' });
  if (state.tab !== 'fields') switchTab('fields');
}

/* ---------- zoom source ---------- */
function toggleZoom() {
  const id = state.currentFieldId;
  if (!id) return toast('Aucun champ courant à zoomer');
  const f = fieldById(id);
  const page = $(`.paper[data-page="${f.page}"]`);
  const wasZoomed = page.classList.contains('zoomed');
  $$('.paper.zoomed').forEach(p => { p.classList.remove('zoomed'); p.style.transformOrigin = ''; });
  if (wasZoomed) {
    $('#viewer').scrollTo({ top: page.offsetTop - 16, behavior: 'smooth' });
    return;
  }
  const [x, y, w, h] = f.bbox;
  page.style.transformOrigin = `${x + w / 2}% ${y + h / 2}%`;
  page.classList.add('zoomed');
  const vx = page.offsetLeft + page.offsetWidth * (x + w / 2) / 100;
  const vy = page.offsetTop + page.offsetHeight * (y + h / 2) / 100;
  const v = $('#viewer');
  v.scrollTo({ left: vx - v.clientWidth / 2, top: vy - v.clientHeight / 2, behavior: 'smooth' });
}

/* ---------- rendu : champs ---------- */
function rowHTML(f) {
  const word = STATUS_WORDS[f.status] || f.status;
  const conf = f.conf != null
    ? `<span class="conf ${confBand(f.conf)}" title="Confiance du modèle">${Math.round(f.conf * 100)}\u00a0%</span>`
    : '';
  let html = `
  <div class="frow st-${f.status}" data-field="${f.id}" role="button" tabindex="-1"
       aria-label="${f.label} : ${STATUS_WORDS[f.status]}">
    <div class="frow-head">
      <span class="st-ic ${f.status}" aria-hidden="true">${ICONS[f.status]}</span>
      <span class="f-label">${f.label}</span>
      <span class="f-status-word">${word}</span>
      ${conf}
    </div>`;
  if (state.editing === f.id) {
    html += `<input class="f-edit" data-edit="${f.id}" value="${escapeAttr(f.value)}" aria-label="Nouvelle valeur de ${f.label}">`;
  } else {
    html += `
    <div class="f-value">
      <span class="v-text">${escapeHtml(f.value)}</span>
      <span class="copy-hint">E éditer</span>
    </div>`;
  }
  if (f.status === 'error' && f.rules) {
    for (const r of f.rules) {
      html += `
      <div class="rule-error"><span class="re-ic">✖</span><span>${escapeHtml(r.message)}</span></div>
      <div class="rule-links">${
        (r.related || []).map(rid => {
          const rf = fieldById(rid);
          return rf ? `<a data-rel="${rid}">→ voir « ${rf.label} »</a>` : '';
        }).join('')
      }</div>`;
    }
  }
  if (f.alternatives && f.alternatives.length) {
    html += `<div class="alts">${
      f.alternatives.slice(0, 3).map((a, i) =>
        `<button class="alt-chip" data-alt="${i}" data-field="${f.id}" title="Appliquer (touche ${i + 1})">
           <span class="num">${i + 1}</span>${escapeHtml(a)}
         </button>`).join('')
    }</div>`;
  }
  html += '</div>';
  return html;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
function escapeAttr(s) { return escapeHtml(s); }

function renderFields() {
  const d = doc();
  const groups = { error: [], check: [], auto: [], done: [] };
  for (const f of d.fields) {
    if (f.status === 'error' || f.status === 'rejected') groups.error.push(f);
    else if (f.status === 'check') groups.check.push(f);
    else if (f.status === 'auto') groups.auto.push(f);
    else groups.done.push(f);
  }
  const sec = (id, list, bodyId, countId) => {
    $(id).hidden = list.length === 0;
    $(countId).textContent = list.length;
    $(bodyId).innerHTML = list.map(rowHTML).join('');
  };
  sec('#sec-errors', groups.error, '#body-errors', '#count-errors');
  sec('#sec-checks', groups.check, '#body-checks', '#count-checks');
  const reliable = state.expandedAuto ? [...groups.auto, ...groups.done] : [];
  $('#count-auto').textContent = groups.auto.length + groups.done.length;
  $('#auto-chev').textContent = state.expandedAuto ? '▾' : '▸';
  $('#body-auto').hidden = !state.expandedAuto;
  $('#body-auto').innerHTML = reliable.map(rowHTML).join('');

  const ready = isDocReady();
  $('#ready-banner').hidden = !ready;
  buildOrder();
  if (state.currentFieldId && fieldById(state.currentFieldId)) {
    gotoField(state.currentFieldId, false);
  } else if (state.order.length) {
    gotoField(state.order[0], false);
  }
}

function isDocReady() {
  return doc().fields.every(f => ['auto', 'validated', 'corrected'].includes(f.status));
}

/* ---------- rendu : contexte ---------- */
function renderContext() {
  const c = doc().context;
  const item = (o) => `<div class="ctx-item"><div>${escapeHtml(o.what || o.text)}</div>
    <div class="meta">${escapeHtml(o.who)} · ${escapeHtml(o.when)}</div></div>`;
  $('#context-view').innerHTML = `
  <div class="ctx-grid">
    <div class="ctx-card"><h4>👤 Client</h4><dl>
      <dt>Nom</dt><dd>${escapeHtml(c.client.nom)}</dd>
      <dt>N°</dt><dd>${escapeHtml(c.client.numero)}</dd>
      <dt>E-mail</dt><dd>${escapeHtml(c.client.email)}</dd></dl></div>
    <div class="ctx-card"><h4>🛡 Police</h4><dl>
      <dt>N°</dt><dd>${escapeHtml(c.police.numero)}</dd>
      <dt>Formule</dt><dd>${escapeHtml(c.police.formule)}</dd>
      <dt>Véhicule</dt><dd>${escapeHtml(c.police.vehicule)}</dd></dl></div>
    <div class="ctx-card ctx-wide"><h4>⚡ Sinistre</h4><dl>
      <dt>N°</dt><dd>${escapeHtml(c.sinistre.numero)}</dd>
      <dt>Date</dt><dd>${escapeHtml(c.sinistre.date)}</dd>
      <dt>Type</dt><dd>${escapeHtml(c.sinistre.type)}</dd></dl></div>
    <div class="ctx-card ctx-wide"><h4>🕓 Historique des corrections</h4>
      ${c.history.map(item).join('')}</div>
    <div class="ctx-card ctx-wide"><h4>💬 Commentaires précédents</h4>
      ${c.comments.map(item).join('')}</div>
    ${d.sourceFile ? `<div class="ctx-card ctx-wide"><h4>📎 Fichier source</h4>
      <div class="ctx-item">${escapeHtml(d.sourceFile || '')}
        <button class="tbtn" id="btn-preview" onclick="window.open('${d.sourceFile}','_blank')">👁 Aperçu</button></div></div>` : ''}
  </div>`;
}

function switchTab(tab) {
  state.tab = tab;
  $('#tab-fields').classList.toggle('active', tab === 'fields');
  $('#tab-context').classList.toggle('active', tab === 'context');
  $('#tab-fields').setAttribute('aria-selected', tab === 'fields');
  $('#tab-context').setAttribute('aria-selected', tab === 'context');
  $('#fields-view').hidden = tab !== 'fields';
  $('#context-view').hidden = tab !== 'context';
  if (tab === 'context') $('#side-footer').style.visibility = 'hidden';
  else $('#side-footer').style.visibility = 'visible';
}

/* ---------- actions sur les champs ---------- */
function validateCurrent(advance = true) {
  const f = fieldById(state.currentFieldId);
  if (!f) return;
  if (f.status === 'error') {
    toast('✖ Corrigez d\'abord l\'erreur de règle : éditez le champ (E) ou appliquez une suggestion');
    return;
  }
  if (state.editing === f.id) { commitEdit(true); advanceFrom(f.id); return; }
  if (f.status === 'auto' || f.status === 'check') f.status = 'validated';
  renderFields();
  if (advance) advanceFrom(f.id);
}

function rejectCurrent() {
  const f = fieldById(state.currentFieldId);
  if (!f) return;
  f.status = 'rejected';
  renderFields();
  advanceFrom(f.id);
}

function applyAlternative(f, i) {
  if (!f.alternatives || !f.alternatives[i]) return;
  f.value = f.alternatives[i];
  f.status = 'corrected';
  recomputeRules(doc());
  renderFields();
  toast(`✎ « ${f.label} » corrigé → ${f.value}`);
}

function startEdit() {
  const f = fieldById(state.currentFieldId);
  if (!f) return;
  state.editing = f.id;
  renderFields();
  const input = $(`.f-edit[data-edit="${f.id}"]`);
  if (input) { input.focus(); input.select(); }
}

function commitEdit(keepFocus) {
  const id = state.editing;
  if (!id) return;
  const input = $(`.f-edit[data-edit="${id}"]`);
  const f = fieldById(id);
  if (input && f) {
    const nv = input.value.trim();
    if (nv && nv !== f.value) {
      f.value = nv;
      f.status = 'corrected';
      recomputeRules(doc());
      toast(`✎ « ${f.label} » corrigé → ${nv}`);
    }
  }
  state.editing = null;
  renderFields();
  if (keepFocus) {
    const row = $(`.frow[data-field="${id}"]`);
    if (row) row.focus?.();
  }
}

function cancelEdit() {
  state.editing = null;
  renderFields();
}

function advanceFrom(fromId) {
  const i = state.order.indexOf(fromId);
  for (let k = i + 1; k < state.order.length; k++) {
    const f = fieldById(state.order[k]);
    if (f && !['validated', 'corrected'].includes(f.status)) { gotoField(state.order[k]); return; }
  }
  const remaining = state.order.slice(i + 1);
  if (remaining.length) gotoField(remaining[0]);
  else if (isDocReady()) toast('⚑ Dossier prêt — Entrée pour envoyer');
}

function validateAll() {
  if (!confirm('Valider tous les champs restants (à vérifier et automatiques) ?')) return;
  doc().fields.forEach(f => {
    if (['check', 'auto'].includes(f.status)) f.status = 'validated';
  });
  renderFields();
  toast('✓✓ Tous les champs ont été validés');
}

/* ---------- recherche & copie OCR ---------- */
function runSearch(q) {
  $$('#viewer .block').forEach(b => b.classList.remove('search-hit', 'search-cur'));
  const hits = q ? $$('#viewer .block').filter(b =>
    b.textContent.toLowerCase().includes(q.toLowerCase())) : [];
  hits.forEach(b => b.classList.add('search-hit'));
  state.search = { query: q, hits, pos: hits.length ? 0 : -1 };
  $('#search-count').textContent = q
    ? (hits.length ? `${hits.length} résultat${hits.length > 1 ? 's' : ''}` : 'aucun résultat')
    : '';
  if (hits.length) {
    hits[0].classList.add('search-cur');
    hits[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

function cycleSearch() {
  const { hits, pos } = state.search;
  if (!hits.length) return;
  const next = (pos + 1) % hits.length;
  hits.forEach(h => h.classList.remove('search-cur'));
  hits[next].classList.add('search-cur');
  hits[next].scrollIntoView({ block: 'center', behavior: 'smooth' });
  state.search.pos = next;
}

function applySearchMarks() {
  if (state.search.query) runSearch(state.search.query);
}

async function copyBlock(bl) {
  const t = bl.textContent;
  try {
    await navigator.clipboard.writeText(t);
    toast(`📋 Copié depuis l'OCR : « ${t} »`);
  } catch {
    const r = document.createRange();
    r.selectNodeContents(bl);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    toast('Copie indisponible ici — texte sélectionné, utilisez Ctrl+C');
  }
}

/* ---------- modale : actions document ---------- */
function openModal(kind) {
  const d = doc();
  state.modal = { kind, data: {} };
  const title = $('#modal-title');
  const body = $('#modal-body');
  $('#modal-backdrop').hidden = false;
  if (kind === 'reclassify') {
    title.textContent = '⌗ Reclassifier le document';
    const classes = ['Facture fournisseur', 'Avoir', 'Relevé de frais', 'Déclaration de sinistre',
      'Certificat médical', 'Constat amiable', 'Attestation de séjour'].filter(cl => cl !== d.fields[0].value);
    body.innerHTML = `
      <p class="modal-hint">Type actuel : <strong>${escapeHtml(d.fields[0].value)}</strong> —
      la nouvelle classe met à jour le type et déclenche une ré-extraction (simulation).</p>
      <div class="chip-row" id="reclass-chips">${
        classes.map(cl => `<button class="pick-chip" data-cls="${escapeAttr(cl)}">${escapeHtml(cl)}</button>`).join('')
      }</div>`;
    $('#reclass-chips').onclick = (e) => {
      const chip = e.target.closest('.pick-chip');
      if (!chip) return;
      $$('#reclass-chips .pick-chip').forEach(c => c.classList.remove('selected'));
      chip.classList.add('selected');
      state.modal.data.cls = chip.dataset.cls;
    };
  } else if (kind === 'split') {
    title.textContent = '✂ Scinder des pages';
    body.innerHTML = `
      <p class="modal-hint">Les pages cochées seront extraites vers un nouveau dossier (simulation).</p>
      ${d.pages.map((_, i) =>
        `<label class="check-line"><input type="checkbox" data-page="${i}" ${i === 0 ? 'disabled' : ''}>
         Page ${i + 1}${i === 0 ? ' (page racine, non déplaçable)' : ''}</label>`).join('')}`;
  } else if (kind === 'merge') {
    title.textContent = '⧉ Fusionner avec un dossier';
    const others = state.docs.filter((x, i) => i !== state.docIndex);
    body.innerHTML = `
      <p class="modal-hint">Le document courant sera ajouté au dossier cible (simulation).</p>
      <select id="merge-target">${
        others.length ? others.map(o => `<option>${escapeHtml(o.id)} — ${escapeHtml(o.docName)}</option>`)
          : '<option value="">Aucun autre dossier dans la file</option>'
      }</select>`;
  } else if (kind === 'complement') {
    title.textContent = '✉ Demander un complément';
    body.innerHTML = `
      <p class="modal-hint">Une demande de pièce complémentaire sera envoyée au client, dossier mis en attente.</p>
      <textarea id="complement-msg" placeholder="Objet du complément demandé (ex. : justificatif de domicile, facture originale…)"></textarea>`;
  } else if (kind === 'reject') {
    title.textContent = '⊘ Rejeter le dossier avec motif';
    body.innerHTML = `
      <p class="modal-hint">Le dossier retourne à l'émetteur. Un motif est obligatoire.</p>
      <textarea id="reject-reason" placeholder="Motif du rejet (obligatoire)"></textarea>
      <span id="reject-err" class="req-missing" hidden>Le motif est obligatoire.</span>`;
  }
  const focusable = $('#modal-body input, #modal-body textarea, #modal-body select, #modal-body .pick-chip');
  if (focusable) focusable.focus();
}

function confirmModal() {
  if (!state.modal) return;
  const { kind, data } = state.modal;
  const d = doc();
  if (kind === 'reclassify') {
    if (!data.cls) return toast('Choisissez une classe');
    d.fields[0].value = data.cls;
    d.fields[0].status = 'corrected';
    d.fields[0].conf = null;
    toast(`⌗ Document reclassé en « ${data.cls} »`);
    closeModal(); renderFields(); return;
  }
  if (kind === 'split') {
    const pages = $$('#modal-body input[type=checkbox]:checked').map(c => +c.dataset.page + 1);
    if (!pages.length) return toast('Cochez au moins une page');
    d.docStatus = `✂ pages ${pages.join(', ')} scindées`;
    toast(`✂ Pages ${pages.join(', ')} extraites vers un nouveau dossier (simulation)`);
    closeModal(); renderHeader(); nextDoc(); return;
  }
  if (kind === 'merge') {
    const target = $('#merge-target')?.value;
    if (!target) return toast('Aucun dossier cible disponible');
    d.docStatus = '⧉ fusionné';
    toast(`⧉ Document fusionné dans « ${target} » (simulation)`);
    closeModal(); renderHeader(); nextDoc(); return;
  }
  if (kind === 'complement') {
    const msg = $('#complement-msg').value.trim();
    d.docStatus = '✉ complément demandé';
    toast(`✉ Complément demandé${msg ? ' : ' + msg : ''} — dossier mis en attente`);
    closeModal(); renderHeader(); nextDoc(); return;
  }
  if (kind === 'reject') {
    const reason = $('#reject-reason').value.trim();
    if (!reason) { $('#reject-err').hidden = false; return; }
    d.docStatus = '⊘ rejeté';
    d.rejectedWith = reason;
    toast(`⊘ Dossier rejeté : ${reason}`);
    closeModal(); renderHeader(); nextDoc(); return;
  }
}

function closeModal() {
  state.modal = null;
  $('#modal-backdrop').hidden = true;
}

function escalateDoc() {
  doc().escalated = true;
  renderHeader();
  toast('⇪ Dossier escaladé au superviseur — il reste dans votre file');
}

/* ---------- navigation entre dossiers ---------- */
function loadDoc(index) {
  state.docIndex = index;
  state.currentFieldId = null;
  state.editing = null;
  state.expandedAuto = false;
  state.search = { query: '', hits: [], pos: -1 };
  $('#search-input').value = '';
  $('#search-count').textContent = '';
  $('#viewer').scrollTop = 0;
  renderHeader();
  renderViewer();
  renderFields();
  renderContext();
  schedulePreload();
}

function nextDoc() {
  if (state.docIndex >= state.docs.length - 1) {
    toast('Fin de file — plus aucun dossier en attente ✔');
    return;
  }
  if (!state.preloaded) toast('⏳ Préchargement en cours…');
  loadDoc(state.docIndex + 1);
}

/* ---------- raccourcis clavier ---------- */
function onKey(e) {
  const inModal = !$('#modal-backdrop').hidden;
  const helpOpen = !$('#help-overlay').hidden;
  const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);

  if (e.key === 'Escape') {
    if (helpOpen) { toggleHelp(false); return; }
    if (inModal) { closeModal(); return; }
    if (state.editing) { cancelEdit(); return; }
    if (state.search.query) { $('#search-input').value = ''; runSearch(''); return; }
    return;
  }
  if (inModal) {
    if (e.key === 'Enter' && e.target.tagName === 'TEXTAREA') { e.preventDefault(); confirmModal(); }
    return;
  }
  if (helpOpen) return;
  if ($('#view-process').hidden) return;

  if (e.key === 'Enter' && inInput) {
    if (e.target.id === 'search-input') { e.preventDefault(); cycleSearch(); }
    return;
  }
  if (e.key === 'Enter' && state.editing) { e.preventDefault(); commitEdit(true); advanceFrom(state.editing || state.currentFieldId); return; }
  if (inInput) return;

  if (e.altKey && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); nextDoc(); return; }
  if (e.ctrlKey && (e.key === 'f' || e.key === 'F')) { e.preventDefault(); $('#search-input').focus(); return; }
  if (e.ctrlKey || e.metaKey) return;

  if (e.key === 'Tab') {
    e.preventDefault();
    const i = state.order.indexOf(state.currentFieldId);
    const next = e.shiftKey
      ? state.order[(i - 1 + state.order.length) % state.order.length]
      : state.order[(i + 1) % state.order.length];
    gotoField(next);
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    if (isDocReady()) nextDoc();
    else validateCurrent();
    return;
  }
  if (/^[1-9]$/.test(e.key)) {
    const f = fieldById(state.currentFieldId);
    if (f && f.alternatives && f.alternatives[+e.key - 1]) {
      e.preventDefault();
      applyAlternative(f, +e.key - 1);
    }
    return;
  }
  switch (e.key.toLowerCase()) {
    case 'e': e.preventDefault(); startEdit(); break;
    case 'x': e.preventDefault(); rejectCurrent(); break;
    case 'z': e.preventDefault(); toggleZoom(); break;
    case 'c': e.preventDefault(); switchTab(state.tab === 'fields' ? 'context' : 'fields'); break;
    case 'v': e.preventDefault(); toggleAutoSection(); break;
    case 'a': e.preventDefault(); validateAll(); break;
    case 's': e.preventDefault(); escalateDoc(); break;
    case '/': e.preventDefault(); $('#search-input').focus(); break;
    case '?': e.preventDefault(); toggleHelp(); break;
  }
}

function toggleAutoSection() {
  state.expandedAuto = !state.expandedAuto;
  $('#auto-toggle').setAttribute('aria-expanded', state.expandedAuto);
  renderFields();
}

function toggleHelp(force) {
  const ov = $('#help-overlay');
  ov.hidden = force !== undefined ? !force : !ov.hidden;
}

/* ---------- initialisation ---------- */
function wireEvents() {
  $('#viewer').addEventListener('click', (e) => {
    const bb = e.target.closest('.bbox');
    if (bb) { gotoField(bb.dataset.field); return; }
    const bl = e.target.closest('.block');
    if (bl) copyBlock(bl);
  });

  $('#fields-view').addEventListener('click', (e) => {
    const rel = e.target.closest('[data-rel]');
    if (rel) { gotoField(rel.dataset.rel); return; }
    const alt = e.target.closest('.alt-chip');
    if (alt) { applyAlternative(fieldById(alt.dataset.field), +alt.dataset.alt); return; }
    const row = e.target.closest('.frow');
    if (row) gotoField(row.dataset.field);
  });
  $('#fields-view').addEventListener('dblclick', (e) => {
    const row = e.target.closest('.frow');
    if (row && state.editing !== row.dataset.field) { gotoField(row.dataset.field); startEdit(); }
  });

  $('#auto-toggle').addEventListener('click', toggleAutoSection);
  $('#auto-toggle').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleAutoSection(); }
  });

  $('#tab-fields').addEventListener('click', () => switchTab('fields'));
  $('#tab-context').addEventListener('click', () => switchTab('context'));

  $('#search-input').addEventListener('input', (e) => runSearch(e.target.value.trim()));

  $('#btn-zoom').addEventListener('click', toggleZoom);
  $('#btn-help').addEventListener('click', () => toggleHelp());
  $('#help-close').addEventListener('click', () => toggleHelp(false));
  $('#btn-validate-all').addEventListener('click', validateAll);
  $('#btn-next-doc').addEventListener('click', nextDoc);

  $('#btn-reclassify').addEventListener('click', () => openModal('reclassify'));
  $('#btn-split').addEventListener('click', () => openModal('split'));
  $('#btn-merge').addEventListener('click', () => openModal('merge'));
  $('#btn-complement').addEventListener('click', () => openModal('complement'));
  $('#btn-reject').addEventListener('click', () => openModal('reject'));
  $('#btn-escalate').addEventListener('click', escalateDoc);

  $('#modal-cancel').addEventListener('click', closeModal);
  $('#modal-confirm').addEventListener('click', confirmModal);
  $('#modal-backdrop').addEventListener('mousedown', (e) => {
    if (e.target === e.currentTarget) closeModal();
  });

  document.addEventListener('keydown', onKey);
}

function init() {
  wireEvents();
  renderHeader();
  renderViewer();
  renderFields();
  renderContext();
  schedulePreload();
}

init();
