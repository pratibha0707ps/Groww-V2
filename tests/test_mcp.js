// Phase 5 tests: workflow B (MCP server) and the MCP calls in workflow A.
// Run:  node --test tests/test_mcp.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { runNode, ROOT } = require('./harness');
const { runPipeline } = require('./pipeline');

require('../n8n/build/build_workflow_b.js');
const B = JSON.parse(fs.readFileSync(path.join(ROOT, 'n8n/pulse_tools_mcp.json'), 'utf8'));
const byName = Object.fromEntries(B.nodes.map((n) => [n.name, n]));

// $fromAI keys used in an n8n expression = the tool's input schema
const fromAiKeys = (expr) => [...String(expr).matchAll(/\$fromAI\('([a-z_]+)'/g)].map((m) => m[1]);
// evaluate an "={{ … }}" expression with a fake $fromAI that returns the given arguments
const evalExpr = (expr, args) => {
  const body = expr.trim().replace(/^=\{\{/, '').replace(/\}\}$/, '');
  return new Function('$fromAI', `return (${body});`)((k) => {
    if (!(k in args)) throw new Error(`missing argument ${k}`);
    return args[k];
  });
};

function approvedRun() {
  const out = runPipeline({ channel: 'form' });
  out['Build approval message'] = runNode('approval_message.js', out['Check outputs'], out);
  out['Read decision'] = runNode('read_decision.js', [{ json: { Decision: 'Approve — append to the doc and create the email draft' } }], out);
  out['Prepare MCP calls'] = runNode('mcp_calls.js', out['Read decision'], out);
  return out;
}

// ---------- workflow B ----------
test('MCP server: bearer token, fixed path, exactly 2 tools', () => {
  const t = byName['MCP Server Trigger'];
  assert.equal(t.type, '@n8n/n8n-nodes-langchain.mcpTrigger');
  assert.equal(t.parameters.authentication, 'bearerAuth');
  assert.equal(t.parameters.path, 'groww-pulse-tools');
  const tools = Object.entries(B.connections)
    .filter(([, c]) => c.ai_tool?.[0]?.some((x) => x.node === 'MCP Server Trigger'))
    .map(([name]) => name).sort();
  assert.deepEqual(tools, ['append_to_doc', 'create_email_draft']);
  for (const name of tools) assert.ok(byName[name].parameters.toolDescription.length > 40, `${name} needs a clear description`);
});

test('append_to_doc only inserts text at the end of the doc', () => {
  const p = byName.append_to_doc.parameters;
  assert.equal(byName.append_to_doc.type, 'n8n-nodes-base.googleDocsTool');
  assert.equal(p.operation, 'update');
  assert.equal(p.actionsUi.actionFields.length, 1);
  assert.deepEqual(
    (({ object, action, locationChoice }) => ({ object, action, locationChoice }))(p.actionsUi.actionFields[0]),
    { object: 'text', action: 'insert', locationChoice: 'endOfSegmentLocation' },
  );
});

test('create_email_draft can only create a draft — no send anywhere in workflow B', () => {
  const p = byName.create_email_draft.parameters;
  assert.equal(p.resource, 'draft');
  assert.equal(p.operation, 'create');
  for (const n of B.nodes) {
    assert.ok(!/send/i.test(String(n.parameters.operation || '')), `${n.name} has a send operation`);
    assert.ok(!/(^|\.)(gmail|emailSend|microsoftOutlook)$/i.test(n.type), `${n.name} is a plain email node`);
  }
});

test('tool arguments match exactly what workflow A sends', () => {
  const a = approvedRun()['Prepare MCP calls'][0].json;
  const docKeys = fromAiKeys(byName.append_to_doc.parameters.actionsUi.actionFields[0].text);
  assert.deepEqual([...docKeys].sort(), Object.keys(a.append_args).sort());
  const mailKeys = [...fromAiKeys(byName.create_email_draft.parameters.subject), ...fromAiKeys(byName.create_email_draft.parameters.message)];
  assert.deepEqual(mailKeys.sort(), Object.keys(a.draft_args).sort());
  // the 6 fields the brief asks for are all in the doc entry
  for (const k of ['date', 'top_themes', 'weekly_pulse', 'identified_fee_issue', 'explanation_bullets', 'source_links']) assert.ok(docKeys.includes(k), k);
});

test('the doc entry renders with every field, as plain text', () => {
  const a = approvedRun()['Prepare MCP calls'][0].json;
  const text = evalExpr(byName.append_to_doc.parameters.actionsUi.actionFields[0].text, a.append_args);
  assert.match(text, /──────── Weekly Pulse — 2026-12-16 ────────/);
  assert.ok(text.includes(`Top themes: ${a.append_args.top_themes}`));
  assert.match(a.append_args.top_themes, /^[^;]+ \(\d+\); [^;]+ \(\d+\); [^;]+ \(\d+\)$/);
  assert.match(text, /^Top themes$/m);                       // pulse headings without "##"
  assert.ok(!/\*\*|^#+ /m.test(text), 'no Markdown symbols in the doc');
  assert.match(text, /Identified fee issue: Brokerage and other per-order charges — \d+ reviews/);
  assert.match(text, /https:\/\/groww\.in\/pricing/);
  assert.match(text, /Last checked: 16 Dec 2026/);
  assert.match(text, /Approved via the Run-now form review page at /);
  fs.writeFileSync(path.join(ROOT, 'outputs/doc_entry_preview.txt'), text.trimStart());
});

test('placeholders for your doc URL and Gmail are clearly marked', () => {
  assert.equal(byName.append_to_doc.parameters.documentURL, 'PASTE_YOUR_GOOGLE_DOC_URL_HERE');
  assert.equal(byName.create_email_draft.parameters.options.sendTo, 'PASTE_YOUR_GMAIL_ADDRESS_HERE');
  assert.ok(!JSON.stringify(B).match(/gsk_|Bearer [A-Za-z0-9]{10,}|"credentials"/), 'no secrets or credential ids in the file');
});

// ---------- workflow A: preparing the calls ----------
test('the email draft has the required subject and the pulse + fee snippet', () => {
  const d = approvedRun()['Prepare MCP calls'][0].json.draft_args;
  assert.equal(d.subject, 'Weekly Product Pulse + Customer Clarification — 16 Dec 2026');
  assert.match(d.body, /<h2>Groww Weekly Review Pulse — 16 Dec 2026<\/h2>/);
  assert.match(d.body, /<blockquote>/);
  assert.match(d.body, /Customer clarification \(fee explainer snippet\)/);
  assert.match(d.body, /<li>Brokerage: Groww charges ₹20 or 0.1%/);
  assert.match(d.body, /<hr>/);
  fs.writeFileSync(path.join(ROOT, 'outputs/email_draft_preview.html'),
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${d.subject}</title></head><body style="font-family:Arial,sans-serif;max-width:680px;margin:24px auto;padding:0 16px">`
    + `<p style="color:#666;font-size:13px;border-bottom:1px solid #ddd;padding-bottom:8px"><b>Preview of the Gmail draft</b> (not sent) · Subject: ${d.subject}</p>${d.body}</body></html>`);
});

test('the MCP calls are refused without an explicit approval', () => {
  const out = runPipeline({ channel: 'schedule' });
  out['Build approval message'] = runNode('approval_message.js', out['Check outputs'], out);
  for (const answer of [{ data: { approved: false } }, {}]) {
    out['Read decision'] = runNode('read_decision.js', [{ json: answer }], out);
    assert.throws(() => runNode('mcp_calls.js', out['Read decision'], out), /Not approved/);
  }
});

test('run record reads the MCP results and builds the Done page text', () => {
  const out = approvedRun();
  out['Set run context'] = [{ json: { ...out['Set run context'][0].json, doc_url: 'https://docs.google.com/document/d/EXAMPLE/edit' } }];
  out['MCP: append_to_doc'] = [{ json: { content: [{ type: 'text', text: [{ documentId: 'EXAMPLE' }] }] } }];
  out['MCP: create_email_draft'] = [{ json: { content: [{ type: 'text', text: [{ id: 'r-123', message: { id: 'm1' } }] }] } }];
  const r = runNode('run_record.js', [], out)[0].json;
  assert.equal(r.email_draft_id, 'r-123');
  assert.equal(r.doc_appended, true);
  assert.match(r.done_text, /appended to the Google Doc .*EXAMPLE/);
  assert.match(r.done_text, /email draft was created in Gmail \(not sent\)/);
  assert.match(r.done_text, /Approved via/);
});
