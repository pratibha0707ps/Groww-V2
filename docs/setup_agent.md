# Orchestrator-agent version: one workflow to paste into n8n

`n8n/groww_pulse_agent.json` does the same job as the simple version, but the middle is run by an **AI orchestrator agent** that plans the work and calls tools:

```
Form / Friday 10:00 → Settings → download CSV → Prepare data (code) → fetch 2 official pages
   → ORCHESTRATOR AGENT (Groq)
        ├─ count_themes   (code: counts EVERY review into the agent's themes, top 3, real quotes)
        ├─ get_fee_pages  (code: top fee found by code + its 2 official Groww pages)
        └─ check_draft    (code: all rules — the agent fixes its draft until it PASSES)
   → Final build + check (code re-does the counting + checks; the agent can't skip them)
   → approval (form page, or Gmail approval email on Fridays)
   → MCP: append_to_doc + create_email_draft      ← fixed steps, never the agent
MCP Server Trigger + 2 tools (bottom of the same workflow)
```

**What the agent controls:** analysis and writing only. It has **no** tool that writes to Google Docs or Gmail. Approval and the two MCP writes are fixed steps after it, so nothing is written without your **Approve**.

**Simple vs agent:** both meet the brief. The agent version is more "agentic" (good for the demo video), and a bit slower and less predictable. Use **one** of the three workflow files at a time; they all use the MCP path `groww-pulse-tools`.

---

## Setup (same steps as the simple version)
1. **Accounts + credentials:** Parts 1–2 of [`setup_n8n.md`](setup_n8n.md) (Groq, Google Docs, Gmail, Bearer Auth "Groww pulse MCP token").
2. **Paste:** open `n8n/groww_pulse_agent.json` on GitHub → **Raw** → select all → copy → new workflow in n8n → click the canvas → paste.
3. **Fill in 4 things:**
   - **append_to_doc** → *Doc ID or URL*: your doc
   - **create_email_draft** → *Options → To Email*: your Gmail
   - **Settings** → `approver_email`: your Gmail
   - **Settings** → `mcp_url`: copy from **MCP Server Trigger → Production URL**
4. **Pick accounts:**
   - **Groq model** → *Groq account*
   - **Approve by email**, **create_email_draft** → *Gmail*
   - **append_to_doc** → *Google Docs*
   - **MCP Server Trigger**, **MCP: append_to_doc**, **MCP: create_email_draft** → *Groww pulse MCP token*
5. **Save → Publish**, open **Run now (form) → Production URL**, start, wait ~3–4 minutes, **Approve**.

## Watching the agent work (nice for the video)
After a run, open **Executions** → your run → click **Orchestrator agent**. The right panel shows each step: which tool it called, with what input, and what the tool answered (e.g. `check_draft → FAILED … → fixed → PASSED`).

## Groq's free limits
Each tool waits `groq_pause_seconds` (Settings, default **20**) before answering. That spaces out the agent's AI calls so a run stays under Groq's ~8K tokens/minute.
- If the **Orchestrator agent** fails with "rate limit" / 429, raise it to 30–40 and run again.
- If it says it reached the maximum iterations, run again. It usually needs 4–6 steps.
