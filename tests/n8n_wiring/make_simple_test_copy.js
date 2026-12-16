// LOCAL TEST COPY of the simple workflow for a wiring test in a local n8n (no Groq, no Google):
// AI steps -> stand-in answers, form trigger -> manual trigger, schedule removed, approval page ->
// fixed answer, Google tools -> echo tools, CSV/pages/MCP -> local URLs. Everything else is real.
// Usage: node tests/n8n_wiring/make_simple_test_copy.js <outDir> <approve|reject>
const fs = require('fs');
const path = require('path');
const llm = require('../stand_in_llm');

const ROOT = path.join(__dirname, '..', '..');
const outDir = process.argv[2] || '/tmp/n8ntest';
const decision = (process.argv[3] || 'approve').toLowerCase();
const W = JSON.parse(fs.readFileSync(path.join(ROOT, 'n8n/groww_pulse_simple.json'), 'utf8'));
const byName = Object.fromEntries(W.nodes.map((n) => [n.name, n]));
const asCode = (name, js) => Object.assign(byName[name], { type: 'n8n-nodes-base.code', typeVersion: 2, parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: js } });

const themes = { themes: llm.THEMES.map(({ id, name, description, keywords }) => ({ id, name, description, keywords })), fee_confusion: 'Users do not see all per-order charges before trading, so the final amount is lower than they expected.' };
asCode('Find themes', `// TEST STAND-IN\nreturn [{ json: { output: ${JSON.stringify(themes)} } }];`);
const bullets = llm.writeExplainer().output.bullets;
asCode('Write pulse + explainer', `// TEST STAND-IN (uses the real top 3 + fee count from "Prepare writing")
const a = $('Prepare writing').first().json.analysis;
const sum = { t1: 'Users report slow support replies and accounts stuck in KYC.', t2: 'Users describe withdrawals taking days.', t3: 'Users report freezes and lag during market hours.', t4: 'Users say per-order charges become clear only after trading.', t5: 'Users praise a simple app for beginners.' };
return [{ json: { output: {
  theme_summaries: a.top3.map((t) => ({ theme_id: t.id, summary: sum[t.id] })),
  key_observation: 'Ease of use is strong, but ' + a.fee.mentions + ' reviews are confused about per-order charges.',
  action_ideas: ['Show the full charges before an order is confirmed.', 'Load-test order screens before market open.', 'Publish expected support reply times in the app.'],
  bullets: ${JSON.stringify(bullets)},
} } }];`);
const drop = new Set(['Groq · Find themes', 'JSON · Find themes', 'Groq · Write pulse + explainer', 'JSON · Write pulse + explainer', 'Every Friday 10:00']);
Object.assign(byName['Run now (form)'], { type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, parameters: {} });
delete byName['Run now (form)'].webhookId;
byName['Pause 45s (Groq limit)'].parameters.amount = 1;

const set = byName.Settings.parameters.assignments.assignments;
const sv = (k, v) => { set.find((x) => x.name === k).value = v; };
sv('run_date', '2026-12-16'); sv('weeks', 12); sv('channel', 'form');
sv('csv_url', 'http://127.0.0.1:8765/groww_reviews.csv');
sv('approver_email', 'test@example.com');
sv('mcp_url', 'http://127.0.0.1:5678/mcp/groww-pulse-tools');
byName['Fetch official pages'].parameters.url = "={{ 'http://127.0.0.1:8765/page' + ($itemIndex + 1) + '.html' }}";

const answer = decision === 'reject' ? 'Reject — write nothing' : 'Approve — append to the doc and create the email draft';
asCode('Approve on form', `// TEST: the person clicks\nreturn [{ json: { Decision: ${JSON.stringify(answer)} } }];`);
delete byName['Approve on form'].webhookId;
byName['Approve by email'].credentials = { gmailOAuth2: { id: 'fakeGmail1', name: 'FAKE Gmail (local test)' } };
for (const n of ['MCP: append_to_doc', 'MCP: create_email_draft', 'MCP Server Trigger']) byName[n].credentials = { httpBearerAuth: { id: 'localBearer1', name: 'Local test MCP token' } };

// Google tools -> echo tools with the same names and arguments
const keys = (s) => [...String(s).matchAll(/\$fromAI\('([a-z_]+)'/g)].map((m) => m[1]);
for (const name of ['append_to_doc', 'create_email_draft']) {
  const n = byName[name];
  const k = name === 'append_to_doc' ? keys(n.parameters.actionsUi.actionFields[0].text) : [...keys(n.parameters.subject), ...keys(n.parameters.message)];
  Object.assign(n, {
    type: '@n8n/n8n-nodes-langchain.toolCode', typeVersion: 1.1,
    parameters: {
      name, description: n.parameters.toolDescription, language: 'javaScript',
      jsCode: `return JSON.stringify({ ok: true, tool: '${name}', received: query });`,
      specifyInputSchema: true, schemaType: 'manual',
      inputSchema: JSON.stringify({ type: 'object', properties: Object.fromEntries(k.map((x) => [x, { type: 'string' }])), required: k }),
    },
  });
}
W.nodes = W.nodes.filter((n) => !drop.has(n.name));
for (const k of Object.keys(W.connections)) if (drop.has(k)) delete W.connections[k];
W.id = 'wfSimpleTEST01'; W.name = `TEST COPY (${decision}) — Groww Review Pulse (simple)`;
fs.writeFileSync(path.join(outDir, `simple_test_${decision}.json`), JSON.stringify(W, null, 2));
console.log(`wrote simple_test_${decision}.json (${W.nodes.length} nodes)`);
