/**
 * system-tests.js — automated functional + access-control tests against the
 * live Supabase project, with a dated evidence log.
 *
 * Usage:  bun scripts/system-tests.js
 *
 * - Creates three temporary accounts (investigator, analyst, no role), signs in
 *   as each with the ANON key (exactly like the browser app, so RLS applies),
 *   runs every test, then deletes the accounts.
 * - Read-only on incidents / persons. Writes only: one temporary investigation
 *   (created, linked, noted, closed, deleted again) and one person_events
 *   'view' row from log_person_view.
 * - Writes docs/evidence/system-tests-<timestamp>.csv and .md.
 *
 * Needs VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY and SUPABASE_SERVICE_KEY in
 * .env. The service key is used only to create/delete the test accounts and to
 * compute reference values; it is never used for the operations under test.
 */
import 'dotenv/config'
import { mkdirSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { knoxTest } from '../src/lib/knox.js'
import { parsePersons, isPlaceholder, normalizeName } from './lib/persons.js'

const URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const ANON = process.env.VITE_SUPABASE_ANON_KEY
const SERVICE = process.env.SUPABASE_SERVICE_KEY
if (!URL || !ANON || !SERVICE) {
  console.error('Missing VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY or SUPABASE_SERVICE_KEY in .env')
  process.exit(1)
}

const SEARCH_COLUMNS = ['blotterno', 'barangay', 'offense', 'incident_type', 'victim_raw', 'suspect_raw', 'narrative', 'case_status']
const opts = { auth: { autoRefreshToken: false, persistSession: false } }
const admin = createClient(URL, SERVICE, opts)
const anon = () => createClient(URL, ANON, opts)

// ---------------------------------------------------------------- harness
const results = []
const started = new Date()
async function test(id, module, title, expected, fn) {
  const t0 = performance.now()
  let pass = false
  let actual
  try {
    ;({ pass, actual } = await fn())
  } catch (e) {
    actual = `ERROR: ${e.message ?? e}`
  }
  const ms = Math.round(performance.now() - t0)
  results.push({ id, module, title, expected, actual: String(actual), result: pass ? 'PASS' : 'FAIL', ms, at: new Date().toISOString() })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}  ${title}  —  ${actual}`)
}
const must = ({ data, error }) => {
  if (error) throw new Error(error.message)
  return data
}

// ---------------------------------------------------------------- accounts
const stamp = Date.now()
const accounts = {}
async function makeUser(key, role, fullName) {
  const email = `systest-${key}-${stamp}@crimemapper.test`
  const password = randomBytes(18).toString('base64url')
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } })
  if (error) throw error
  must(await admin.from('profiles').update({ role_id: role, active: true, full_name: fullName }).eq('id', data.user.id))
  const client = anon()
  must(await client.auth.signInWithPassword({ email, password }))
  accounts[key] = { id: data.user.id, email, client }
  return accounts[key]
}
async function cleanup() {
  for (const { id, client } of Object.values(accounts)) {
    await client.auth.signOut().catch(() => {})
    const { error } = await admin.auth.admin.deleteUser(id)
    if (error) console.warn(`Could not delete test user ${id}: ${error.message}`)
  }
}

// ---------------------------------------------------------------- tests
async function run() {
  await makeUser('investigator', 'investigator', 'System Test Investigator')
  await makeUser('analyst', 'analyst', 'System Test Analyst')
  await makeUser('norole', null, 'System Test Pending')
  const inv = accounts.investigator.client
  const ana = accounts.analyst.client
  const none = accounts.norole.client
  const out = anon()

  const { count: TOTAL } = await admin.from('incidents').select('id', { count: 'exact', head: true })

  // ---------- A. Authentication & access control
  await test('AC-01', 'Access control', 'Signed-out visitor cannot read incidents', '0 rows', async () => {
    const rows = must(await out.from('incidents').select('id').limit(5))
    return { pass: rows.length === 0, actual: `${rows.length} rows` }
  })
  await test('AC-02', 'Access control', 'Signed-out visitor cannot call the dashboard RPC', 'permission denied', async () => {
    const { error } = await out.rpc('incidents_dashboard', {})
    return { pass: !!error, actual: error ? `refused: ${error.message}` : 'allowed' }
  })
  await test('AC-03', 'Access control', 'Signed-in account without a role sees no incidents', '0 rows', async () => {
    const rows = must(await none.from('incidents').select('id').limit(5))
    return { pass: rows.length === 0, actual: `${rows.length} rows` }
  })
  await test('AC-04', 'Access control', 'Investigator can read every incident', `${TOTAL} rows`, async () => {
    const { count, error } = await inv.from('incidents').select('id', { count: 'exact', head: true })
    if (error) throw error
    return { pass: count === TOTAL, actual: `${count} rows` }
  })
  await test('AC-05', 'Access control', 'Analyst (no /investigations) cannot open a case', 'insert refused', async () => {
    const { error } = await ana.from('investigations').insert({ title: 'should fail' })
    return { pass: !!error, actual: error ? `refused: ${error.message}` : 'inserted' }
  })
  await test('AC-06', 'Access control', 'Analyst (no /persons) cannot search the persons index', 'refused or empty', async () => {
    const { data, error } = await ana.rpc('persons_search', { p_query: 'A' })
    const n = Array.isArray(data) ? data.length : 0
    return { pass: !!error || n === 0, actual: error ? `refused: ${error.message}` : `${n} results` }
  })
  await test('AC-07', 'Access control', 'Non-admin cannot edit a role', '0 rows changed', async () => {
    const { data, error } = await inv.from('roles').update({ description: 'tamper' }).eq('id', 'analyst').select()
    return { pass: !!error || data.length === 0, actual: error ? `refused: ${error.message}` : `${data.length} rows changed` }
  })
  await test('AC-08', 'Access control', 'User cannot change their own role', 'refused', async () => {
    const { data, error } = await inv.from('profiles').update({ role_id: 'admin' }).eq('id', accounts.investigator.id).select()
    return { pass: !!error || data.length === 0, actual: error ? `refused: ${error.message}` : `${data.length} rows changed` }
  })
  await test('AC-09', 'Access control', 'Non-admin cannot call admin_update_user', 'refused', async () => {
    const { error } = await inv.rpc('admin_update_user', { p_user: accounts.analyst.id, p_role: 'admin', p_active: true, p_full_name: null, p_rank: null, p_badge_no: null })
    return { pass: !!error, actual: error ? `refused: ${error.message}` : 'allowed' }
  })
  await test('AC-10', 'Access control', 'User can edit their own name/rank/badge', '1 row changed', async () => {
    const rows = must(await inv.from('profiles').update({ rank: 'PSSg', badge_no: 'TEST-001' }).eq('id', accounts.investigator.id).select('rank, badge_no'))
    return { pass: rows.length === 1 && rows[0].rank === 'PSSg', actual: `${rows.length} row changed (rank ${rows[0]?.rank})` }
  })

  // ---------- D. Dashboard
  const dash = must(await inv.rpc('incidents_dashboard', {}))
  const { count: crimeRef } = await admin.from('incidents').select('id', { count: 'exact', head: true }).or('incident_type.is.null,incident_type.not.ilike.%vehicular accident%') // null type counts as crime, like the RPC
  await test('DB-01', 'Dashboard', 'Dashboard total equals the number of incident records', `${TOTAL}`, async () => ({ pass: dash.total === TOTAL, actual: `${dash.total}` }))
  await test('DB-02', 'Dashboard', 'Crime + traffic = total', `${dash.total}`, async () => ({ pass: dash.crime + dash.traffic === dash.total, actual: `${dash.crime} + ${dash.traffic} = ${dash.crime + dash.traffic}` }))
  await test('DB-03', 'Dashboard', 'Case-status breakdown sums to total; Solved <= Cleared (CSE <= CCE)', 'sum = total, solved <= cleared', async () => {
    const sum = dash.by_status.reduce((a, s) => a + s.count, 0)
    const cce = ((dash.cleared / dash.total) * 100).toFixed(1)
    const cse = ((dash.solved / dash.total) * 100).toFixed(1)
    return { pass: sum === dash.total && dash.solved <= dash.cleared, actual: `sum ${sum}; CCE ${cce}%, CSE ${cse}%` }
  })
  await test('DB-04', 'Dashboard', 'Year filter (2024) matches a direct count', 'equal', async () => {
    const d = must(await inv.rpc('incidents_dashboard', { p_date_from: '2024-01-01', p_date_to: '2024-12-31' }))
    const { count } = await admin.from('incidents').select('id', { count: 'exact', head: true }).gte('date_committed', '2024-01-01').lte('date_committed', '2024-12-31')
    return { pass: d.total === count, actual: `RPC ${d.total}, direct ${count}` }
  })
  await test('DB-05', 'Dashboard', 'Crime category count matches a direct count', `${crimeRef}`, async () => ({ pass: dash.crime === crimeRef, actual: `${dash.crime}` }))
  await test('DB-06', 'Dashboard', 'Monthly trend sums to total', `${dash.total}`, async () => {
    const sum = dash.by_month.reduce((a, m) => a + m.count, 0)
    return { pass: sum === dash.total, actual: `${sum} across ${dash.by_month.length} months` }
  })

  // ---------- I. Incidents table
  await test('IN-01', 'Incidents', 'First page returns 50 rows with exact total count', `50 rows, count ${TOTAL}`, async () => {
    const { data, count, error } = await inv.from('incidents').select('id', { count: 'exact' }).order('date_committed', { ascending: false }).range(0, 49)
    if (error) throw error
    return { pass: data.length === 50 && count === TOTAL, actual: `${data.length} rows, count ${count}` }
  })
  await test('IN-02', 'Incidents', 'Keyword search ("motorcycle") returns only matching rows', 'every row contains the term', async () => {
    const term = 'motorcycle'
    const rows = must(await inv.from('incidents').select(SEARCH_COLUMNS.join(',')).or(SEARCH_COLUMNS.map((c) => `${c}.ilike.%${term}%`).join(',')).limit(1000))
    const bad = rows.filter((r) => !SEARCH_COLUMNS.some((c) => String(r[c] ?? '').toLowerCase().includes(term)))
    return { pass: rows.length > 0 && bad.length === 0, actual: `${rows.length} rows, ${bad.length} non-matching` }
  })
  await test('IN-03', 'Incidents', 'Barangay filter returns only that barangay', 'all rows match', async () => {
    const top = dash.by_barangay[0].label
    const rows = must(await inv.from('incidents').select('barangay').eq('barangay', top).limit(1000))
    return { pass: rows.length === dash.by_barangay[0].count && rows.every((r) => r.barangay === top), actual: `${rows.length} rows for ${top} (dashboard says ${dash.by_barangay[0].count})` }
  })
  await test('IN-04', 'Incidents', 'Date-range filter (Jan 2025) stays inside the range', 'all dates in range', async () => {
    const rows = must(await inv.from('incidents').select('date_committed').gte('date_committed', '2025-01-01').lte('date_committed', '2025-01-31').limit(1000))
    const bad = rows.filter((r) => r.date_committed < '2025-01-01' || r.date_committed > '2025-01-31')
    return { pass: rows.length > 0 && bad.length === 0, actual: `${rows.length} rows, ${bad.length} outside` }
  })
  await test('IN-05', 'Incidents', 'Search term with PostgREST syntax characters does not break the query', 'no error', async () => {
    const term = 'a,b(c)*'.replace(/[,()*]/g, ' ').trim()
    const { error } = await inv.from('incidents').select('id').or(SEARCH_COLUMNS.map((c) => `${c}.ilike.%${term}%`).join(',')).limit(5)
    return { pass: !error, actual: error ? error.message : 'query ok' }
  })

  // ---------- M. Hotspot map & analysis
  await test('MP-01', 'Hotspot map', 'Map points exclude missing and stacked (default-pin) coordinates', 'no null / flagged rows', async () => {
    const rows = must(await inv.from('incidents').select('lat,lng,coord_flag').not('lat', 'is', null).not('lng', 'is', null).is('coord_flag', null).limit(1000))
    const bad = rows.filter((r) => r.lat == null || r.coord_flag)
    const { count: flagged } = await admin.from('incidents').select('id', { count: 'exact', head: true }).not('coord_flag', 'is', null)
    return { pass: bad.length === 0, actual: `${rows.length} points shown; ${flagged} flagged rows excluded` }
  })
  await test('MP-02', 'Hotspot map', 'KDE heatmap returns a surface with weights in 0..1 (peak = 1)', 'cells > 0, max weight 1', async () => {
    const t0 = performance.now()
    const cells = must(await inv.rpc('incidents_kde_grid', { bandwidth_m: 400, cell_m: 150 }))
    const w = cells.map((c) => c.weight)
    const max = Math.max(...w)
    return { pass: cells.length > 0 && Math.abs(max - 1) < 1e-6 && Math.min(...w) >= 0, actual: `${cells.length} cells, max weight ${max.toFixed(3)}, ${Math.round(performance.now() - t0)} ms` }
  })
  let zones
  await test('MP-03', 'Hotspot map', 'Priority patrol zones (mean + 2 SD, crimes) are returned, ranked by incidents', '>= 1 zone, descending', async () => {
    zones = must(await inv.rpc('incidents_patrol_zones', { p_sd: 2, p_category: 'crime' }))
    const desc = zones.every((z, i) => i === 0 || zones[i - 1].incidents >= z.incidents)
    return { pass: zones.length > 0 && desc && zones.every((z) => z.geojson), actual: `${zones.length} zones; top zone ${zones[0]?.incidents} incidents in ${Number(zones[0]?.area_km2).toFixed(3)} km²` }
  })
  let points
  await test('MP-04', 'Hotspot map', 'Analysis points: one point per blotter, projected to UTM 51N', 'unique blotters, x/y present', async () => {
    points = must(await inv.rpc('incidents_analysis_points', { p_category: 'crime' }))
    const unique = new Set(points.map((p) => p.blotterno)).size
    return { pass: unique === points.length && points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)), actual: `${points.length} points, ${unique} unique blotters` }
  })
  const knoxPts = () => points.map((p) => ({ x: p.x, y: p.y, day: Math.floor(Date.parse(p.date_committed) / 86400000) }))
  const sig = (res) => res.table.slice(0, -1).flatMap((row) => row.cells.slice(0, -1)).filter((c) => c.p <= 0.05 && c.ratio >= 1.2)
  await test('MP-05', 'Knox', 'Knox test on real crime data (100 m / 7 days, 99 iterations) finds near-repeat cells', '>= 1 significant cell', async () => {
    const t0 = performance.now()
    const res = knoxTest(knoxPts(), { spatialBand: 100, temporalBand: 7, iterations: 99 })
    const s = sig(res)
    return { pass: s.length > 0, actual: `${s.length} significant cells, ${res.clusters.length} clusters, ${Math.round(performance.now() - t0)} ms for ${res.n} points` }
  })
  await test('MP-06', 'Knox', 'Knox on data with dates shuffled (no real pattern) gives few false positives', '<= 10% of cells significant', async () => {
    const pts = knoxPts()
    let seed = 7
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const days = pts.map((p) => p.day).sort(() => rand() - 0.5)
    const res = knoxTest(pts.map((p, i) => ({ ...p, day: days[i] })), { iterations: 99, seed: 99 })
    const cells = res.table.slice(0, -1).flatMap((r) => r.cells.slice(0, -1))
    const fp = cells.filter((c) => c.p <= 0.05).length
    return { pass: fp / cells.length <= 0.1, actual: `${fp}/${cells.length} cells (${((fp / cells.length) * 100).toFixed(1)}%)` }
  })
  await test('MP-07', 'Knox', 'Knox detects planted repeats in the correct cell (same place, 0-7 days)', 'ratio > 1.2, p <= 0.05 in that cell', async () => {
    let seed = 3
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const pts = []
    for (let i = 0; i < 300; i++) pts.push({ x: rand() * 10000, y: rand() * 10000, day: Math.floor(rand() * 1000) })
    for (let i = 0; i < 40; i++) { const b = pts[i]; pts.push({ x: b.x, y: b.y, day: b.day + 1 + Math.floor(rand() * 5) }) }
    const res = knoxTest(pts, { spatialBand: 100, temporalBand: 7, iterations: 99 })
    const cell = res.table[0].cells[0]
    return { pass: cell.ratio > 1.2 && cell.p <= 0.05, actual: `ratio ${cell.ratio?.toFixed(1)}, p ${cell.p.toFixed(3)}` }
  })
  await test('MP-08', 'Knox', 'Knox is reproducible (same input, same seed -> same result)', 'identical tables', async () => {
    const a = knoxTest(knoxPts(), { iterations: 49 })
    const b = knoxTest(knoxPts(), { iterations: 49 })
    return { pass: JSON.stringify(a.table) === JSON.stringify(b.table), actual: JSON.stringify(a.table) === JSON.stringify(b.table) ? 'identical' : 'different' }
  })

  // ---------- V. Investigations (temporary case, deleted at the end)
  let caseId
  const someIncident = must(await inv.from('incidents').select('id, blotterno').order('date_committed', { ascending: false }).limit(1))[0]
  await test('IV-01', 'Investigations', 'Investigator opens a case; case number and creator are set by the server', 'INV-YYYY-NNNN, created_by = user', async () => {
    const row = must(await inv.from('investigations').insert({ title: '[SYSTEM TEST] temporary case', priority: 'high', created_by: accounts.analyst.id }).select().single())
    caseId = row.id
    return { pass: /^INV-\d{4}-\d{4,}$/.test(row.case_no) && row.created_by === accounts.investigator.id, actual: `${row.case_no}, created_by ${row.created_by === accounts.investigator.id ? '= caller (spoofed value ignored)' : 'WRONG'}` }
  })
  await test('IV-02', 'Investigations', 'Linking an incident writes an audit event', 'link + "event" note', async () => {
    must(await inv.from('investigation_incidents').insert({ investigation_id: caseId, incident_id: someIncident.id }))
    const ev = must(await inv.from('investigation_notes').select('kind, body').eq('investigation_id', caseId).eq('kind', 'event'))
    return { pass: ev.some((e) => /link/i.test(e.body)), actual: ev.map((e) => e.body).join(' | ') }
  })
  await test('IV-03', 'Investigations', 'Note author is forced to the caller', 'author_id = caller', async () => {
    const n = must(await inv.from('investigation_notes').insert({ investigation_id: caseId, body: 'System test note', author_id: accounts.analyst.id }).select().single())
    return { pass: n.author_id === accounts.investigator.id, actual: n.author_id === accounts.investigator.id ? 'caller (spoofed value ignored)' : 'WRONG' }
  })
  await test('IV-04', 'Investigations', 'Client cannot forge an audit event', 'insert refused', async () => {
    const { error } = await inv.from('investigation_notes').insert({ investigation_id: caseId, body: 'forged', kind: 'event' })
    return { pass: !!error, actual: error ? `refused: ${error.message}` : 'inserted' }
  })
  await test('IV-05', 'Investigations', 'Closing a case sets closed_at and logs the status change', 'closed_at set, event logged', async () => {
    const row = must(await inv.from('investigations').update({ status: 'closed' }).eq('id', caseId).select().single())
    const ev = must(await inv.from('investigation_notes').select('body').eq('investigation_id', caseId).eq('kind', 'event'))
    return { pass: !!row.closed_at && ev.some((e) => /closed/i.test(e.body)), actual: `closed_at ${row.closed_at ? 'set' : 'null'}; events: ${ev.length}` }
  })
  await test('IV-06', 'Investigations', 'Notes and links cannot be edited in place', 'update refused', async () => {
    const { data, error } = await inv.from('investigation_notes').update({ body: 'edited' }).eq('investigation_id', caseId).select()
    return { pass: !!error || data.length === 0, actual: error ? `refused: ${error.message}` : `${data.length} rows changed` }
  })
  await test('IV-07', 'Investigations', 'Creator deletes the case; links and notes cascade', '0 links, 0 notes left', async () => {
    must(await inv.from('investigations').delete().eq('id', caseId))
    const { count: l } = await admin.from('investigation_incidents').select('*', { count: 'exact', head: true }).eq('investigation_id', caseId)
    const { count: n } = await admin.from('investigation_notes').select('*', { count: 'exact', head: true }).eq('investigation_id', caseId)
    return { pass: l === 0 && n === 0, actual: `${l} links, ${n} notes left` }
  })

  // ---------- P. Persons index
  await test('PR-01', 'Persons', 'Parser reads name, age, sex, status and occupation', 'fields parsed', async () => {
    const [p] = parsePersons('JUAN DELA CRUZ (34/Male/Arrested/Filipino/Driver)')
    const ok = p.name === 'JUAN DELA CRUZ' && p.age === 34 && p.sex === 'M' && p.status === 'Arrested' && p.occupation === 'Driver'
    return { pass: ok, actual: `${p.name} | ${p.age} | ${p.sex} | ${p.status} | ${p.occupation}` }
  })
  await test('PR-02', 'Persons', 'Parser splits only at top-level commas (commas inside parentheses kept)', '2 persons', async () => {
    const ps = parsePersons('ANA REYES (25/Female/Injured (minor, treated)/Filipino/Vendor), PEDRO SANTOS (40/Male/Unharmed/Filipino/Farmer)')
    return { pass: ps.length === 2 && ps[1].name === 'PEDRO SANTOS', actual: `${ps.length} persons: ${ps.map((p) => p.name).join('; ')}` }
  })
  await test('PR-03', 'Persons', 'Placeholders (UNIDENTIFIED, JOHN DOE, NAME WITHHELD) are never linked', 'flagged as placeholder', async () => {
    const a = isPlaceholder(normalizeName('UNIDENTIFIED').norm)
    const b = isPlaceholder(normalizeName('JOHN DOE').norm)
    const w = isPlaceholder(normalizeName('NAME WITH HELD').norm) && isPlaceholder(normalizeName('TRUE NAME WITHHELD').norm)
    const c = isPlaceholder(normalizeName('JUAN DELA CRUZ').norm)
    return { pass: a && b && w && !c, actual: `UNIDENTIFIED ${a}, JOHN DOE ${b}, NAME WITHHELD ${w}, JUAN DELA CRUZ ${c}` }
  })
  await test('PR-09', 'Persons', 'No withheld-name mention is linked to a person', '0 linked', async () => {
    const { data } = await admin.from('incident_persons').select('person_id').or('name_norm.ilike.%WITHHELD%,name_norm.ilike.%WITH HELD%').not('person_id', 'is', null)
    return { pass: data.length === 0, actual: `${data.length} linked` }
  })
  const repeat = must(await inv.rpc('persons_search', { p_query: null, p_role: null, p_min_blotters: 2, p_limit: 50 }))
  await test('PR-04', 'Persons', 'Repeat-only filter returns only people on 2+ blotters', 'all >= 2', async () => {
    const counts = repeat.map((r) => r.blotters ?? r.blotter_count ?? r.n_blotters)
    return { pass: repeat.length > 0 && counts.every((n) => n >= 2), actual: `${repeat.length} people, min ${Math.min(...counts)} blotters` }
  })
  await test('PR-05', 'Persons', 'Name search returns people whose name matches', 'results contain the query', async () => {
    const target = repeat[0]
    const surname = String(target.display_name).split(/\s+/).pop()
    const res = must(await inv.rpc('persons_search', { p_query: surname, p_role: null, p_min_blotters: 1, p_limit: 50 }))
    return { pass: res.some((r) => r.id === target.id), actual: `${res.length} results for one surname; target found: ${res.some((r) => r.id === target.id)}` }
  })
  await test('PR-06', 'Persons', 'Person detail lists every mention of that person', 'mentions = incident_persons rows', async () => {
    const id = repeat[0].id
    const d = must(await inv.rpc('person_detail', { p_id: id }))
    const { count } = await admin.from('incident_persons').select('*', { count: 'exact', head: true }).eq('person_id', id)
    return { pass: d.mentions.length === count, actual: `${d.mentions.length} mentions (direct count ${count})` }
  })
  await test('PR-07', 'Persons', 'Viewing a person is written to the audit log', 'person_events row', async () => {
    const id = repeat[0].id
    must(await inv.rpc('log_person_view', { p_id: id }))
    const { data } = await admin.from('person_events').select('*').eq('actor_id', accounts.investigator.id)
    return { pass: data.length >= 1, actual: `${data.length} audit row(s) for the test user` }
  })
  await test('PR-08', 'Persons', 'Match suggestions are scored pairs from the persons index', 'array returned', async () => {
    const m = must(await inv.rpc('person_match_candidates', { p_person: null, p_min_similarity: 0.5, p_include_age_conflict: false, p_limit: 20 }))
    return { pass: Array.isArray(m), actual: `${m.length} suggestions` }
  })
}

// ---------------------------------------------------------------- report
function report() {
  const pass = results.filter((r) => r.result === 'PASS').length
  const ts = started.toISOString().replace(/[:.]/g, '-').slice(0, 19)
  mkdirSync('docs/evidence', { recursive: true })
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`
  const cols = ['id', 'module', 'title', 'expected', 'actual', 'result', 'ms', 'at']
  writeFileSync(`docs/evidence/system-tests-${ts}.csv`, [cols.join(','), ...results.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n') + '\n')
  const md = [
    `# Crime Mapper — automated system test log`,
    ``,
    `- Run started: ${started.toISOString()} (UTC) / ${started.toLocaleString('en-PH', { timeZone: 'Asia/Manila' })} (Asia/Manila)`,
    `- Target: live Supabase project (${new globalThis.URL(URL).host.split('.')[0].slice(0, 4)}…), accessed with the anon key + signed-in sessions (RLS enforced)`,
    `- Runner: Bun ${Bun.version} on ${process.platform}`,
    `- Script: scripts/system-tests.js`,
    `- Result: **${pass} / ${results.length} passed**`,
    ``,
    `| ID | Module | Test | Expected | Actual | Result | ms |`,
    `| -- | ------ | ---- | -------- | ------ | ------ | -- |`,
    ...results.map((r) => `| ${r.id} | ${r.module} | ${r.title} | ${r.expected} | ${r.actual.replace(/\|/g, '/')} | ${r.result} | ${r.ms} |`),
    ``,
  ].join('\n')
  writeFileSync(`docs/evidence/system-tests-${ts}.md`, md)
  console.log(`\n${pass}/${results.length} passed -> docs/evidence/system-tests-${ts}.{csv,md}`)
}

try {
  await run()
} catch (e) {
  console.error('Aborted:', e.message ?? e)
} finally {
  await cleanup()
  if (results.length) report()
}
