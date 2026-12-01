# Thesis evidence

| Panel comment | Evidence | Status |
| ------------- | -------- | ------ |
| Testing: detailed test log | `system-tests-2026-12-01T04-01-00.md` / `.csv`: 44 automated tests (access control, dashboard, incidents, map/KDE/patrol, Knox, investigations, persons) with expected vs actual, timing and timestamps. **44/44 passed.** Re-run any time: `bun scripts/system-tests.js` | Done; map to your 22-test table (see below) |
| Testing: performance environment | `test-environment.md` (hardware, OS, browser, stack versions, backend) + `../response-times-2026-11-24.csv` | Done; fill the **[confirm]** items |
| AI evaluation | `scripts/ai-eval.js`: 23 questions in 7 categories, reference answers computed from the database, automatic scoring + a reviewer column | Ready; needs the functions deployed (below) |
| ISO evaluation forms | Must be the respondents' completed forms (scanned) | Yours to collect |
| System screenshots | `../screenshots/01-…19-*.png`: 19 screens at 2880×1800 | Done (Ask AI answer screenshot after deployment) |
| Groq model / Waterfall dates | `technical-details.md` | Done; fill the **[ ]** dates from your records |

## Mapping the automated tests to your 22-test table

The automated log has more granular IDs (AC-, DB-, IN-, MP-, IV-, PR-). For each of
the 22 tests in your thesis, cite the matching IDs, e.g. "Login and role-based
access → AC-01…AC-10". Tests that need a person to click (e.g. logging in through
the form, the Ask AI panel) are covered by the screenshots, which were captured
by driving the real UI in Chrome.

## Running the AI evaluation

1. Log the Supabase CLI in (opens a browser): `bunx supabase login`
2. Deploy both functions:
   `bunx supabase functions deploy embed-incidents --project-ref isxanmbxmjardaemhtzh --use-api`
   `bunx supabase functions deploy case-assistant --project-ref isxanmbxmjardaemhtzh --use-api`
3. Set the Groq key (from console.groq.com):
   `bunx supabase secrets set GROQ_API_KEY=<key> --project-ref isxanmbxmjardaemhtzh`
4. Embed the narratives (needed for Similar incidents and semantic search; takes a while on the free tier): `bun scripts/embed-incidents.js`
5. Preview the questions: `bun scripts/ai-eval.js --dry-run`
6. Run it (~10–15 min; spaced out for Groq's free-tier limit): `bun scripts/ai-eval.js`
   → `ai-eval-<timestamp>.md` (summary tables), `.csv` (every question, reference answer, AI answer, scores) and `.json`.
7. Optional, for a human-rated score: open the .csv and fill `reviewer_verdict`
   (Correct / Partly / Incorrect). The two semantic-search questions (E) are graded this way only.

What it measures: factual accuracy against database-computed answers, citation
validity (every cited blotter exists), relevance of cited blotters, name leaks
past the masking step, banned wording ("offender"/"criminal"), refusal of
profiling questions, abstaining on unanswerable questions, tool choice, and latency.

## Test accounts

Both scripts create their own temporary accounts (`@crimemapper.test`). The
system tests and screenshot run delete theirs at the end. The AI evaluation
**deactivates** its account rather than deleting it, so every call stays
attributed in `ai_requests`. Side effects of the runs: investigation case
numbers skip the ids the temporary cases used (case numbers come from the row id, so the
first real case will not be INV-2026-0001), and `person_events` keeps the "view" rows the tests generated,
with the actor cleared.
