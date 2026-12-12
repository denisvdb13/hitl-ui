'use strict';

/**
 * Configuration multi-types + ingestion manuelle de test.
 *  - Types de documents (cas d'usage) : schéma de champs proposé par le modèle
 *    (simulation) puis validé humainement (accepter / refuser / ajout manuel).
 *  - Ingestion : dépôt manuel de fichiers (ou d'un répertoire) par cas d'usage,
 *    extraction simulée, routage vers la file de validation.
 * Le schéma est persisté dans localStorage ; les dossiers restent en mémoire.
 */

const FIELD_TYPES = ['texte', 'date', 'montant', 'nombre', 'code'];
const LS_KEY = 'hitl-config-v1';

/* ---------- persistance ---------- */
function loadConfig() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.types) && parsed.types.length) return parsed;
    }
  } catch (e) { /* stockage indisponible : session volatile */ }
  return { types: defaultTypes() };
}
function saveConfig() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(configState, (k, v) => k === 'sample' ? undefined : v));
  } catch (e) { /* stockage indisponible : session volatile */ }
}

function defaultTypes() {
  return [
    {
      id: 'facture-fournisseur', name: 'Facture fournisseur',
      description: 'Factures de prestataires (garage, expertise, remorquage…).',
      fields: [
        { id: 'fournisseur', label: 'Fournisseur', type: 'texte', status: 'accepted', source: 'auto' },
        { id: 'numero_facture', label: 'N° de facture', type: 'code', status: 'accepted', source: 'auto' },
        { id: 'date_facture', label: 'Date de facture', type: 'date', status: 'accepted', source: 'auto' },
        { id: 'total_ttc', label: 'Total TTC', type: 'montant', status: 'accepted', source: 'auto' },
        { id: 'sous_total', label: 'Sous-total HT', type: 'montant', status: 'accepted', source: 'auto' },
        { id: 'tva', label: 'TVA 20 %', type: 'montant', status: 'accepted', source: 'auto' },
        { id: 'iban', label: 'IBAN', type: 'code', status: 'accepted', source: 'auto' }
      ]
    },
    {
      id: 'declaration-sinistre', name: 'Déclaration de sinistre',
      description: 'Déclarations client (dégât des eaux, bris de glace, vol…).',
      fields: [
        { id: 'numero_sinistre', label: 'N° de sinistre', type: 'code', status: 'accepted', source: 'auto' },
        { id: 'date_sinistre', label: 'Date du sinistre', type: 'date', status: 'accepted', source: 'auto' },
        { id: 'nom_assure', label: "Nom de l'assuré", type: 'texte', status: 'accepted', source: 'auto' },
        { id: 'nature_sinistre', label: 'Nature du sinistre', type: 'texte', status: 'accepted', source: 'auto' }
      ]
    }
  ];
}

const configState = loadConfig();
let intakeSeq = 1;

/* ---------- utilitaires ---------- */
function strHash(s) {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
}
function pickByHash(arr, seed) { return arr[strHash(seed) % arr.length]; }
function getTypeDef(nameOrId) {
  return configState.types.find(t => t.name === nameOrId || t.id === nameOrId);
}
function acceptedFields(t) { return t.fields.filter(f => f.status === 'accepted'); }

/* ---------- suggestions dérivées du contenu de l'échantillon ---------- */
const DATE_RE = /\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b/;
const AMOUNT_RE = /\b\d{1,3}(?:[ \u00a0]\d{3})*(?:[,.]\d{2})?\s?(?:€|EUR\b)|\b\d+[,.]\d{2}\b/;
const IBAN_RE = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{2,4}){3,8}\b/;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE_RE = /(?:\+33|0)\s?[1-9](?:[\s.-]?\d{2}){4}/;
const CODE_HINT_RE = /(n[o°]|num[ée]ro|r[ée]f|identifiant|contrat|police)/i;

function slugId(label) {
  return label.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'champ';
}

