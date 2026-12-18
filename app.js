import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const client = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const arr = x => Array.isArray(x) ? x : [];
const val = x => (x === null || x === undefined || x === '') ? '—' : x;

let w = null, c = null, t = null;
let tab = 'Inicio', id = null, period = '', view = 'home', stage = 0;
let cell = null, catId = null, stage2Tab = 'protection', criterionIndex = 0;
let reviewArea = 'Compras', reviewRows = [], activeReviewId = null;
let openDossierField = null, aiOutput = {};
let modelCfg = null, simResult = null;

// Queues & Debounce for Autosave
const queues = new Map();
const timers = new Map();
function enqueue(key, fn) {
  const prev = queues.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  queues.set(key, next);
  return next;
}
function debounceSave(key, ms, fn) {
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => enqueue(key, fn), ms));
}
async function flushAll() {
  await Promise.all([...queues.values()].map(p => p.catch(() => {})));
}

async function rpc(name, args = {}) {
  const { data, error } = await client.rpc(name, args);
  if (error) throw Error(error.message);
  if (data && ['forbidden', 'conflict', 'validation_error', 'missing_inputs', 'locked'].includes(data.status)) {
    throw Error(data.message || data.status);
  }
  return data;
}

async function callEdge(fnName, body) {
  const { data: { session } } = await client.auth.getSession();
  if (!session?.access_token) throw Error('Sesión no activa.');
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${session.access_token}`
    },
    body: JSON.stringify(body)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(json.error || `Error HTTP ${res.status}`);
  return json;
}

async function refresh() {
  [w, c, t] = await Promise.all([
    rpc('portal_workspace'),
    rpc('portal_context', { p_territory: null }),
    rpc('trend_workspace')
  ]);
  period = arr(c.imports).find(i => i.period === 'FY 25-26')?.id || arr(c.imports)[0]?.id || '';
  const v = w.active_weight_version;
  $('version-badge').textContent = v ? `Modelo v${v.version_number}` : 'Modelo V2';
}

const WEIGHT_COMPONENTS = [
  ['trends', 'Afinidad con tendencias', 10],
  ['economic_relevance', 'Relevancia económica', 10],
  ['disruption_risk', 'Riesgo de disrupción', 15],
  ['protection', 'Protección de valor', 5],
  ['upside', 'Generación de valor', 5],
  ['competition_rules', 'Cambiar reglas de competencia', 15],
  ['technology_edge', 'Tecnología superior y difícil de replicar', 25],
  ['research_runway', 'Research Runway', 5],
  ['right_to_win', 'Right to Win', 10]
];

const PROB_LABELS = ['1 · Remota (sin señales)', '2 · Baja (aisladas)', '3 · Posible (emergentes)', '4 · Alta (consistentes)', '5 · Muy alta (materializándose)'];
const SEV_LABELS = ['1 · Marginal', '2 · Menor', '3 · Relevante', '4 · Crítica', '5 · Existencial'];
const HORIZONS = [['current', 'Actual'], ['1-3_years', '1–3 años'], ['3-5_years', '3–5 años'], ['5-10_years', '5–10 años']];
const CONFIDENCES = [['low', 'Baja'], ['medium', 'Media'], ['high', 'Alta']];
const MECHANISMS = [
  ['profit_protection', 'Protección UO', ['exposed_fraction', 'protected_fraction']],
  ['variable_cost_reduction', 'Reducción costo variable', ['affected_fraction', 'achievable_reduction']],
  ['industrial_productivity', 'Productividad industrial', ['avoidable_fraction', 'achievable_reduction']],
  ['volume_growth', 'Crecimiento volumen', ['incremental_volume', 'additional_costs']],
  ['gross_contribution_improvement', 'Mejora CB', ['relative_improvement']],
  ['incremental_sales', 'Venta incremental', ['incremental_net_sales', 'incremental_margin']]
];
const STAGES = ['Descripción tecnológica', '¿Dónde puede generar impacto?', '¿Cómo protege y genera valor?', 'Potencial estratégico', 'Resultado automático'];

function premisesHtml() {
  const v = w?.active_weight_version;
  const ws = v?.weights || {};
  return `<details class="panel">
    <summary>Premisas metodológicas y versión activa (${v ? `v${v.version_number}` : 'V2'})</summary>
    <p><strong>Afinidad con tendencias (${val(ws.trends ?? 10)} pts):</strong> 8 × máx/3 + 2 × (suma − máx)/(3 × (N−1)). Ejemplo [3,3,0,0,2,0,0,0] = 8.4762/10. Pendiente ≠ cero.</p>
    <p><strong>Impacto en negocio:</strong> Relevancia (${val(ws.economic_relevance ?? 10)}), Riesgo (${val(ws.disruption_risk ?? 15)}), Protección (${val(ws.protection ?? 5)}), Generación (${val(ws.upside ?? 5)}). Base financiera fija: FY 25-26.</p>
    <p><strong>Potencial estratégico:</strong> Reglas (${val(ws.competition_rules ?? 15)}), Ventaja tecnológica (${val(ws.technology_edge ?? 25)}), Runway (${val(ws.research_runway ?? 5)}), Right to Win (${val(ws.right_to_win ?? 10)}). Gate de elegibilidad: ventaja tecnológica ≥ 4 con evidencia confirmada.</p>
  </details>`;
}

function integralPct(z) {
  const s = Number(z.strategic?.completed_criteria || 0) / 4;
  const cats = z.progress?.categories_total ? Number(z.progress.categories_validated || 0) / Number(z.progress.categories_total) : 0;
  const tr = z.trends?.status === 'success' ? 1 : 0;
  return Math.round(((s + cats + tr) / 3) * 100);
}

async function renderInicio() {
  const ts = arr(w.territories);
  const avgInt = ts.length ? Math.round(ts.reduce((a, z) => a + integralPct(z), 0) / ts.length) : 0;
  const bar = p => `<div class="bar"><span style="width:${p}%"></span></div>`;

  let revHtml = '';
  try {
    const rows = arr(await rpc('portal_third_party_reviews'));
    revHtml = `<section class="panel">
      <h2>Avance de validaciones con terceros</h2>
      <div class="grid">
        ${['Legal', 'Compras', 'Mercadeo'].map(a => {
          const rs = rows.filter(r => r.area === a);
          const ok = rs.filter(r => r.review_status === 'validated').length;
          return `<button class="secondary" data-review-home="${a}"><strong>${a}</strong><br>${ok} / ${rs.length} validadas</button>`;
        }).join('')}
      </div>
    </section>`;
  } catch {
    revHtml = '<p class="notice">No se pudo consultar el avance de validaciones con terceros.</p>';
  }

  const managers = arr(c.members).filter(m => m.team_role === 'manager');
  const byOwner = managers.map(m => {
    const assigned = ts.filter(z => arr(c.assignments).some(k => k.member_id === m.member_id && k.territory_id === z.territory_id && k.assignment_role === 'owner'));
    const p = assigned.length ? Math.round(assigned.reduce((acc, z) => acc + integralPct(z), 0) / assigned.length) : 0;
    return `<div class="prog-row">
      <div><strong>${esc(m.full_name || m.email)}</strong><br><small>${assigned.length} fichas asignadas</small></div>
      ${bar(p)}
      <span class="pct">${p}%</span>
    </div>`;
  }).join('') || '<p class="muted">Sin responsables visibles para tu rol.</p>';

  return `
    <small>CONTROL CENTER</small>
    <h1>Exploration Hub</h1>
    <div class="grid">
      <div class="box"><small>Territorios accesibles</small><div class="metric">${ts.length}</div></div>
      <div class="box"><small>Avance integral promedio</small><div class="metric">${avgInt}%</div></div>
      <div class="box"><small>Estratégicas completas</small><div class="metric">${ts.filter(z => z.strategic?.status === 'success').length} / ${ts.length}</div></div>
    </div>
    <div class="flow">
      ${['Tendencias', 'Descripción', 'Impacto', 'Protección y valor', 'Estratégico', 'Resultado'].map((n, i) => `<div><strong>0${i + 1}</strong>${n}</div>`).join('')}
    </div>
    <section class="panel">
      <div class="grid-2">
        <div>
          <h3>Avance integral por ficha</h3>
          ${ts.map(z => {
            const p = integralPct(z);
            return `<div class="prog-row">
              <button class="secondary" data-open="${esc(z.territory_id)}">${esc(z.title)}</button>
              ${bar(p)}
              <span class="pct">${p}%</span>
            </div>`;
          }).join('')}
        </div>
        <div>
          <h3>Avance por responsable</h3>
          ${byOwner}
        </div>
      </div>
      <p class="muted">El avance integral promedia: tendencias publicadas, categorías validadas y criterios estratégicos (4/4).</p>
    </section>
    ${revHtml}
    ${premisesHtml()}
  `;
}

function renderTrendsMatrix() {
  const activeIds = new Set(arr(w.territories).map(z => z.territory_id));
  const ts = arr(t.territories).filter(x => activeIds.has(x.id)), rs = arr(t.trends), cs = arr(t.crosses);
  const scaleDefs = ['0 · Sin relación', '1 · Indirecta', '2 · Parcial', '3 · Directa'];
  const unpublished = cs.filter(x => x.reviewed && !x.published && x.score !== null).length;

  const detailPanel = a => {
    if (!a) return '';
    const trendObj = rs.find(r => r.id === a.trend_id);
    const terrObj = ts.find(x => x.id === a.territory_id);
    const aiKey = `trend_${a.trend_id}_${a.territory_id}`;
    return `<div class="box">
      <div class="line">
        <div><strong>${esc(trendObj?.name)} × ${esc(terrObj?.title || terrObj?.name)}</strong></div>
        <button class="secondary" type="button" data-collapse>Minimizar</button>
      </div>
      <p class="muted">${esc(trendObj?.explicacion || trendObj?.resumen_ejecutivo || '')}</p>
      <p><strong>Análisis original:</strong> ${esc(a.original_analysis || 'Sin análisis inicial.')}</p>
      ${t.admin ? `
        <form data-autosave="trend" data-trend="${esc(a.trend_id)}" data-territory="${esc(a.territory_id)}" data-revision="${a.revision}">
          <label>Afinidad (escala 0–3)</label>
          <div class="choices">
            ${scaleDefs.map((lbl, v) => `<label><input type="radio" name="score" value="${v}" ${a.score === v ? 'checked' : ''}><span>${lbl}</span></label>`).join('')}
          </div>
          <label>Fundamento vigente (opcional)<textarea name="note" placeholder="Puedes agregar notas o evidencia si lo deseas...">${esc(a.note || '')}</textarea></label>
          <div class="tabs">
            <button type="button" class="ghost" data-ai="trend_prescore" data-trend="${esc(a.trend_id)}" data-territory="${esc(a.territory_id)}">Proponer con IA (Gemini)</button>
          </div>
          ${aiOutput[aiKey] ? `<div class="notice">${esc(aiOutput[aiKey])}</div>` : ''}
          <p class="autosave" role="status">Autoguardado activo (sin botón Guardar).</p>
        </form>
      ` : `<p><strong>Vigente:</strong> ${val(a.score)} — ${esc(a.note || 'Sin nota')}</p>`}
    </div>`;
  };

  return `
    <div class="line">
      <button class="secondary" data-view="home">← Fichas</button>
      ${t.admin ? `<button id="btn-publish-trends" ${unpublished ? '' : 'disabled'}>Publicar tendencias revisadas (${unpublished})</button>` : ''}
    </div>
    <h2>Matriz de tendencias (8 × 10)</h2>
    <p class="muted">0: Sin relación identificable · 1: Contribuye indirectamente · 2: Responde parcialmente · 3: Responde directamente · —: Pendiente</p>
    <div class="scroll">
      <table>
        <thead>
          <tr><th>Tendencia</th>${ts.map(x => `<th title="${esc(x.title)}">${esc(x.title || x.name)}</th>`).join('')}</tr>
        </thead>
        <tbody>
          ${rs.map(r => `
            <tr>
              <th>${esc(r.name)}</th>
              ${ts.map(x => {
                const a = cs.find(z => z.trend_id === r.id && z.territory_id === x.id);
                const bg = a?.score == null ? '#10243A' : ['#172B43', '#1E4E6E', '#18759C', '#009DCE'][a.score];
                return `<td style="text-align:center"><button ${a ? '' : 'disabled'} data-cell="${esc(r.id + '|' + x.id)}" style="background:${bg};min-width:44px">${val(a?.score)}${a?.published ? ' ✓' : ''}</button></td>`;
              }).join('')}
            </tr>
            ${cell?.[0] === r.id ? `<tr><td colspan="${ts.length + 1}">${detailPanel(cs.find(z => z.trend_id === r.id && z.territory_id === cell[1]))}</td></tr>` : ''}
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

async function renderDossier() {
  const [d, x, e] = await Promise.all([
    rpc('portal_dossier', { p_territory_id: id }),
    rpc('portal_context', { p_territory: id }),
    rpc('portal_economic_review', { p_territory: id })
  ]);
  const cats = arr(x.categories), maps = arr(x.mapping);
  const linked = cats.filter(z => maps.some(m => m.category_id === z.id && m.impact_intensity > 0 && m.status === 'validated'));
  if (!linked.some(z => z.id === catId)) catId = linked[0]?.id || null;
  const currentCat = linked.find(z => z.id === catId);
  const fs = arr(d.fields);
  let body = '';

  if (stage === 0) {
    const groups = [
      ['Alcance y ambición', ['scope']],
      ['Estado del arte y frontera científica', ['state_of_art', 'scientific_frontier']],
      ['Referentes competitivos', ['benchmarks']],
      ['Oportunidades y ventaja tecnológica', ['white_spaces', 'technology_edge']]
    ];
    body = groups.map(([title, keys]) => `<section class="panel">
      <h2>${title}</h2>
      ${keys.map(key => {
        const f = fs.find(z => z.field_key === key);
        if (!f) return '';
        const currentText = f.consolidated_content || f.original_content || '';
        const links = [...new Set(JSON.stringify(f.evidence_references || []).match(/https?:[^\s"<>\\]+/g) || [])];
        const isEditing = openDossierField === f.id;
        return `<div class="box">
          <div class="line">
            <strong>${esc(f.definition?.title || key)}</strong>
            <button type="button" class="secondary" data-edit-field="${esc(f.id)}">${isEditing ? 'Cerrar editor' : 'Retar / editar'}</button>
          </div>
          <p class="reading">${esc(currentText)}</p>
          ${links.length ? links.map(u => `<p><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a></p>`).join('') : '<p class="muted">Sin fuentes externas registradas.</p>'}
          ${isEditing ? `
            <form data-kind="dossier_save" class="box">
              <input type="hidden" name="field_id" value="${esc(f.id)}">
              <input type="hidden" name="previous" value="${esc(currentText)}">
              <p class="muted"><strong>Original DIENN (inmutable):</strong> ${esc(f.original_content?.slice(0, 260))}…</p>
              <label>Versión vigente propuesta<textarea name="content" required>${esc(currentText)}</textarea></label>
              <label>Motivo del cambio (opcional)<input name="reason" placeholder="Ej. Ajuste técnico con evidencia de planta"></label>
              <button type="submit">Actualizar versión vigente</button>
            </form>
          ` : ''}
        </div>`;
      }).join('')}
    </section>`).join('');
  }

  if (stage === 1) {
    const colDefs = [
      ['Nulo', 'No se identifica aplicación relevante'],
      ['Limitado', 'Mejoras puntuales de alcance acotado'],
      ['Relevante', 'Mejoras sustanciales o nuevas aplicaciones'],
      ['Estructural', 'Transformación significativa de capacidades, productos o procesos']
    ];
    body = `
      <h2>¿Dónde puede generar impacto?</h2>
      <p class="muted">Se guarda automáticamente al marcar cada nivel. Para volver a dejar una categoría como <strong>No evaluada</strong>, vuelve a hacer clic en la opción marcada o pulsa <strong>Limpiar</strong>.</p>
      <form data-autosave="category_matrix" data-territory="${esc(id)}">
        <div class="impact-wrap">
          <table class="impact">
            <thead>
              <tr>
                <th>Categoría</th>
                ${colDefs.map(([n, def]) => `<th>${n}<span class="col-def">${def}</span></th>`).join('')}
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              ${cats.map(z => {
                const m = maps.find(k => k.category_id === z.id && k.status === 'validated' && k.impact_intensity !== null);
                return `<tr>
                  <th>${esc(z.name)}</th>
                  ${[0, 1, 2, 3].map(v => `<td><input aria-label="${esc(z.name)} ${v}" type="radio" class="cat-radio" data-cat-id="${esc(z.id)}" name="cat_${esc(z.id)}" value="${v}" ${m?.impact_intensity === v ? 'checked' : ''}></td>`).join('')}
                  <td><button type="button" class="clear-btn" data-clear-cat="${esc(z.id)}" ${m ? '' : 'disabled'} title="Dejar como no evaluado">${m ? 'Limpiar' : 'No eval.'}</button></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
        <label>Fundamento o notas (opcional)<textarea name="justification" placeholder="Puedes agregar comentarios o criterios técnicos (opcional)..."></textarea></label>
        <p class="autosave" role="status">Autoguardado inmediato activo.</p>
      </form>
      <details class="panel"><summary>Notas registradas (${maps.filter(m => m.impact_description).length})</summary>
        ${maps.filter(m => m.impact_description).map(m => `<p><strong>${esc(cats.find(z => z.id === m.category_id)?.name)}:</strong> [${val(m.impact_intensity)}] ${esc(m.impact_description)}</p>`).join('') || '<p class="muted">Sin notas registradas.</p>'}
      </details>
    `;
  }

  if (stage === 2) {
    if (!linked.length) {
      body = '<p class="notice">Primero marca al menos una categoría con impacto Limitado, Relevante o Estructural en la Etapa 2.</p>';
    } else {
      const catRisks = arr(e.risks).filter(r => r.category_id === currentCat.id);
      const catApps = arr(e.applications).filter(a => a.application.category_id === currentCat.id);
      const fyMetrics = arr(x.metrics).filter(m => m.category_id === currentCat.id && m.months === 12 && m.import_id === period);

      body = `
        <h2>¿Cómo protege y genera valor?</h2>
        <div class="tabs">
          <button type="button" class="${stage2Tab === 'protection' ? 'active' : 'secondary'}" data-s2tab="protection">Protección de valor</button>
          <button type="button" class="${stage2Tab === 'generation' ? 'active' : 'secondary'}" data-s2tab="generation">Generación de valor</button>
        </div>
        <div class="chips">
          ${linked.map(z => `<button type="button" class="${z.id === currentCat.id ? 'active' : 'secondary'}" data-cat="${esc(z.id)}">${esc(z.name)}</button>`).join('')}
        </div>
        ${stage2Tab === 'protection' ? `
          <h3>Amenazas compartidas en ${esc(currentCat.name)}</h3>
          ${catRisks.map(r => {
            const mit = arr(x.mitigation).find(m => m.risk_id === r.id);
            return `<div class="box">
              <strong>${esc(r.threat_title)}</strong> · <small>P ${r.probability}/5 × S ${r.severity}/5</small>
              <p class="muted">${esc(r.threat_description)}</p>
              <form data-autosave="mitigation" data-territory="${esc(id)}" data-risk="${esc(r.id)}">
                <label>Mitigación específica de esta tecnología (0–5)</label>
                <div class="choices">
                  ${[0, 1, 2, 3, 4, 5].map(v => `<label><input type="radio" name="score" value="${v}" ${mit?.mitigation_score === v ? 'checked' : ''}><span>${v}</span></label>`).join('')}
                </div>
                <label>Mecanismo técnico (opcional)<input name="mechanism" value="${esc(mit?.mitigation_mechanism || '')}" placeholder="Cómo mitiga esta tecnología la amenaza"></label>
                <label>Fundamento (opcional)<textarea name="justification" placeholder="Evidencia y supuestos de mitigación (opcional)...">${esc(mit?.technical_justification || '')}</textarea></label>
                <p class="autosave" role="status">Autoguardado activo.</p>
              </form>
            </div>`;
          }).join('') || '<p class="muted">No hay amenazas registradas para esta categoría.</p>'}
          <div class="box">
            <h3>Registrar nueva amenaza</h3>
            <form data-kind="risk">
              <input type="hidden" name="category_id" value="${esc(currentCat.id)}">
              <label>Dimensión de vulnerabilidad
                <select name="dimension_id" required><option value="">Seleccionar</option>${arr(x.dimensions).map(dm => `<option value="${esc(dm.dimension_id)}">${esc(dm.title)}</option>`).join('')}</select>
              </label>
              <label>Título de la amenaza<input name="title" required></label>
              <label>Descripción<textarea name="description" required></textarea></label>
              <label>Evidencia (opcional)<input name="evidence" placeholder="Fuentes, reportes o datos"></label>
              <label>Probabilidad de materialización</label>
              <div class="choices">${PROB_LABELS.map((l, i) => `<label><input type="radio" name="probability" value="${i + 1}" required><span>${l}</span></label>`).join('')}</div>
              <label>Severidad para el negocio</label>
              <div class="choices">${SEV_LABELS.map((l, i) => `<label><input type="radio" name="severity" value="${i + 1}" required><span>${l}</span></label>`).join('')}</div>
              <label>Horizonte</label>
              <div class="choices">${HORIZONS.map(([k, l]) => `<label><input type="radio" name="horizon" value="${k}" required><span>${l}</span></label>`).join('')}</div>
              <label>Confianza</label>
              <div class="choices">${CONFIDENCES.map(([k, l]) => `<label><input type="radio" name="confidence" value="${k}" required><span>${l}</span></label>`).join('')}</div>
              <label>Fundamento técnico (opcional)<textarea name="justification" placeholder="Notas adicionales (opcional)..."></textarea></label>
              <button type="submit">Agregar amenaza</button>
            </form>
          </div>
        ` : `
          <h3>Aplicaciones económicas en ${esc(currentCat.name)}</h3>
          <p class="muted">Los escenarios seleccionados de cada aplicación se suman automáticamente por separado en Protección y Generación de valor.</p>
          ${catApps.map(({ application: a, scenarios: ss }) => {
            const mech = MECHANISMS.find(m => m[0] === a.mechanism_id) || MECHANISMS[0];
            return `<div class="box">
              <form data-autosave="application" data-territory="${esc(id)}" data-app="${esc(a.id)}">
                <input type="hidden" name="category_id" value="${esc(currentCat.id)}">
                <label>Aplicación<input name="title" value="${esc(a.application_title)}"></label>
                <label>Mecanismo
                  <select name="mechanism_id">${MECHANISMS.map(([k, n]) => `<option value="${k}" ${a.mechanism_id === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
                </label>
                <label>Hipótesis y fundamento (opcional)<textarea name="justification">${esc(a.application_description || '')}</textarea></label>
                <p class="autosave" role="status">Autoguardado activo.</p>
              </form>
              <form data-kind="scenario" class="panel">
                <input type="hidden" name="application_id" value="${esc(a.id)}">
                <input type="hidden" name="financial_metric_id" value="${esc(fyMetrics[0]?.id || '')}">
                <label>Escenario
                  <select name="scenario_type" required><option value="conservative">Conservador</option><option value="medium" selected>Medio</option><option value="ambitious">Ambicioso</option></select>
                </label>
                <label>Confianza</label>
                <div class="choices">${CONFIDENCES.map(([k, l]) => `<label><input type="radio" name="confidence" value="${k}" required ${k === 'medium' ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
                ${mech[2].map(k => `<label>${k} (fracciones 0–1 cuando aplique)<input name="assumption_${k}" type="number" step="any" required></label>`).join('')}
                <label>Supuestos técnicos (opcional)<textarea name="justification" placeholder="Notas opcionales..."></textarea></label>
                <button type="submit" ${fyMetrics.length ? '' : 'disabled'}>Calcular escenario (FY 25-26)</button>
              </form>
              ${arr(ss).map(s => `<div class="line">
                <span><strong>${esc(s.scenario_type)}</strong> · ${val(s.estimated_value)} ${esc(s.currency)} ${s.selected ? '<span class="badge">Seleccionado</span>' : ''}</span>
                ${!s.selected ? `<button type="button" class="secondary" data-select-scenario="${esc(s.id)}">Seleccionar</button>` : ''}
              </div>`).join('')}
            </div>`;
          }).join('') || '<p class="muted">Sin aplicaciones registradas en esta categoría.</p>'}
          <div class="box">
            <h3>Nueva aplicación</h3>
            <form data-kind="application_new">
              <input type="hidden" name="category_id" value="${esc(currentCat.id)}">
              <label>Título de la aplicación<input name="title" required></label>
              <label>Mecanismo de valor
                <select name="mechanism_id" required><option value="">Seleccionar</option>${MECHANISMS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>
              </label>
              <label>Hipótesis técnica (opcional)<textarea name="justification" placeholder="Opcional..."></textarea></label>
              <button type="submit">Crear aplicación</button>
            </form>
          </div>
        `}
      `;
    }
  }

  if (stage === 3) {
    const crits = arr(w.criteria);
    const k = crits[criterionIndex];
    const v = arr(x.evaluations).find(z => z.criterion_id === k?.criterion_id);
    body = `
      <div class="line">
        <h2>Potencial estratégico (${criterionIndex + 1} / ${crits.length})</h2>
        <div class="tabs">
          <button type="button" class="secondary" data-crit="-1" ${criterionIndex <= 0 ? 'disabled' : ''}>← Criterio</button>
          <button type="button" class="secondary" data-crit="1" ${criterionIndex >= crits.length - 1 ? 'disabled' : ''}>Criterio →</button>
        </div>
      </div>
      ${k && v ? `
        <h3>${esc(k.title)}</h3>
        <p class="muted">${esc(k.guiding_question)}</p>
        <form data-autosave="strategic" data-eval="${esc(v.id)}" data-revision="${v.revision}">
          <div class="rubrics">
            ${arr(w.rubrics).filter(r => r.criterion_id === k.criterion_id).sort((a, b) => a.score - b.score).map(r => `
              <label>
                <input type="radio" name="score" value="${r.score}" ${v.score === r.score ? 'checked' : ''}>
                <span><strong>${r.score} — ${esc(r.label)}</strong><br>${esc(r.definition)}</span>
              </label>
            `).join('')}
          </div>
          <label>Justificación profesional (opcional)<textarea name="justification" placeholder="Evidencia y razonamiento técnico (opcional)...">${esc(v.professional_justification || '')}</textarea></label>
          <p class="autosave" role="status">Al seleccionar una calificación se guarda y completa automáticamente.</p>
        </form>
      ` : '<p class="muted">Criterio no disponible.</p>'}
    `;
  }

  if (stage === 4) {
    const r = period ? await rpc('portal_results', { p_import: period }) : {};
    const z = arr(r.territories).find(k => k.territory_id === id);
    const comps = z?.integrated?.components || {};
    body = `
      <h2>Resultado automático · <span class="badge">Modelo v${val(r.weight_version?.version_number)}</span></h2>
      <p class="muted">Base financiera fija: FY 25-26 · Protección y Generación se calculan automáticamente sumando los escenarios seleccionados de cada iniciativa. — indica pendiente.</p>
      ${WEIGHT_COMPONENTS.map(([k, lbl]) => `<div class="line"><span>${lbl}</span><strong>${val(comps[k])}</strong></div>`).join('')}
      <div class="line"><strong>Puntuación integral</strong><strong>${val(z?.integrated?.total_points)} / 100</strong></div>
      <div class="line"><span>Gate Tech Disruption</span><span class="badge">${esc(z?.integrated?.tech_disruption_gate || 'pending')}</span></div>
    `;
  }

  return `
    <div class="line">
      <button class="secondary" data-back>← Volver a Fichas</button>
      <div class="tabs" style="margin:0">
        ${c.director || c.admin ? `<button type="button" class="danger" data-archive-territory="${esc(id)}" data-archive-title="${esc(d.territory?.title || id)}">Archivar ficha</button>` : ''}
        ${w.is_master ? `<button type="button" class="secondary" data-reset-territory="${esc(id)}" data-reset-title="${esc(d.territory?.title || id)}">Reiniciar respuestas</button>` : ''}
      </div>
    </div>
    <h1>${esc(d.territory?.title)}</h1>
    <div class="wizard">
      <aside>${STAGES.map((s, i) => `<button data-stage="${i}" class="${stage === i ? 'active' : 'secondary'}">0${i + 1} · ${s}</button>`).join('')}</aside>
      <article>${body}</article>
    </div>
    <div class="sticky-nav">
      <button type="button" class="secondary" data-stage-step="-1" ${stage <= 0 ? 'disabled' : ''}>← Etapa anterior</button>
      <span>Etapa ${stage + 1} de ${STAGES.length}</span>
      <button type="button" class="secondary" data-stage-step="1" ${stage >= STAGES.length - 1 ? 'disabled' : ''}>Siguiente etapa →</button>
    </div>
    ${premisesHtml()}
  `;
}

async function renderThirdParty() {
  reviewRows = arr(await rpc('portal_third_party_reviews'));
  const rows = reviewRows.filter(r => r.area === reviewArea);
  const active = rows.find(r => r.id === activeReviewId);

  return `
    <small>COLABORACIÓN / DIRECCIÓN TÉCNICA</small>
    <h1>Validaciones con terceros</h1>
    <p class="muted">Los ajustes acordados con cada área actualizan definitivamente la amenaza original y recalculan todas las fichas vinculadas.</p>
    <div class="tabs">
      ${['Legal', 'Compras', 'Mercadeo'].map(a => `<button data-area="${a}" class="${a === reviewArea ? 'active' : 'secondary'}">${a}</button>`).join('')}
    </div>
    <div class="grid">
      <div class="box"><small>Pendientes</small><div class="metric">${rows.filter(r => !r.review_status).length}</div></div>
      <div class="box"><small>Validadas</small><div class="metric">${rows.filter(r => r.review_status === 'validated').length}</div></div>
      <div class="box"><small>Con observaciones</small><div class="metric">${rows.filter(r => r.review_status === 'observations').length}</div></div>
    </div>
    ${rows.map(r => `<section class="review-item">
      <div>
        <small>${esc(r.category_name)}</small>
        <h3>${esc(r.threat_title)}</h3>
        <p>${esc(r.threat_description)}</p>
        <p class="muted">P ${val(r.probability)}/5 · S ${val(r.severity)}/5 · Estado: <strong>${r.review_status === 'validated' ? 'Validada' : r.review_status === 'observations' ? 'Con observaciones' : 'Pendiente'}</strong></p>
        <p class="muted">Tecnologías: ${arr(r.territories).map(x => esc(x.title)).join(' · ')}</p>
      </div>
      <button data-review="${esc(r.id)}">Revisar / editar</button>
    </section>`).join('') || '<p class="notice">No hay amenazas registradas para esta área.</p>'}
    ${active ? `
      <section class="box" id="revieweditor">
        <h2>${esc(active.threat_title)} (${esc(active.area)})</h2>
        <form data-kind="third_review">
          <input type="hidden" name="risk" value="${esc(active.id)}">
          <input type="hidden" name="expected" value="${esc(active.updated_at)}">
          <label>Descripción vigente<textarea name="description" required>${esc(active.threat_description)}</textarea></label>
          <label>Probabilidad (1–5)</label>
          <div class="choices">${PROB_LABELS.map((l, i) => `<label><input type="radio" name="probability" value="${i + 1}" ${active.probability === i + 1 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
          <label>Severidad (1–5)</label>
          <div class="choices">${SEV_LABELS.map((l, i) => `<label><input type="radio" name="severity" value="${i + 1}" ${active.severity === i + 1 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
          <label>Horizonte</label>
          <div class="choices">${HORIZONS.map(([k, l]) => `<label><input type="radio" name="horizon" value="${k}" ${active.horizon === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
          <label>Confianza</label>
          <div class="choices">${CONFIDENCES.map(([k, l]) => `<label><input type="radio" name="confidence" value="${k}" ${active.confidence === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
          <label>Acuerdos y evidencia con ${esc(active.area)}<textarea name="notes" required>${esc(active.notes || '')}</textarea></label>
          <div class="choices">
            <label><input type="radio" name="review_status" value="validated" required ${active.review_status === 'validated' ? 'checked' : ''}><span>Validada</span></label>
            <label><input type="radio" name="review_status" value="observations" required ${active.review_status === 'observations' ? 'checked' : ''}><span>Con observaciones</span></label>
          </div>
          <div class="tabs" style="margin-top:16px">
            <button type="submit">Guardar acuerdo y actualizar amenaza</button>
            ${arr(active.territories).map(x => `<button type="button" class="secondary" data-open="${esc(x.id)}">Ir a ${esc(x.title)}</button>`).join('')}
          </div>
        </form>
      </section>
    ` : ''}
  `;
}

async function renderResults() {
  const r = period ? await rpc('portal_results', { p_import: period }) : {};
  const rows = arr(r.territories);
  const complete = rows.filter(z => z.integrated?.status === 'success').sort((a, b) => (b.integrated.total_points || 0) - (a.integrated.total_points || 0));
  const pending = rows.filter(z => z.integrated?.status !== 'success');

  const bubbles = complete.map(z => {
    const ch = z.integrated.chart || {};
    const cx = 60 + ((ch.x_economic || 0) / 100) * 490;
    const cy = 285 - ((ch.y_disruption || 0) / 100) * 245;
    const rad = 10 + (Number(ch.size_rtw || 1) * 3.5);
    return `<g data-open="${esc(z.territory_id)}" style="cursor:pointer">
      <circle cx="${cx}" cy="${cy}" r="${rad}" fill="#009DCE" fill-opacity="0.75" stroke="#00C8EB" stroke-width="2"></circle>
      <text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="#fff" font-size="10" font-weight="700">${esc(z.territory_id.replace('TECH', 'T'))}</text>
    </g>`;
  }).join('');

  return `
    <small>PRIORIZACIÓN · MODELO v${val(r.weight_version?.version_number)}</small>
    <h1>Resultados globales</h1>
    <p class="notice">Base financiera fija: FY 25-26 · Solo se grafican y rankean territorios con evaluación completa. Pendientes se muestran aparte.</p>
    <section class="panel chart-layout">
      <div>
        <svg viewBox="0 0 600 340" role="img" aria-label="Mapa de potencial económico y capacidad de disrupción">
          <line x1="60" y1="30" x2="60" y2="285" stroke="#324A63" stroke-width="1.5"/>
          <line x1="60" y1="285" x2="565" y2="285" stroke="#324A63" stroke-width="1.5"/>
          <text x="312" y="322" fill="#D2EAF5" text-anchor="middle" font-size="12">Potencial económico (0–100)</text>
          <text transform="translate(18 160) rotate(-90)" fill="#D2EAF5" text-anchor="middle" font-size="12">Capacidad de disrupción (0–100)</text>
          ${bubbles}
        </svg>
        ${!complete.length ? '<p class="muted">Sin burbujas hasta completar los componentes requeridos.</p>' : ''}
      </div>
      <div>
        <h3>Leyenda interactiva</h3>
        ${rows.map(z => `<div class="legend-item"><button class="secondary" data-open="${esc(z.territory_id)}"><strong>${esc(z.territory_id.replace('TECH', 'T'))}</strong> · ${esc(z.title)}</button></div>`).join('')}
      </div>
    </section>
    <section class="panel">
      <h3>Ranking (evaluaciones completas: ${complete.length})</h3>
      <table>
        <thead><tr><th>#</th><th>Territorio</th><th>Tendencias</th><th>Negocio</th><th>Estratégico</th><th>Integral</th><th>Gate</th></tr></thead>
        <tbody>
          ${complete.map((z, i) => `<tr>
            <td>${i + 1}</td>
            <td><button class="secondary" data-open="${esc(z.territory_id)}">${esc(z.title)}</button></td>
            <td>${val(z.integrated?.trend_points)}</td>
            <td>${val(z.integrated?.economic_points)}</td>
            <td>${val(z.integrated?.strategic_points)}</td>
            <td><strong>${val(z.integrated?.total_points)}</strong></td>
            <td><span class="badge">${esc(z.integrated?.tech_disruption_gate)}</span></td>
          </tr>`).join('') || '<tr><td colspan="7" class="muted">Aún no hay territorios con evaluación completa.</td></tr>'}
        </tbody>
      </table>
      ${pending.length ? `<h3>Pendientes (${pending.length})</h3>
        <p class="muted">${pending.map(z => `${esc(z.title)} (faltan: ${arr(z.integrated?.pending_components).join(', ') || 'insumos'})`).join(' · ')}</p>` : ''}
    </section>
    ${premisesHtml()}
  `;
}

function renderUsers() {
  const canManage = c.admin || c.director;
  return `
    <div class="line">
      <div><small>ADMINISTRACIÓN</small><h1>Usuarios y asignaciones</h1></div>
      ${canManage ? '<button id="btn-new-user">+ Nuevo usuario</button>' : ''}
    </div>
    <table>
      <thead><tr><th>Usuario</th><th>Cargo / Rol</th><th>Fichas</th><th>Estado</th><th></th></tr></thead>
      <tbody>
        ${arr(c.members).map(m => {
          const count = m.team_role === 'director' ? 'Todas' : arr(c.assignments).filter(a => a.member_id === m.member_id).length;
          return `<tr>
            <td><strong>${esc(m.full_name || m.email)}</strong><br><small>${esc(m.email)}</small></td>
            <td>${esc(m.team_role)}</td>
            <td>${count}</td>
            <td><span class="badge">${esc(m.status)}</span></td>
            <td>${canManage ? `<button class="secondary" data-edit-user="${esc(m.member_id)}">Editar</button>` : ''}</td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>
  `;
}

async function renderModelConfig() {
  if (!w.is_master) return '<p class="notice err">Acceso restringido al usuario maestro de DIENN.</p>';
  modelCfg = await rpc('model_weights_list');
  const active = modelCfg.active;
  const draft = arr(modelCfg.versions).find(v => v.status === 'draft');
  const baseW = draft ? draft.weights : active.weights;

  return `
    <small>GOBERNANZA DEL MODELO · EXCLUSIVO USUARIO MAESTRO</small>
    <h1>Configuración del modelo</h1>
    <p class="notice">Versión activa oficial: <strong>v${active.version_number}</strong>${active.reason ? ` (${esc(active.reason)})` : ''}. Los borradores y simulaciones no alteran los resultados oficiales hasta su activación explícita.</p>
    <form id="weights-form" class="box" data-draft-id="${esc(draft?.id || '')}" data-draft-rev="${draft?.revision || ''}">
      <table>
        <thead><tr><th>Componente</th><th>Peso vigente (v${active.version_number})</th><th>Peso propuesto (%)</th></tr></thead>
        <tbody>
          ${WEIGHT_COMPONENTS.map(([k, lbl]) => `<tr>
            <td><strong>${lbl}</strong></td>
            <td>${Number(active.weights[k]).toFixed(2)}%</td>
            <td><input type="number" step="0.5" min="0" max="100" name="w_${k}" value="${Number(baseW[k]).toFixed(2)}" required></td>
          </tr>`).join('')}
        </tbody>
        <tfoot>
          <tr>
            <th>Total exacto requerido: 100.00%</th>
            <th>100.00%</th>
            <th id="weights-total">100.00%</th>
          </tr>
        </tfoot>
      </table>
      <div class="grid-2">
        <label>Nota / motivo (opcional)<input name="reason" value="${esc(draft?.reason || '')}" placeholder="Opcional"></label>
        <label>Referencia C-Level (opcional)<input name="c_level_ref" value="${esc(draft?.c_level_ref || '')}" placeholder="Opcional"></label>
      </div>
      <div class="tabs">
        <button type="button" class="secondary" id="btn-reset-weights">Restablecer a vigente</button>
        <button type="button" class="secondary" id="btn-save-draft">Guardar borrador</button>
        <button type="button" class="ghost" id="btn-sim-weights">Simular con datos reales</button>
        ${draft ? `<button type="button" id="btn-activate-weights">Activar borrador v${draft.version_number}</button>` : ''}
      </div>
    </form>
    ${simResult ? `
      <section class="box">
        <span class="badge warn">SIMULACIÓN (NO OFICIAL)</span>
        <h3>Impacto simulado sobre datos reales (FY 25-26)</h3>
        <table>
          <thead><tr><th>Territorio</th><th>Actual</th><th>Simulado</th><th>Diferencia</th><th>Estado</th></tr></thead>
          <tbody>
            ${arr(simResult.territories).map(x => `<tr>
              <td>${esc(x.title)}</td>
              <td>${val(x.current_points)}</td>
              <td><strong>${val(x.simulated_points)}</strong></td>
              <td>${x.delta_points == null ? '—' : (x.delta_points > 0 ? '+' : '') + x.delta_points}</td>
              <td>${esc(x.status)}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </section>
    ` : ''}
    <section class="panel">
      <h3>Historial de versiones</h3>
      <table>
        <thead><tr><th>Versión</th><th>Estado</th><th>Nota</th><th>Ref. C-Level</th><th>Fecha</th><th></th></tr></thead>
        <tbody>
          ${arr(modelCfg.versions).map(v => `<tr>
            <td><strong>v${v.version_number}</strong></td>
            <td><span class="badge">${esc(v.status)}</span></td>
            <td>${esc(v.reason || '—')}</td>
            <td>${esc(v.c_level_ref || '—')}</td>
            <td>${v.activated_at ? new Date(v.activated_at).toLocaleDateString() : '—'}</td>
            <td>${v.status === 'historical' ? `<button class="secondary" data-restore-ver="${esc(v.id)}">Restaurar</button>` : ''}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </section>
  `;
}

function readWeightsForm() {
  const f = $('weights-form');
  const fd = new FormData(f);
  const weights = {};
  let sum = 0;
  for (const [k] of WEIGHT_COMPONENTS) {
    const num = Number(fd.get('w_' + k) || 0);
    weights[k] = Math.round(num * 100) / 100;
    sum += weights[k];
  }
  sum = Math.round(sum * 100) / 100;
  return { weights, sum, reason: fd.get('reason') || '', c_level_ref: fd.get('c_level_ref') || '', id: f.dataset.draftId || null, revision: f.dataset.draftRev ? Number(f.dataset.draftRev) : null };
}

function openUserModal(member = null) {
  const modal = $('modal');
  const isNew = !member;
  const cargos = ['Director de Técnica', 'Gerencia Técnica', 'Soporte de Técnica', 'DIENN'];
  const defaultCargo = member?.team_role === 'director' ? 'Director de Técnica' : member?.team_role === 'manager' ? 'Gerencia Técnica' : member?.team_role === 'support' ? 'Soporte de Técnica' : 'Gerencia Técnica';
  const isDirector = member?.team_role === 'director';
  const allChecked = isDirector || (member && arr(w.territories).every(z => arr(c.assignments).some(a => a.member_id === member.member_id && a.territory_id === z.territory_id && a.assignment_role === 'owner')));

  modal.innerHTML = `
    <h2>${isNew ? 'Nuevo usuario' : 'Editar usuario'}</h2>
    <form id="user-modal-form" data-member="${esc(member?.member_id || '')}">
      <label>Nombre completo<input name="full_name" value="${esc(member?.full_name || '')}" required></label>
      <label>Correo corporativo<input name="email" type="email" value="${esc(member?.email || '')}" required></label>
      <label>Cargo
        <select name="cargo" id="modal-cargo" required>
          ${cargos.map(cg => `<option value="${cg}" ${cg === defaultCargo ? 'selected' : ''}>${cg}</option>`).join('')}
        </select>
      </label>
      <label>${isNew ? 'Clave temporal' : 'Nueva clave temporal (opcional para reset)'}
        <input name="temp_password" type="password" ${isNew ? 'required' : ''} minlength="8" autocomplete="new-password" placeholder="Mínimo 8 caracteres">
      </label>
      <fieldset style="border:1px solid var(--border);padding:12px;margin:14px 0">
        <legend>Fichas asignadas</legend>
        <label style="margin:4px 0 10px;padding-bottom:8px;border-bottom:1px solid var(--border);color:var(--cyan)">
          <input type="checkbox" id="toggle-all-territories" ${allChecked ? 'checked' : ''}> Marcar / desmarcar todas las fichas
        </label>
        ${arr(w.territories).map(z => {
          const checked = isDirector || (member && arr(c.assignments).some(a => a.member_id === member.member_id && a.territory_id === z.territory_id && a.assignment_role === 'owner'));
          return `<label style="margin:6px 0"><input type="checkbox" name="territory" value="${esc(z.territory_id)}" ${checked ? 'checked' : ''}> ${esc(z.title)}</label>`;
        }).join('')}
      </fieldset>
      <div class="tabs">
        <button type="submit">${isNew ? 'Crear usuario' : 'Guardar cambios'}</button>
        <button type="button" class="secondary" id="close-modal">Cancelar</button>
      </div>
      <p id="modal-msg" class="muted"></p>
    </form>
  `;
  modal.showModal();
}

function openResetModal(territoryId, territoryTitle) {
  const modal = $('modal');
  modal.innerHTML = `
    <h2>Reiniciar respuestas de ficha</h2>
    <p class="notice warn">Esto borrará todas las respuestas cargadas para <strong>${esc(territoryTitle)}</strong>: categorías marcadas, mitigaciones, amenazas exclusivas, aplicaciones económicas, escenarios, evaluación estratégica y ediciones de descripción (restaurando el original DIENN).</p>
    <p class="muted">No borra la tecnología ni las bases financieras.</p>
    <form id="reset-territory-form" data-territory="${esc(territoryId)}">
      <label style="margin:14px 0">
        <input type="checkbox" name="reset_trends"> También reiniciar los cruces de esta tecnología en la Matriz de tendencias
      </label>
      <div class="tabs">
        <button type="submit" class="danger">Confirmar y borrar respuestas</button>
        <button type="button" class="secondary" id="close-modal">Cancelar</button>
      </div>
      <p id="modal-msg" class="muted"></p>
    </form>
  `;
  modal.showModal();
}


function openNewTerritoryModal() {
  const modal = $('modal');
  const families = [
    'Ciencia de producto',
    'Ciencia y transformación de ingredientes',
    'Bioprocesos avanzados',
    'Ciencia nutricional y biológica',
    'Otra familia científica'
  ];
  modal.innerHTML = `
    <h2>Nueva ficha tecnológica</h2>
    <p class="muted">Crea un nuevo territorio tecnológico. Se inicializarán automáticamente su descripción, sus 4 criterios estratégicos y sus 8 cruces en la Matriz de tendencias.</p>
    <form id="new-territory-form">
      <label>Nombre de la tecnología<input name="title" required placeholder="Ej. Precision Packaging & Barrier Science"></label>
      <label>Familia científica
        <select name="scientific_family" required>
          ${families.map(f => `<option value="${esc(f)}">${esc(f)}</option>`).join('')}
        </select>
      </label>
      <label>Subtítulo / enfoque breve<input name="subtitle" required placeholder="Ej. Materiales activos, barrera y extensión de vida útil"></label>
      <label>Alcance y ambición<textarea name="ambition" required placeholder="Describe el propósito y la ambición tecnológica de este territorio..."></textarea></label>
      <div class="tabs">
        <button type="submit">Crear ficha</button>
        <button type="button" class="secondary" id="close-modal">Cancelar</button>
      </div>
      <p id="modal-msg" class="muted"></p>
    </form>
  `;
  modal.showModal();
}


function openArchiveModal(territoryId, territoryTitle) {
  const modal = $('modal');
  modal.innerHTML = `
    <h2>Archivar ficha tecnológica</h2>
    <p class="notice warn"><strong>${esc(territoryTitle)}</strong> dejará de mostrarse en Inicio, Fichas, Matriz de tendencias, Resultados y Asignaciones de usuarios. Sus datos y evaluaciones previas quedarán guardados en el historial de fichas archivadas.</p>
    <form id="archive-territory-form" data-territory="${esc(territoryId)}">
      <label>Motivo (opcional)<input name="reason" placeholder="Ej. Territorio descartado o fusionado"></label>
      <div class="tabs">
        <button type="submit" class="danger">Archivar ficha</button>
        <button type="button" class="secondary" id="close-modal">Cancelar</button>
      </div>
      <p id="modal-msg" class="muted"></p>
    </form>
  `;
  modal.showModal();
}

async function render() {
  await flushAll();
  const navItems = ['Inicio', 'Fichas', 'Validaciones con terceros', 'Resultados', 'Usuarios'];
  if (w.is_master) navItems.push('Configuración del modelo');

  $('nav').innerHTML = navItems.map(n => `<button data-tab="${n}" class="${tab === n ? 'active' : ''}">${n}</button>`).join('');
  $('content').innerHTML = '<p class="muted">Cargando…</p>';

  let h = '';
  if (tab === 'Inicio') h = await renderInicio();
  else if (tab === 'Fichas') {
    h = id ? await renderDossier()
      : view === 'trends' ? renderTrendsMatrix()
      : view === 'list' ? `<div class="line"><button class="secondary" data-view="home">← Fichas</button>${c.admin || c.director ? '<button type="button" id="btn-new-territory">+ Nueva ficha</button>' : ''}</div><h1>Fichas tecnológicas</h1>${arr(w.territories).map(x => `<div class="line">
          <button class="secondary" data-open="${esc(x.territory_id)}">${esc(x.title)}</button>
          <div class="tabs" style="margin:0;align-items:center">
            <span class="muted">${integralPct(x)}% integral · ${val(x.strategic?.completed_criteria)}/4 est.</span>
            ${c.director || c.admin ? `<button type="button" class="danger" style="padding:5px 10px;font-size:12px" data-archive-territory="${esc(x.territory_id)}" data-archive-title="${esc(x.title)}">Archivar</button>` : ''}
            ${w.is_master ? `<button type="button" class="secondary" style="padding:5px 10px;font-size:12px" data-reset-territory="${esc(x.territory_id)}" data-reset-title="${esc(x.title)}">Reiniciar</button>` : ''}
          </div>
        </div>`).join('')}${(c.director || c.admin) && arr(w.archived_territories).length ? `<details class="panel"><summary>Fichas archivadas (${arr(w.archived_territories).length})</summary><p class="muted">Guardadas como versión anterior. No aparecen en la plataforma ni en asignaciones.</p>${arr(w.archived_territories).map(a => `<div class="line"><div><strong>${esc(a.title)}</strong><br><small>${a.archived_at ? new Date(a.archived_at).toLocaleDateString() : ''} ${a.archive_reason ? '· ' + esc(a.archive_reason) : ''}</small></div><button type="button" class="secondary" data-restore-territory="${esc(a.territory_id)}">Restaurar</button></div>`).join('')}</details>` : ''}`
      : `<h1>Fichas</h1><div class="grid-2"><button class="entry secondary" data-view="trends">01 · Matriz de tendencias<br><small>Cruce 8 × 10 y publicación DIENN</small></button><button class="entry secondary" data-view="list">02 · Fichas tecnológicas<br><small>10 territorios tecnológicos</small></button></div>`;
  } else if (tab === 'Validaciones con terceros') h = await renderThirdParty();
  else if (tab === 'Resultados') h = await renderResults();
  else if (tab === 'Usuarios') h = renderUsers();
  else if (tab === 'Configuración del modelo') h = await renderModelConfig();

  $('content').innerHTML = h + '<p id="msg" role="status"></p>';
}

async function safe(fn) {
  try { await fn(); }
  catch (e) {
    const m = $('msg') || $('content');
    m.textContent = e.message;
  }
}

// Helper to save a single category (including clearing to null/unassessed)
function saveCategoryValue(form, categoryId, scoreVal) {
  const status = form.querySelector('.autosave');
  const note = form.querySelector('textarea[name="justification"]')?.value || '';
  const clearBtn = form.querySelector(`button[data-clear-cat="${CSS.escape(categoryId)}"]`);
  if (clearBtn) {
    clearBtn.disabled = scoreVal === null;
    clearBtn.textContent = scoreVal === null ? 'No eval.' : 'Limpiar';
  }
  status.textContent = 'Guardando…';
  status.classList.remove('err');
  enqueue(`cat_${form.dataset.territory}_${categoryId}`, async () => {
    try {
      await rpc('portal_save_technical_input', {
        p_territory: form.dataset.territory,
        p_kind: 'category',
        p_data: { category_id: categoryId, score: scoreVal, justification: note }
      });
      status.textContent = scoreVal === null ? 'Categoría marcada como no evaluada.' : 'Guardado automáticamente en Supabase.';
    } catch (e) {
      status.textContent = 'Error al guardar: ' + e.message;
      status.classList.add('err');
    }
  });
}

// Autosave handlers (No Guardar button & no mandatory justification)
function triggerAutosave(form, target = null) {
  const kind = form.dataset.autosave;
  const status = form.querySelector('.autosave');
  const fd = new FormData(form);
  const p = Object.fromEntries(fd);

  if (kind === 'category_matrix') {
    if (target?.classList?.contains('cat-radio')) {
      saveCategoryValue(form, target.dataset.catId, Number(target.value));
      return;
    }
    status.textContent = 'Guardando nota…';
    status.classList.remove('err');
    debounceSave(`cat_note_${form.dataset.territory}`, 600, async () => {
      try {
        for (const [k, v] of Object.entries(p).filter(([key]) => key.startsWith('cat_'))) {
          await rpc('portal_save_technical_input', {
            p_territory: form.dataset.territory,
            p_kind: 'category',
            p_data: { category_id: k.slice(4), score: Number(v), justification: p.justification || '' }
          });
        }
        status.textContent = 'Nota guardada automáticamente.';
      } catch (e) { status.textContent = 'Error: ' + e.message; status.classList.add('err'); }
    });
  }

  if (kind === 'trend') {
    if (p.score === undefined) { status.textContent = 'Selecciona un nivel 0–3.'; return; }
    status.textContent = 'Guardando…'; status.classList.remove('err');
    debounceSave(`trend_${form.dataset.trend}_${form.dataset.territory}`, 400, async () => {
      try {
        const res = await rpc('trend_save', { p_trend: form.dataset.trend, p_territory: form.dataset.territory, p_revision: Number(form.dataset.revision), p_score: Number(p.score), p_note: p.note || '', p_publish: false });
        form.dataset.revision = res.revision;
        status.textContent = 'Guardado automáticamente.';
      } catch (e) { status.textContent = 'Error: ' + e.message; status.classList.add('err'); }
    });
  }

  if (kind === 'mitigation') {
    if (p.score === undefined) { status.textContent = 'Selecciona un nivel (0–5).'; return; }
    status.textContent = 'Guardando…'; status.classList.remove('err');
    debounceSave(`mit_${form.dataset.risk}`, 400, async () => {
      try {
        await rpc('portal_save_technical_input', { p_territory: form.dataset.territory, p_kind: 'mitigation', p_data: { risk_id: form.dataset.risk, score: Number(p.score), mechanism: p.mechanism || '', justification: p.justification || '' } });
        status.textContent = 'Guardado automáticamente.';
      } catch (e) { status.textContent = 'Error: ' + e.message; status.classList.add('err'); }
    });
  }

  if (kind === 'application') {
    if (!p.title?.trim()) { status.textContent = 'Indica un título para la aplicación.'; return; }
    status.textContent = 'Guardando…'; status.classList.remove('err');
    debounceSave(`app_${form.dataset.app}`, 500, async () => {
      try {
        await rpc('portal_save_technical_input', { p_territory: form.dataset.territory, p_kind: 'application', p_data: { id: form.dataset.app, category_id: p.category_id, title: p.title, mechanism_id: p.mechanism_id, justification: p.justification || '' } });
        status.textContent = 'Guardado automáticamente.';
      } catch (e) { status.textContent = 'Error: ' + e.message; status.classList.add('err'); }
    });
  }

  if (kind === 'strategic') {
    const scoreVal = p.score ? Number(p.score) : null;
    status.textContent = 'Guardando…'; status.classList.remove('err');
    debounceSave(`strat_${form.dataset.eval}`, 450, async () => {
      try {
        const res = await rpc('save_strategic_evaluation', {
          p_evaluation_id: form.dataset.eval,
          p_expected_revision: Number(form.dataset.revision),
          p_score: scoreVal,
          p_justification: p.justification || '',
          p_complete: scoreVal !== null
        });
        form.dataset.revision = res.evaluation.revision;
        status.textContent = scoreVal !== null ? 'Guardado y completado automáticamente.' : 'Guardado automáticamente.';
      } catch (e) { status.textContent = 'Error: ' + e.message; status.classList.add('err'); }
    });
  }
}

// Allow clicking an already-checked category radio to uncheck it (back to unassessed)
document.addEventListener('pointerdown', e => {
  if (e.target.classList?.contains('cat-radio')) {
    e.target.dataset.wasChecked = e.target.checked ? '1' : '0';
  }
});
document.addEventListener('click', e => {
  if (e.target.classList?.contains('cat-radio') && e.target.dataset.wasChecked === '1') {
    e.target.checked = false;
    e.target.dataset.wasChecked = '0';
    const form = e.target.closest('form[data-autosave="category_matrix"]');
    if (form) saveCategoryValue(form, e.target.dataset.catId, null);
    return;
  }
});

document.addEventListener('change', e => {
  if (e.target.id === 'toggle-all-territories') {
    const form = e.target.closest('form');
    form?.querySelectorAll('input[name="territory"]').forEach(cb => { cb.checked = e.target.checked; });
    return;
  }
  if (e.target.id === 'modal-cargo') {
    const form = e.target.closest('form');
    const selectAll = e.target.value === 'Director de Técnica' || e.target.value === 'DIENN';
    if (selectAll && form) {
      form.querySelectorAll('input[name="territory"]').forEach(cb => { cb.checked = true; });
      const masterCb = $('toggle-all-territories');
      if (masterCb) masterCb.checked = true;
    }
    return;
  }
  const f = e.target.closest('form[data-autosave]');
  if (f) triggerAutosave(f, e.target);
  if (e.target.closest('#weights-form')) {
    const { sum } = readWeightsForm();
    const el = $('weights-total');
    if (el) { el.textContent = `${sum.toFixed(2)}% ${sum === 100 ? '✓' : `(dif: ${(sum - 100).toFixed(2)}%)`}`; el.style.color = sum === 100 ? '#00C8EB' : '#E06C75'; }
  }
});

document.addEventListener('input', e => {
  const f = e.target.closest('form[data-autosave]');
  if (f && (e.target.tagName === 'TEXTAREA' || e.target.type === 'text')) triggerAutosave(f, e.target);
});

document.addEventListener('click', e => {
  const b = e.target.closest('button, g[data-open]');
  if (!b) return;
  if (b.dataset.archiveTerritory) {
    openArchiveModal(b.dataset.archiveTerritory, b.dataset.archiveTitle || b.dataset.archiveTerritory);
    return;
  }
  if (b.dataset.restoreTerritory) {
    if (!confirm('¿Restaurar esta ficha para que vuelva a estar activa en la plataforma?')) return;
    safe(async () => {
      await rpc('portal_restore_territory', { p_territory: b.dataset.restoreTerritory });
      await refresh();
      await render();
      $('msg').textContent = 'Ficha restaurada.';
    });
    return;
  }
  if (b.dataset.resetTerritory) {
    openResetModal(b.dataset.resetTerritory, b.dataset.resetTitle || b.dataset.resetTerritory);
    return;
  }
  if (b.dataset.clearCat) {
    const form = b.closest('form[data-autosave="category_matrix"]');
    if (form) {
      form.querySelectorAll(`input[name="cat_${CSS.escape(b.dataset.clearCat)}"]`).forEach(r => { r.checked = false; });
      saveCategoryValue(form, b.dataset.clearCat, null);
    }
    return;
  }
  if (b.id === 'close-modal') { $('modal').close(); return; }
  if (b.id === 'btn-new-user') { openUserModal(null); return; }
  if (b.id === 'btn-new-territory') { openNewTerritoryModal(); return; }
  if (b.dataset.editUser) { openUserModal(arr(c.members).find(m => m.member_id === b.dataset.editUser)); return; }
  if (b.dataset.tab) { tab = b.dataset.tab; id = null; view = 'home'; simResult = null; safe(render); return; }
  if (b.dataset.view) { view = b.dataset.view; id = null; safe(render); return; }
  if (b.dataset.open) { tab = 'Fichas'; id = b.dataset.open; stage = 0; criterionIndex = 0; openDossierField = null; safe(render); return; }
  if (b.hasAttribute('data-back')) { id = null; view = 'list'; safe(render); return; }
  if (b.dataset.stage !== undefined) { stage = Number(b.dataset.stage); safe(render); return; }
  if (b.dataset.stageStep) { stage += Number(b.dataset.stageStep); safe(render); return; }
  if (b.dataset.s2tab) { stage2Tab = b.dataset.s2tab; safe(render); return; }
  if (b.dataset.cat) { catId = b.dataset.cat; safe(render); return; }
  if (b.dataset.crit) { criterionIndex += Number(b.dataset.crit); safe(render); return; }
  if (b.dataset.cell) { cell = b.dataset.cell.split('|'); safe(render); return; }
  if (b.hasAttribute('data-collapse')) { cell = null; safe(render); return; }
  if (b.dataset.editField) { openDossierField = openDossierField === b.dataset.editField ? null : b.dataset.editField; safe(render); return; }
  if (b.dataset.reviewHome) { reviewArea = b.dataset.reviewHome; tab = 'Validaciones con terceros'; id = null; activeReviewId = null; safe(render); return; }
  if (b.dataset.area) { reviewArea = b.dataset.area; activeReviewId = null; safe(render); return; }
  if (b.dataset.review) { activeReviewId = b.dataset.review; safe(render); return; }

  if (b.dataset.selectScenario) {
    safe(async () => { await rpc('portal_select_scenario', { p_territory: id, p_scenario: b.dataset.selectScenario, p_reason: 'Selección de escenario' }); await refresh(); await render(); });
  }
  if (b.id === 'btn-publish-trends') {
    if (!confirm('¿Publicar todas las tendencias revisadas para habilitar el cálculo oficial?')) return;
    safe(async () => { await rpc('trend_publish_all', { p_reason: 'Publicación global DIENN' }); await refresh(); await render(); });
  }
  if (b.dataset.ai === 'trend_prescore') {
    const key = `trend_${b.dataset.trend}_${b.dataset.territory}`;
    b.disabled = true;
    safe(async () => {
      try {
        const res = await callEdge('dienn-ai-engine', { action: 'trend_prescore', trend_id: b.dataset.trend, territory_id: b.dataset.territory });
        const prop = res.proposal || res.cross;
        aiOutput[key] = `Propuesta IA (no guardada): Score ${prop?.score ?? prop?.original_score}/3 — ${prop?.analysis || prop?.original_analysis}`;
      } catch (err) {
        aiOutput[key] = `IA no disponible (${err.message}). Puedes continuar la evaluación manual.`;
      }
      await render();
    });
  }
  if (b.id === 'btn-reset-weights') { simResult = null; safe(render); }
  if (b.id === 'btn-save-draft') {
    safe(async () => {
      const d = readWeightsForm();
      if (d.sum !== 100) throw Error('La suma exacta debe ser 100.00%.');
      await rpc('model_weights_save_draft', { p_id: d.id, p_revision: d.revision, p_weights: d.weights, p_reason: d.reason, p_c_level_ref: d.c_level_ref });
      await render(); $('msg').textContent = 'Borrador guardado.';
    });
  }
  if (b.id === 'btn-sim-weights') {
    safe(async () => {
      const d = readWeightsForm();
      if (d.sum !== 100) throw Error('La suma exacta debe ser 100.00% para simular.');
      simResult = await rpc('model_weights_simulate', { p_import: period, p_weights: d.weights });
      await render();
    });
  }
  if (b.id === 'btn-activate-weights') {
    if (!confirm('¿Activar esta configuración de pesos como versión oficial para toda la plataforma?')) return;
    safe(async () => {
      const d = readWeightsForm();
      await rpc('model_weights_activate', { p_id: d.id, p_revision: d.revision, p_reason: d.reason, p_c_level_ref: d.c_level_ref });
      simResult = null; await refresh(); await render(); $('msg').textContent = 'Nueva versión activada oficialmente.';
    });
  }
  if (b.dataset.restoreVer) {
    if (!confirm('¿Restaurar esta versión de ponderaciones como versión oficial?')) return;
    safe(async () => { await rpc('model_weights_restore', { p_source_id: b.dataset.restoreVer, p_reason: '' }); simResult = null; await refresh(); await render(); $('msg').textContent = 'Versión restaurada.'; });
  }
});

document.addEventListener('submit', e => {
  const f = e.target;
  if (f.id === 'new-territory-form') {
    e.preventDefault();
    const fd = new FormData(f);
    const btn = f.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    safe(async () => {
      try {
        const res = await rpc('portal_create_territory', {
          p_title: fd.get('title'),
          p_scientific_family: fd.get('scientific_family'),
          p_subtitle: fd.get('subtitle'),
          p_ambition: fd.get('ambition')
        });
        $('modal').close();
        await refresh();
        tab = 'Fichas';
        id = res.territory_id;
        stage = 0;
        await render();
        $('msg').textContent = 'Ficha creada: ' + (res.title || res.territory_id);
      } catch (err) {
        const mm = $('modal-msg');
        if (mm) mm.textContent = err.message;
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    return;
  }

  if (f.id === 'archive-territory-form') {
    e.preventDefault();
    const fd = new FormData(f);
    const tid = f.dataset.territory;
    const btn = f.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    safe(async () => {
      try {
        await rpc('portal_archive_territory', { p_territory: tid, p_reason: fd.get('reason') || '' });
        $('modal').close();
        id = null;
        view = 'list';
        await refresh();
        await render();
        $('msg').textContent = 'Ficha archivada. Ya no aparece en la plataforma ni en asignaciones.';
      } catch (err) {
        const mm = $('modal-msg');
        if (mm) mm.textContent = err.message;
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    return;
  }

  if (f.id === 'reset-territory-form') {
    e.preventDefault();
    const fd = new FormData(f);
    const tid = f.dataset.territory;
    const resetTrends = fd.has('reset_trends');
    const btn = f.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    safe(async () => {
      try {
        await rpc('portal_reset_territory_responses', { p_territory: tid, p_reset_trends: resetTrends });
        $('modal').close();
        await refresh();
        await render();
        $('msg').textContent = 'Respuestas de la ficha reiniciadas correctamente.';
      } catch (err) {
        const mm = $('modal-msg');
        if (mm) mm.textContent = err.message;
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    return;
  }

  if (f.id === 'user-modal-form') {
    e.preventDefault();
    const fd = new FormData(f);
    const memberId = f.dataset.member;
    const selected = fd.getAll('territory');
    safe(async () => {
      if (memberId) {
        for (const z of arr(w.territories)) {
          const old = arr(c.assignments).find(a => a.territory_id === z.territory_id && a.assignment_role === 'owner')?.member_id || null;
          const next = selected.includes(z.territory_id) ? memberId : old === memberId ? null : old;
          if (next !== old) await rpc('reassign_territory_owner', { p_territory_id: z.territory_id, p_new_member_id: next, p_expected_owner_id: old, p_reason: 'Edición desde modal Usuarios' });
        }
        $('modal').close(); await refresh(); await render(); $('msg').textContent = 'Asignaciones actualizadas.';
      } else {
        try {
          await callEdge('team-admin', { action: 'create_user', full_name: fd.get('full_name'), email: fd.get('email'), cargo: fd.get('cargo'), temp_password: fd.get('temp_password'), territories: selected });
          $('modal').close(); await refresh(); await render(); $('msg').textContent = 'Usuario creado.';
        } catch (err) {
          $('modal-msg').textContent = `Alta en servidor pendiente de configurar en Edge Function team-admin (${err.message}).`;
        }
      }
    });
    return;
  }

  if (!f.dataset.kind) return;
  e.preventDefault();
  const btn = f.querySelector('button[type="submit"], button:not([type])');
  if (btn) btn.disabled = true;
  safe(async () => {
    try {
      const fd = new FormData(f), p = Object.fromEntries(fd), k = f.dataset.kind;
      if (k === 'dossier_save') {
        await rpc('portal_save_dossier_field', { p_territory: id, p_field: p.field_id, p_previous: p.previous, p_content: p.content, p_reason: p.reason || '' });
        openDossierField = null;
      } else if (k === 'risk') {
        await rpc('portal_save_risk', { p_territory: id, p_data: { ...p, probability: Number(p.probability), severity: Number(p.severity) } });
      } else if (k === 'application_new') {
        await rpc('portal_save_technical_input', { p_territory: id, p_kind: 'application', p_data: p });
      } else if (k === 'scenario') {
        const assumptions = {};
        for (const key of Object.keys(p)) if (key.startsWith('assumption_')) { assumptions[key.slice(11)] = Number(p[key]); delete p[key]; }
        await rpc('portal_save_technical_input', { p_territory: id, p_kind: 'scenario', p_data: { ...p, assumptions } });
      } else if (k === 'third_review') {
        await rpc('portal_save_third_party_review', {
          p_risk: p.risk, p_expected: p.expected || null, p_status: p.review_status, p_notes: p.notes,
          p_probability: p.probability ? Number(p.probability) : null,
          p_severity: p.severity ? Number(p.severity) : null,
          p_horizon: p.horizon || null, p_confidence: p.confidence || null, p_description: p.description || null
        });
        activeReviewId = null;
      }
      await refresh(); await render(); $('msg').textContent = 'Operación completada.';
    } finally {
      if (btn) btn.disabled = false;
    }
  });
});

$('form').onsubmit = async e => {
  e.preventDefault();
  $('status').textContent = 'Verificando…';
  try {
    const { error } = await client.auth.signInWithPassword({ email: $('email').value, password: $('password').value });
    if (error) throw error;
    await refresh();
    $('password').value = '';
    $('login').hidden = true;
    $('workspace').hidden = false;
    await render();
  } catch (err) {
    $('status').textContent = err.message;
    $('login').hidden = false;
    $('workspace').hidden = true;
    await client.auth.signOut();
  }
};
$('logout').onclick = async () => { await client.auth.signOut(); location.reload(); };
