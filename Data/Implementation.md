# Implementation Plan — Groww Weekly Review Pulse & Fee Explainer

Based on: `Data/PRD.md` and `Data/architecture.md`
Status: Draft v1 for review

Each phase is built, checked and reviewed before the next one starts. Every phase ends with a **Done when** checklist.
**Who:** 🛠 = built in the Claude workspace · 👤 = you, in n8n / Google (click-by-click guide provided)

| Phase | Name | Who | Target date |
|-------|------|-----|-------------|
| 0 | Project skeleton | 🛠 | Dec 16 |
| 1 | Review collection → CSV | 🛠 | Dec 16 |
| 2 | Review analysis (themes, quotes, fee) | 🛠 | Dec 17 |
| 3 | Pulse + fee explainer | 🛠 | Dec 18 |
| 4 | Approval gate | 🛠 | Dec 18 |
| 5 | MCP tools (workflow B) | 🛠 | Dec 19 |
| 6 | Assemble workflow A + export JSON | 🛠 | Dec 19 |
| 7 | Import, connect accounts, end-to-end runs | 👤 + 🛠 | Dec 20–21 |
| 8 | Deliverables, README, demo | 🛠 + 👤 | Dec 21–23 |
| — | Buffer, LinkedIn post, submit | 👤 | Dec 24–25 |

> **Start the n8n Cloud trial in Phase 7 (≈ Dec 20)**, not earlier — the 14-day trial then lasts past the deadline and early grading.

---

## Phase 0 — Project skeleton 🛠

### Tasks
1. Folders from `architecture.md` §10: `data/`, `scripts/`, `prompts/`, `n8n/`, `outputs/`, `docs/screenshots/`, `.github/workflows/`.
2. `scripts/requirements.txt` (`google-play-scraper`, `pandas`), `.gitignore` (`.env`, `__pycache__/`, `.venv/`).
3. `README.md` stub: goal, scope, the three README questions as headings (how to run · where MCP approval happens · which fee issue was found).
4. `prompts/_rules.md`: the shared rule block used by every LLM prompt.

### Done when
- [x] Folder layout matches the architecture.
- [x] `pip install -r scripts/requirements.txt` works.

---

## Phase 1 — Review collection → CSV 🛠

### Tasks
1. Confirm the Groww app id on Google Play (`com.nextbillion.groww`).
2. `scripts/collect_reviews.py`:
   - fetch newest reviews (lang `en`, country `in`) in pages until older than **12 weeks** (cap 3,000);
   - keep `date, rating, text, app_version, thumbs_up`; new ids `rv_0001…`; **no user names, images or Google review ids**;
   - mask emails, phone numbers, PAN-like strings, long digit runs → `[removed]`;
   - write `data/groww_reviews.csv`, `data/groww_reviews_sample.csv` (50 rows), `data/reviews_summary.json` (count, date range, rating mix, weekly counts).
3. Quick look at the data: rating mix, most common words in 1–2★ reviews, how many mention charges — a first hint of the fee issue (the workflow still decides it).

### Done when
- [x] CSV spans **8–12 weeks** with **≥ 300 reviews** — 12 weeks (23 Sep – 15 Dec 2026), **10,437 reviews** (3,052 with 4+ words; 1,143 rated 1–2★).
- [x] No name/author column; PII masking verified on a test string (PAN, phone, email, account/Aadhaar numbers, names after "@").
- [x] Summary printed and saved (`data/reviews_summary.json`).

**First look (the workflow decides formally in Phase 2):** 278 reviews (2.7%) mention charges; **brokerage** is by far the most-mentioned charge (80 reviews, 38 rated 1–2★), and the complaint is specifically that **per-order brokerage and other deductions aren't clearly shown**, so trades look profitable until the final amount is lower. Exit load: 0 mentions.

**Note:** volume is ~870 reviews/week, far above the 3,000 cap first planned, so the cap was raised to 30,000; the analysis samples from the full set.