function fieldTypeFor(value, label) {
  if (DATE_RE.test(value)) return 'date';
  if (AMOUNT_RE.test(value)) return 'montant';
  if (IBAN_RE.test(value) || EMAIL_RE.test(value) || PHONE_RE.test(value)) return 'code';
  if (/^\d+([.,]\d+)?$/.test(value.trim())) return 'nombre';
  if (CODE_HINT_RE.test(label)) return 'code';
  return 'texte';
}

function cleanLabel(raw) {
  let l = raw.replace(/\s+/g, ' ').trim().replace(/[:：]$/, '');
  if (l.length > 40) l = l.slice(0, 40).trim();
  return l.charAt(0).toUpperCase() + l.slice(1);
}

/**
 * Analyse le texte extrait de l'échantillon et propose uniquement des champs
 * dont la trace est présente dans le document : paires « Libellé : valeur »,
 * motifs structurants (IBAN, e-mail, téléphone, n° de facture…). Aucun champ
 * hors-document n'est proposé.
 */
function suggestFromText(text) {
  const found = new Map();
  const push = (label, type, example, conf) => {
    const id = slugId(label);
    if (!id || found.has(id)) return;
    for (const k of found.keys()) {
      if (k.startsWith(id + '_') || id.startsWith(k + '_')) return;
    }
    found.set(id, { id, label, type, example, conf, status: 'proposed', source: 'auto' });
  };

  for (const rawLine of text.split('\n')) {
    const line = rawLine.replace(/\s+/g, ' ').trim();
    if (!line) continue;

    const pair = line.match(/^(.{2,45}?)\s*[:：]\s*(.{1,80})$/);
    if (pair && !/^(https?|http)$/i.test(pair[1])) {
      const label = cleanLabel(pair[1]);
      const value = pair[2].trim();
      if (label && value && /[a-zà-ÿ0-9]/i.test(label)) {
        push(label, fieldTypeFor(value, label), value, 0.8 + (strHash(slugId(label)) % 18) / 100);
      }
    }

    const mFact = line.match(/facture\s*n[o°.]?\s*[:#]?\s*([A-Za-z0-9\/.-]{3,})/i);
    if (mFact) push('N° de facture', 'code', mFact[1], 0.93);

    const mSin = line.match(/sinistre\s*n[o°.]?\s*[:#]?\s*([A-Za-z0-9\/.-]{3,})/i);
    if (mSin) push('N° de sinistre', 'code', mSin[1], 0.93);

    if (/^sous-?\s*total/i.test(line)) {
      const m = line.match(AMOUNT_RE);
      if (m) push('Sous-total', 'montant', m[0], 0.9);
    } else if (/^total/i.test(line)) {
      const m = line.match(AMOUNT_RE);
      if (m) push('Total', 'montant', m[0], 0.9);
    }
    if (/\btva\b/i.test(line)) {
      const m = line.match(AMOUNT_RE);
      if (m) push('TVA', 'montant', m[0], 0.82);
    }
  }

  const mIban = text.match(IBAN_RE);
  if (mIban) push('IBAN', 'code', mIban[0], 0.95);
  const mMail = text.match(EMAIL_RE);
  if (mMail) push('E-mail', 'code', mMail[0], 0.88);
  const mTel = text.match(PHONE_RE);
  if (mTel) push('Téléphone', 'code', mTel[0], 0.82);

  return [...found.values()].sort((a, b) => b.conf - a.conf).slice(0, 12);
}

async function extractPdfText(url) {
  const pdfjs = window.pdfjsLib;
  if (!pdfjs) throw new Error('lecteur PDF indisponible (CDN inaccessible)');
  pdfjs.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const data = await (await fetch(url)).arrayBuffer();
  const pdf = await pdfjs.getDocument({ data }).promise;
  let text = '';
  const pages = Math.min(pdf.numPages, 5);
  for (let p = 1; p <= pages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    let line = '';
    for (const item of content.items) {
      line += item.str;
      if (item.hasEOL) { text += line + '\n'; line = ''; } else { line += ' '; }
    }
    if (line.trim()) text += line + '\n';
  }
  return text;
}

async function analyzeSample(t) {
  if (!t.sample) return;
  if (t.sample.kind !== 'pdf') {
    toast('📷 OCR d\'image indisponible dans le prototype — utilisez la capture de zones manuelles');
    return;
  }
  toast('⚙ Analyse de l\'échantillon…');
  let text;
  try {
    text = await extractPdfText(t.sample.url);
  } catch (err) {
    toast('⚠ Analyse impossible : ' + err.message);
    return;
  }
  const candidates = suggestFromText(text);
  if (!candidates.length) {
    toast('Aucune information exploitable détectée dans l\'échantillon — capturez les zones manuellement');
    return;
  }
  let added = 0;
  for (const c of candidates) {
    if (t.fields.some(f => f.id === c.id)) continue;
    t.fields.push(c);
    added++;
  }
  saveConfig();
  renderConfig();
  toast(added
    ? `⚙ ${added} champ(s) détecté(s) dans l'échantillon — à valider`
    : 'Toutes les informations détectées figurent déjà dans le schéma');
}

/* ---------- ingestion ---------- */
const intakeQueue = [];

function mockValue(f) {
  switch (f.type) {
    case 'date': return pickByHash(
      ['14/03/2024', '28/02/2024', '07/05/2024', '19/01/2024'], f.id);
    case 'montant': return pickByHash(
      ['236,50 €', '1 234,50 €', '89,90 €', '12 400,00 €', '3 118,75 €'], f.id);
    case 'nombre': return String(3 + strHash(f.id) % 120);
    case 'code': return f.id.slice(0, 3).toUpperCase() + '-' + (1000 + strHash(f.id) % 9000);
    default: return pickByHash(
      ['Martin DUPONT', 'Sophie MARTIN', 'Karim BENALI', 'Claire VASSEUR',
        'SOGEXIA SARL', 'Valeur exemple'], f.id);
  }
}

function simulateExtraction(typeDef, item) {
  const acc = acceptedFields(typeDef);
  const others = configState.types.filter(t => t.id !== typeDef.id).map(t => t.name).slice(0, 2);
  const fields = [{
    id: 'doc_type', label: 'Type de document', isType: true,
    value: typeDef.name, conf: 0.97, status: 'auto',
    alternatives: others
  }];
  const blocks = [
    { x: 6, y: 6, w: 88, t: item.fileName },
    { x: 6, y: 10, w: 60, t: 'Cas d\'usage : ' + typeDef.name },
    { x: 6, y: 15, w: 88, t: 'Extraction simulée (prototype) — en attente de branchement API.' }
  ];
  acc.forEach((f, i) => {
    const y = 22 + i * 5.5;
    blocks.push({ x: 6, y, w: 52, t: f.label });
    const value = mockValue(f);
    blocks.push({ x: 60, y, w: 34, t: value });
    const conf = 0.5 + (strHash(f.id + item.id) % 46) / 100;
    const field = {
      id: f.id, label: f.label, value, conf,
      status: conf >= 0.85 ? 'auto' : 'check',
      page: 0, bbox: [59.5, y - 0.5, 35, 4]
    };
    if (strHash('alt' + f.id) % 3 === 0) {
      field.alternatives = [pickByHash(['valeur alternative A', 'valeur alternative B'], f.id)];
    }
    fields.push(field);
  });
  return {
    id: 'DOS-TEST-' + String(intakeSeq++).padStart(3, '0'),
    docName: item.fileName,
    typeName: typeDef.name,
    simulated: true,
    sourceFile: item.fileUrl,
    pages: [{ blocks }],
    fields,
    context: {
      fichier: item.fileName,
      client: { nom: '—', numero: '—', email: '—' },
      police: { numero: '—', formule: '—', vehicule: '—' },
      sinistre: { numero: '—', date: '—', type: '—' },
      history: [{ when: 'à l\'ingestion', who: 'Ingestion manuelle', what: 'Document déposé pour test — extraction simulée' }],
      comments: []
    }
  };
}

function addFiles(typeName, files) {
  const typeDef = getTypeDef(typeName);
  if (!typeDef) { toast('Choisissez un cas d\'usage'); return; }
  const auto = $('#auto-extract').checked;
  for (const file of files) {
    const item = {
      id: 'INT-' + String(intakeSeq++).padStart(3, '0'),
      fileName: file.name,
      size: file.size,
      fileUrl: URL.createObjectURL(file),
      typeName,
      status: 'queued'
    };
    intakeQueue.unshift(item);
    if (auto) setTimeout(() => extractItem(item), 900);
  }
  renderIntake();
}

function extractItem(item) {
  const typeDef = getTypeDef(item.typeName);
  if (!typeDef || acceptedFields(typeDef).length === 0) {
    item.status = 'error';
    item.error = 'Aucun champ accepté dans le schéma de ce cas d\'usage';
    renderIntake();
    return;
  }
  const docObj = simulateExtraction(typeDef, item);
  state.docs.push(docObj);
  item.status = 'extracted';
  item.docId = docObj.id;
  renderIntake();
  renderHeader();
  toast(`⚙ ${item.fileName} extrait (simulation) → file de validation`);
}

function openIntakeDoc(item) {
  const i = state.docs.findIndex(d => d.id === item.docId);
  if (i < 0) return;
  loadDoc(i);
  showView('process');
}

/* ---------- vues ---------- */
function showView(v) {
  for (const id of ['process', 'ingestion', 'config']) {
    $('#view-' + id).hidden = id !== v;
  }
  $$('.anav').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  if (v === 'ingestion') renderIntake();
  if (v === 'config') renderConfig();
}

function renderIntake() {
  const sel = $('#ingest-type');
  const current = sel.value;
  sel.innerHTML = configState.types.map(t =>
    `<option value="${escapeHtml(t.name)}">${escapeHtml(t.name)} (${acceptedFields(t).length} champs)</option>`).join('');
  if (current && configState.types.some(t => t.name === current)) sel.value = current;

  const icon = { queued: '⏳', extracted: '✅', error: '⛔' };
  const word = { queued: 'en attente d\'extraction', extracted: 'dans la file de validation', error: 'erreur' };
  $('#intake-list').innerHTML = intakeQueue.length ? `
    <table class="intake-table">
      <thead><tr><th>Fichier</th><th>Cas d'usage</th><th>Statut</th><th></th></tr></thead>
      <tbody>${intakeQueue.map(it => `
        <tr>
          <td class="mono">${escapeHtml(it.fileName)}</td>
          <td>${escapeHtml(it.typeName)}</td>
          <td><span class="st-ic ${it.status === 'extracted' ? 'validated' : it.status === 'error' ? 'error' : 'check'}">${icon[it.status]}</span>
              <span class="f-status-word">${escapeHtml(word[it.status])}</span>
              ${it.error ? `<span class="req-missing"> — ${escapeHtml(it.error)}</span>` : ''}</td>
          <td>${it.status === 'extracted'
            ? `<button class="tbtn" data-open="${it.id}">▶ Traiter</button>` : ''}</td>
        </tr>`).join('')}</tbody>
    </table>`
    : '<p class="muted">Aucun document déposé pour le moment.</p>';
}

function renderConfig() {
  const list = $('#type-list');
  list.innerHTML = configState.types.map((t, i) => {
    const acc = acceptedFields(t).length;
    const prop = t.fields.filter(f => f.status === 'proposed').length;
    return `<li><button class="type-item${t.id === state.configSel ? ' selected' : ''}" data-idx="${i}">
      <span>${escapeHtml(t.name)}</span>
      <span class="type-meta">${acc} champs${prop ? ` · ${prop} à valider` : ''}</span>
    </button></li>`;
  }).join('');

  const t = configState.types.find(x => x.id === state.configSel) || configState.types[0];
  if (!t) { $('#type-editor').innerHTML = '<p class="muted page-pad">Créez un type de document pour commencer.</p>'; return; }
  state.configSel = t.id;

  const acc = t.fields.filter(f => f.status === 'accepted');
  const prop = t.fields.filter(f => f.status === 'proposed');
  const rej = t.fields.filter(f => f.status === 'rejected');
  const typeOpts = (v) => FIELD_TYPES.map(ft =>
    `<option${ft === v ? ' selected' : ''}>${ft}</option>`).join('');

  $('#type-editor').innerHTML = `
  <div class="editor-pad">
    <div class="editor-head">
      <input id="type-name" class="type-name-input" value="${escapeAttr(t.name)}" aria-label="Nom du type">
      <textarea id="type-desc" placeholder="Description du cas d'usage">${escapeHtml(t.description || '')}</textarea>
    </div>
    ${sampleSectionHTML(t)}
    <input id="sample-input" type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.webp">

    <h4><span class="sec-ic ic-auto">✓</span> Champs du schéma — extraits lors du traitement <span class="sec-count">${acc.length}</span></h4>
    <div class="schema-list">${acc.length ? acc.map(f => `
      <div class="schema-row" data-fid="${f.id}">
        <span class="st-ic auto" title="Validé par l'analyste">✓</span>
        <input class="f-label-input" data-edit="label" value="${escapeAttr(f.label)}" aria-label="Libellé">
        <select data-edit="type" aria-label="Type de champ">${typeOpts(f.type)}</select>
        <span class="f-status-word">${f.source === 'manual' ? 'manuel' : 'auto'}</span>
        <button class="tbtn danger" data-act="refuse" title="Retirer du schéma">✖ Retirer</button>
      </div>`).join('') : '<p class="muted">Aucun champ accepté — l\'extraction de ce type est vide.</p>'}</div>

    <h4><span class="sec-ic ic-check">⚠</span> Suggestions tirées de l\'échantillon — à valider <span class="sec-count">${prop.length}</span>
      ${t.sample
        ? '<button class="tbtn" id="btn-repropose" title="Relancer la détection dans l\'échantillon">🔄 Ré-analyser l\'échantillon</button>'
        : '<span class="f-status-word">chargez un échantillon pour recevoir des suggestions</span>'}</h4>
    <div class="schema-list">${prop.length ? prop.map(f => `
      <div class="schema-row st-check" data-fid="${f.id}"${f.example ? ` title="Trouvé dans l'échantillon : ${escapeAttr(f.example)}"` : ''}>
        <span class="st-ic check" title="Détecté dans l'échantillon">⚠</span>
        <span class="f-label-input ro">${escapeHtml(f.label)}</span>
        <span class="f-status-word">${escapeHtml(f.type)}</span>
        <span class="conf ${confBand(f.conf)}">${Math.round(f.conf * 100)}\u00a0%</span>
        <button class="tbtn ok" data-act="accept">✓ Accepter</button>
        <button class="tbtn danger" data-act="refuse">✖ Refuser</button>
      </div>`).join('') : `<p class="muted">${t.sample
        ? 'Aucune suggestion en attente — ré-analysez l\'échantillon ou capturez des zones manuellement.'
        : 'Aucune suggestion : les champs proviendront de l\'analyse de l\'échantillon (PDF) ou de vos captures de zones.'}</p>`}</div>

    ${rej.length ? `<h4><span class="sec-ic ic-auto">⊘</span> Refusés <span class="sec-count">${rej.length}</span></h4>
    <div class="schema-list">${rej.map(f => `
      <div class="schema-row rejected" data-fid="${f.id}">
        <span class="st-ic rejected" title="Refusé par l'analyste">⊘</span>
        <span class="f-label-input ro">${escapeHtml(f.label)}</span>
        <span class="f-status-word">${escapeHtml(f.type)}</span>
        <button class="tbtn" data-act="restore">↺ Rétablir</button>
      </div>`).join('')}</div>` : ''}

    <h4><span class="sec-ic ic-check">＋</span> Ajouter un champ non détecté</h4>
    <div class="schema-row add-row">
      <input id="new-field-label" placeholder="Libellé du champ (ex. N° de contrat)" aria-label="Libellé du nouveau champ">
      <select id="new-field-type" aria-label="Type du nouveau champ">${typeOpts('texte')}</select>
      <button class="tbtn ok" id="btn-add-field">＋ Ajouter au schéma</button>
    </div>

    <p class="muted note">Les suggestions proviennent exclusivement de l'analyse du fichier échantillon
    (PDF : extraction du texte ; image : capture manuelle des zones). Le schéma accepté est appliqué
    à l'extraction (simulation) des documents déposés dans <strong>Ingestion</strong>.</p>
  </div>`;
}

function sampleSectionHTML(t) {
  if (!t.sample) {
    return `
    <div class="sample-empty">
      <span class="dz-ic small">📄</span>
      <div>
        <strong>Échantillon du type</strong> — chargez un document d'exemple pour l'afficher ici,
        ancrer les suggestions de champs et <strong>capturer manuellement</strong> des informations
        en dessinant leur zone.
      </div>
      <button class="tbtn" id="btn-load-sample">📄 Charger un échantillon…</button>
    </div>`;
  }
  if (t.sample.kind !== 'image') {
    return `
    <div class="sample-zone">
      <div class="sample-toolbar">
        <strong>📄 Échantillon : ${escapeHtml(t.sample.name)}</strong>
        <button class="tbtn" id="btn-analyze-sample">⚙ Analyser l'échantillon</button>
        <button class="tbtn" id="btn-replace-sample">🔄 Remplacer</button>
      </div>
      <embed class="sample-embed" src="${t.sample.url}" type="application/pdf">
      <p class="muted note">Aperçu PDF — la capture de zone par glisser n'est disponible
      que pour les images (PNG/JPG/WebP). L'analyse du texte du PDF alimente les suggestions.</p>
    </div>`;
  }
  const boxes = t.fields.filter(f => f.bbox && f.status !== 'rejected').map(f => `
    <div class="sample-box" style="left:${f.bbox[0]}%;top:${f.bbox[1]}%;width:${f.bbox[2]}%;height:${f.bbox[3]}%"
         title="${escapeAttr(f.label)} (source : ${f.source === 'manual' ? 'capture manuelle' : 'modèle'})">
      <span class="sb-tag">${f.source === 'manual' ? '✎' : '✓'} ${escapeHtml(f.label)}</span>
    </div>`).join('');
  return `
  <div class="sample-zone">
    <div class="sample-toolbar">
      <strong>📄 Échantillon : ${escapeHtml(t.sample.name)}</strong>
      <button class="tbtn" id="btn-analyze-sample" title="OCR d'image non disponible : utilisez la capture de zones">⚙ Analyser l'échantillon</button>
      <button class="tbtn" id="btn-replace-sample">🔄 Remplacer</button>
    </div>
    <div class="sample-preview" id="sample-preview" aria-label="Échantillon — glissez pour capturer une zone">
      <img id="sample-img" src="${t.sample.url}" alt="Document d'exemple">
      <div class="sample-boxes">${boxes}</div>
      <div class="draw-rect" id="draw-rect" hidden></div>
    </div>
    <p class="muted note">🖱 Glissez sur l'image pour capturer une nouvelle information : une zone se dessine,
    nommez le champ et il rejoint le schéma. Les zones déjà capturées sont encadrées.</p>
    <div id="rect-capture" class="rect-capture" hidden>
      <strong>＋ Nouvelle information capturée</strong>
      <input id="rect-label" placeholder="Libellé (ex. N° de contrat)" aria-label="Libellé du champ capturé">
      <select id="rect-type" aria-label="Type du champ capturé">${
        FIELD_TYPES.map(ft => `<option${ft === 'texte' ? ' selected' : ''}>${ft}</option>`).join('')
      }</select>
      <button class="tbtn ok" id="btn-rect-add">＋ Ajouter au schéma</button>
      <button class="tbtn" id="btn-rect-cancel">Annuler</button>
    </div>
  </div>`;
}

function fieldAction(fid, act) {
  const t = configState.types.find(x => x.id === state.configSel);
  if (!t) return;
  const f = t.fields.find(x => x.id === fid);
  if (!f) return;
  if (act === 'accept') { f.status = 'accepted'; toast(`✓ « ${f.label} » ajouté au schéma`); }
  else if (act === 'refuse') { f.status = 'rejected'; toast(`✖ « ${f.label} » retiré du schéma`); }
  else if (act === 'restore') { f.status = 'accepted'; toast(`↺ « ${f.label} » rétabli dans le schéma`); }
  saveConfig();
  renderConfig();
}

/* ---------- échantillon : chargement + capture de zones ---------- */
let drawing = null;
let pendingRect = null;

function loadSample(t, file) {
  const isImage = /\.(png|jpe?g|webp)$/i.test(file.name);
  t.sample = {
    name: file.name,
    kind: isImage ? 'image' : 'pdf',
    url: URL.createObjectURL(file)
  };
  saveConfig();
  renderConfig();
  toast(isImage
    ? '📄 Échantillon chargé — glissez sur l\'image pour capturer des informations'
    : '📄 Échantillon PDF chargé — suggestions disponibles (capture de zone : images uniquement)');
}

function editorPointerDown(e) {
  if (e.button !== 0) return;
  const prev = e.target.closest('#sample-preview');
  const img = prev && prev.querySelector('#sample-img');
  if (!img) return;
  const r = img.getBoundingClientRect();
  drawing = {
    x0: Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)),
    y0: Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)),
    rect: $('#draw-rect')
  };
  drawing.rect.hidden = false;
  drawing.rect.style.left = drawing.x0 + '%';
  drawing.rect.style.top = drawing.y0 + '%';
  drawing.rect.style.width = '0%';
  drawing.rect.style.height = '0%';
  e.preventDefault();
}

