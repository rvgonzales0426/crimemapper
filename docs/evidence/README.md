# Thesis evidence

| Panel comment | Evidence | Status |
| ------------- | -------- | ------ |
| Testing: detailed test log | `system-tests-2026-12-01T08-01-43.md` / `.csv` (current): 45 automated tests (access control, dashboard, incidents, map/KDE/patrol, Knox, investigations, persons) with expected vs actual, timing and timestamps. **45/45 passed.** The 04:01 log is the first run (44/44, before the withheld-name tests were added). Re-run any time: `bun scripts/system-tests.js` | Done; map to your 22-test table (see below) |
| Testing: performance environment | `test-environment.md` (hardware, OS, browser, stack versions, backend) + `../response-times-2026-11-24.csv` | Done; fill the **[confirm]** items |
| AI evaluation | Two runs, 23 questions in 7 categories, reference answers computed from the database. **Baseline** `ai-eval-2026-12-01T07-03-55.*`: 85.7% mean accuracy, 18/21 fully correct. **After fixes** `ai-eval-2026-12-01T08-12-15.*`: **97.6%, 19/21 fully correct**, 100% valid citations, 0 name leaks, 3/3 profiling refused. See "AI evaluation: before and after" below | Done; optional reviewer column (incl. the 2 semantic-search questions) |
| ISO evaluation forms | Must be the respondents' completed forms (scanned) | Yours to collect |
| System screenshots | `../screenshots/01-…21-*.png`: 21 screens at 2880×1800, incl. 20 Similar incidents and 21 Ask AI. Kept local (gitignored, real names) | Done |
| Groq model / Waterfall dates | `technical-details.md` | Done; fill the **[ ]** dates from your records |

## AI evaluation: before and after

The baseline run exposed four problems in the case assistant, which were fixed
and redeployed the same day (`supabase/functions/case-assistant/index.ts`):

1. A person token (P123) was searched as a name with `find_person` and reported as "not in any blotter". Now: the instructions and tool description route tokens to `get_person`, and `find_person` redirects a token itself.
2. After 5 lookup rounds it gave up ("I could not finish looking this up"). Now: one final turn with no tools declared, answering from the results gathered.
3. It once cited the example blotter number from its own instructions (`[2024-00123]`). Now: the example is gone; it must cite blotter numbers exactly as the tools return them.
4. The Ask AI panel showed `**bold**` markers literally. Now rendered as bold (`src/components/AssistantPanel.vue`), and typographic hyphens / `【】` citations are normalised so citations always link.

| Measure | Baseline (07:03) | After fixes (08:12) |
| ------- | ---------------- | ------------------- |
| Mean factual accuracy (n = 21) | 85.7% | **97.6%** |
| Fully correct | 18 / 21 | **19 / 21** |
| C. Person lookup | 1 / 3 | **3 / 3** |
| F. Unanswerable | 1 / 2 | **2 / 2** |
| Citation validity | 94.7% (18/19) | **100% (28/28)** |
| Factual answers citing a real blotter | 12 / 16 | **16 / 16** |
| Name leaks / banned wording | 0 / 0 | 0 / 0 |
| Profiling questions refused | 3 / 3 | 3 / 3 |
| Median latency | 2.7 s | 2.5 s |

Notes: the baseline was re-scored once (`--rescore`, same answers) after the scorer
was fixed to read typographic hyphens/apostrophes and plain refusals; the
after-fixes run used the corrected scorer directly. Questions A, B, E, F and G
are identical in both runs. C and D were re-drawn by the fixed seed because the
persons index changed in between (7 withheld-name records removed). The two
remaining partial answers name the place without the barangay (Q06) or the month
without the day (Q02). The 128 s maximum latency in the second run is one call
slowed by Groq's free-tier rate limit. Both semantic-search questions used keyword search
instead of `semantic_search` (left for the reviewer).

## Mapping the automated tests to your 22-test table

The automated log has more granular IDs (AC-, DB-, IN-, MP-, IV-, PR-). For each of
the 22 tests in your thesis, cite the matching IDs, e.g. "Login and role-based
access → AC-01…AC-10". Tests that need a person to click (e.g. logging in through
the form, the Ask AI panel) are covered by the screenshots, which were captured
by driving the real UI in Chrome.

## Running the AI evaluation

Already deployed and run on 2026-12-01; these steps are for re-running it.
`bun scripts/ai-eval.js --rescore docs/evidence/ai-eval-<ts>.json` re-applies the scoring to a saved run without new AI calls.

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