---

## Phase 2 — Review analysis ✅

The logic is written **once in JavaScript** (exactly what goes into the n8n Code nodes) and tested offline with Node.js on the real CSV.

### Tasks
1. `n8n/code/clean.js` — window filter, drop < 4 words, dedupe, trim to 300 chars, stats.
2. `n8n/code/sample_for_discovery.js` — ~250 representative reviews (low ratings + most helpful first, spread across weeks, some 4–5★).
3. `prompts/discover_themes.md` + JSON schema (max 5 themes).
4. `prompts/classify.md` + `n8n/code/batch.js` (batches of 40) + `n8n/code/count_themes.js` (counts, avg rating, top 3, ties → lower rating).
5. `prompts/pick_quotes.md` + `n8n/code/verify_quotes.js` (word-for-word check, normalised spaces/case; fallback excerpt from the most-helpful review of that theme).
6. `n8n/code/flag_charges.js` (keyword list) + `prompts/group_fees.md` + `n8n/code/pick_fee.js` (counts, top fee, "low signal" if < 3 mentions).
7. `n8n/code/fee_sources.js` — table **fee type → 2 official URLs**, filled in for the fee types that actually appear in the data (each URL opened and checked).
8. Offline test run: real CSV + LLM steps (Groq if `api.groq.com` is allowed in the workspace; otherwise realistic sample LLM outputs) → `outputs/analysis_preview.json`.

### Done when
- [x] ≤ 5 themes; every review assigned (or `other`); top 3 with counts from code.
- [x] 3 quotes, each `verified: true` against the CSV.
- [x] Fee issue named with mention count + examples; it comes from the data.
- [x] Fee → URL table covers that fee with 2 working **official** URLs.
- [x] Code-node tests pass (Node.js) — 11/11 (`node --test tests/test_analysis.js`).

**Result (16 Dec, offline run, `outputs/analysis_preview.json`):** 3,002 reviews analysed (23 Sep – 15 Dec), 76 batches of 40. Groq isn't reachable from the build workspace, so the LLM steps used a clearly labelled stand-in (`tests/stand_in_llm.js`); counting, quote checks and the fee choice are the real Code nodes. Fee issue: **brokerage and other per-order charges** — 96 of 289 charge-related reviews, 54 rated 1–2★, signal `ok`. Sources: groww.in/pricing + Groww Help "What are the different charges mentioned in the report?" (both opened 16 Dec). Fixes made during the run: quote candidates now match the theme's tone (complaint themes quote 1–3★ reviews), and the fallback quote is the most on-theme sentence rather than the first one. The final theme names, counts and quotes will come from Groq in n8n.

---

## Phase 3 — Pulse + fee explainer ✅

### Tasks
1. `prompts/weekly_pulse.md` — 4 fixed headings, ≤ 230 words target, counts/quotes/fee only from inputs, 3 concrete action ideas.
2. `prompts/fee_explainer.md` — ≤ 6 bullets (what / when / how much / where to see / how to avoid surprise), facts only from the 2 page texts, neutral tone.
3. `n8n/code/check_outputs.js` — pulse ≤ 250 words + 4 headings; explainer ≤ 6 bullets; banned advice words; 2 links; appends `Last checked: <date>`; returns `{passed, problems[]}`.
4. One-retry logic (fix prompt that includes the problems list).
5. Sample outputs → `outputs/weekly_pulse.md`, `outputs/fee_explainer.md`.

### Done when
- [x] Pulse ≤ 250 words with all 4 sections; quotes match the verified ones.
- [x] Explainer ≤ 6 bullets, 2 official links, "Last checked", no advice words.
- [x] Every explainer fact can be found in one of the 2 pages (spot-checked; every number is also checked by code against the page it cites).
- [x] `check_outputs.js` tests pass (good + deliberately bad examples) — 9 tests in `tests/test_outputs.js`; 22/22 across Phases 2–3.