function editorPointerMove(e) {
  if (!drawing) return;
  const r = drawing.rect.parentElement.querySelector('#sample-img').getBoundingClientRect();
  const x1 = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100));
  const y1 = Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100));
  drawing.rect.style.left = Math.min(drawing.x0, x1) + '%';
  drawing.rect.style.top = Math.min(drawing.y0, y1) + '%';
  drawing.rect.style.width = Math.abs(x1 - drawing.x0) + '%';
  drawing.rect.style.height = Math.abs(y1 - drawing.y0) + '%';
}

function editorPointerUp() {
  if (!drawing) return;
  const rect = drawing.rect;
  const x = parseFloat(rect.style.left), y = parseFloat(rect.style.top);
  const w = parseFloat(rect.style.width), h = parseFloat(rect.style.height);
  drawing = null;
  if (w < 2 || h < 2) { rect.hidden = true; return; }
  pendingRect = [x, y, w, h];
  const cap = $('#rect-capture');
  if (cap) {
    cap.hidden = false;
    cap.scrollIntoView({ block: 'nearest' });
    $('#rect-label').focus();
  }
}

function addCapturedField() {
  const t = configState.types.find(x => x.id === state.configSel);
  const label = $('#rect-label') ? $('#rect-label').value.trim() : '';
  if (!t || !pendingRect || !label) { toast('Saisissez un libellé pour la zone capturée'); return; }
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'champ';
  let id = base, k = 2;
  while (t.fields.some(f => f.id === id)) id = base + '_' + k++;
  t.fields.push({
    id, label, type: $('#rect-type').value,
    status: 'accepted', source: 'manual',
    bbox: pendingRect.map(v => Math.round(v * 10) / 10)
  });
  pendingRect = null;
  saveConfig();
  renderConfig();
  toast(`✎ « ${label} » capturé sur l'échantillon et ajouté au schéma`);
}

