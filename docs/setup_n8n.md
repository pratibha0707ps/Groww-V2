# Setting up and running the Groww Review Pulse in n8n

This guide goes from an empty n8n account to your first approved run. No coding is needed: you click, paste links and pick accounts.

**Time:** about 45 minutes the first time.
**You need:** a Google account (Gmail + Google Docs), a Groq account (free), and the two workflow files from this repo:
- `n8n/pulse_tools_mcp.json` (workflow **B**, the MCP tools)
- `n8n/groww_review_pulse.json` (workflow **A**, the main workflow)

To download a file, open it on GitHub, then click the **Download raw file** button (↓ icon, top right of the file).

> **Keep secrets out of chat and files.** Your Groq key and your MCP token are typed **only into n8n**. Never paste them in a chat, an email or the repo.

---

## Part 1: Accounts and the Google Doc (10 min)

### 1.1 Start the n8n Cloud trial
1. Go to **n8n.io** → **Get started** and sign up. The trial is free for 14 days and needs no card.
2. Choose a workspace name. Your n8n address will look like `https://yourname.app.n8n.cloud`.
3. Write down that address; you'll need it in Part 3.

### 1.2 Make a Groq API key
1. Go to **console.groq.com** and sign in.
2. Open **API Keys** → **Create API Key** → name it `n8n pulse` → **Submit**.
3. Click **Copy**. Keep the tab open; you'll paste the key into n8n in step 2.1. Groq shows the key only once.

### 1.3 Create the Google Doc
1. Go to **docs.google.com** → **Blank document**.
2. Name it **Groww Weekly Pulse Log**.
3. Type one line at the top, e.g. `Weekly pulse entries (added automatically after approval)`.
4. Copy the doc's address from the browser's address bar. It looks like `https://docs.google.com/document/d/1AbC…/edit`. Keep it for later.

