# Architecture — Groww Weekly Review Pulse & Fee Explainer

Based on: `Data/PRD.md`
Status: Draft v1 for review

---

## 1. Overview

Everything runs in **n8n Cloud** as **two workflows**:

| Workflow | Role |
|----------|------|
| **A. `Groww Review Pulse`** (main) | Trigger → load reviews → analyse → write pulse + fee explainer → **approval** → call MCP tools |
| **B. `Pulse Tools (MCP Server)`** | An **MCP Server Trigger** exposing two tools: `append_to_doc` (Google Docs) and `create_email_draft` (Gmail) |

Workflow A is the **MCP client**: after approval it calls workflow B's tools over MCP. Nothing can reach Google Docs or Gmail except through those two tools, and workflow A only calls them on the **Approved** branch.

A one-time **Python script** collects the Groww Play Store reviews into a CSV that is committed to the GitHub repo; workflow A reads that CSV from GitHub.

```mermaid
flowchart LR
  subgraph PREP["One-time (and optional weekly refresh)"]
    P[scripts/collect_reviews.py<br/>Google Play] --> CSV[(data/groww_reviews.csv<br/>in GitHub)]
  end

  subgraph A["Workflow A — Groww Review Pulse (n8n)"]
    T1[Run now form] --> L
    T2[Every Friday 10:00 IST] --> L
    L[Load + clean reviews] --> TH[Themes ≤5<br/>+ top 3]
    TH --> Q[3 verified quotes]
    TH --> F[Fee confusion]
    F --> S[Fetch 2 official pages]
    Q --> G[Write pulse + fee explainer]
    S --> G
    G --> C{Checks pass?}
    C -- no --> X[Stop + error note]
    C -- yes --> AP{{APPROVAL}}
    AP -- reject / timeout --> R[Stop, nothing written]
    AP -- approve --> MC[MCP Client]
  end

  subgraph B["Workflow B — Pulse Tools (MCP Server)"]
    MS[MCP Server Trigger] --> T_DOC[append_to_doc<br/>Google Docs]
    MS --> T_MAIL[create_email_draft<br/>Gmail — draft only]
  end

  CSV --> L
  MC -- MCP --> MS
```

---

## 2. Components

| Part | Tool / node | Notes |
|------|-------------|-------|
| Review collection | Python `google-play-scraper` (one-time) | App id `com.nextbillion.groww`, language `en`, country `in`, newest first, last 12 weeks |
| Storage of reviews | CSV in the GitHub repo | Read by n8n from the raw GitHub URL |
| Orchestration | n8n Cloud (trial) | Two workflows, exported as JSON into the repo |
| LLM | **Groq** Chat Model node, temperature 0 | Same provider as Milestone 4; JSON output via Structured Output Parser |
| Checks & counts | n8n **Code** nodes (JavaScript) | Counting, quote verification, word/bullet limits — never left to the LLM |
| Official pages | **HTTP Request** + **HTML** (extract text) | Exact URLs, no crawling |
| Approval | n8n **Form** (Run-now path) · **Gmail "Send and wait for approval"** (weekly path) | See §5 |
| MCP | **MCP Server Trigger** (workflow B) · **MCP Client** (workflow A) | Tools called with exact arguments — no LLM decides what gets written |
| Doc | **Google Docs** tool node, "Insert / append text" | Doc: "Groww Weekly Pulse Log" |
| Email | **Gmail** tool node, **Create draft** | To your own address; no Send node exists anywhere |

---

## 3. Data collection (Phase 1)

