# How Crime Mapper works: a map of the code

This guide explains each part of Crime Mapper, the order in which data moves through it, and the file and line where each part lives. Line numbers are as of 9 December 2026.

## Where is it? (quick answers)

| Question | Answer |
| --- | --- |
| Where is the Groq (LLM) API called? | [supabase/functions/case-assistant/index.ts](../supabase/functions/case-assistant/index.ts): `GROQ_URL` (line 20), models (lines 23–24), the `groq()` call (line 376) |
| Where is the Groq API key? | Not in the code. It is a Supabase Edge Function secret named `GROQ_API_KEY`, read with `Deno.env.get('GROQ_API_KEY')` (line 380). It is never in the browser or in `.env`. |
| Where is the Knox near-repeat test? | [src/lib/knox.js](../src/lib/knox.js) `knoxTest()` (line 51), run in a background thread by [src/workers/knox.worker.js](../src/workers/knox.worker.js), started by [src/stores/knox.js](../src/stores/knox.js) `run()` (line 68) |
| Where is the KDE heat map computed? | In the database (PostGIS), SQL function `incidents_kde` in [20261102140000_patrol_zones.sql](../supabase/migrations/20261102140000_patrol_zones.sql) (line 25), wrapped by `incidents_kde_grid` (line 137). The browser calls it from [src/stores/incidents.js](../src/stores/incidents.js) `fetchKde()` (line 190). |
| Where are patrol zones computed? | SQL function `incidents_patrol_zones` in [20261102150000_patrol_zones_sd.sql](../supabase/migrations/20261102150000_patrol_zones_sd.sql) (line 16), called by [src/stores/patrol.js](../src/stores/patrol.js) `run()` (line 66) |
| Where are the map layers drawn? | [src/views/HotspotMapView.vue](../src/views/HotspotMapView.vue): points (line 57), heat map (line 138), Knox clusters (line 164), patrol zones (line 241) |
| Where are narratives turned into embeddings? | [supabase/functions/embed-incidents/index.ts](../supabase/functions/embed-incidents/index.ts), Supabase's built-in `gte-small` model (line 14) |
| Where is "similar incidents"? | SQL `similar_incidents` / `match_incidents` in [20261108110000_similar_incidents_ai.sql](../supabase/migrations/20261108110000_similar_incidents_ai.sql) (lines 57 / 19), shown by [src/components/SimilarIncidents.vue](../src/components/SimilarIncidents.vue) (line 21) |
| Where are names hidden from the AI? | `class Masker` in [case-assistant/index.ts](../supabase/functions/case-assistant/index.ts) (line 60) |
| Where are user roles and permissions enforced? | In the database (Row Level Security) in [20261103100000_auth_rbac.sql](../supabase/migrations/20261103100000_auth_rbac.sql) (`can_access()` line 139), and in the browser's route guard [src/router/index.js](../src/router/index.js) (line 113) |
| Where is the data loaded from Excel? | [ingest.js](../ingest.js) (insert at line 360) |

## The layers, in the order data flows

```
 Excel blotter files
        │  (1) ingest.js reads, cleans, inserts
        ▼
 Supabase PostgreSQL database ───────────── (2) PostGIS: KDE, patrol zones
   incidents, persons, cases, users           pgvector: similar incidents
   Row Level Security on every table          triggers: case numbers, audit trail
        ▲                         ▲
        │ (3) queries with the    │ (4) case-assistant Edge Function
        │     user's session      │     runs lookups as the user,
        │                         │     masks names  ⇄  Groq LLM
        │                         │
 Browser app (Vue, hosted on Vercel)
   router → stores (Pinia) → pages (Leaflet map, SVG charts, tables, Ask AI)
        ▲
     Officer
```

### Layer 1: data loading (run on a computer, not by the website)

[ingest.js](../ingest.js) receives the station's Excel exports from `crime_data/`.

