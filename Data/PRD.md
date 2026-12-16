# PRD — Groww Weekly Review Pulse & Fee Explainer

**Project:** GrowwReviewPulse
**Milestone:** RAGs & Context Engineering (Milestone 5) — due **Dec 25, 11:59 PM IST** (LinkedIn post same day)
**Product:** Groww (same as Milestone 4)
**Status:** Draft v1 for review

---

## 1. Problem

Groww gets thousands of public app reviews. Product teams need a quick weekly read of what users are unhappy about; support teams keep answering the same confused questions about charges ("why was this amount deducted?"). Today both read reviews by hand, and support explanations are written ad hoc.

## 2. Goal

An **AI workflow** that turns recent Groww reviews into:
1. a short **internal weekly product pulse** for the product team, and
2. a **standard, facts-only explanation of the one fee users are most confused about**, for the support team —

and then, **only after a human approves**, logs the result to a shared doc and prepares an email draft, using **MCP tools**.

### Success criteria
| # | Criterion | Check |
|---|-----------|-------|
| S1 | Reviews grouped into **≤ 5 themes**; **top 3** identified with review counts | Workflow output + code check |
| S2 | **3 real user quotes** — each found word-for-word in the CSV | Code check against the CSV |
| S3 | **1 fee/charge confusion** identified *from the reviews* (with how many reviews mention it) | Output shows the count and example reviews |
| S4 | Weekly pulse **≤ 250 words** with all 4 parts | Code word count + section check |
| S5 | Fee explainer: **≤ 6 bullets**, neutral facts-only, **2 official links**, **"Last checked: <date>"** | Code check |
| S6 | **Nothing is written or drafted before approval**; rejection stops everything | Test run: reject → no doc entry, no draft |
| S7 | After approval: **doc entry appended** (6 fields) and **Gmail draft created, not sent** | Screenshots |
| S8 | Doc append and email draft run as **MCP tools** | n8n MCP Server Trigger + MCP Client calls visible in the execution log |
| S9 | Runs on demand **and** weekly | "Run now" form + Friday schedule both work |

## 3. Users

| User | Needs |
|------|-------|
| **Product team** | Weekly view of top issues, real user voice, what's trending, ideas to act on |
| **Support team** | A ready-to-paste, accurate explanation of the most-confused charge |
| **Approver** (you) | See both outputs before anything is saved or drafted; approve or reject |

## 4. Scope

### In scope
- **Source:** Groww app reviews from the **Google Play Store**, last **8–12 weeks** (target 500–2,000 reviews).
- Theme clustering, quote extraction, fee-confusion detection.
- Weekly pulse + fee explainer generation.
- Approval step, then MCP actions: **append to Google Doc** + **create Gmail draft**.
- Triggers: **"Run now" form** and **weekly schedule (Friday)**.

### Out of scope
- Replying to reviews, sending emails (drafts only), posting anywhere public.
- Personal financial or investment advice in any output.
- Real-time monitoring; other apps or app stores.

## 5. Data

### 5.1 Reviews CSV (`data/groww_reviews.csv`)
Collected once with a script (Google Play, app id `com.nextbillion.groww`), newest first, for the last 8–12 weeks.