**Result (16 Dec):**
- **Design:** the LLM writes only short sentences. Code places every count, the 3 verified quotes, the headings, the links and "Last checked" into the final text, so none of them can be changed or invented.
- **Checks:** pulse ≤ 250 words with the 4 headings and 3 actions, and the key observation must include the exact fee count. Explainer: 3–6 bullets, no advice/opinion words, no personal data, and every number (₹20, 0.1%, 18% …) must appear as a whole number on the page the bullet cites.
- **Retry:** one retry, with the list of problems sent back to the LLM. A second failure stops the run before approval.
- **New nodes:** `page_text.js` (HTML → plain text; stops if a page is missing or nearly empty), `pulse_facts.js`, `check_outputs.js`. `check_outputs.js` also prepares the 6 doc fields and the email subject and body.
- **Sample outputs:** `outputs/weekly_pulse.md` (234 words), `outputs/fee_explainer.md` (6 bullets) and `outputs/doc_and_email_preview.json`. The sentences come from the stand-in; the real ones come from Groq in n8n.
- **Fixes found while testing:**
  - Long reviews are now cut at a sentence end, so no half-sentence can be quoted.
  - Quotes are limited to 8–20 words to keep the pulse under 250.
  - The number check compares whole numbers (it had wrongly accepted "₹15" because of "0.015%").
  - **Privacy:** one review contained "My name is <real name>". A "my name is / myself" rule was added to the collector (CSV re-masked, 0 hits) and to the n8n cleaning step as a safety net, and reviews with a removed name are never quoted.
- **Test data:** groww.in is blocked from the build workspace, so the tests use `tests/fixtures/official_pages.json`, a short HTML holding the fee facts from the two pages. n8n fetches the live pages.

---

## Phase 4 — Approval gate ✅

### Tasks
1. **Form path:** Form Trigger → … → **Form** node "Review" page showing pulse + explainer (read-only) with a required choice **Approve / Reject** → IF.
2. **Schedule path:** **Gmail "Send and wait for approval"** — subject "Approve weekly pulse — <date>", body = pulse + explainer, approval type Approve/Disapprove, wait limit **48 h**.
3. **Merge decision** into `approval {approved, channel, at}`; Reject/timeout → end with a "nothing written" note.
4. Final **Form** page (form path): shows the result — doc link + "draft created" — or "rejected, nothing written".

### Done when
- [x] Neither path reaches the MCP nodes without an explicit Approve.
- [x] Reject and timeout both end the run with nothing written.
- [x] Decision + channel + time recorded for the doc entry and README.

**Result (16 Dec):**
- **Code nodes:** `approval_message.js` (review page + approval email HTML, text escaped) and `read_decision.js` (only an explicit Approve counts; reject, timeout and empty or unexpected answers all → `approved: false`, with `doc_fields`/`email` cleared so nothing downstream can write).
- **Node settings:** architecture §5.1.
- **Tests:** 9 in `tests/test_approval.js`, 31/31 across Phases 2–4.
- **Preview:** `outputs/approval_email_preview.html`.
- **Approval record:** goes into the doc entry, e.g. "Approved via the Run-now form review page at 2026-12-19T10:42:00+05:30".
- **Checked against n8n docs:** form Custom HTML is sanitised (no `<style>`/`<script>`), and Gmail's wait-time behaviour varies by version, so a missing answer is treated as "no".
- **To confirm in Phase 7:** the exact node JSON parameter names, checked by importing into a local n8n.

---

## Phase 5 — MCP tools (workflow B) ✅

### Tasks
1. **MCP Server Trigger**, path `groww-pulse-tools`, **bearer-token** auth.
2. **`append_to_doc`** — Google Docs Tool, insert text at end of "Groww Weekly Pulse Log", using the entry template (`architecture.md` §6). Tool description + parameters: `date, top_themes, weekly_pulse, identified_fee_issue, explanation_bullets, source_links, approval_note`.
3. **`create_email_draft`** — Gmail Tool, operation **Create draft** only; To = your Gmail (set in n8n); parameters `subject, body`.
4. Export → `n8n/pulse_tools_mcp.json`.

