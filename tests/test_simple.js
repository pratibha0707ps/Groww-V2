// Tests for the SIMPLE one-file workflow (n8n/groww_pulse_simple.json).
// Run:  node --test tests/test_simple.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadCsvItems, ROOT } = require('./harness');
const llm = require('./stand_in_llm');
const fixture = require('./fixtures/official_pages.json');

require('../n8n/build/build_workflow_simple.js');
const W = JSON.parse(fs.readFileSync(path.join(ROOT, 'n8n/groww_pulse_simple.json'), 'utf8'));
const node = Object.fromEntries(W.nodes.map((n) => [n.name, n]));

// run a Code node's jsCode straight from the workflow file (exactly what n8n runs)
function run(name, input, outs) {
  const $ = (n) => {
    if (!outs[n]) throw new Error(`no output for node "${n}"`);
    return { first: () => outs[n][0], last: () => outs[n][outs[n].length - 1], all: () => outs[n] };
  };
  const $input = { all: () => input, first: () => input[0] };
  const res = new Function('$input', '$', `"use strict";\n${node[name].parameters.jsCode}`)($input, $);
  assert.ok(Array.isArray(res) && res.every((x) => x && typeof x.json === 'object'), `${name} must return [{json}]`);
  return res;
}

const STAND_IN_THEMES = { output: { themes: llm.THEMES.map(({ id, name, description, keywords }) => ({ id, name, description, keywords })), fee_confusion: 'Users do not see all per-order charges before trading, so the final amount is lower than they expected.' } };
function standInWriting(prep) {
  const sum = { t1: 'Users report slow support replies and accounts stuck in KYC or activation.', t2: 'Users describe withdrawals taking days to reach their bank.', t3: 'Users report freezes and lag during market hours and chart bugs after updates.', t4: 'Users say per-order charges become clear only after trading.', t5: 'Users praise a simple app that makes investing easy for beginners.' };
  const bullets = llm.writeExplainer().output.bullets;
  return { output: {
    theme_summaries: prep.analysis.top3.map((t) => ({ theme_id: t.id, summary: sum[t.id] })),
    key_observation: `Ease of use is strong, but ${prep.analysis.fee.mentions} reviews are confused about per-order charges.`,
    action_ideas: ['Show the full charges breakdown before an order is confirmed.', 'Load-test order screens before market open.', 'Publish expected support reply times in the app.'],
    bullets,
  } };
}

function pipeline(runDate = '2026-12-16', writing = standInWriting) {
  const o = { Settings: [{ json: { run_date: runDate, weeks: 12, channel: 'form' } }] };
  o['Analyse reviews'] = run('Analyse reviews', loadCsvItems(), o);
  o['Find themes'] = [{ json: STAND_IN_THEMES }];
  o['Count themes + pick quotes'] = run('Count themes + pick quotes', o['Find themes'], o);
  o['Fetch official pages'] = fixture.pages.map((h) => ({ json: { data: h } }));
  o['Prepare writing'] = run('Prepare writing', o['Fetch official pages'], o);
  o['Write pulse + explainer'] = [{ json: writing(o['Prepare writing'][0].json) }];
  o['Build + check'] = run('Build + check', o['Write pulse + explainer'], o);
  return o;
}

test('the simple workflow has one start path, 2 AI steps and the MCP server inside', () => {
  const ai = W.nodes.filter((n) => n.type === '@n8n/n8n-nodes-langchain.chainLlm').map((n) => n.name);
  assert.deepEqual(ai, ['Find themes', 'Write pulse + explainer']);
  assert.ok(node['MCP Server Trigger'] && node.append_to_doc && node.create_email_draft);
  assert.equal(node['MCP Server Trigger'].parameters.authentication, 'bearerAuth');
  const tools = Object.entries(W.connections).filter(([, c]) => c.ai_tool).map(([n]) => n).sort();
  assert.deepEqual(tools, ['append_to_doc', 'create_email_draft']);
  const gmail = W.nodes.filter((n) => /gmail/i.test(n.type)).map((n) => `${n.name}:${n.parameters.operation}`).sort();
  assert.deepEqual(gmail, ['Approve by email:sendAndWait', 'create_email_draft:create']);
});

test('analysis on the real CSV: ≤5 themes, top 3, 3 exact quotes, fee from the data', () => {
  const o = pipeline();
  const a = o['Analyse reviews'][0].json;
  assert.ok(a.stats.analysed > 2500);
  assert.ok(a.sample_text.length < 16000, 'AI prompt stays small for Groq');
  const c = o['Count themes + pick quotes'];
  assert.equal(c.length, 2, 'one item per official page');
  const an = c[0].json.analysis;
  assert.ok(an.all_themes.length <= 5);
  assert.equal(an.top3.length, 3);
  assert.equal(an.top3.reduce((s, t) => s + t.count, 0) + an.all_themes.slice(3).reduce((s, t) => s + t.count, 0) + an.other_count, a.stats.analysed);
  assert.equal(an.quotes.length, 3);
  for (const q of an.quotes) {
    assert.ok(a.reviews.some((r) => r.text.includes(q.text)), 'quote is copied from a review');
    const n = q.text.split(' ').length;
    assert.ok(n >= 8 && n <= 20 && !/removed|…/.test(q.text));
  }
  assert.equal(an.fee.key, 'brokerage_and_charges');
  assert.ok(an.fee.mentions >= 10);
  assert.match(an.fee.what_users_think, /per-order charges/);
});

