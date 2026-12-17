# Groww Weekly Review Pulse & Fee Explainer (Milestone 5)

An **n8n + MCP** workflow that turns recent public **Groww** Play Store reviews into:
1. a **weekly internal product pulse** (≤ 250 words), and
2. a **facts-only explainer for the fee users are most confused about** (≤ 6 bullets, 2 official links, "Last checked"),

then — **only after human approval** — appends the result to a Google Doc and creates a Gmail **draft** (never sent) through **MCP tools**.

> Design docs: [`Data/PRD.md`](Data/PRD.md) · [`Data/architecture.md`](Data/architecture.md) · [`Data/Implementation.md`](Data/Implementation.md)

## Final workflow (the one submitted and demoed)
[`n8n/groww_review_pulse_handbuilt.json`](n8n/groww_review_pulse_handbuilt.json): built by hand in n8n Cloud, run end to end on 17 Dec 2026. Real output: [`outputs/weekly_pulse_2026-12-17.md`](outputs/weekly_pulse_2026-12-17.md).

```
Schedule (weekly) ─► HTTP Request: reviews CSV from this repo ─► Extract from File (10,435 rows)
   ─► Filter: rating ≤ 3 ─► Limit: 150 ─► Aggregate review texts
   ─► AI Agent (Claude Haiku, Thinking off)
        ├─ tool read_official_page: reads groww.in/pricing + the Groww help page on charges
        └─ Structured Output Parser: date, top_themes, weekly_pulse, identified_fee_issue,
                                     explanation_bullets, source_links
   ─► Gmail "Send message and wait for response"  ← HUMAN APPROVAL (Approve / Decline, 48 h)
   ─► If approved = true
   ─► MCP Client ─► tool append_to_doc       (Google Doc: insert at end)
   ─► MCP Client ─► tool create_email_draft  (Gmail draft, never sent)

MCP Server Trigger (Bearer Auth, path groww-pulse-tools) exposes only those two tools.
They are not attached to the AI Agent, so nothing can be written before approval.
```

**To run it yourself**
1. In n8n: **Workflows → Import from File** → pick `groww_review_pulse_handbuilt.json`.
2. Replace the placeholders: `YOUR_EMAIL@example.com` (approval node and `create_email_draft` → To Email), `YOUR_GOOGLE_DOC_URL` (`append_to_doc`), and `YOUR_N8N_INSTANCE` in both MCP Client URLs.
3. Create and pick credentials: Anthropic (or n8n AI credits), Gmail OAuth, Google Docs OAuth, Bearer Auth (any long random token, the same one on the MCP Server Trigger and both MCP Clients).
4. In **Anthropic Chat Model → Options**, keep **Thinking Mode: Disabled** (otherwise the answer comes back empty).
5. **Publish** (the MCP Clients read the published tools), then **Execute**. Approve the email → check the Doc and Gmail **Drafts**.

## Data
- **Source:** Google Play reviews of *Groww Stocks, Mutual Fund, IPO* (`com.nextbillion.groww`), English, India.
- **Window:** 23 Sep – 15 Dec 2026 (12 weeks), **10,435 reviews** → [`data/groww_reviews.csv`](data/groww_reviews.csv), 50-row sample in [`data/groww_reviews_sample.csv`](data/groww_reviews_sample.csv), summary in [`data/reviews_summary.json`](data/reviews_summary.json).
- **Privacy:** only date, rating, text, app version and helpful-votes are kept; reviewer names are never stored; emails, phone numbers, PAN-like codes, long numbers, names written after "@" and self-introductions ("my name is …") and names after titles (Mr, Mrs, Shri …) are masked — in the collector and again inside n8n. Two reviews that were mostly private names are removed entirely ([`scripts/excluded_reviews.txt`](scripts/excluded_reviews.txt)).

```bash
pip install -r scripts/requirements.txt
python scripts/collect_reviews.py            # last 12 weeks (8–12 allowed via --weeks)
```

## Earlier versions (generated, more granular)
The versions below were built first and are kept for reference; they are tested offline but the hand-built workflow above is the one that was run live.

