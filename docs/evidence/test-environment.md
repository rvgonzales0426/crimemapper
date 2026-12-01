# Test environment

Recorded 2026-12-01 from the development laptop. The **client** column is what
the performance test (docs/response-times-2026-11-24.csv) and the automated
system tests ran on, *provided the 24 Nov test used this same laptop*. Fill in
the items marked **[confirm]**.

## Client (where the app runs)

| Item | Value |
| ---- | ----- |
| Device | ASUS TUF Gaming F15 (FX506LHB) |
| Processor | Intel Core i5-10300H @ 2.50 GHz, 4 cores / 8 threads |
| Memory | 8 GB (7.8 GB usable) |
| Graphics | Intel UHD Graphics + NVIDIA GeForce GTX 1650 |
| Operating system | Windows 11 Home Single Language, 64-bit (10.0.26300) |
| Browser | Google Chrome 158.0.8127.37 (installed 2026-12-01; Chrome auto-updates, so the 24 Nov version may differ) **[confirm browser used on 24 Nov]** |
| Also installed | Microsoft Edge 158.0.4370.45 |
| Network adapter | MediaTek Wi-Fi 6 MT7921 (802.11ax), link 866.7 Mbps |
| Internet connection | **[confirm: ISP / connection type / measured speed on 24 Nov]** |
| How the app was served | Vite dev server (`bun run dev`) on localhost **[confirm, or `vite build` + preview]** |

## Software stack (versions installed in the project)

| Component | Version |
| --------- | ------- |
| Vue | 3.5.38 |
| Vue Router | 5.1.0 |
| Pinia | 3.0.4 |
| Vite | 8.0.16 |
| Leaflet | 1.9.4 |
| @supabase/supabase-js | 2.108.2 |
| Bun (package manager / script runner) | 1.3.13 |

## Server (backend)

| Item | Value |
| ---- | ----- |
| Platform | Supabase (hosted), **free tier** |
| Database | PostgreSQL with PostGIS and pgvector |
| Project region | **[confirm: Supabase dashboard → Project Settings → General → Region]** |
| Access path | Requests go through Supabase's Cloudflare edge (Hong Kong edge observed on 2026-12-01) |
| Query time limits | Default role timeout; 15 s on `incidents_kde_grid`, `incidents_patrol_zones`, `persons_search`, `person_match_candidates` |
| Data volume | 1,628 incident records (2023–2025), 2,816 persons, 3,640 parsed person mentions |
| AI service | Groq API (`openai/gpt-oss-120b`, fallback `openai/gpt-oss-20b`) via the `case-assistant` Edge Function. Not yet deployed as of 2026-12-01 |

## How the measurements were taken

- **Response time (Table 7):** `docs/perf-timer.js`, pasted into the browser console. A task starts at the click and ends when no request has finished for 1.5 s, so the time includes every Supabase request the action triggers. 9 tasks × 10 runs, recorded 2026-11-24 → `docs/response-times-2026-11-24.csv`.
- **Functional / access-control tests:** `scripts/system-tests.js`, run with Bun on the same laptop against the live Supabase project with the public (anon) key and real sign-ins, so Row Level Security applies exactly as in the browser → `docs/evidence/system-tests-*.md / .csv`.
