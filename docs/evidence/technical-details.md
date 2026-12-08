# Technical details: AI model and Waterfall phase dates

## AI model

| Item | Value | Source |
| ---- | ----- | ------ |
| Provider | Groq (hosted inference, free tier) | `supabase/functions/case-assistant/index.ts` |
| Primary model | **`openai/gpt-oss-120b`** | `index.ts` line 23 (default when no `GROQ_MODEL` secret is set) |
| Fallback model | **`openai/gpt-oss-20b`**, used only when the primary model returns HTTP 429 (rate limit) | `index.ts` line 24 and lines 420–424 |
| Embedding model | Supabase `gte-small`, 384 dimensions, runs inside the Edge Function (narratives never leave Supabase) | `index.ts` `embed()`; `supabase/functions/embed-incidents` |
| Settings | Up to 5 tool rounds per question; each tool result masked (names → `P<id>`) and capped at 4,000 characters | `index.ts` |

**Confirmed live on 2026-12-01:** both functions were deployed that day (status
ACTIVE). The project's secrets contain `GROQ_API_KEY` and no `GROQ_MODEL` /
`GROQ_FALLBACK_MODEL` override, so the defaults above apply. All 23 calls in the baseline AI
evaluation (`ai-eval-2026-12-01T07-03-55.md`) were answered by
**`openai/gpt-oss-120b`**, as recorded per call in `ai_requests.model`. In the
after-fixes run (`ai-eval-2026-12-01T08-12-15.md`), 22 were answered by
`openai/gpt-oss-120b` and 1 (Q18) by the fallback **`openai/gpt-oss-20b`** after a
rate limit, which shows the fallback working. All 1,628 narratives were embedded with
`gte-small` before the run.

## Waterfall phase dates: what the project files show

Dates come from file timestamps, migration file names (which carry the
creation date and time), database record timestamps and the git history. They
mark **when work products were produced**. The start of requirements gathering
and the design period before 18 June have no file evidence, so take those from
your own records (consultation letters, meeting notes, adviser sign-offs).

| Phase | Evidence in the project | Date(s) |
| ----- | ----------------------- | ------- |
| Requirements analysis | PNP "8 Focus Crimes" Excel exports (CY 2023–2025) last saved | **2026-06-17** (end of data gathering; start date: **[from your records]**) |
| System design | First database schema (incidents table, PostGIS/pgvector, indexes): `20260618120000_init_incidents_schema.sql` | **2026-06-18** (design start: **[from your records]**) |
| Implementation: project set-up + data load | Vue/Vite project created (`package.json`, `main.js`, `App.vue`); 1,628 records loaded into Supabase | 2026-06-17 → 2026-06-18 |
| Implementation: spatial analysis | Analysis preparation + KDE heatmap function | 2026-09-14 |
| Implementation: map performance + data fix | KDE returned as JSON; timezone correction | 2026-10-21 |
| Implementation: dashboard, Knox, patrol zones, RBAC, investigations | Migrations `20261102*` and `20261103*` | 2026-11-02 → 2026-11-03 |
| Implementation: persons index + AI | Migrations `20261108*`, `case-assistant` Edge Function, persons build (2,816 persons created 2026-11-08) | 2026-11-08 |
| Implementation complete | First git commit of the full system | **2026-11-09** |
| Testing: performance | Response-time test, 9 tasks × 10 runs | **2026-11-24** |
| Testing: functional / access control | Automated system test log, 44 tests | **2026-12-01** |
| Testing: AI evaluation | `scripts/ai-eval.js` run, 23 questions | **2026-12-01** |
| Deployment | Edge Functions `case-assistant` and `embed-incidents` deployed; narratives embedded | **2026-12-01** (web hosting: **[if/when hosted]**) |

Suggested wording if Chapter 3 needs one date range per phase. Adjust the
**[ ]** items to match your records:

- Requirements analysis: [start] – June 17, 2026
- System design: [start] – June 18, 2026
- Implementation (coding): June 17 – November 9, 2026
- Testing: November 24 – December 1, 2026
- Deployment: December 1, 2026 (AI functions); web hosting [date, if hosted]