### 1.4 Make your MCP token
This is a password that only your two workflows share. Make a long random one:
- Use your browser's or phone's password generator, or
- Type 30+ random letters and numbers (e.g. `growwPulse7Qx92mLkT4vB8nZr3WcY1hD5`, but don't use this example).

Keep it handy for step 2.4.

---

## Part 2: Connect accounts in n8n (10 min)

In n8n, open **Overview** (left menu) → **Credentials** tab → **Create credential** (or **Add credential**).

### 2.1 Groq
1. Search **Groq** → **Groq account** → **Continue**.
2. Paste your Groq key into **API Key** → **Save**. You should see a green "Connection tested successfully".
3. Rename it (click the title at the top) to **Groq account**.

### 2.2 Google Docs
1. **Create credential** → search **Google Docs** → **Google Docs account**.
2. Click **Sign in with Google**, pick your Google account and click **Allow**.
3. **Save**.

### 2.3 Gmail
1. **Create credential** → search **Gmail** → **Gmail account** → **Sign in with Google** → **Allow** → **Save**.

### 2.4 The MCP token (Bearer Auth)
1. **Create credential** → search **Bearer Auth** → **Bearer Auth**.
2. Paste your token from step 1.4 into **Bearer Token**.
3. Rename it to **Groww pulse MCP token** → **Save**.

Both workflows use this **same** credential. That's how workflow B knows the call really comes from workflow A.

---

## Part 3: Workflow B, the MCP tools (10 min)

### 3.1 Import
1. Left menu → **Overview** → **Create workflow** (top right).
2. Click **⋯** (top right) → **Import from File…** → choose `pulse_tools_mcp.json`.
3. You'll see a **MCP Server Trigger** with two tools under it: `append_to_doc` and `create_email_draft`, plus a yellow note.

### 3.2 Set it up
1. Double-click **MCP Server Trigger** → **Credential for Bearer Auth** → choose **Groww pulse MCP token**. Close the panel.
2. Double-click **append_to_doc**:
   - **Credential**: choose your **Google Docs account**.
   - **Doc ID or URL**: replace `PASTE_YOUR_GOOGLE_DOC_URL_HERE` with your doc's address (step 1.3).
   - Close.
3. Double-click **create_email_draft**:
   - **Credential**: choose your **Gmail account**.
   - Scroll to **Options** → **To Email**: replace `PASTE_YOUR_GMAIL_ADDRESS_HERE` with your Gmail address.
   - Close.
4. **Save** (top right), then **Publish**. If you see an **Active** switch instead of Publish, turn it on.

### 3.3 Copy its address
1. Double-click **MCP Server Trigger** again.
2. At the top, switch the URL view from **Test URL** to **Production URL**.
3. Copy it. It looks like `https://yourname.app.n8n.cloud/mcp/groww-pulse-tools`.

---

## Part 4: Workflow A, the main workflow (10 min)

### 4.1 Import
**Create workflow** → **⋯** → **Import from File…** → choose `groww_review_pulse.json`. You'll see six coloured notes, one per section (①–⑥).

### 4.2 Fill in the 3 settings
Double-click **Set run context** (near the start) and replace:

| Field | Put in |
|-------|--------|
| `approver_email` | your Gmail address |
| `doc_url` | your Google Doc address (step 1.3) |
| `mcp_url` | workflow B's **Production URL** (step 3.3) |

Leave `csv_url`, `run_date`, `weeks` and `channel` as they are. Close the panel.

### 4.3 Pick the accounts
Nodes that need an account show a small ⚠ until you choose one:
1. **5 Groq nodes** (named `Groq · Discover themes`, `Groq · Pick quotes`, …): choose **Groq account** in each. The model is already set to `openai/gpt-oss-120b`. If n8n says that model isn't available, open the **Model** list and pick another large model (e.g. `qwen/qwen3.8-27b`).
2. **Ask for approval by email**: choose your **Gmail account**.
3. **MCP: append_to_doc** and **MCP: create_email_draft**: choose **Groww pulse MCP token**.

Then **Save** and **Publish**.

---

## Part 5: The first run (5 min + reading time)

### 5.1 Start it from the form
1. Double-click **Run now (form)**, switch to **Production URL**, and open that link in a new tab.
2. Leave **Weeks to analyse** at 12 → **Start analysis**.
3. Wait about **2–3 minutes**. The workflow pauses 20 seconds between AI steps to stay within Groq's free limits.

### 5.2 Approve
1. The page changes to **"Approve this week's pulse?"**. Read the pulse and the fee explainer.
2. Choose **Approve — append to the doc and create the email draft** → **Submit decision**.
3. You should see **"Approved and written"** with a link to the doc.

### 5.3 Check the results
- **Google Doc:** a new entry is at the end, starting `──── Weekly Pulse — <date> ────`.
- **Gmail → Drafts:** a draft titled **Weekly Product Pulse + Customer Clarification — <date>**. It was **not sent**.
- **n8n → Executions** (left menu): the run is green. Click it to see every step.

### 5.4 Optional: test Reject and the Friday email
- **Reject:** run the form again and choose **Reject**. You'll see "Rejected — nothing written", and the doc and Drafts stay unchanged.
- **Friday email path:** open workflow A, hover over **Every Friday 10:00** and click its ▶ button. Within ~3 minutes you get an email **"Approve weekly pulse — <date>"** with Approve / Reject buttons.

From now on the Friday run happens by itself at 10:00 (India time) for as long as workflow A is published.

---

## Part 6: Collect your submission items

| Deliverable | How to get it |
|-------------|---------------|
| **Doc snippet screenshot** | Screenshot the new entry in the Google Doc |
| **Email draft screenshot/text** | Open the draft in Gmail → screenshot (or copy its text) |
| **Pulse MD** | n8n → Executions → your run → click **Check outputs** → copy `weekly_pulse_md` (Output panel, JSON or Table view). Send it to me and I'll add it to the repo as `outputs/weekly_pulse_<date>.md` together with the explainer |
| **Approval proof** | Screenshot the "Approve this week's pulse?" page (and the Friday email if you tried it) |
| **Prototype link** | The form's Production URL works only while your n8n trial is active, so a ≤ 3-min video is safer (below) |
| **Reviews CSV sample** | Already in the repo: `data/groww_reviews_sample.csv` |
| **Source URLs** | Listed in the README (official Groww pages + Play Store) |

### Suggested 3-minute demo video
1. (0:00–0:20) The repo README: what the workflow does.
2. (0:20–0:50) Workflow A in n8n: scroll through the six coloured sections.
3. (0:50–1:40) Open the form → start → show the execution running (sped up or cut).
4. (1:40–2:20) The approval page → **Approve**.
5. (2:20–2:50) The new Google Doc entry and the Gmail draft (point out "not sent").
6. (2:50–3:00) Workflow B: the MCP server with its two tools and the Bearer token.

---

## If something goes wrong

| What you see | What it means / what to do |
|--------------|----------------------------|
| Red **Groq** node with "429" or "rate limit" | Groq's per-minute limit. Wait 1–2 minutes and run again. If it happens often, open each **Pause for Groq limit** node and change 20 to 40 seconds |
| Groq node: "model not found / decommissioned" | Pick another model in that Groq node's **Model** list (do it in all 5) |
| **Check outputs**: "Outputs still fail checks after one retry" | The AI's text broke a rule twice (e.g. too long). Just run again; the error lists the exact problems |
| **Official page text**: "too little text" | A Groww page didn't load (site busy or blocked). Run again later |
| **MCP:** node: 403 / "Forbidden" | The token doesn't match. Both workflows must use the **same** "Groww pulse MCP token" credential |
| **MCP:** node: connection error / 404 | Workflow B isn't published, or `mcp_url` isn't B's **Production** URL |
| Google Docs / Gmail "insufficient permission" | Open that credential and click **Sign in with Google** again, allowing everything it asks |
| The form page only shows a spinner for > 5 min | Open **Executions** and click the running run to see which step it's on |
| Nothing happens on Friday | Workflow A must be **published**. Check Executions at 10:00 IST |

**Where approval happens (for your README/video):** form runs ask on the form's own review page; Friday runs ask by Gmail approval email (waits up to 48 h). Only an explicit **Approve** lets the run reach the two MCP calls; Reject or no answer means nothing is written.