test('final pulse + explainer pass all checks and carry the MCP arguments', () => {
  const b = pipeline()['Build + check'][0].json;
  assert.ok(b.pulse_words <= 250, `${b.pulse_words} words`);
  for (const h of ['## Top themes', '## What users are saying', '## Key observation', '## 3 action ideas']) assert.ok(b.weekly_pulse_md.includes(h));
  assert.ok((b.fee_explainer_md.match(/^- /gm) || []).length <= 6);
  assert.match(b.fee_explainer_md, /Last checked: 16 Dec 2026$/);
  assert.match(b.fee_explainer_md, /https:\/\/groww\.in\/pricing/);
  assert.deepEqual(Object.keys(b.append_args), ['date', 'top_themes', 'weekly_pulse', 'identified_fee_issue', 'explanation_bullets', 'source_links']);
  assert.equal(b.draft_args.subject, 'Weekly Product Pulse + Customer Clarification — 16 Dec 2026');
  assert.ok(!/<script|<style|<blockquote|<hr/.test(b.review_html), 'review page uses only tags n8n keeps');
  assert.ok(!/<[a-z]/i.test(b.email_text), 'approval email is plain text');
  fs.writeFileSync(path.join(ROOT, 'outputs/simple_weekly_pulse.md'), '<!-- Offline sample of the SIMPLE workflow: AI wording by a stand-in; numbers, quotes and links by the real code. -->\n\n' + b.weekly_pulse_md + '\n\n' + b.fee_explainer_md + '\n');
});

test('a bad AI answer stops the run before approval', () => {
  const bad = (prep) => { const g = standInWriting(prep); g.output.bullets[0].text = 'Brokerage: you should expect ₹15 per order.'; g.output.action_ideas.pop(); return g; };
  assert.throws(() => pipeline('2026-12-16', bad), (e) => /Checks failed/.test(e.message) && /advice word "should"/.test(e.message)
    && /"₹15" is not on official page/.test(e.message) && /exactly 3 action ideas \(got 2\)/.test(e.message));
});

test('approval: only an explicit Approve continues (form or email)', () => {
  const expr = node['Approved?'].parameters.conditions.conditions[0].leftValue.replace(/^=\{\{|\}\}$/g, '');
  const approved = (json) => new Function('$json', `return (${expr});`)(json);
  assert.equal(approved({ Decision: 'Approve — append to the doc and create the email draft' }), true);
  assert.equal(approved({ Decision: 'Reject — write nothing' }), false);
  assert.equal(approved({ data: { approved: true } }), true);
  assert.equal(approved({ data: { approved: false } }), false);
  assert.equal(approved({}), false);                  // 48 h timeout / empty
  assert.deepEqual(W.connections['Approved?'].main[0].map((x) => x.node), ['MCP: append_to_doc']);
  const into = Object.entries(W.connections).filter(([, c]) => (c.main || []).flat().some((x) => x.node === 'MCP: append_to_doc')).map(([n]) => n);
  assert.deepEqual(into, ['Approved?']);
});

test('the MCP calls send exactly the arguments the tools ask for', () => {
  const b = pipeline()['Build + check'][0].json;
  const keys = (s) => [...String(s).matchAll(/\$fromAI\('([a-z_]+)'/g)].map((m) => m[1]).sort();
  const docKeys = keys(node.append_to_doc.parameters.actionsUi.actionFields[0].text);
  assert.deepEqual(docKeys, [...Object.keys(b.append_args), 'approval_note'].sort());
  assert.deepEqual(keys(node.create_email_draft.parameters.subject + node.create_email_draft.parameters.message), Object.keys(b.draft_args).sort());
});

test('only 4 values to paste, nothing secret in the file', () => {
  const text = JSON.stringify(W);
  assert.deepEqual([...new Set(text.match(/PASTE_[A-Z_]+/g))].sort(), ['PASTE_THIS_WORKFLOWS_MCP_PRODUCTION_URL_HERE', 'PASTE_YOUR_GMAIL_ADDRESS_HERE', 'PASTE_YOUR_GOOGLE_DOC_URL_HERE']);
  assert.ok(!/gsk_|"credentials"|Bearer [A-Za-z0-9]{10,}/.test(text));
});