### Done when
- [x] The MCP server lists exactly 2 tools with clear descriptions.
- [x] The pulse email can only become a **draft**: workflow B has no send operation. The only email n8n ever sends is the approval request to you (workflow A, Gmail "send and wait for approval").
- [ ] Token required (a call without it is refused). Bearer auth is set in the file; the refusal itself is tested in Phase 7 on a running n8n.

**Result (16 Dec):**
- **Workflow B:** `n8n/pulse_tools_mcp.json`, generated by `n8n/build/build_workflow_b.js`. Node types and parameter names were checked against the n8n node packages (n8n-nodes-base 3.6.3, @n8n/n8n-nodes-langchain 3.6.4).
  - MCP Server Trigger: path `groww-pulse-tools`, Bearer auth.
  - `append_to_doc`: Google Docs tool, insert text at the end of the doc. Its arguments come from `$fromAI`: date, top_themes, weekly_pulse, identified_fee_issue, explanation_bullets, source_links, approval_note. Entry template: `n8n/templates/doc_entry.expr`.
  - `create_email_draft`: Gmail tool, Draft → Create, HTML, To = your Gmail.
- **Workflow A side:**
  - `mcp_calls.js` refuses unless approved and checks the subject format.
  - Two MCP Client nodes ("MCP: append_to_doc", "MCP: create_email_draft") with JSON input. If a tool fails, the MCP Client stops the run with the server's error.
  - `run_record.js` builds the Done page text.
- **Formatting:** the doc entry is plain text, and the email draft is HTML (built in `approval_message.js`).
- **Tests:** 9 in `tests/test_mcp.js`, 41/41 overall.
- **Previews:** `outputs/doc_entry_preview.txt` and `outputs/email_draft_preview.html`.
- **Fixes:**
  - Approval email → plain text (n8n escapes HTML there).
  - Review page HTML → Form Description, because the Custom HTML field can't take expressions.
  - Long reviews are cut at a word again (sentence cuts had lost text and changed counts); quotes that run into the cut are rejected instead.

---

## Phase 6 — Assemble workflow A + export ✅

### Tasks
1. Build workflow A from Phases 2–4 (nodes as in `architecture.md` §4): triggers → load → themes → quotes → fee → sources → write → checks → approval → **MCP Client** calls → run record.
2. Groq Chat Model sub-nodes (temperature 0) + Structured Output Parsers with the Phase 2–3 schemas.
3. ~~Batch loop~~ → replaced by code classification (see Result); 20 s pauses between AI steps and retry-on-fail on LLM, HTTP and MCP nodes.
4. Sticky notes in the canvas explaining each section (helps you and the graders).
5. **Local test:** run n8n in the workspace, import both JSONs, run with Google nodes stubbed and Groq live or mocked; fix wiring.
6. Export → `n8n/groww_review_pulse.json`.

### Done when
- [x] Both JSONs import cleanly into a fresh n8n.
- [x] A local run reaches the approval step with valid pulse + explainer.
- [x] Approve → both MCP calls fire with the right arguments (stubbed); Reject → none.

**Result (16 Dec):**

*Design change (Groq free plan ≈ 8K tokens/min, 200K/day, 100 requests/day):*
- Classifying all reviews with the AI (76 calls, ~270K tokens) would not fit.
- Now the AI names ≤ 5 themes **with keywords** from a ~65-review sample, and **code classifies all 3,002 reviews** (`classify.js`). Code also sorts all charge complaints by fee type (`group_fees.js`). The AI only writes one sentence about the top fee's confusion (`prompts/describe_fee.md`).
- That's ~5–7 AI calls and ~20K tokens per run, with 20 s pauses between AI steps. `batch.js`, `classify.md` and `group_fees.md` are retired.
- Fee rules: specific fees are checked before the broad brokerage rule, and "interested" / "under maintenance" no longer count as fees.
- The explainer request is kept small: page text keeps fee lines first, ≤ 4,500 chars per page.

