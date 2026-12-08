/**
 * Builds the manuscript diagrams as SVG (docs/diagrams/*.svg). No dependencies:
 *   bun docs/diagrams/build-diagrams.js
 * Every label describes the implemented system (see CLAUDE.md and docs/evidence).
 */
import { writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = dirname(fileURLToPath(import.meta.url))
const FONT = 'Segoe UI, Arial, Helvetica, sans-serif'
const MONO = 'Consolas, Menlo, monospace'
const INK = '#1F2937'
const MUTED = '#4B5563'
const LINE = '#374151'
const C = {
  client: { fill: '#EAF2FB', stroke: '#2F6DB5' },
  supa: { fill: '#EAF6EF', stroke: '#2F855A' },
  ext: { fill: '#FDF1E7', stroke: '#C05621' },
  script: { fill: '#F3F4F6', stroke: '#6B7280' },
  white: { fill: '#FFFFFF', stroke: '#6B7280' },
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const rect = (x, y, w, h, { fill = '#fff', stroke = '#6B7280', dash = '', sw = 1.3, rx = 6 } = {}) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`
// halo: a white outline behind the glyphs, so a line passing underneath stays readable.
const text = (x, y, s, { size = 12, weight = 400, anchor = 'start', color = INK, mono = false, italic = false, spacing = 0, halo = false } = {}) =>
  `<text x="${x}" y="${y}" font-family="${mono ? MONO : FONT}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}"${italic ? ' font-style="italic"' : ''}${spacing ? ` letter-spacing="${spacing}"` : ''}${halo ? ' stroke="#fff" stroke-width="5" stroke-linejoin="round" paint-order="stroke"' : ''}>${esc(s)}</text>`
const lines = (x, y, arr, opts = {}) => arr.map((s, i) => text(x, y + i * (opts.lh ?? 16), s, opts)).join('')
const arrow = (d, { dash = false, both = false, color = LINE, sw = 1.6 } = {}) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}"${dash ? ' stroke-dasharray="6 4"' : ''} marker-end="url(#ah)"${both ? ' marker-start="url(#ahs)"' : ''}/>`
const label = (x, y, s) => text(x, y, s.toUpperCase(), { size: 11, weight: 700, color: MUTED, spacing: 0.6 })
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs>
  <marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${LINE}"/></marker>
  <marker id="ahs" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M10,0 L0,5 L10,10 z" fill="${LINE}"/></marker>
  <marker id="gen" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" orient="auto"><path d="M0,0 L12,6 L0,12 z" fill="#fff" stroke="${LINE}" stroke-width="1.2"/></marker>
</defs>
<rect width="100%" height="100%" fill="#fff"/>
${body}
</svg>`
// A titled box: bold first line, smaller lines below.
const card = (x, y, w, h, title, body, color = C.white, { mono = false, size = 11.5 } = {}) =>
  rect(x, y, w, h, { fill: '#fff', stroke: color.stroke }) +
  text(x + 12, y + 22, title, { size: 13, weight: 700 }) +
  lines(x + 12, y + 41, body, { size, color: MUTED, mono, lh: 16 })

// ---------------------------------------------------------------- 1. architecture
function architecture() {
  const W = 1200
  const H = 1020
  let b = ''
  // Client
  b += rect(20, 20, 1160, 170, C.client) + label(36, 42, 'Client · web browser — Vue 3 single-page application')
  const cl = [
    ['Views', ['Dashboard, Incidents,', 'Hotspot Map,', 'Investigations,', 'Persons, Admin']],
    ['Router guard', ['Signed out → sign in', 'No role → pending', 'Page not in role →', 'no access (fails closed)']],
    ['Pinia stores', ['Requests via supabase-js', 'Shared filters', 'snake_case → camelCase']],
    ['Leaflet map', ['Incident points', 'KDE heatmap (canvas)', 'Patrol zones, Knox links', 'OpenStreetMap basemap']],
    ['Knox Web Worker', ['Permutation test,', '99 seeded iterations,', 'on points from PostGIS']],
    ['Charts · Ask AI panel', ['Hand-built SVG charts', 'P-tokens → names', '[blotter] → incident link']],
  ]
  cl.forEach(([t, body], i) => (b += card(36 + i * 188, 56, 178, 120, t, body, C.client)))

  // Supabase
  b += rect(20, 250, 880, 470, C.supa) + label(160, 272, 'Supabase · managed backend (ap-southeast-1, Singapore)')
  b += card(36, 290, 180, 120, 'PostgREST API', ['Tables and RPC', 'functions', 'Row Level Security:', 'can_access(page)'], C.supa)
  b += card(36, 430, 180, 90, 'Supabase Auth', ['Email + password', 'Sessions (JWT)'], C.supa)
  b += card(36, 540, 180, 160, 'Access rules (SQL)', ['Role → allowed pages', 'No role → no rows', 'Authorship by trigger', 'Case events audited', 'Service role: scripts'], C.supa)
  // PostgreSQL
  b += rect(256, 290, 384, 410, { fill: '#fff', stroke: C.supa.stroke }) + text(272, 314, 'PostgreSQL database', { size: 14, weight: 700 })
  ;[['PostGIS', 'spatial · UTM 51N'], ['pgvector', 'vectors · HNSW'], ['pg_trgm', 'name similarity']].forEach(([t, s], i) => {
    const x = 272 + i * 120
    b += rect(x, 326, 112, 46, { fill: C.supa.fill, stroke: C.supa.stroke, rx: 8 }) + text(x + 56, 345, t, { size: 12.5, weight: 700, anchor: 'middle' }) + text(x + 56, 362, s, { size: 10.5, color: MUTED, anchor: 'middle' })
  })
  b += rect(272, 386, 352, 152, { fill: '#FAFAFA', stroke: '#D1D5DB' }) + text(284, 406, 'Tables', { size: 12.5, weight: 700 })
  b += lines(284, 426, ['incidents (geom, embedding, coord_flag,', '  committed_at)', 'roles · profiles', 'investigations · case links · case notes', 'persons · incident_persons · person_pairs', 'person_events · ai_requests (audit)'], { size: 11.5, color: MUTED, lh: 17 })
  b += rect(272, 550, 352, 138, { fill: '#FAFAFA', stroke: '#D1D5DB' }) + text(284, 570, 'SQL functions (called as RPC)', { size: 12.5, weight: 700 })
  b += lines(284, 589, ['incidents_dashboard · incidents_kde_grid', 'incidents_patrol_zones', 'incidents_analysis_points', 'similar_incidents · match_incidents', 'persons_search · person_detail', 'person_match_candidates · admin_update_user'], { size: 10.5, color: MUTED, mono: true, lh: 16 })
  // Edge Functions
  b += rect(660, 290, 224, 410, { fill: C.supa.fill, stroke: C.supa.stroke, dash: '5 3' }) + label(672, 310, 'Edge Functions (Deno)')
  b += card(676, 326, 192, 178, 'case-assistant', ['Tool-calling loop,', 'up to 5 rounds', '7 lookup tools run as', 'the signed-in user (RLS)', 'Names → P-tokens', 'before Groq', 'Logs to ai_requests'], C.supa)
  b += card(676, 520, 192, 164, 'embed-incidents', ['Supabase gte-small', '(384 dimensions)', 'offense + modus +', 'narrative', 'Service role only;', 'text stays in Supabase'], C.supa)

  // External
  b += rect(920, 250, 260, 470, C.ext) + label(936, 272, 'External services')
  b += card(936, 290, 228, 80, 'OpenStreetMap', ['Basemap tiles for Leaflet'], C.ext)
  b += card(936, 400, 228, 164, 'Groq API', ['openai/gpt-oss-120b', 'fallback: openai/gpt-oss-20b', '(on rate limit)', 'Receives masked text only'], C.ext)

  // Scripts
  b += rect(20, 760, 1160, 210, C.script) + label(36, 958, 'Server-side scripts · Bun + service-role key (never shipped to the browser)')
  b += card(36, 790, 170, 140, 'PNP Station 4 data', ['8 Focus Crimes exports', 'CY 2023–2025, .xlsx', '(kept off Git)'], C.script)
  b += card(236, 790, 180, 140, 'ingest.js', ['Map columns, clean', 'Skip duplicates', '(blotter + offense)', 'Refresh coord flags'], C.script)
  b += card(446, 790, 180, 140, 'build-persons.js', ['Parse suspect / victim', 'text → persons index', 'Similar-name pairs'], C.script)
  b += card(676, 790, 180, 140, 'embed-incidents.js', ['Calls the function', 'until every narrative', 'is embedded'], C.script)
  b += card(896, 790, 268, 140, 'Accounts and evaluation', ['create-user.js', 'system-tests.js', 'ai-eval.js'], C.script, { mono: true })

  // Arrows
  b += arrow('M126,190 V288', { both: true }) + text(134, 226, 'queries and RPCs · anon key + user JWT', { size: 11.5, color: MUTED })
  b += arrow('M28,190 V475 H34', { both: true }) + text(34, 210, 'sign in', { size: 11.5, color: MUTED })
  b += arrow('M852,190 V324', { both: true }) + text(844, 226, 'Ask AI: question + JWT', { size: 11.5, color: MUTED, anchor: 'end' })
  b += arrow('M1150,190 V288') + text(1142, 226, 'map tiles', { size: 11.5, color: MUTED, anchor: 'end' })
  b += arrow('M218,350 H254', { both: true })
  b += arrow('M674,415 H642', { both: true })
  b += arrow('M674,600 H642', { both: true })
  b += arrow('M870,480 H934', { both: true })
  b += arrow('M208,860 H234', { dash: true }) + arrow('M418,860 H444', { dash: true }) + arrow('M628,860 H674', { dash: true })
  b += arrow('M326,788 V702', { dash: true }) + arrow('M536,788 V702', { dash: true }) + arrow('M766,788 V686', { dash: true })
  b += text(334, 744, 'service role', { size: 11, color: MUTED }) + text(544, 744, 'service role', { size: 11, color: MUTED }) + text(774, 744, 'service role', { size: 11, color: MUTED })

  // Legend
  b += `<line x1="36" y1="996" x2="76" y2="996" stroke="${LINE}" stroke-width="1.6" marker-end="url(#ah)"/>` + text(84, 1000, 'request / response as the signed-in user (RLS applies)', { size: 11.5, color: MUTED })
  b += `<line x1="470" y1="996" x2="510" y2="996" stroke="${LINE}" stroke-width="1.6" stroke-dasharray="6 4" marker-end="url(#ah)"/>` + text(518, 1000, 'server-side script with the service-role key', { size: 11.5, color: MUTED })
  return svg(W, H, b)
}

// ---------------------------------------------------------------- 2. data preparation
function dataPrep() {
  const W = 1000
  const H = 980
  let b = ''
  const step = (y, h, title, body, badge, color = C.white) => {
    let s = rect(150, y, 700, h, { fill: '#fff', stroke: color.stroke }) + text(170, y + 24, title, { size: 14, weight: 700 }) + lines(170, y + 45, body, { size: 12, color: MUTED, lh: 17 })
    if (badge) {
      const bw = badge.length * 7 + 22
      s += rect(850 - bw - 12, y + 10, bw, 24, { fill: color.fill ?? '#EEF2F7', stroke: color.stroke, rx: 12 }) + text(850 - 12 - bw / 2, y + 26, badge, { size: 11.5, weight: 700, anchor: 'middle' })
    }
    return s
  }
  b += step(20, 84, 'Source: PNP Butuan City Police Station 4', ['"8 Focus Crimes" Excel exports · 3 files (CY 2023, 2024, 2025) · ~92 columns each'], '1,630 rows', C.ext)
  b += step(134, 110, 'ingest.js: map and clean', ['24 relevant columns mapped (export headers → snake_case)', 'Dates, times, timestamps as Asia/Manila (+08:00); latitude / longitude as numbers', 'Duplicates skipped: same blotter number + offense (ON CONFLICT DO NOTHING)'], '1,628 incident rows', C.script)
  b += step(274, 84, 'Database triggers', ['geom = PostGIS point from latitude / longitude (EPSG:4326)', 'committed_at = date + time committed, Asia/Manila'], null, C.supa)
  b += step(388, 110, 'refresh_coord_flags(): coordinate quality', ['missing = no coordinates · stacked = exact point shared by 10+ rows (a default pin)', 'Flagged rows stay in the tables, dashboard and search; they are left out of maps', 'Locations are never estimated or filled in'], '55 flagged · 1,573 mappable', C.supa)

  b += rect(40, 548, 440, 176, { fill: '#fff', stroke: C.script.stroke }) + text(58, 572, 'build-persons.js: persons index', { size: 14, weight: 700 })
  b += lines(58, 594, ['Parse suspect / victim text: NAME (age/sex/status/…)', 'Placeholders never linked (UNIDENTIFIED,', '  NAME WITHHELD, JOHN DOE…)', 'Auto-link only: same name + sex, birth year ±3', 'Similar names → review queue (investigator decides)'], { size: 12, color: MUTED, lh: 17 })
  b += rect(58, 690, 404, 24, { fill: C.script.fill, stroke: C.script.stroke, rx: 12 }) + text(260, 706, '3,640 mentions · 2,809 persons · 100 pairs to review', { size: 11.5, weight: 700, anchor: 'middle' })
  b += rect(520, 548, 440, 176, { fill: '#fff', stroke: C.supa.stroke }) + text(538, 572, 'embed-incidents: narrative embeddings', { size: 14, weight: 700 })
  b += lines(538, 594, ['Supabase gte-small model, 384 dimensions', 'Input: offense + modus + narrative (first 2,000 chars)', 'Stored in incidents.embedding (pgvector, HNSW cosine)', 'Runs inside Supabase; no external service'], { size: 12, color: MUTED, lh: 17 })
  b += rect(538, 690, 404, 24, { fill: C.supa.fill, stroke: C.supa.stroke, rx: 12 }) + text(740, 706, '1,628 narratives embedded', { size: 11.5, weight: 700, anchor: 'middle' })

  b += rect(40, 774, 920, 186, C.client) + label(56, 950, 'Used by the application')
  const use = [
    ['Persons index', ['Search, person record,', 'possible matches']],
    ['Dashboard · Incidents', ['All 1,628 rows', 'CCE / CSE, trends, search']],
    ['KDE · Patrol zones', ['Mappable points only', 'distances in UTM 51N']],
    ['Knox test', ['One point per blotter', 'crimes only (526 events)']],
    ['Similar incidents', ['and the case assistant', '(semantic search)']],
  ]
  use.forEach(([t, body], i) => (b += card(52 + i * 182, 810, 172, 116, t, body, C.client)))

  b += arrow('M500,104 V132') + arrow('M500,244 V272') + arrow('M500,358 V386')
  b += arrow('M300,498 V546') + arrow('M700,498 V546') + arrow('M500,498 V772')
  b += text(508, 760, 'incident rows, flags applied', { size: 11, color: MUTED })
  b += arrow('M138,724 V808') + arrow('M866,724 V808')
  return svg(W, H, b)
}

// ---------------------------------------------------------------- 3. case-assistant sequence
function assistant() {
  const W = 1120
  const H = 860
  const X = { b: 140, ef: 430, db: 720, g: 990 }
  let b = ''
  const head = (x, t, s, col) => rect(x - 110, 20, 220, 58, { fill: col.fill, stroke: col.stroke }) + text(x, 44, t, { size: 14, weight: 700, anchor: 'middle' }) + text(x, 63, s, { size: 11.5, color: MUTED, anchor: 'middle' })
  b += head(X.b, "Investigator's browser", 'Ask AI panel', C.client)
  b += head(X.ef, 'case-assistant', 'Supabase Edge Function', C.supa)
  b += head(X.db, 'Supabase database', 'queries run as the user (RLS)', C.supa)
  b += head(X.g, 'Groq API', 'openai/gpt-oss-120b', C.ext)
  for (const x of Object.values(X)) b += `<line x1="${x}" y1="78" x2="${x}" y2="${H - 50}" stroke="#9CA3AF" stroke-width="1.2" stroke-dasharray="5 4"/>`
  // Loop frame
  b += rect(400, 312, 620, 262, { fill: 'none', stroke: '#9CA3AF', dash: '' }) + rect(400, 312, 170, 22, { fill: '#F3F4F6', stroke: '#9CA3AF', rx: 0 }) + text(410, 328, 'loop · up to 5 rounds', { size: 11.5, weight: 700, color: MUTED })
  const msg = (y, from, to, lab, { ret = false } = {}) => {
    const x1 = X[from]
    const x2 = X[to]
    const dir = x2 > x1 ? 1 : -1
    const ls = Array.isArray(lab) ? lab : [lab]
    return arrow(`M${x1},${y} H${x2 - dir * 2}`, { dash: ret }) + ls.map((s, i) => text((x1 + x2) / 2, y - 8 - (ls.length - 1 - i) * 15, s, { size: 11.5, anchor: 'middle', halo: true })).join('')
  }
  const self = (y, at, ls) => arrow(`M${X[at]},${y - 10} H${X[at] + 36} V${y + 10} H${X[at] + 3}`) + ls.map((s, i) => text(X[at] + 44, y - 2 + i * 15, s, { size: 11.5, halo: true })).join('')
  b += msg(130, 'b', 'ef', ['1  question, case id, earlier turns (tokens, no names)', '+ the user’s JWT'])
  b += msg(185, 'ef', 'db', '2  can_access(/investigations), can_access(/persons)')
  b += msg(222, 'db', 'ef', 'allowed tools', { ret: true })
  b += msg(282, 'ef', 'g', '3  rules + question + tool definitions')
  b += msg(366, 'g', 'ef', '4  tool call, e.g. search_incidents / get_case', { ret: true })
  b += msg(410, 'ef', 'db', '5  run the tool as the user (RLS)')
  b += msg(446, 'db', 'ef', '6  rows', { ret: true })
  b += self(492, 'ef', ['7  names → P-tokens', '   cap result at 4,000 chars'])
  b += msg(552, 'ef', 'g', '8  masked tool result')
  b += msg(624, 'g', 'ef', ['9  answer with [blotter] citations', '(after 5 rounds: one final turn with no tools)'], { ret: true })
  b += msg(680, 'ef', 'db', '10  log question, answer, tools, model, tokens → ai_requests')
  b += msg(740, 'ef', 'b', ['11  answer, model, tools used,', 'token → name map (persons users only)'], { ret: true })
  b += self(786, 'b', ['12  P-tokens shown as names · [blotter] opens the incident', '     the investigator checks the answer against the records'])
  b += text(20, H - 20, 'Only masked text reaches Groq. Names of people on the returned incidents are replaced; surname-only mentions are not caught (a stated limitation).', { size: 11, color: MUTED, italic: true })
  return svg(W, H, b)
}

// ---------------------------------------------------------------- 4. use cases
function useCases() {
  const W = 1020
  const BX = 250
  const BW = 520
  const CX = BX + BW / 2
  const RX = 178
  const RY = 19
  const pk = [
    { name: 'Access', actor: 'officer', items: ['Sign in / sign out', { t: 'Request access (when enabled)', right: 'applicant' }] },
    { name: 'Dashboard', actor: 'officer', items: ['View KPIs, CCE / CSE and trends', 'Filter by year and category'] },
    { name: 'Hotspot map', actor: 'officer', items: ['View incident points', 'View KDE heatmap', 'Run Knox near-repeat test', 'View priority patrol zones'] },
    { name: 'Incidents', actor: 'analyst', items: ['Search and filter incidents', 'View incident detail and people named', 'View similar incidents'] },
    { name: 'Investigations', actor: 'investigator', items: ['Open and update cases', 'Link incidents to a case', 'Add case notes (audit trail)', { t: 'Ask the case assistant', right: 'groq' }] },
    { name: 'Persons', actor: 'investigator', items: ['Search the persons index', 'View a person record', 'Review possible matches'] },
    { name: 'Administration', actor: 'admin', items: ['Approve users and assign roles', 'Manage roles and page access'] },
  ]
  let y = 70
  const ovals = []
  let body = ''
  for (const p of pk) {
    const top = y
    const h = 32 + p.items.length * 48
    body += rect(BX + 18, top, BW - 36, h, { fill: '#FAFAFA', stroke: '#9CA3AF', dash: '5 3' }) + text(BX + 30, top + 19, p.name, { size: 12, weight: 700, color: MUTED })
    p.items.forEach((it, i) => {
      const t = typeof it === 'string' ? it : it.t
      const cy = top + 32 + i * 48 + 20
      body += `<ellipse cx="${CX}" cy="${cy}" rx="${RX}" ry="${RY}" fill="#fff" stroke="${C.client.stroke}" stroke-width="1.3"/>` + text(CX, cy + 4.5, t, { size: 12.5, anchor: 'middle' })
      ovals.push({ cy, actor: p.actor, right: typeof it === 'string' ? null : it.right })
    })
    y = top + h + 14
  }
  const H = y + 120
  const span = (a) => {
    const ys = ovals.filter((o) => o.actor === a).map((o) => o.cy)
    return (Math.min(...ys) + Math.max(...ys)) / 2
  }
  const AX = 110
  const actors = { officer: span('officer'), analyst: span('analyst'), investigator: span('investigator'), admin: span('admin') }
  const names = { officer: 'Officer', analyst: 'Analyst', investigator: 'Investigator', admin: 'Administrator' }
  const stick = (x, cy, name) =>
    `<g stroke="${INK}" stroke-width="1.6" fill="none"><circle cx="${x}" cy="${cy - 34}" r="11" fill="#fff"/><line x1="${x}" y1="${cy - 23}" x2="${x}" y2="${cy + 6}"/><line x1="${x - 17}" y1="${cy - 12}" x2="${x + 17}" y2="${cy - 12}"/><line x1="${x}" y1="${cy + 6}" x2="${x - 14}" y2="${cy + 30}"/><line x1="${x}" y1="${cy + 6}" x2="${x + 14}" y2="${cy + 30}"/></g>` +
    text(x, cy + 50, name, { size: 13, weight: 700, anchor: 'middle' })
  let b = rect(BX, 20, BW, H - 140, { fill: '#fff', stroke: INK, sw: 1.5, rx: 4 }) + text(BX + BW / 2, 46, 'Crime Mapper', { size: 15, weight: 700, anchor: 'middle' })
  // associations first (under the ovals)
  let assoc = ''
  for (const o of ovals) assoc += `<line x1="${AX + 22}" y1="${actors[o.actor] - 10}" x2="${CX - RX}" y2="${o.cy}" stroke="${LINE}" stroke-width="1.1"/>`
  b += assoc + body
  for (const [k, cy] of Object.entries(actors)) b += stick(AX, cy, names[k])
  // generalization: analyst → officer, investigator → analyst, admin → investigator
  const gen = (from, to) => `<line x1="${AX}" y1="${actors[from] - 48}" x2="${AX}" y2="${actors[to] + 58}" stroke="${LINE}" stroke-width="1.3" marker-end="url(#gen)"/>`
  b += gen('analyst', 'officer') + gen('investigator', 'analyst') + gen('admin', 'investigator')
  // right-side actors
  const RXA = 900
  const req = ovals.find((o) => o.right === 'applicant').cy
  const ask = ovals.find((o) => o.right === 'groq').cy
  b += `<line x1="${CX + RX}" y1="${req}" x2="${RXA - 24}" y2="${req - 10}" stroke="${LINE}" stroke-width="1.1"/>` + stick(RXA, req, 'New user')
  b += text(RXA, req + 66, '(no role until approved)', { size: 11, color: MUTED, anchor: 'middle' })
  b += `<line x1="${CX + RX}" y1="${ask}" x2="${RXA - 70}" y2="${ask}" stroke="${LINE}" stroke-width="1.1"/>` + rect(RXA - 70, ask - 30, 140, 60, { fill: C.ext.fill, stroke: C.ext.stroke }) + text(RXA, ask - 8, '«external system»', { size: 11, color: MUTED, anchor: 'middle' }) + text(RXA, ask + 12, 'Groq API', { size: 13, weight: 700, anchor: 'middle' })
  // note
  const ny = H - 105
  b += rect(BX, ny, BW, 78, { fill: '#FFFBEB', stroke: '#D97706', rx: 4 })
  b += lines(BX + 14, ny + 22, ['Default roles shown. Each role inherits the use cases of the role its arrow points to:', 'Administrator ▷ Investigator ▷ Analyst ▷ Officer. Administrators can create roles and', 'change which pages each role opens; the database enforces the same rules (RLS).'], { size: 11.5, color: INK, lh: 17 })
  return svg(W, H, b)
}

const out = {
  'fig-3-2-system-architecture.svg': architecture(),
  'fig-3-3-use-cases.svg': useCases(),
  'fig-3-5-data-preparation.svg': dataPrep(),
  'fig-case-assistant-sequence.svg': assistant(),
}
for (const [f, s] of Object.entries(out)) {
  writeFileSync(`${OUT}/${f}`, s)
  console.log('wrote', f)
}