1. It reads each sheet with the `xlsx` library (line 25) and matches column headers (`normalizeHeader`, line 81).
2. It cleans dates and times. Excel serial dates and text dates are both handled, and every timestamp is stored as Philippine time, `+08:00` (line 171).
3. It inserts the rows into the `incidents` table (line 360). A blotter filed under several offenses becomes one row per offense; `blotterno + offense` is unique, so re-running never duplicates rows.
4. It runs three follow-up jobs:
   - **`refresh_coord_flags()`** ([20260914100000_analysis_prep.sql](../supabase/migrations/20260914100000_analysis_prep.sql), line 61) marks records with no coordinates (`missing`) or sharing one default pin with 10 or more others (`stacked`). The map ignores them.
   - **`buildPersons()`** ([scripts/build-persons.js](../scripts/build-persons.js), line 47) splits the suspect/victim text into people with the parser in [scripts/lib/persons.js](../scripts/lib/persons.js) (`parsePersons`, line 148). It links the same person across blotters only on an identical normalised name, compatible sex and birth year within ±3. It never links placeholders such as UNIDENTIFIED or NAME WITHHELD (`isPlaceholder`, line 80). Fuzzier matches become suggestions (`similarPairs`, line 129) for an officer to confirm.
   - **`embedIncidents()`** ([scripts/embed-incidents.js](../scripts/embed-incidents.js), line 14) calls the `embed-incidents` Edge Function until every narrative has an embedding (see Layer 4).

When a row is saved, two database triggers fill in derived columns: `geom` (a PostGIS map point from `lat`/`lng`) and `committed_at` (date + time committed as one Manila-time instant, used by Knox).

### Layer 2: the database (Supabase PostgreSQL + PostGIS + pgvector)

Everything the app shows comes from here. The database does three jobs.

**Storage.** Tables: `incidents`, `persons` / `incident_persons` / `person_pairs`, `investigations` / `investigation_incidents` / `investigation_notes`, `roles` / `profiles`, `ai_requests`, `person_events`. The schema is built by the files in [supabase/migrations/](../supabase/migrations/), applied in filename order.

**Calculation (SQL functions the app calls).**

| Function | File (line) | What it does |
| --- | --- | --- |
| `incidents_dashboard` | [20261102120000_dashboard_function.sql](../supabase/migrations/20261102120000_dashboard_function.sql) (20) | All Dashboard numbers in one reply: totals, solved/cleared, monthly trend, top barangays and offenses, day × hour grid |
| `incidents_kde` / `incidents_kde_grid` | [20261102140000_patrol_zones.sql](../supabase/migrations/20261102140000_patrol_zones.sql) (25 / 137) | Heat map surface (see "KDE" below) |
| `incidents_patrol_zones` | [20261102150000_patrol_zones_sd.sql](../supabase/migrations/20261102150000_patrol_zones_sd.sql) (16) | Hotspot polygons ranked by incidents, with busiest hours and days |
| `incidents_analysis_points` | [20261102130000_analysis_points.sql](../supabase/migrations/20261102130000_analysis_points.sql) (20) | One point per blotter, projected to metres (UTM zone 51N), for Knox |
| `match_incidents` / `similar_incidents` | [20261108110000_similar_incidents_ai.sql](../supabase/migrations/20261108110000_similar_incidents_ai.sql) (19 / 57) | Nearest narratives by embedding (cosine distance, HNSW index) |
| `persons_search`, `person_detail` | [20261108100000_persons_index.sql](../supabase/migrations/20261108100000_persons_index.sql) (170, 209) | Persons page search and detail |
| `person_match_candidates` | [20261108120000_person_pairs.sql](../supabase/migrations/20261108120000_person_pairs.sql) (30) | "Possible matches" queue |

**Security.** Every table has Row Level Security. The rules use helper functions in [20261103100000_auth_rbac.sql](../supabase/migrations/20261103100000_auth_rbac.sql): `my_pages()` (124), `can_access(page)` (139), `has_app_access()` (149), `is_admin()` (160). A signed-out user, or a user without an approved role, gets zero rows from `incidents`. The investigations rules and triggers are in [20261103110000_investigations.sql](../supabase/migrations/20261103110000_investigations.sql):

- `investigations_before_write` (65) sets the case number (`INV-YYYY-0001`) and forces `created_by` to the signed-in user, whatever the browser sends.
- `investigations_audit` (156) and `investigation_links_audit` (194) write the timeline events (opened, status changed, linked, unlinked). Users cannot insert events themselves, and notes cannot be edited after saving.