*Workflow A:* `n8n/groww_review_pulse.json`, 61 nodes incl. 6 sticky notes, generated by `n8n/build/build_workflow_a.js` from the tested `n8n/code/*.js` and `prompts/*.md` (`npm run build`).

*Checks:*
- **Schema check:** `tests/validate_n8n.js` checks every node of both workflows against n8n's own parameter schemas (n8n-nodes-base 3.6.3 / langchain 3.6.4), including unknown or misspelled settings. All pass.
- **Local n8n (2.50.12):**
  - Both files import cleanly.
  - Workflow B publishes once accounts are attached.
  - The MCP server refuses calls with no token or a wrong token (HTTP 403), accepts the right token, and lists exactly `append_to_doc` (7 arguments) and `create_email_draft` (subject, body).
- **Wiring runs:** run with a test copy (AI steps → stand-in answers, Google tools → echo tools; everything else real):
  - **Approve** → both MCP calls reach workflow B with the right arguments → Done page.
  - **Reject** → no MCP calls → Rejected page.
  - **Bad AI output twice** → one retry, then the run stops before approval.
- **Tests:** `tests/test_workflow_a.js` (10), 55/55 overall (`npm test`).

---

**16 Dec:** `docs/setup_n8n.md` written (accounts → credentials → import B → import A → first run → deliverables → troubleshooting). Repo: https://github.com/pratibha0707ps/Groww-V2

## Phase 7 — Import, connect, end-to-end runs 👤 + 🛠

Guide: `docs/setup_n8n.md` (screenshots + exact clicks).

### Tasks (you, guided)
1. Start the **n8n Cloud trial**.
2. Create credentials: **Groq** (new key), **Google** (Docs + Gmail, OAuth sign-in), **MCP bearer token** (any long random text, same in both workflows).
3. Create the Google Doc **"Groww Weekly Pulse Log"** and select it in `append_to_doc`.
4. Import workflow B → set your Gmail address → **Activate** → copy its MCP URL into workflow A's MCP Client.
5. Import workflow A → select credentials → **Activate**.
6. Test runs: **(a) Reject** via form · **(b) Approve** via form · **(c) Approve via email** (use "Execute workflow" on the schedule trigger).

### Checks (I can verify through your Chrome on request)
- Doc has 2 entries (b, c) with all 6 fields; nothing from (a).
- 2 Gmail drafts, **unsent**, subject `Weekly Product Pulse + Customer Clarification — <date>`.

### Done when
- [ ] All 3 test runs behave as expected.
- [ ] The public form link works in a private/incognito window.

---

## Phase 8 — Deliverables 🛠 + 👤

### Tasks
1. `outputs/weekly_pulse.md`, `outputs/fee_explainer.md`, `outputs/email_draft.md` from the approved run.
2. Screenshots 👤: doc entry, Gmail draft, approval page/email, n8n canvas (both workflows), execution log showing the MCP calls.
3. `docs/sources.md` — 4–6 URLs (Play Store listing, 2 official fee pages, Groww pricing/help, + 1 education page).
4. `README.md` — overview, architecture diagram, **how to run**, **where MCP approval happens** (with screenshot), **which fee issue was identified** (name, mention count, quotes), outputs, sources, known limits.
5. Demo video ≤ 3 min 👤 (script provided): run form → results → approve → doc + draft.
6. Optional: `.github/workflows/refresh_reviews.yml` (weekly CSV refresh); optional tiny Vercel page showing the latest outputs (works after the trial ends).
7. New GitHub repo → push; update the submission form.

### Done when
- [ ] Every item in the PRD §9 checklist exists in the repo.
- [ ] README answers the three required questions.
- [ ] Submission form: GitHub link · prototype link (form URL) · demo video link.
