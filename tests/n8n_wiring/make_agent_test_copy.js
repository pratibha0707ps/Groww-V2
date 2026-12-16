// LOCAL TEST COPY of the orchestrator-agent workflow: Groq -> fake OpenAI-compatible model that
// plays the agent (tests/n8n_wiring/fake_model_server.py); form -> manual trigger; approval page ->
// fixed answer; Google tools -> echo tools; CSV/pages/MCP -> local URLs. Tools, checks, wiring real.
// Usage: node tests/n8n_wiring/make_agent_test_copy.js <outDir> <approve|reject>
const fs = require('fs');
const path = require('path');
const llm = require('../stand_in_llm');

const ROOT = path.join(__dirname, '..', '..');
const outDir = process.argv[2] || '/tmp/n8ntest';
const decision = (process.argv[3] || 'approve').toLowerCase();
const W = JSON.parse(fs.readFileSync(path.join(ROOT, 'n8n/groww_pulse_agent.json'), 'utf8'));
const by = Object.fromEntries(W.nodes.map((n) => [n.name, n]));

fs.writeFileSync(path.join(outDir, 'agent_script.json'), JSON.stringify({
  themes: llm.THEMES.map(({ id, name, description, keywords }) => ({ id, name, description, keywords })),
  fee_confusion: 'Users do not see all per-order charges before trading, so the final amount is lower than expected.',
  summaries: { t1: 'Users report slow support replies and accounts stuck in KYC.', t2: 'Users describe withdrawals taking days.', t3: 'Users report freezes and lag during market hours.', t4: 'Users say per-order charges become clear only after trading.', t5: 'Users praise a simple app for beginners.' },
  actions: ['Show the full charges before an order is confirmed.', 'Load-test order screens before market open.', 'Publish expected support reply times in the app.'],
  bullets: llm.writeExplainer().output.bullets,
}));

Object.assign(by['Groq model'], {
  type: '@n8n/n8n-nodes-langchain.lmChatOpenAi', typeVersion: 1,
  parameters: { model: 'fake-model', options: { baseURL: 'http://127.0.0.1:8766/v1', temperature: 0 } },
  credentials: { openAiApi: { id: 'fakeOpenAi1', name: 'FAKE model (local test)' } },
});
Object.assign(by['Run now (form)'], { type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, parameters: {} });
delete by['Run now (form)'].webhookId;
const set = by.Settings.parameters.assignments.assignments;
const sv = (k, v) => { set.find((x) => x.name === k).value = v; };
sv('run_date', '2026-12-16'); sv('weeks', 12); sv('channel', 'form'); sv('groq_pause_seconds', 1);
sv('csv_url', 'http://127.0.0.1:8765/groww_reviews.csv'); sv('approver_email', 'test@example.com');
sv('mcp_url', 'http://127.0.0.1:5678/mcp/groww-pulse-tools');
by['Fetch official pages'].parameters.url = "={{ 'http://127.0.0.1:8765/page' + ($itemIndex + 1) + '.html' }}";
const answer = decision === 'reject' ? 'Reject — write nothing' : 'Approve — append to the doc and create the email draft';
Object.assign(by['Approve on form'], { type: 'n8n-nodes-base.code', typeVersion: 2, parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `return [{ json: { Decision: ${JSON.stringify(answer)} } }];` } });
delete by['Approve on form'].webhookId;
by['Approve by email'].credentials = { gmailOAuth2: { id: 'fakeGmail1', name: 'FAKE Gmail (local test)' } };
for (const n of ['MCP: append_to_doc', 'MCP: create_email_draft', 'MCP Server Trigger']) by[n].credentials = { httpBearerAuth: { id: 'localBearer1', name: 'Local test MCP token' } };
const keys = (s) => [...String(s).matchAll(/\$fromAI\('([a-z_]+)'/g)].map((m) => m[1]);
for (const name of ['append_to_doc', 'create_email_draft']) {
  const n = by[name];
  const k = name === 'append_to_doc' ? keys(n.parameters.actionsUi.actionFields[0].text) : [...keys(n.parameters.subject), ...keys(n.parameters.message)];
  Object.assign(n, { type: '@n8n/n8n-nodes-langchain.toolCode', typeVersion: 1.1, parameters: { name, description: n.parameters.toolDescription, language: 'javaScript', jsCode: `return JSON.stringify({ ok: true, tool: '${name}', received: query });`, specifyInputSchema: true, schemaType: 'manual', inputSchema: JSON.stringify({ type: 'object', properties: Object.fromEntries(k.map((x) => [x, { type: 'string' }])), required: k }) } });
  delete n.credentials;
}
const drop = new Set(['Every Friday 10:00']);
W.nodes = W.nodes.filter((n) => !drop.has(n.name));
for (const k of Object.keys(W.connections)) if (drop.has(k)) delete W.connections[k];
W.id = 'wfAgentTEST01'; W.name = `TEST COPY (${decision}) — Groww Review Pulse (agent)`;
fs.writeFileSync(path.join(outDir, `agent_test_${decision}.json`), JSON.stringify(W, null, 2));
console.log(`wrote agent_test_${decision}.json (${W.nodes.length} nodes)`);