### How it works
```
Run now (form) ─┐
                ├─► Set run context ─► download CSV ─► clean (8–12 weeks)
Friday 10:00 ───┘
   ─► AI: ≤5 themes + keywords (65-review sample) ─► code: classify ALL reviews, count, top 3
   ─► AI: pick 3 quotes ─► code: verify each quote word-for-word
   ─► code: flag + group charge complaints ─► most-mentioned fee ─► AI: describe the confusion
   ─► fetch 2 official Groww pages ─► AI: pulse sentences + explainer bullets
   ─► code: build + check (≤250 words, ≤6 bullets, numbers on the page, no advice/PII; 1 retry)
   ─► APPROVAL (form page or Gmail approval email, 48 h)
   ─► approved only: MCP ► append_to_doc (Google Doc)  +  create_email_draft (Gmail draft)
```
- **Workflow A** [`n8n/groww_review_pulse.json`](n8n/groww_review_pulse.json): the whole pipeline above (61 nodes, sticky notes explain each section).
- **Workflow B** [`n8n/pulse_tools_mcp.json`](n8n/pulse_tools_mcp.json): an **MCP Server Trigger** (Bearer token) exposing exactly two tools, `append_to_doc` and `create_email_draft`.
- Counts are always computed in code, never by the AI. The AI makes ~6 small calls per run (fits Groq's free plan).

### How to run the earlier versions
**Simplest: one workflow to paste.** [`n8n/groww_pulse_simple.json`](n8n/groww_pulse_simple.json) does everything in one workflow (2 AI steps, approval, and the MCP server + its 2 tools at the bottom). Guide: [`docs/setup_simple.md`](docs/setup_simple.md).

**Orchestrator-agent version.** [`n8n/groww_pulse_agent.json`](n8n/groww_pulse_agent.json): one workflow where an **AI orchestrator agent** plans the analysis and writing and calls 3 code tools (`count_themes`, `get_fee_pages`, `check_draft`). Approval and the MCP writes stay fixed steps after the agent. Guide: [`docs/setup_agent.md`](docs/setup_agent.md).

**Full version (two workflows, more granular steps)**: step-by-step guide with screenshots-to-take in [`docs/setup_n8n.md`](docs/setup_n8n.md).
1. Import both JSON files into n8n (Cloud trial or self-hosted).
2. Create credentials: **Groq** (API key), **Google Docs** and **Gmail** (OAuth), and **Bearer Auth** (any long random token) used by both workflows.
3. Workflow B: set the doc URL in `append_to_doc`, your Gmail in `create_email_draft` → Options → To Email, pick the credentials, **Publish**, and copy the MCP Server Trigger's **Production URL**.
4. Workflow A: in **Set run context** fill `approver_email`, `doc_url`, `mcp_url` (the CSV link already points to this repo), pick the credentials, **Publish**.
5. Open the **Run now** form URL → wait ~2 minutes → review → **Approve** → check the Google Doc and Gmail **Drafts**.

**Offline (no accounts needed)** — needs Node.js 20+:
```bash
npm test            # 55 tests: every Code node on the real CSV, checks, approval, MCP wiring
npm run preview     # regenerates outputs/ (AI steps answered by a labelled stand-in)
npm run build       # rebuilds both workflow JSONs from n8n/code/*.js and prompts/*.md
```

## Where MCP approval happens
**Final workflow:** the Gmail node **"Send message and wait for response"** sits right after the AI Agent. It emails the approver **"Approve weekly pulse — <date>"** with the full pulse and fee explanation and **Approve / Decline** buttons, and the run pauses (up to 48 h). The **If** node continues only when `data.approved` is true; only then do the two MCP Clients call `append_to_doc` and `create_email_draft`. Decline or no answer → nothing is written. The approval time is saved at the end of each doc entry ("Approved via Gmail approval email at …").

**Earlier versions:** nothing is written to Google Docs or Gmail until a person clicks **Approve**. The approval step sits between "write the pulse" and the two MCP tool calls, and it depends on how the run started:

| Run started by | Where you approve | What you see |
|----------------|-------------------|--------------|
| **Run now** form | The next page of the same form, **"Approve this week's pulse?"** | The full pulse + fee explainer, then a required choice: *Approve — append to the doc and create the email draft* or *Reject — write nothing* |
| **Friday 10:00 schedule** | An email to you, **"Approve weekly pulse — <date>"** (Gmail *Send message and wait for approval*) | The same pulse + explainer with **Approve** / **Reject** buttons. The workflow waits up to 48 hours |

- **Approve** → workflow A calls the MCP tools `append_to_doc` and `create_email_draft` (workflow B). The pulse email is only a **draft** — the only email n8n ever sends is the approval request to you.
- **Reject**, **no answer within 48 h**, or anything else → the run ends and nothing is written. Only an explicit Approve counts (`n8n/code/read_decision.js`).
- The decision, the channel and the time are saved in the doc entry, e.g. *"Approved via the Run-now form review page at 2026-12-19T10:42:00+05:30"*, and in the n8n execution log.
- Previews: [`outputs/approval_form_preview.html`](outputs/approval_form_preview.html), [`outputs/approval_email_preview.html`](outputs/approval_email_preview.html).

## Which fee issue was identified from reviews
**Live run (17 Dec 2026): brokerage and DP (depository) charges on trades, mentioned in 25 of the 150 low-rated reviews analysed.** Users describe charges as high, unclear, or deducted in ways they did not expect, such as DP charges on sell transactions and per-order brokerage. The explanation covers equity brokerage, DP charges per sell, pledge charges, auto square-off, F&O and GST, using only the two official pages below. Full text: [`outputs/weekly_pulse_2026-12-17.md`](outputs/weekly_pulse_2026-12-17.md).

**Offline test run: brokerage and other per-order charges.** Users say they can't see the full per-order charges (brokerage, exchange and regulatory fees, GST and similar deductions) before they trade, so trades that look profitable end up with a smaller final amount than they expected.

How it was found (code sorts every charge complaint by fee type and counts them; the AI only describes the confusion):
- 289 of 3,002 analysed reviews (23 Sep – 15 Dec 2026) mention a charge or fee.
- 90 of those are about brokerage or per-order charges, and 50 of the 90 are rated 1–2★. The next biggest group, MTF / pledge interest and charges, has 26.
- Exit load (the mutual-fund fee) gets 0 mentions, so the fee issue comes from the reviews rather than being assumed.

The explainer is written only from these two official pages:
- [Groww — Pricing](https://groww.in/pricing)
- [Groww Help — What are the different charges mentioned in the report?](https://groww.in/help/brokerage-and-taxes/charges-for-delivery/what-are-the-different-charges-mentioned-in-the-report)

*(The figures come from the offline test run. The weekly n8n run recounts them each time.)*

## Outputs
**Live run, 17 Dec 2026:** [`outputs/weekly_pulse_2026-12-17.md`](outputs/weekly_pulse_2026-12-17.md) (pulse 203 words, 6 fee bullets + "Last checked", 2 official links). The same text was appended to the Google Doc and sent as a Gmail draft with subject "Weekly Product Pulse + Customer Clarification — 17 Dec 2026".

**Screenshots of the live run** (email address and photos blurred):

| | |
|---|---|
| n8n workflow | [`01_n8n_workflow.png`](docs/screenshots/01_n8n_workflow.png) |
| Approval email | [`02_approval_email_top.png`](docs/screenshots/02_approval_email_top.png) · [`03_approval_email_approve_button.png`](docs/screenshots/03_approval_email_approve_button.png) |
| Google Doc entry | [`04_google_doc_entry_top.png`](docs/screenshots/04_google_doc_entry_top.png) · [`05_google_doc_entry_fee_explainer.png`](docs/screenshots/05_google_doc_entry_fee_explainer.png) · [`06_google_doc_entry_end.png`](docs/screenshots/06_google_doc_entry_end.png) |
| Gmail draft (not sent) | [`07_gmail_draft_top.png`](docs/screenshots/07_gmail_draft_top.png) · [`08_gmail_draft_fee_explainer.png`](docs/screenshots/08_gmail_draft_fee_explainer.png) |

![n8n workflow](docs/screenshots/01_n8n_workflow.png)

**Offline run (samples):**
[`weekly_pulse.md`](outputs/weekly_pulse.md) · [`fee_explainer.md`](outputs/fee_explainer.md) · [`doc_entry_preview.txt`](outputs/doc_entry_preview.txt) · [`email_draft.md`](outputs/email_draft.md) / [`email_draft_preview.html`](outputs/email_draft_preview.html) · [`analysis_preview.json`](outputs/analysis_preview.json)

These use a clearly labelled stand-in for the AI wording; numbers, quotes and links come from the real code.
