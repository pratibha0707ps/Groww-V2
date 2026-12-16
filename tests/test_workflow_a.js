// Phase 6 tests: the assembled workflow A file. Run:  node --test tests/test_workflow_a.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./harness');

require('../n8n/build/build_workflow_a.js');
const A = JSON.parse(fs.readFileSync(path.join(ROOT, 'n8n/groww_review_pulse.json'), 'utf8'));
const names = new Set(A.nodes.map((n) => n.name));
const byName = Object.fromEntries(A.nodes.map((n) => [n.name, n]));
const allText = JSON.stringify(A);

test('every $("Node") reference points to a node that exists', () => {
  const refs = new Set([...allText.matchAll(/\$\(\\?['"]([^'"\\]+)\\?['"]\)/g)].map((m) => m[1]));
  assert.ok(refs.size > 10);
  for (const r of refs) assert.ok(names.has(r), `missing node "${r}"`);
});

test('every Code node is the tested file, byte for byte', () => {
  const files = fs.readdirSync(path.join(ROOT, 'n8n/code'));
  const used = new Set();
  for (const n of A.nodes.filter((x) => x.type === 'n8n-nodes-base.code')) {
    const f = files.find((file) => fs.readFileSync(path.join(ROOT, 'n8n/code', file), 'utf8') === n.parameters.jsCode);
    assert.ok(f, `${n.name} is not one of n8n/code/*.js`);
    used.add(f);
  }
  assert.deepEqual([...used].sort(), files.filter((f) => f.endsWith('.js')).sort(), 'every code file is used once');
});

test('every node is reachable from a trigger, and the two triggers share one path', () => {
  const next = {};
  for (const [from, c] of Object.entries(A.connections)) for (const out of c.main || []) for (const x of out) (next[from] = next[from] || []).push(x.node);
  const seen = new Set();
  const walk = (n) => { if (seen.has(n)) return; seen.add(n); (next[n] || []).forEach(walk); };
  walk('Run now (form)'); walk('Every Friday 10:00');
  const aiSub = (n) => /^(Groq|JSON) · /.test(n);
  for (const n of A.nodes) if (n.type !== 'n8n-nodes-base.stickyNote' && !aiSub(n.name)) assert.ok(seen.has(n.name), `${n.name} is not reachable`);
  assert.deepEqual(next['Run now (form)'], ['Set run context']);
  assert.deepEqual(next['Every Friday 10:00'], ['Set run context']);
});

test('each AI step has its own Groq model and JSON parser', () => {
  const chains = A.nodes.filter((n) => n.type === '@n8n/n8n-nodes-langchain.chainLlm').map((n) => n.name);
  assert.deepEqual(chains, ['Discover themes', 'Pick quotes', 'Describe fee confusion', 'Write pulse', 'Write fee explainer']);
  for (const c of chains) {
    assert.equal(A.connections[`Groq · ${c}`].ai_languageModel[0][0].node, c);
    assert.equal(A.connections[`JSON · ${c}`].ai_outputParser[0][0].node, c);
    JSON.parse(byName[`JSON · ${c}`].parameters.inputSchema);
    assert.ok(byName[c].parameters.text.startsWith('='), `${c} prompt must be an expression`);
    assert.ok(!byName[c].parameters.text.includes('shared rules from'), 'shared rules were filled in');
  }
});

test('nothing reaches the MCP calls without passing "Approved?" (true branch)', () => {
  assert.deepEqual(A.connections['Approved?'].main[0].map((x) => x.node), ['Prepare MCP calls']);
  const into = (target) => Object.entries(A.connections).filter(([, c]) => (c.main || []).flat().some((x) => x.node === target)).map(([f]) => f);
  assert.deepEqual(into('Prepare MCP calls'), ['Approved?']);
  assert.deepEqual(into('MCP: append_to_doc'), ['Prepare MCP calls']);
  assert.deepEqual(into('Approved?'), ['Read decision']);
  assert.deepEqual(into('Read decision').sort(), ['Ask for approval by email', 'Review and approve']);
});

test('the only email n8n sends is the approval request to you; the pulse is a draft via MCP', () => {
  const gmail = A.nodes.filter((n) => /gmail/i.test(n.type));
  assert.deepEqual(gmail.map((n) => [n.name, n.parameters.operation]), [['Ask for approval by email', 'sendAndWait']]);
  assert.match(gmail[0].parameters.sendTo, /approver_email/);
  assert.equal(gmail[0].parameters.options.limitWaitTime.values.resumeAmount, 48);
  assert.equal(gmail[0].parameters.options.limitWaitTime.values.resumeUnit, 'hours');
});

test('the retry loop goes back to "Pulse facts" once (false branch of "Outputs OK?")', () => {
  assert.deepEqual(A.connections['Outputs OK?'].main[1].map((x) => x.node), ['Pulse facts']);
  assert.deepEqual(A.connections['Outputs OK?'].main[0].map((x) => x.node), ['Build approval message']);
});

test('settings you fill in after import are all in "Set run context"', () => {
  const placeholders = [...new Set(allText.match(/PASTE_[A-Z0-9_]+/g))].sort();
  assert.deepEqual(placeholders, ['PASTE_WORKFLOW_B_MCP_PRODUCTION_URL_HERE', 'PASTE_YOUR_GMAIL_ADDRESS_HERE', 'PASTE_YOUR_GOOGLE_DOC_URL_HERE']);
  const setText = JSON.stringify(byName['Set run context']);
  for (const p of placeholders) assert.ok(setText.includes(p), `${p} should be in Set run context`);
  assert.ok(!/gsk_|"credentials"|Bearer [A-Za-z0-9]{10,}/.test(allText), 'no secrets or credential ids in the file');
});

test('schedule: every Friday at 10:00, workflow time zone Asia/Kolkata', () => {
  assert.deepEqual(byName['Every Friday 10:00'].parameters.rule.interval[0], { field: 'weeks', weeksInterval: 1, triggerAtDay: [5], triggerAtHour: 10, triggerAtMinute: 0 });
  assert.equal(A.settings.timezone, 'Asia/Kolkata');
});

test('prompts only read fields their input really has', () => {
  // the first prompt line that uses $json for each chain, and the node that feeds it
  const feeds = { 'Discover themes': 'Sample for theme discovery', 'Pick quotes': 'Count themes', 'Describe fee confusion': 'Pick fee issue', 'Write pulse': 'Pulse facts' };
  const { runPipeline } = require('./pipeline');
  const out = runPipeline({ channel: 'form' });
  for (const [chain, src] of Object.entries(feeds)) {
    const fields = [...byName[chain].parameters.text.matchAll(/\$json\.([a-z_]+)/g)].map((m) => m[1]);
    assert.ok(fields.length, chain);
    for (const f of fields) assert.ok(f in out[src][0].json, `${chain} reads $json.${f} but "${src}" has no such field`);
  }
  // the explainer reads everything by node name (its direct input is the pulse output)
  assert.ok(!/\$json\./.test(byName['Write fee explainer'].parameters.text));
});