`scripts/collect_reviews.py`:
1. Fetch newest Groww reviews (English, India) page by page until reviews are older than 12 weeks (cap ~3,000).
2. Keep `date, rating, text, app_version, thumbs_up`; assign `review_id` = `rv_0001…` (Google's ids and **user names are dropped**).
3. Mask personal data in text: emails, phone numbers, PAN-like strings, long account numbers → `[removed]`.
4. Write `data/groww_reviews.csv` + `data/groww_reviews_sample.csv` (50 rows) + a summary (row count, date range, rating mix).

**Weekly freshness (optional, Phase 8):** a scheduled GitHub Action runs the same script every Friday 09:00 IST and commits the new CSV, so the 10:00 n8n run always reads fresh reviews.

---

## 4. Workflow A — node by node

### 4.1 Triggers
| Node | Settings |
|------|----------|
| **On form submission** (Form Trigger) | Title "Groww Weekly Review Pulse"; field *Weeks to analyse* (number, 8–12, default 12) |
| **Schedule Trigger** | Every Friday, 10:00, timezone Asia/Kolkata |
| **Set run context** (Set) | `run_date` (today), `weeks` (form value or 12), `channel` = `form` or `schedule`, `approver_email` (your Gmail, for schedule-run approvals) |

### 4.2 Load and clean reviews
| Node | Does |
|------|------|
| **HTTP Request** | GET `https://raw.githubusercontent.com/<you>/<repo>/main/data/groww_reviews.csv` |
| **Extract from File** (CSV) | One item per review |
| **Code: clean** | Keep reviews inside the window; drop texts under 4 words; de-duplicate; trim each text to 300 chars; output `reviews[]` + stats (count, date range, average rating) |

### 4.3 Themes (≤ 5) and top 3
Groq's free plan allows ~8K tokens/minute, 200K tokens/day and 100 requests/day, so the AI never reads all ~3,000 reviews. Theme finding is **discover (AI) → classify all (code) → count (code)**:

| Node | Does |
|------|------|
| **Code: sample for discovery** | ~65 reviews: 50 of the 1–3★ reviews (most thumbs-up first, spread across weeks) + 15 of the 4–5★ reviews, each shortened to 200 chars (~4K tokens) |
| **LLM: discover themes** | Returns **≤ 5 themes** `{id, name, description, keywords[10–25]}` (Structured Output Parser enforces max 5); keywords include Hinglish/misspellings, never generic words |
| **Code: classify all reviews** | Places **every** analysed review in the theme whose keywords it matches most (whole words; ties → earlier theme; no match → `other`). Too few keywords → adds words from the theme name/description. Reports matches per theme |
| **Code: count** | Counts per theme, average rating per theme, **top 3** = largest (ties → lower rating). Counts come from code, not the LLM |

### 4.4 Quotes (3, verified)
| Node | Does |
|------|------|
| **LLM: pick quotes** | For each top theme, the review id + a short excerpt (≤ 25 words) that best represents it |
| **Code: verify quotes** | Each excerpt must appear **word-for-word** in that review's text (case/space-insensitive). If not, replace it with the first sentence of the most-helpful review in that theme. Attach rating + date, never a name |

### 4.5 Fee confusion
| Node | Does |
|------|------|
| **Code: flag charge reviews** | Keyword match: *charge(s), fee(s), deducted, brokerage, DP, demat, AMC, maintenance, GST, stamp duty, exit load, pledge, MTF, interest, mandate, hidden, extra money, square-off, STT …* |
| **Code: group fee complaints** | Sorts **all** flagged reviews by fee type with fixed, readable rules (DP, MTF/pledge, mutual-fund charges, maintenance, then brokerage/per-order, then payment/withdrawal); each review counted once |
| **Code: pick fee** | Counts per fee; picks the **most-mentioned**; keeps 3 examples and up to 10 for the AI. Fewer than 3 mentions → "low signal" (said honestly) |
| **LLM: describe fee confusion** | One neutral sentence on what users misunderstand, from the 10 real examples (code's own description is used if the answer is unusable) |
| **Code: map fee → official URLs** | Lookup table of **2 official URLs per fee type** (Groww pricing + help pages, opened and checked) |

### 4.6 Official pages
| Node | Does |
|------|------|
| **HTTP Request** ×2 | Fetch the 2 URLs (exact URLs only) |
| **Split Out** → **HTTP Request** (text) → **Code: page text** | HTML → plain text; fee lines kept first; ≤ 4,500 chars per page |
| **Set: last_checked** | Today's date (the fetch date) |

If a page fails to load, the run stops before approval with a clear message — the explainer is never written without its sources.

### 4.7 Write pulse + explainer
| Node | Output |
|------|--------|
| **LLM: weekly pulse** | Markdown with 4 fixed headings: *Top themes · What users are saying · Key observation · 3 action ideas*. Uses only the counts, quotes and fee from earlier nodes |
| **LLM: fee explainer** | ≤ 6 bullets, facts-only, **only from the 2 page texts**; returns bullets + which page each fact came from |
| **Code: checks** | Pulse ≤ 250 words and 4 headings · explainer ≤ 6 bullets · no advice words ("should", "recommend", "best") · 2 links attached · "Last checked: <date>" appended by code |
| **IF: passed?** | Failed once → ask the LLM to shorten/fix (one retry) → still failing → stop with the reason |

### 4.8 Approval gate
See §5. Output: `approved: true/false`, `approved_by_channel`, `approved_at`.

### 4.9 MCP calls (Approved branch only)
| Node | Calls |
|------|-------|
| **Prepare MCP calls** (Code, `mcp_calls.js`) | Refuses unless `approved === true`; builds `append_args` and `draft_args` |
| **MCP: append_to_doc** (MCP Client, Streamable HTTP, Bearer, JSON input `{{ $json.append_args }}`) | `{date, top_themes, weekly_pulse, identified_fee_issue, explanation_bullets, source_links, approval_note}` |
| **MCP: create_email_draft** (MCP Client, same server, JSON input `{{ $('Prepare MCP calls').first().json.draft_args }}`) | `{subject, body}` with subject `Weekly Product Pulse + Customer Clarification — <date>`; body is HTML |
| **Run record** (Code, `run_record.js`) | doc link, draft id, counts, fee, approval info → shown on the form's final page |

MCP endpoint used by both client nodes: `https://<your-n8n>.app.n8n.cloud/mcp/groww-pulse-tools` (the production URL appears once workflow B is published). `Set run context` also holds `doc_url` for the Done page.

---

## 5. Approval design

Two channels, matched to how the run started:

| Run started by | Approval channel | Why |
|----------------|------------------|-----|
| **Run now form** | The **same form** shows a review page (pulse + explainer) with **Approve / Reject** | You're already on the page |
| **Friday schedule** | **Gmail "Send and wait for approval"**: an email to you with the pulse + explainer and **Approve / Reject** buttons | Nobody is on a form at 10:00 on a Friday |

- Both channels pause the workflow; **no MCP tool runs until Approve**.
- **Reject** or **no answer in 48 h** → the run ends; nothing is appended or drafted.
- Approve/Reject is recorded in the doc entry's run record and the n8n execution log (the "where MCP approval happens" evidence for the README).
- The Gmail tool in workflow B has **only "Create draft"** — there is no send operation anywhere in either workflow.

```mermaid
sequenceDiagram
  participant U as You
  participant A as Workflow A
  participant B as MCP Server (Workflow B)
  participant D as Google Doc
  participant M as Gmail
  A->>U: Review page / approval email (pulse + explainer)
  alt Reject or 48 h timeout
    U-->>A: Reject
    A-->>A: Stop — nothing written
  else Approve
    U-->>A: Approve
    A->>B: MCP call append_to_doc(entry)
    B->>D: Append entry
    A->>B: MCP call create_email_draft(subject, body)
    B->>M: Create draft (not sent)
    A->>U: Done page: doc link + draft
  end
```

### 5.1 Node settings (built in Phase 4)

| # | Node | Type | Settings |
|---|------|------|----------|
| 1 | **Build approval message** | Code (`approval_message.js`) | Only runs on `passed: true`. → `review_html` (only tags n8n's form description keeps; text escaped), `email_subject`, `email_text` (plain text — n8n escapes HTML in approval emails), `channel` |
| 2 | **Which approval channel?** | Switch | `{{ $json.channel }}` = `form` → output 1 · `schedule` → output 2 |
| 3a | **Review and approve** | n8n Form, *Next Form Page* | Options → Form Title "Approve this week's pulse?", **Form Description** = `{{ $json.review_html }}` (the Custom HTML field can't take expressions; the description can), Button Label "Submit decision" · one field: **Radio Buttons** "Decision" (required): `Approve — append to the doc and create the email draft` / `Reject — write nothing` |
| 3b | **Ask for approval by email** | Gmail, *Send message and wait for approval* | To: `{{ $('Set run context').first().json.approver_email }}` (your own address) · Subject `{{ $json.email_subject }}` · Message `{{ $json.email_text }}` (plain text) · Response Type **Approval** · Approval type **Approve and Disapprove**, labels `Approve — write to doc + draft` / `Reject` · Option **Limit Wait Time: 48 hours** |
| 4 | **Read decision** | Code (`read_decision.js`) | Only an explicit Approve counts (`Decision` starts with "Approve" on the form, `data.approved === true` from Gmail). Reject, timeout or anything else → `approved: false`, and `doc_fields`/`email` are set to `null` |
| 5 | **Approved?** | IF | `{{ $json.approved }}` is true → MCP calls (Phase 5) · false → node 6 |
| 6 | **Stopped — which channel?** | Switch | `form` → Form Ending **"Rejected"** ("Nothing was written to the doc or Gmail.") · `schedule` → No-op **"Stop — nothing written"** |
| 7 | **Done** (form only) | n8n Form, *Form Ending* | After the MCP calls: "Appended to the Google Doc and created an email draft (not sent)" + doc link |

`Set run context` gains one field, `approver_email` (your Gmail address), used only by node 3b.
If Gmail's wait ends without a decision, some n8n versions resume with no data and others end the execution there. Both mean nothing is written, and node 4 handles the first case.

---

## 6. Workflow B — MCP server

| Node | Settings |
|------|----------|
| **MCP Server Trigger** | Path `groww-pulse-tools`; authentication: **Bearer token** (stored as an n8n credential; workflow A's MCP Client uses the same token) |
| **Tool: `append_to_doc`** (Google Docs Tool) | Operation: update/insert text at end of doc "Groww Weekly Pulse Log"; text built from the 6 fields (template below) |
| **Tool: `create_email_draft`** (Gmail Tool) | Resource **Draft**, Operation **Create**; Email type HTML; Options → To = your Gmail; Subject and Body from the call arguments (`$fromAI('subject')`, `$fromAI('body')`) |

**Doc entry template**
```
──────── Weekly Pulse — {date} ────────
Top themes: {top_themes}
Weekly pulse:
{weekly_pulse}
Identified fee issue: {identified_fee_issue}
Explanation:
{explanation_bullets}
Sources: {source_links}
Approved via {channel} at {approved_at}
```

**Email body template**
```
Weekly Product Pulse — {date}
{weekly_pulse}

— Customer clarification: {fee_name} (reusable support snippet) —
{explanation_bullets}
Sources: {source_links}
Last checked: {last_checked}
```

---

## 7. Data contracts (JSON between nodes)

```jsonc
// after 4.3
"themes": [{"id":"t1","name":"App crashes during market hours","description":"…","count":212,"avg_rating":1.6}],
"top3": ["t1","t3","t2"],
// after 4.4
"quotes": [{"theme":"t1","review_id":"rv_0412","text":"…","rating":1,"date":"2026-11-28","verified":true}],
// after 4.5
"fee_issue": {"fee_name":"DP charges","what_users_think":"…","mentions":37,"examples":["rv_0105","rv_0877"],"signal":"ok"},
"sources": [{"title":"…","url":"https://…"}, {"title":"…","url":"https://…"}],
"last_checked": "2026-12-19",
// after 4.7
"weekly_pulse": "## Top themes …",            // ≤ 250 words
"explanation_bullets": ["…", "…"],            // ≤ 6
// after 4.8
"approval": {"approved": true, "channel": "form", "at": "2026-12-19T10:42:00+05:30"}
```

---

## 8. Prompts (outline — full text in `prompts/`)

All LLM nodes: Groq, temperature 0, JSON output with a schema, and this shared rule block:
> Use only the data provided. Do not invent reviews, numbers or facts. No investment advice, no opinions on whether to use Groww. Keep user quotes exactly as written.

| Prompt | Key instructions |
|--------|------------------|
| `discover_themes` | ≤ 5 distinct, non-overlapping themes about the **product experience**; short names; one-line descriptions |
| `describe_fee` | One neutral sentence on the confusion, from 10 real examples |
| `pick_quotes` | One quote per top theme; copy an exact excerpt ≤ 25 words; prefer specific, non-abusive reviews |
| `group_fees` | Group charge-related reviews by the specific charge; describe the misunderstanding in neutral words |
| `weekly_pulse` | 4 headings, ≤ 230 words (margin under 250), counts as given, quotes verbatim, 3 concrete product actions |
| `fee_explainer` | ≤ 6 bullets: what it is, when it applies, amount/how calculated, where to see it, how to avoid surprise; only facts from the two texts; neutral tone |

---

## 9. Credentials (entered in n8n only — never in the repo or chat)

| Credential | Used by |
|------------|---------|
| Groq API key | All LLM nodes (workflow A) |
| Google (OAuth) — Docs + Gmail | Workflow B tools; Gmail approval email (workflow A) |
| MCP bearer token | Workflow B trigger + workflow A MCP Client |

---

## 10. Repository structure

```
GrowwReviewPulse/
├── Problemstatement.txt
├── Data/                     PRD.md · architecture.md · Implementation.md
├── data/                     groww_reviews.csv · groww_reviews_sample.csv · reviews_summary.json
├── scripts/                  collect_reviews.py · check_outputs.py (offline checks) · requirements.txt
├── prompts/                  one .md per LLM prompt (copied into the n8n nodes)
├── n8n/                      groww_review_pulse.json (workflow A) · pulse_tools_mcp.json (workflow B)
├── outputs/                  weekly_pulse.md · fee_explainer.md · doc_entry.png · email_draft.png · email_draft.md
├── docs/                     sources.md · setup_n8n.md (click-by-click) · screenshots/
├── .github/workflows/        refresh_reviews.yml (optional weekly CSV refresh)
└── README.md
```

---

## 11. Testing

| What | How |
|------|-----|
| CSV | Script prints row count, date range (must span 8–12 weeks), rating mix; check no names/PII columns |
| Analysis logic | The same Code-node JavaScript is unit-tested locally on the real CSV with sample LLM outputs (counts, quote verification, limits) |
| Workflow JSON | Imported and run in a **local n8n** in the build workspace with Google steps replaced by stubs, to catch wiring errors before you import it |
| LLM steps | Run in your n8n with your Groq key (or in the workspace if `api.groq.com` is allowed) |
| Approval | Three test runs: **reject** (nothing written) · **approve via form** · **approve via email** |
| End to end | Doc entry has all 6 fields; Gmail draft exists, unsent; subject matches the brief |

---

## 12. Phase map

| Phase | Name | Output |
|-------|------|--------|
| 0 | Project skeleton | Folders, README stub, prompts folder |
| 1 | Review collection | `data/groww_reviews.csv` (8–12 weeks, names removed) |
| 2 | Review analysis | Themes, counts, verified quotes, fee issue (+ fee→URL table) — tested offline |
| 3 | Pulse + fee explainer | Prompts + checks; sample outputs in `outputs/` |
| 4 | Approval gate | Form review page + Gmail approval |
| 5 | MCP tools | Workflow B (MCP server: Docs append, Gmail draft) |
| 6 | Assemble workflow A + export JSON | Both workflow JSONs, tested in local n8n |
| 7 | Import + connect + end-to-end runs | Your n8n Cloud: credentials, 3 test runs |
| 8 | Deliverables | README, source list, screenshots, demo video, optional weekly CSV refresh |

---

## 12. Groq budget per run (free plan)
| AI step | Input size | Calls |
|---------|-----------|-------|
| Discover themes | ~4K tokens (65 short reviews) | 1 |
| Pick quotes | ~2K tokens (3 × 8 candidates) | 1 |
| Describe fee confusion | ~0.7K tokens (10 examples) | 1 |
| Write pulse | ~0.5K tokens (facts) | 1 (+1 retry) |
| Write fee explainer | ~2.6K tokens (2 pages, fee lines first) | 1 (+1 retry) |

≈ 5–7 requests and ≈ 15–20K tokens per run. Four 20-second **pauses** between AI steps keep each minute under 8K tokens. Model: `openai/gpt-oss-120b` (Groq production model; selectable in each Groq node).
