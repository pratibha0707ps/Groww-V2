# Simple version: one workflow to paste into n8n

`n8n/groww_pulse_simple.json` does the whole job in **one workflow**:

**Form or Friday 10:00 → analyse reviews (code) → AI: themes → code: counts + 3 real quotes → official Groww pages → AI: pulse + fee bullets → code: checks → approval (form page or Gmail email) → MCP: append to Google Doc + create Gmail draft.**

The MCP server (with its 2 tools) sits at the bottom of the **same** workflow, so there's only one thing to import and one Publish.

The bigger two-workflow version (`n8n/groww_review_pulse.json` + `n8n/pulse_tools_mcp.json`) does the same thing in more, smaller steps. Use **one** of the two, not both, because both use the MCP path `groww-pulse-tools`.

---

## 1. Accounts (same as the full guide)
Do **Part 1** and **Part 2** of [`setup_n8n.md`](setup_n8n.md):
- n8n trial
- Groq key
- the "Groww Weekly Pulse Log" Google Doc
- your MCP token
- the 4 credentials: Groq, Google Docs, Gmail, Bearer Auth "Groww pulse MCP token"

## 2. Paste the workflow
1. Open the workflow file on GitHub: `n8n/groww_pulse_simple.json` → click **Raw**.
2. Select everything (**Ctrl+A**, or **Cmd+A** on Mac) → copy (**Ctrl+C** / **Cmd+C**).
3. In n8n click **Create workflow**, click once on the empty canvas, then paste (**Ctrl+V** / **Cmd+V**). All nodes and three coloured notes appear.
4. Click the name at the top-left and rename it **Groww Review Pulse**. **Save**.

(Or: **⋯** → **Import from File…** and pick the downloaded file.)

## 3. Fill in 4 things

| Where | What |
|-------|------|
| Bottom row → **append_to_doc** → *Doc ID or URL* | your Google Doc link |
| Bottom row → **create_email_draft** → *Options → To Email* | your Gmail address |
| Top row → **Settings** → `approver_email` | your Gmail address |
| Top row → **Settings** → `mcp_url` | this workflow's MCP address: open **MCP Server Trigger** → **Production URL** → copy |

## 4. Pick the accounts
- **Groq · Find themes** and **Groq · Write pulse + explainer** → *Groq account*
- **Approve by email** and **create_email_draft** → *Gmail account*
- **append_to_doc** → *Google Docs account*
- **MCP Server Trigger**, **MCP: append_to_doc**, **MCP: create_email_draft** → *Groww pulse MCP token*

**Save** → **Publish**.

## 5. Run it
1. Open **Run now (form)** → **Production URL** in a new tab → **Start analysis**.
2. Wait ~2–3 minutes. There's a 65-second pause between the two AI steps, because Groq's free plan counts tokens per rolling minute.
3. Read the pulse + fee explainer → choose **Approve** → **Submit decision**.
4. Check the end of your **Google Doc** and Gmail **Drafts** ("Weekly Product Pulse + Customer Clarification — <date>", not sent).

Every Friday at 10:00 (India time) it runs by itself and emails you an Approve / Reject request.

## Troubleshooting
Same as the table in [`setup_n8n.md`](setup_n8n.md#if-something-goes-wrong). Two extra notes:
- **"Checks failed — nothing was sent for approval"**: the AI's text broke a rule (too long, a number not on the official page, an advice word). The message lists the problems. Run again.
- **MCP node: connection error**: the workflow must be **published**, and `mcp_url` must be the **Production** URL (not the Test URL).
