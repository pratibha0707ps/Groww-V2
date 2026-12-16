// Makes LOCAL TEST COPIES of both workflows for a wiring test inside a local n8n (no Groq, no Google):
//  - the 5 AI chains become Code nodes returning the stand-in answers (tests/stand_in_llm.js)
//  - triggers -> Manual Trigger; CSV + the 2 official pages come from a local web server
//  - the approval page becomes a Code node answering Approve (or Reject, with DECISION=reject)
//  - the Done/Rejected form pages become No-ops
//  - workflow B's two tools become Code tools that echo their arguments (same names + inputs)
// Everything else is the real workflow: all Code nodes, IF/Switch wiring, MCP Client <-> MCP Server
// with a Bearer token.   Usage: node tests/n8n_wiring/make_test_copies.js <outDir> <decision>
const fs = require('fs');
const path = require('path');
const { runPipeline } = require('../pipeline');
const llm = require('../stand_in_llm');

const ROOT = path.join(__dirname, '..', '..');
const outDir = process.argv[2] || '/tmp/n8ntest';
const decision = (process.argv[3] || 'approve').toLowerCase();
const LOCAL = 'http://127.0.0.1:8765';

const A = JSON.parse(fs.readFileSync(path.join(ROOT, 'n8n/groww_review_pulse.json'), 'utf8'));
const B = JSON.parse(fs.readFileSync(path.join(ROOT, 'n8n/pulse_tools_mcp.json'), 'utf8'));

// stand-in answers, computed on the same CSV and date the test run uses
const runDate = process.env.RUN_DATE;
const p = runPipeline({ RUN_DATE: runDate, channel: 'form' });
const answers = {
  'Discover themes': llm.discoverThemes(),
  'Pick quotes': llm.pickQuotes(p['Count themes'][0]),
  'Describe fee confusion': llm.describeFee(),
  'Write pulse': llm.writePulse(p['Pulse facts'][0]),
  'Write fee explainer': llm.writeExplainer(),
};
const codeOf = (obj) => `// TEST STAND-IN for the AI step\nreturn [{ json: ${JSON.stringify(obj)} }];`;

const byName = Object.fromEntries(A.nodes.map((n) => [n.name, n]));
const drop = new Set();
for (const [name, ans] of Object.entries(answers)) {
  Object.assign(byName[name], { type: 'n8n-nodes-base.code', typeVersion: 2, parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: codeOf(ans) } });
  drop.add(`Groq · ${name}`); drop.add(`JSON · ${name}`);
}
for (const n of A.nodes) if (n.name.startsWith('Pause for Groq')) n.parameters.amount = 1;

// triggers -> one manual trigger feeding Set run context
drop.add('Every Friday 10:00');
Object.assign(byName['Run now (form)'], { type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, parameters: {} });
delete byName['Run now (form)'].webhookId;

const set = byName['Set run context'].parameters.assignments.assignments;
const setVal = (k, v) => { set.find((a) => a.name === k).value = v; };
setVal('channel', 'form');
setVal('weeks', 12);
if (runDate) setVal('run_date', runDate);
setVal('csv_url', `${LOCAL}/groww_reviews.csv`);
setVal('approver_email', 'test@example.com');
setVal('doc_url', 'https://docs.google.com/document/d/LOCAL-TEST/edit');
setVal('mcp_url', 'http://127.0.0.1:5678/mcp/groww-pulse-tools');
byName['Fetch official pages'].parameters.url = `={{ '${LOCAL}/page' + ($itemIndex + 1) + '.html' }}`;

// approval -> fixed answer; form endings -> no-op
const answer = decision === 'reject' ? 'Reject — write nothing' : 'Approve — append to the doc and create the email draft';
Object.assign(byName['Review and approve'], { type: 'n8n-nodes-base.code', typeVersion: 2, parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: `// TEST: the person clicks\nreturn [{ json: { Decision: ${JSON.stringify(answer)} } }];` } });
for (const n of ['Done page', 'Rejected page', 'Review and approve']) delete byName[n].webhookId;
for (const n of ['Done page', 'Rejected page']) Object.assign(byName[n], { type: 'n8n-nodes-base.noOp', typeVersion: 1, parameters: {} });

// bearer credential on the MCP clients
for (const n of ['MCP: append_to_doc', 'MCP: create_email_draft']) byName[n].credentials = { httpBearerAuth: { id: 'localBearer1', name: 'Local test MCP token' } };

A.nodes = A.nodes.filter((n) => !drop.has(n.name));
for (const k of Object.keys(A.connections)) if (drop.has(k)) delete A.connections[k];
A.id = 'wfGrowwPulseTEST'; A.name = `TEST COPY (${decision}) — Groww Review Pulse`;

// ---- workflow B: echo tools with the same names and arguments ----
const fromAiKeys = (s) => [...String(s).matchAll(/\$fromAI\('([a-z_]+)'/g)].map((m) => m[1]);
B.nodes = B.nodes.map((n) => {
  if (!['append_to_doc', 'create_email_draft'].includes(n.name)) return n;
  const keys = n.name === 'append_to_doc'
    ? fromAiKeys(n.parameters.actionsUi.actionFields[0].text)
    : [...fromAiKeys(n.parameters.subject), ...fromAiKeys(n.parameters.message)];
  const schema = { type: 'object', properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])), required: keys };
  return {
    id: n.id, name: n.name, position: n.position,
    type: '@n8n/n8n-nodes-langchain.toolCode', typeVersion: 1.1,
    parameters: {
      name: n.name,
      description: n.parameters.toolDescription,
      language: 'javaScript',
      jsCode: `// TEST ECHO TOOL: reports what it received instead of writing to Google\nreturn JSON.stringify({ ok: true, tool: '${n.name}', ${n.name === 'create_email_draft' ? "id: 'local-draft-1', " : ''}received: query });`,
      specifyInputSchema: true, schemaType: 'manual', inputSchema: JSON.stringify(schema),
    },
  };
});
for (const n of B.nodes) if (n.name === 'MCP Server Trigger') n.credentials = { httpBearerAuth: { id: 'localBearer1', name: 'Local test MCP token' } };
B.id = 'wfPulseToolsB01';

fs.writeFileSync(path.join(outDir, `a_test_${decision}.json`), JSON.stringify(A, null, 2));
fs.writeFileSync(path.join(outDir, 'b_test.json'), JSON.stringify(B, null, 2));
console.log(`wrote a_test_${decision}.json (${A.nodes.length} nodes) and b_test.json`);