### Layer 3: the browser app (Vue 3, hosted on Vercel)

1. [src/main.js](../src/main.js) starts the app.
2. [src/lib/supabase.js](../src/lib/supabase.js) (line 14) creates the one Supabase connection with the public **anon** key. The database's security rules, not the key, decide what each user sees.
3. **Sign-in:** [src/stores/auth.js](../src/stores/auth.js) `init()` (line 75) restores the session and loads the user's profile and role (`loadProfile`, line 53).
4. **Route guard:** [src/router/index.js](../src/router/index.js) `router.beforeEach` (line 113) sends signed-out users to the login page, users without a role to "Awaiting approval", and pages outside the role to "No access".
5. **Stores** ([src/stores/](../src/stores/)) send the requests and convert database column names (`date_committed`) to app names (`dateCommitted`) with `mapRow` ([incidents.js](../src/stores/incidents.js), line 27). Supabase returns at most 1,000 rows per request, so larger lists are paged by `fetchAllRows` (line 14).
6. **Pages** ([src/views/](../src/views/)) draw the results. Charts are hand-built SVG in [src/components/charts/](../src/components/charts/); maps use Leaflet.

## Each feature, step by step

### Dashboard

Officer opens Dashboard → [src/stores/dashboard.js](../src/stores/dashboard.js) `fetchDashboard()` (line 61) calls `incidents_dashboard` → the database counts everything in one pass and returns one JSON object → [src/views/DashboardView.vue](../src/views/DashboardView.vue) draws the KPI tiles, monthly columns, ranked bars and day × hour heat grid. CCE = (Cleared + Solved) ÷ total; CSE = Solved ÷ total.

### Incidents

Officer types a search or picks filters → [src/stores/incidents.js](../src/stores/incidents.js) `fetchIncidents()` (line 135) asks the database for 50 rows plus the exact total, searching the same eight text columns every feature uses → [src/views/IncidentsView.vue](../src/views/IncidentsView.vue) shows the table. Clicking a row opens the detail panel with [SimilarIncidents.vue](../src/components/SimilarIncidents.vue), [IncidentPersons.vue](../src/components/IncidentPersons.vue) and [IncidentCases.vue](../src/components/IncidentCases.vue).

### Recording a new incident

