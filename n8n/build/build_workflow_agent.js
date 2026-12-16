// Builds n8n/groww_pulse_agent.json — the ORCHESTRATOR-AGENT version, one workflow to paste:
//   form / Friday -> load + clean reviews (code) -> fetch official pages -> Orchestrator agent
//   (Groq) with 3 code tools: count_themes, get_fee_pages, check_draft -> final build + check (code)
//   -> approval (form page or Gmail email) -> MCP Client calls -> MCP Server Trigger + 2 tools.
// Run:  node n8n/build/build_workflow_agent.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const AG = path.join(ROOT, 'n8n/agent');
const CORE = fs.readFileSync(path.join(AG, 'code/_core.js'), 'utf8');
const code = (f, withCore = true) => (withCore ? CORE + '\n' : '') + fs.readFileSync(path.join(AG, 'code', f), 'utf8');
const md = fs.readFileSync(path.join(AG, 'prompts/orchestrator.md'), 'utf8');
const sec = (n) => md.match(new RegExp(`^## ${n}\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'))[1].trim();
const SCHEMA = sec('Output schema').match(/```json\n([\s\S]*?)```/)[1].trim();
JSON.parse(SCHEMA);

const id = (n) => { const h = crypto.createHash('sha1').update('groww-agent:' + n).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const nodes = [];
const connections = {};
const add = (n) => { nodes.push({ id: id(n.name), ...n }); return n.name; };
const link = (from, to, out = 0, type = 'main') => {
  connections[from] = connections[from] || {};
  connections[from][type] = connections[from][type] || [];
  while (connections[from][type].length <= out) connections[from][type].push([]);
  connections[from][type][out].push({ node: to, type, index: 0 });
};
const chain = (...ns) => ns.slice(1).forEach((n, i) => link(ns[i], n));
const RETRY = { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 };
const codeNode = (name, js, pos) => add({ name, type: 'n8n-nodes-base.code', typeVersion: 2, position: pos, parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: js } });
const X = (i) => 220 * i;

// ---- reuse triggers, approval, MCP client + server nodes from the simple version ----
const S = require('./build_workflow_simple.js').workflow;
const sNode = Object.fromEntries(S.nodes.map((n) => [n.name, n]));
const reuse = (name, pos, patch = {}) => add({ ...JSON.parse(JSON.stringify(sNode[name])), id: undefined, position: pos, ...patch });

// ================= row 1: data =================
reuse('Run now (form)', [X(0), -100]);
reuse('Every Friday 10:00', [X(0), 100]);
const settings = JSON.parse(JSON.stringify(sNode.Settings));
settings.parameters.assignments.assignments.push({ id: id('s:pause'), name: 'groq_pause_seconds', value: 20, type: 'number' });
add({ ...settings, id: undefined, position: [X(1), 0] });
link('Run now (form)', 'Settings');
link('Every Friday 10:00', 'Settings');
reuse('Download reviews CSV', [X(2), 0]);
reuse('Read CSV', [X(3), 0]);
codeNode('Prepare data', code('prepare_data.js', false), [X(4), 0]);
reuse('Fetch official pages', [X(5), 0]);
codeNode('Official pages to text', code('pages_to_text.js', false), [X(6), 0]);
chain('Settings', 'Download reviews CSV', 'Read CSV', 'Prepare data', 'Fetch official pages', 'Official pages to text');

// ================= the orchestrator agent + its tools =================
add({
  name: 'Orchestrator agent', type: '@n8n/n8n-nodes-langchain.agent', typeVersion: 2.2, position: [X(8), 0], ...RETRY,
  parameters: { promptType: 'define', text: '=' + sec('User'), hasOutputParser: true, options: { systemMessage: sec('System'), maxIterations: 12 } },
});
link('Official pages to text', 'Orchestrator agent');
link(add({ name: 'Groq model', type: '@n8n/n8n-nodes-langchain.lmChatGroq', typeVersion: 1, position: [X(7), 260], parameters: { model: 'openai/gpt-oss-120b', options: { temperature: 0.1, maxTokensToSample: 2500 } } }), 'Orchestrator agent', 0, 'ai_languageModel');
link(add({ name: 'Final answer format', type: '@n8n/n8n-nodes-langchain.outputParserStructured', typeVersion: 1.2, position: [X(11), 260], parameters: { schemaType: 'manual', inputSchema: SCHEMA } }), 'Orchestrator agent', 0, 'ai_outputParser');
const themeSchema = { type: 'object', properties: { themes: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' }, keywords: { type: 'array', items: { type: 'string' } } }, required: ['id', 'name', 'description', 'keywords'] } } }, required: ['themes'] };
const draftSchema = JSON.parse(SCHEMA);
const tool = (name, description, file, pos, schema) => {
  add({
    name, type: '@n8n/n8n-nodes-langchain.toolCode', typeVersion: 1.1, position: pos,
    parameters: {
      name, description, language: 'javaScript', jsCode: code(file),
      ...(schema ? { specifyInputSchema: true, schemaType: 'manual', inputSchema: JSON.stringify(schema) } : {}),
    },
  });
  link(name, 'Orchestrator agent', 0, 'ai_tool');
};
tool('count_themes', 'Counts ALL recent reviews into your themes using your keywords (done by code), returns counts per theme, the top 3 theme ids and 3 real quotes chosen by code. Input: {"themes":[{"id","name","description","keywords":[...]}]}.', 'tool_count_themes.js', [X(8), 260], themeSchema);
tool('get_fee_pages', 'Returns the fee users are most confused about (with its review count, found by code) and the text of its 2 official Groww pages. No input needed.', 'tool_get_fee_pages.js', [X(9), 260]);
tool('check_draft', 'Builds the final weekly pulse and fee explainer from your draft and checks every rule (word limit, counts, bullets, numbers present on the official pages, no advice words). Returns PASSED or the list of problems to fix. Input: the full draft JSON.', 'tool_check_draft.js', [X(10), 260], draftSchema);

codeNode('Final build + check', code('final_build.js'), [X(12), 0]);
link('Orchestrator agent', 'Final build + check');

// ================= row 2: approval + MCP =================
const R = 560;
reuse('Started from form?', [X(5), R]);
reuse('Approve on form', [X(6), R - 100]);
reuse('Approve by email', [X(6), R + 100]);
reuse('Approved?', [X(7), R]);
const mcpA = JSON.parse(JSON.stringify(sNode['MCP: append_to_doc']));
mcpA.parameters.jsonInput = mcpA.parameters.jsonInput.replace("$('Build + check')", "$('Final build + check')");
add({ ...mcpA, id: undefined, position: [X(8), R - 60] });
const mcpD = JSON.parse(JSON.stringify(sNode['MCP: create_email_draft']));
mcpD.parameters.jsonInput = mcpD.parameters.jsonInput.replace("$('Build + check')", "$('Final build + check')");
add({ ...mcpD, id: undefined, position: [X(9), R - 60] });
reuse('Rejected — nothing written', [X(8), R + 120]);
link('Final build + check', 'Started from form?');
link('Started from form?', 'Approve on form', 0);
link('Started from form?', 'Approve by email', 1);
link('Approve on form', 'Approved?');
link('Approve by email', 'Approved?');
link('Approved?', 'MCP: append_to_doc', 0);
link('Approved?', 'Rejected — nothing written', 1);
link('MCP: append_to_doc', 'MCP: create_email_draft');

// ================= row 3: MCP server =================
const R3 = 1040;
reuse('MCP Server Trigger', [X(1), R3]);
reuse('append_to_doc', [X(0), R3 + 220]);
reuse('create_email_draft', [X(2), R3 + 220]);
for (const t of ['append_to_doc', 'create_email_draft']) link(t, 'MCP Server Trigger', 0, 'ai_tool');
nodes.forEach((n) => { if (!n.id) n.id = id(n.name); });

// ================= notes =================
const sticky = (name, pos, w, h, content, color) => add({ name, type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: pos, parameters: { content, width: w, height: h, color } });
sticky('Note 1', [X(0) - 40, -400], 1500, 280,
  '## ① Data (code)\nForm or every Friday 10:00 IST → **Settings** (fill `approver_email`, `mcp_url` = this workflow\'s MCP Server Trigger **Production URL**) → download the review CSV → '
  + '**Prepare data**: last 8–12 weeks, personal data masked, review sample for the agent, fee complaints counted by type → fetch the 2 official Groww pages for that fee.', 4);
sticky('Note 2', [X(7) - 40, -400], 1250, 280,
  '## ② Orchestrator agent (Groq)\nPlans and calls 3 **code tools**: `count_themes` (counts every review into its themes, picks the top 3 + real quotes) → `get_fee_pages` → `check_draft` (all rules) — and fixes its draft until it passes.\n'
  + '**Final build + check** re-does the counting and checks in code, so the agent can\'t skip them. Tools pause `groq_pause_seconds` to stay within Groq\'s free limits.', 6);
sticky('Note 3', [X(5) - 40, R - 300], 1300, 220,
  '## ③ Approval → MCP actions (fixed steps, not the agent)\nForm runs approve on the **form page**; Friday runs by **Gmail approval email** (48 h). Only **Approve** reaches the two MCP calls; the email is only a **draft**.', 3);
sticky('Note 4', [X(0) - 40, R3 - 230], 900, 200,
  '## ④ MCP server (Bearer token)\n2 tools: **append_to_doc** (Google Doc) and **create_email_draft** (Gmail draft, never sent). Set your doc URL and your Gmail (Options → To Email).', 5);

const wf = { name: 'Groww Review Pulse (orchestrator agent)', nodes, connections, settings: { executionOrder: 'v1', timezone: 'Asia/Kolkata' }, pinData: {}, meta: { templateCredsSetupCompleted: false } };
fs.writeFileSync(path.join(ROOT, 'n8n/groww_pulse_agent.json'), JSON.stringify(wf, null, 2) + '\n');
console.log(`wrote n8n/groww_pulse_agent.json — ${nodes.length} nodes`);
module.exports = { workflow: wf };