/* ---------- événements ---------- */
function wireConfigEvents() {
  $$('.anav').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));

  $('#btn-new-type').addEventListener('click', () => {
    const t = {
      id: 'type-' + Date.now().toString(36),
      name: 'Nouveau type ' + (configState.types.length + 1),
      description: '',
      fields: []
    };
    configState.types.push(t);
    state.configSel = t.id;
    saveConfig();
    renderConfig();
    toast('Type créé — chargez un échantillon PDF pour générer les suggestions, ou capturez des zones');
  });

  $('#type-list').addEventListener('click', (e) => {
    const b = e.target.closest('.type-item');
    if (b) { state.configSel = configState.types[+b.dataset.idx].id; renderConfig(); }
  });

  $('#type-editor').addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (act) { fieldAction(act.closest('.schema-row').dataset.fid, act.dataset.act); return; }
    if (e.target.closest('#btn-load-sample') || e.target.closest('#btn-replace-sample')) {
      $('#sample-input').click();
      return;
    }
    if (e.target.closest('#btn-analyze-sample')) {
      const t = configState.types.find(x => x.id === state.configSel);
      if (t) analyzeSample(t);
      return;
    }
    if (e.target.closest('#btn-rect-add')) { addCapturedField(); return; }
    if (e.target.closest('#btn-rect-cancel')) {
      pendingRect = null;
      const cap = $('#rect-capture');
      if (cap) cap.hidden = true;
      const dr = $('#draw-rect');
      if (dr) dr.hidden = true;
      return;
    }
    if (e.target.closest('#btn-repropose')) {
      const t = configState.types.find(x => x.id === state.configSel);
      if (t) analyzeSample(t);
      return;
    }
    if (e.target.closest('#btn-add-field')) {
      const t = configState.types.find(x => x.id === state.configSel);
      const label = $('#new-field-label').value.trim();
      if (!t || !label) { toast('Saisissez un libellé de champ'); return; }
      const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'champ';
      let id = base, k = 2;
      while (t.fields.some(f => f.id === id)) id = base + '_' + k++;
      t.fields.push({ id, label, type: $('#new-field-type').value, status: 'accepted', source: 'manual' });
      saveConfig();
      renderConfig();
      toast(`＋ « ${label} » ajouté manuellement au schéma`);
    }
  });

  $('#type-editor').addEventListener('pointerdown', editorPointerDown);
  document.addEventListener('pointermove', editorPointerMove);
  document.addEventListener('pointerup', editorPointerUp);

  $('#type-editor').addEventListener('change', (e) => {
    const t = configState.types.find(x => x.id === state.configSel);
    if (!t) return;
    if (e.target.id === 'sample-input' && e.target.files[0]) {
      loadSample(t, e.target.files[0]);
      e.target.value = '';
      return;
    }
    const row = e.target.closest('.schema-row');
    if (row && e.target.matches('[data-edit="type"]')) {
      const f = t.fields.find(x => x.id === row.dataset.fid);
      if (f) { f.type = e.target.value; saveConfig(); }
    }
    if (e.target.id === 'type-name' || e.target.id === 'type-desc') { saveConfig(); }
  });
  $('#type-editor').addEventListener('input', (e) => {
    const t = configState.types.find(x => x.id === state.configSel);
    if (!t) return;
    if (e.target.id === 'type-name') { t.name = e.target.value; saveConfig(); }
    if (e.target.id === 'type-desc') { t.description = e.target.value; saveConfig(); }
    if (e.target.matches('[data-edit="label"]')) {
      const row = e.target.closest('.schema-row');
      const f = t.fields.find(x => x.id === row.dataset.fid);
      if (f) { f.label = e.target.value; saveConfig(); }
    }
  });

  $('#dropzone').addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    $('#file-input').click();
  });
  $('#dropzone').addEventListener('dragover', (e) => { e.preventDefault(); $('#dropzone').classList.add('drag'); });
  $('#dropzone').addEventListener('dragleave', () => $('#dropzone').classList.remove('drag'));
  $('#dropzone').addEventListener('drop', (e) => {
    e.preventDefault();
    $('#dropzone').classList.remove('drag');
    addFiles($('#ingest-type').value, Array.from(e.dataTransfer.files));
  });
  $('#btn-browse').addEventListener('click', () => $('#file-input').click());
  $('#btn-folder').addEventListener('click', () => $('#folder-input').click());
  $('#file-input').addEventListener('change', (e) => {
    addFiles($('#ingest-type').value, Array.from(e.target.files));
    e.target.value = '';
  });
  $('#folder-input').addEventListener('change', (e) => {
    const files = Array.from(e.target.files)
      .filter(f => /\.(pdf|png|jpe?g|webp)$/i.test(f.name));
    addFiles($('#ingest-type').value, files);
    e.target.value = '';
  });

  $('#intake-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-open]');
    if (b) {
      const item = intakeQueue.find(x => x.id === b.dataset.open);
      if (item) openIntakeDoc(item);
    }
  });

  $('#ingest-type').addEventListener('change', renderIntake);
}

wireConfigEvents();