1. The officer clicks **+ Record incident** on the Incidents page → [src/views/RecordIncidentView.vue](../src/views/RecordIncidentView.vue) (route `/incidents/new`, same permission as Incidents).
2. They fill in the blotter fields; the dropdown suggestions come from values already in the data. They pin the location by clicking the map (`placePin`, line 102) or with **Use my location** (`useMyLocation`, line 118, the device's GPS). Choosing a known barangay centres the map on its past incidents.
3. `save()` (line 63) checks the required fields, then [incidents.js](../src/stores/incidents.js) `createIncident()` (line 247) inserts the row.
4. The database decides what is allowed ([20261209100000_record_incidents.sql](../supabase/migrations/20261209100000_record_incidents.sql)):
   - The insert rule `incidents_insert` (line 94) lets only users who can open Incidents add records. Clients may insert only the blotter columns (line 86) and can never edit or delete a record.
   - The trigger `incidents_before_insert_app` (line 24) stamps **who encoded it** (`encoded_by`), `source = 'app'` and the time. It fills the station fields and rejects missing fields, future dates and pins outside Butuan.
   - The existing triggers then create the map point (`geom`) and `committed_at`.
5. The record immediately counts in the Incidents table, map points, Dashboard, heat map, patrol zones and Knox, because they all read the same table.
6. **View on map** opens `/hotspot-map?incident=<id>`. `focusIncident()` ([HotspotMapView.vue](../src/views/HotspotMapView.vue), line 85) fetches that record, draws it above the other layers with a pulsing ring, zooms in and opens its popup.

Two parts catch up later, when the maintenance scripts run: the narrative's embedding (for similar incidents and AI meaning search) comes from `bun scripts/embed-incidents.js`, and the persons links from `bun scripts/build-persons.js`.

### KDE heat map (kernel density estimation)

1. The map turns on the KDE layer → `fetchKde()` ([incidents.js](../src/stores/incidents.js), line 190) calls `incidents_kde_grid` with the current filters, a **400 m bandwidth** and **150 m grid cells**.
2. In the database, `incidents_kde` projects every usable incident to metres (UTM zone 51N, EPSG:32651). It lays a grid over Butuan and, for each cell, adds up a Gaussian ("bell curve") contribution from every incident within 3 bandwidths. Near incidents count a lot; far ones count a little.
3. Each cell gets a density (incidents per km²) and a weight from 0 to 1 (1 = the densest cell). The cells come back as one JSON array, so the 1,000-row limit cannot cut the surface short.
4. [HotspotMapView.vue](../src/views/HotspotMapView.vue) `buildHeatmapLayer()` (line 138) colours each cell with `kdeColor()` (line 123) on a canvas layer.

Speed-ups are in [20261102100000_kde_fast.sql](../supabase/migrations/20261102100000_kde_fast.sql) and [20261102110000_kde_faster.sql](../supabase/migrations/20261102110000_kde_faster.sql): only nearby cells are visited, identical coordinates are grouped, and the request may run up to 15 seconds.

### Priority patrol zones

1. The map turns on Patrol Zones → [src/stores/patrol.js](../src/stores/patrol.js) `run()` (line 66) calls `incidents_patrol_zones` (default: crimes only, cut-off 2 standard deviations).
2. The database computes the KDE surface, keeps the cells whose density is at least **mean + 2 × standard deviation** (a standard hotspot threshold), and merges touching cells into polygons. For each zone it counts incidents (distinct blotters), the top offenses and barangays, and incidents by hour and day of week.
3. `patrolWindow()` ([patrol.js](../src/stores/patrol.js), line 13) finds each zone's busiest 3-hour block and two busiest days, which form the patrol recommendation.
4. `buildPatrolLayer()` ([HotspotMapView.vue](../src/views/HotspotMapView.vue), line 241) draws the ranked polygons; clicking one shows its popup.

### Knox near-repeat test

The question it answers: when a crime happens, is another crime more likely to happen **close by within a few days** than chance alone would explain?

1. The map turns on Knox Clusters → [src/stores/knox.js](../src/stores/knox.js) `run()` (line 68) asks the database for `incidents_analysis_points` (one point per blotter, in metres, with its date).
2. The store sends the points to a **Web Worker**, a background thread so the page doesn't freeze ([knox.worker.js](../src/workers/knox.worker.js), started at [knox.js](../src/stores/knox.js) line 45).
3. The worker runs `knoxTest()` ([src/lib/knox.js](../src/lib/knox.js), line 51), the method of Ratcliffe's Near Repeat Calculator:
   - Count every pair of incidents by **distance band** (same place, 1–100 m, 101–200 m, …) × **time band** (0–7 days, 8–14 days, …). This is the *observed* table.
   - Shuffle the dates among the points 99 times (seeded random generator `rng()`, line 40, so results are repeatable) and count again each time. This is what chance looks like.
   - For each cell, **ratio = observed ÷ average of the shuffles**, and **p-value = (1 + number of shuffles ≥ observed) ÷ (99 + 1)**.
   - A cell is highlighted only when p ≤ 0.05 **and** the ratio is ≥ 1.2.
   - Pairs that are actually close in space and time are chained into **clusters** with union-find (line 164).
4. `buildKnoxLayer()` ([HotspotMapView.vue](../src/views/HotspotMapView.vue), line 164) draws the clusters, and [KnoxPanel.vue](../src/components/KnoxPanel.vue) shows the ratio table.

Why in the browser and not the database: 99 shuffles over ~500 points would exceed the database's request time limit; in the worker it takes 30–150 ms. The database still does the filtering and the projection to metres.

### Similar incidents (semantic search)

1. During loading, `embed-incidents` turned each narrative (offense + method + narrative, first 2,000 characters) into 384 numbers with Supabase's built-in **gte-small** model ([embed-incidents/index.ts](../supabase/functions/embed-incidents/index.ts), line 14). The text never leaves Supabase.
2. Opening an incident → [SimilarIncidents.vue](../src/components/SimilarIncidents.vue) (line 21) calls `similar_incidents` → pgvector finds the closest embeddings (same crime/traffic category, other blotters) → the list shows each match's similarity.

### Investigations

Create a case on [InvestigationsView.vue](../src/views/InvestigationsView.vue) → the database trigger assigns the case number and creator → link incidents, add notes and change status on [InvestigationDetailView.vue](../src/views/InvestigationDetailView.vue) → audit triggers add timeline events. The store is [src/stores/investigations.js](../src/stores/investigations.js).

### Persons

[src/stores/persons.js](../src/stores/persons.js) calls `persons_search` (line 121), `person_detail` (line 150, and logs the view with `log_person_view`), and `person_match_candidates` (line 164). Merge, split and "not the same" go through `merge_persons`, `split_person_mention` and `mark_persons_not_same` (lines 173–175); each is checked and logged in `person_events`.

### Ask AI (the case assistant)

1. The officer types a question in [src/components/AssistantPanel.vue](../src/components/AssistantPanel.vue).
2. [src/stores/assistant.js](../src/stores/assistant.js) `ask()` (line 26) sends it with `supabase.functions.invoke('case-assistant')` (line 34), together with the officer's session.
3. The **case-assistant Edge Function** ([supabase/functions/case-assistant/index.ts](../supabase/functions/case-assistant/index.ts)) receives it (`Deno.serve`, line 392):
   - It checks the key is set (line 396) and that the user may open Investigations (and Persons, for person tools) with `can_access` (lines 412–413).
   - It creates a database client **as the user** (line 401), so the same security rules apply to every lookup.
4. It sends the question, the rules (`SYSTEM_PROMPT`, line 36) and the tool list (`TOOL_DEFS`, line 144) to **Groq** with `groq()` (line 376 → `GROQ_URL`, line 20). Model: `openai/gpt-oss-120b`; if Groq's rate limit is hit, it retries once with `openai/gpt-oss-20b` (lines 23–24, 469).
5. Groq answers with the tool it wants. `runTool()` (line 224) runs it:
   - `search_incidents`: offense / barangay / date / keyword search that counts **distinct blotters**
   - `semantic_search`: embeds the question with gte-small (`embed()`, line 47) and calls `match_incidents`
   - `get_incident`, `get_case`, `similar_incidents`
   - `find_person`, `get_person`
6. Every result passes through the **Masker** (line 60): names of everyone on those incidents become tokens such as `P123`. Each result is capped at 4,000 characters (line 498).
7. Steps 5–6 repeat up to 5 rounds (`MAX_STEPS`, line 25). The model then gets one last turn with no tools and must answer from what it found, citing blotter numbers.
8. The function writes the question, answer, tools used, model and tokens to `ai_requests` (line 507) and returns `{ answer, model, tools, people }`. `people` (token → name) is included only for users allowed to see Persons.
9. The panel shows the answer: `parts()` (line 76) turns blotter numbers into links and P-tokens into names, and renders **bold** text. It never inserts raw HTML.

## Where things run and where secrets live

| Part | Runs on | Secrets it holds |
| --- | --- | --- |
| Web app | Vercel (built from GitHub `main` on every push; settings in [vercel.json](../vercel.json)) | Only the public anon key and project URL (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, set in Vercel's settings) |
| Database, sign-in | Supabase (free tier) | — |
| `case-assistant` | Supabase Edge Function (deployed with the Supabase CLI) | `GROQ_API_KEY` (Edge Function secret) |
| `embed-incidents` | Supabase Edge Function | None extra; only the service role may call it |
| `ingest.js` and `scripts/` | The developer's computer | `SUPABASE_SERVICE_KEY` in `.env` (never committed, never in the browser) |
| LLM | Groq API | — (receives only masked text) |

Deploy commands:

- **Web app:** `git push` (Vercel builds automatically).
- **AI function:** `bunx supabase functions deploy case-assistant --project-ref <ref> --use-api`.
- **AI key:** `bunx supabase secrets set GROQ_API_KEY=<key> --project-ref <ref>`.

## Tests

- [scripts/system-tests.js](../scripts/system-tests.js): 45 automated functional and access-control tests against the live project, using temporary accounts. Logs go to [docs/evidence/](evidence/).
- [scripts/ai-eval.js](../scripts/ai-eval.js): case-assistant accuracy evaluation (23 questions with database-computed reference answers).