| Column | Example | Notes |
|--------|---------|-------|
| `review_id` | `rv_0001` | Our own id (not Google's) |
| `date` | `2026-11-28` | |
| `rating` | `2` | 1–5 |
| `text` | "Why are DP charges deducted when I sold…" | Review text only |
| `app_version` | `9.42.1` | If available |
| `thumbs_up` | `12` | How many found it helpful |

**Privacy:** reviewer names, profile images and reply text are **not stored**. Review text is scanned and any emails, phone numbers or PAN-like strings are masked before analysis.

### 5.2 Official sources for the fee explainer
Chosen **after** the fee issue is known — 2 official pages that define that charge, e.g. Groww's own pricing/charges or help page, SEBI, AMFI, NSDL/CDSL, or the AMC's page (for exit load). No blogs or third-party sites.

### 5.3 Source list (deliverable, 4–6 URLs)
Google Play listing (review source) · the 2 official fee pages · Groww pricing/help page · (optional) SEBI/AMFI investor education page.

## 6. Functional requirements

### FR1 — Trigger
- **Run now:** an n8n **Form** (public link) with an optional "weeks to analyse" field (8–12, default 12).
- **Weekly:** **Schedule trigger, every Friday 10:00 IST**, same steps.

### FR2 — Load reviews
- Read the CSV, keep reviews inside the chosen window, drop empty or 1–2-word reviews, mask personal data.

### FR3 — Theme clustering (≤ 5)
- The LLM proposes **at most 5 themes** (name + one-line description) from the reviews.
- Every review is assigned to exactly one theme (or "Other").
- Output per theme: name, description, **review count**, average rating.
- **Top 3** = the 3 largest themes (ties: lower average rating first).

### FR4 — Quotes (3, real)
- Pick **3 quotes**, ideally one per top theme, from actual reviews.
- **Rule:** each quote must appear **word-for-word** in the CSV (a short excerpt is fine). A code step checks this; any quote not found is replaced with an excerpt chosen by code.
- Quotes shown with rating and date, never with the reviewer's name.

### FR5 — Fee/charge confusion (1)
- Code first flags reviews mentioning charges (e.g. *charge, fee, deducted, brokerage, DP, AMC, maintenance, GST, stamp duty, exit load, pledge, mandate, hidden*).
- The LLM groups those into specific charges and picks the **one most frequently misunderstood**, with: the fee name, what users think is happening, **number of reviews mentioning it**, and 2–3 example review ids.
- The fee must come from this step — never chosen in advance.

### FR6 — Weekly Product Pulse (≤ 250 words)
Structure (fixed headings):
1. **Top themes** — the 3 themes with counts
2. **What users are saying** — the 3 quotes
3. **Key observation** — what's going wrong or trending
4. **3 action ideas** for the product team

A code check counts words (≤ 250) and confirms the 4 sections; if it fails, the LLM is asked once to shorten; if it still fails, the run stops before approval with a clear message.

### FR7 — Fee Explainer
- **≤ 6 bullets**, neutral and facts-only: what the charge is, when it applies, how much / how it's calculated, how to see it, how to avoid surprise — **only facts stated by the 2 official pages**.
- **2 official source links** listed under the bullets.
- Ends with **"Last checked: <date the sources were fetched>"**.
- No advice ("you should…"), no opinions, no comparisons with other apps.
- Code check: bullet count, 2 links present, "Last checked" present.

### FR8 — Approval gate (before any action)
- After both outputs pass their checks, the workflow **pauses** and shows the pulse + explainer for review. The channel follows the trigger:
  - **Run-now form** → a review page in the **same form** with Approve / Reject (you're already on the page).
  - **Weekly schedule** → an **approval email** to your Gmail (n8n "send and wait for approval") with Approve / Reject buttons.
- **Approve** → FR9. **Reject** → stop; nothing is written or drafted; the run is logged as rejected.
- No answer within **48 h** counts as rejected.

### FR9 — MCP actions (after approval only)
Exposed by an n8n **MCP Server Trigger** (a separate workflow) as two tools, and called by the main workflow's **MCP Client** node — only on the Approved branch, with exact arguments (no LLM decides what is written):

1. **`append_to_doc`** → appends one entry to a Google Doc ("Groww Weekly Pulse Log"):
   ```
   date, top_themes, weekly_pulse, identified_fee_issue, explanation_bullets, source_links
   ```
2. **`create_email_draft`** → creates a **Gmail draft** (never sent) to your own address:
   - **Subject:** `Weekly Product Pulse + Customer Clarification — <date>`
   - **Body:** the weekly pulse, then the fee explanation as a reusable support snippet.

The Gmail tool only has a **Create draft** operation — there is no send operation anywhere in the workflows. The MCP server is protected with a bearer token.

### FR10 — Run record
Each run saves: date, number of reviews analysed, themes, fee issue, approval decision, doc link, draft id — for the README and demo.

## 7. Non-functional requirements

| Area | Requirement |
|------|-------------|
| **Accuracy** | Quotes verbatim; fee explainer only from official pages; counts computed from data, not guessed by the LLM |
| **Privacy** | No reviewer names stored; personal data masked; Groq key and Google credentials only inside n8n credentials |
| **Safety** | No auto-send; no action without approval; facts-only tone, no advice |
| **Cost** | Fits the n8n Cloud trial (≤ 1,000 executions) and Groq free tier: ~5–7 AI requests and ~20K tokens per run (the AI reads samples; code classifies and counts every review) |
| **Repeatability** | Same CSV → same themes and counts (LLM temperature 0); workflow exported as JSON in the repo |

## 8. Technology

| Part | Choice |
|------|--------|
| Orchestration | **n8n Cloud (trial)** |
| LLM | **Groq** (same provider as Milestone 4) via n8n's Groq Chat Model node |
| MCP | **n8n MCP Server Trigger** (exposes `append_to_doc`, `create_email_draft`) + **MCP Client** node in the main workflow |
| Approval | n8n **Form** review page (run-now) + **Gmail "send and wait for approval"** (weekly) |
| Doc | **Google Docs** (append) |
| Email | **Gmail** (create draft) |
| Checks | n8n **Code** nodes (JavaScript): quote verification, counts, word/bullet limits |
| Review collection | One-time Python script (`google-play-scraper`) → CSV committed to the repo |
| Code & docs | New GitHub repo |

## 9. Deliverables checklist

| Deliverable | Where |
|-------------|-------|
| Working prototype link | n8n "Run now" form URL |
| ≤ 3-min demo video (backup — the trial link expires) | Google Drive, view access for everyone |
| Weekly product pulse | `outputs/weekly_pulse.md` + Google Doc |
| Doc snippet showing appended entry | `outputs/doc_entry.png` |
| Email draft screenshot + text | `outputs/email_draft.png`, `outputs/email_draft.md` |
| Reviews CSV sample | `data/groww_reviews.csv` (+ a 50-row sample) |
| Source list (4–6 URLs) | `docs/sources.md` |
| README — how to run, **where MCP approval happens**, **which fee issue was found** | `README.md` |
| n8n workflow export | `n8n/groww_review_pulse.json` |
| LinkedIn post | Due Dec 25 (separate) |

## 10. Risks & mitigations

| Risk | Mitigation |
|------|-----------|
| n8n trial link stops working after 14 days | Start the trial only when the workflow is ready (~Dec 19); submit the demo video too; optional small Vercel page showing the latest outputs |
| LLM invents a quote or a count | Quotes verified against the CSV; counts computed in Code nodes |
| No clear fee confusion in the reviews | Widen the window to 12 weeks; report the top charge-related complaint honestly with its count |
| Fee explainer drifts from official facts | Explainer written only from the 2 fetched pages; links + "Last checked" required |
| Too many reviews for the LLM | The AI reads a ~65-review sample and returns themes + keywords; code classifies all reviews |
| Groq rate limits (free: ~8K tokens/min, 100 requests/day) | Small prompts, 20 s pauses between AI steps, retry-on-fail |
| Play Store scraping changes | CSV collected once and committed; the workflow reads the CSV |
| Approval sent on the wrong channel | Channel follows the trigger: form runs approve on the form, scheduled runs approve by email |

## 11. Phases (detailed in Implementation.md)
0. Project skeleton
1. Review collection → CSV
2. Review analysis (themes, quotes, fee)
3. Pulse + fee explainer generation and checks
4. Approval gate
5. MCP tools (Google Doc append, Gmail draft)
6. n8n workflow assembly + JSON export
7. Import, connect accounts, end-to-end runs
8. Deliverables, README, demo
