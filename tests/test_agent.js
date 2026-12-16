// Tests for the ORCHESTRATOR-AGENT workflow (n8n/groww_pulse_agent.json): the code steps and the
// agent's 3 code tools, run exactly as stored in the workflow file. The "agent" here is scripted.
// Run:  node --test tests/test_agent.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadCsvItems, ROOT } = require('./harness');
const llm = require('./stand_in_llm');
const fixture = require('./fixtures/official_pages.json');

require('../n8n/build/build_workflow_agent.js');
const W = JSON.parse(fs.readFileSync(path.join(ROOT, 'n8n/groww_pulse_agent.json'), 'utf8'));
const node = Object.fromEntries(W.nodes.map((n) => [n.name, n]));
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

async function run(name, input, outs, query) {
  const $ = (n) => {
    if (!outs[n]) throw new Error(`no output for node "${n}"`);
    return { first: () => outs[n][0], all: () => outs[n] };
  };
  const $input = { all: () => input, first: () => input[0] };
  return new AsyncFunction('$input', '$', 'query', `"use strict";\n${node[name].parameters.jsCode}`)($input, $, query);
}

async function setup() {
  const o = { Settings: [{ json: { run_date: '2026-12-16', weeks: 12, channel: 'form', groq_pause_seconds: 0 } }] };
  o['Prepare data'] = await run('Prepare data', loadCsvItems(), o);
  o['Fetch official pages'] = fixture.pages.map((h) => ({ json: { data: h } }));
  o['Official pages to text'] = await run('Official pages to text', o['Fetch official pages'], o);
  return o;
}
const THEMES = llm.THEMES.map(({ id, name, description, keywords }) => ({ id, name, description, keywords }));
function draftFor(top3, mentions) {
  const sum = { t1: 'Users report slow support replies and accounts stuck in KYC.', t2: 'Users describe withdrawals taking days.', t3: 'Users report freezes and lag during market hours.', t4: 'Users say per-order charges become clear only after trading.', t5: 'Users praise a simple app for beginners.' };
  return {
    themes: THEMES,
    fee_confusion: 'Users do not see all per-order charges before trading, so the final amount is lower than expected.',
    theme_summaries: top3.map((id) => ({ theme_id: id, summary: sum[id] })),
    key_observation: `Ease of use is strong, but ${mentions} reviews are confused about per-order charges.`,
    action_ideas: ['Show the full charges before an order is confirmed.', 'Load-test order screens before market open.', 'Publish expected support reply times in the app.'],
    bullets: llm.writeExplainer().output.bullets,
  };
}

test('workflow: one agent, Groq model, output format and exactly 3 code tools; approval + MCP stay fixed steps', () => {
  const agentTools = Object.entries(W.connections).filter(([, c]) => (c.ai_tool || []).flat().some((x) => x.node === 'Orchestrator agent')).map(([n]) => n).sort();
  assert.deepEqual(agentTools, ['check_draft', 'count_themes', 'get_fee_pages']);
  assert.equal(W.connections['Groq model'].ai_languageModel[0][0].node, 'Orchestrator agent');
  assert.equal(W.connections['Final answer format'].ai_outputParser[0][0].node, 'Orchestrator agent');
  assert.deepEqual(W.connections['Orchestrator agent'].main[0].map((x) => x.node), ['Final build + check']);
  // the agent has no MCP / Gmail / Docs tool — it cannot write anything
  for (const t of agentTools) assert.equal(node[t].type, '@n8n/n8n-nodes-langchain.toolCode');
  assert.deepEqual(W.connections['Approved?'].main[0].map((x) => x.node), ['MCP: append_to_doc']);
  assert.match(node['MCP: append_to_doc'].parameters.jsonInput, /Final build \+ check/);
});

test('data step: 2 items to fetch, small sample for the agent, fee counted by code', async () => {
  const o = await setup();
  assert.equal(o['Prepare data'].length, 2);
  const d = o['Prepare data'][0].json;
  assert.ok(d.sample_text.length < 7500, `sample ${d.sample_text.length} chars`);
  assert.equal(d.fee.key, 'brokerage_and_charges');
  assert.ok(o['Official pages to text'][0].json.pages.every((p) => p.text.length <= 2000));
});

test('scripted agent run: count_themes -> get_fee_pages -> check_draft -> final build passes', async () => {
  const o = await setup();
  const counted = JSON.parse(await run('count_themes', [], o, { themes: THEMES }));
  assert.equal(counted.top3.length, 3);
  assert.equal(counted.quotes_chosen_by_code.length, 3);
  const pages = await run('get_fee_pages', [], o, '');
  assert.match(pages, /FEE: Brokerage and other per-order charges — \d+ reviews/);
  assert.match(pages, /=== PAGE 2:/);
  const mentions = Number(pages.match(/— (\d+) reviews/)[1]);
  const draft = draftFor(counted.top3, mentions);
  assert.match(await run('check_draft', [], o, draft), /^PASSED/);
  const final = (await run('Final build + check', [{ json: { output: draft } }], o))[0].json;
  assert.match(final.weekly_pulse_md, /## Top themes/);
  assert.ok(final.pulse_words <= 250);
  assert.equal(final.draft_args.subject, 'Weekly Product Pulse + Customer Clarification — 16 Dec 2026');
  assert.deepEqual(Object.keys(final.append_args), ['date', 'top_themes', 'weekly_pulse', 'identified_fee_issue', 'explanation_bullets', 'source_links']);
  fs.writeFileSync(path.join(ROOT, 'outputs/agent_weekly_pulse.md'), '<!-- Offline sample of the ORCHESTRATOR-AGENT workflow: agent wording scripted; numbers, quotes and links by the real code tools. -->\n\n' + final.weekly_pulse_md + '\n\n' + final.fee_explainer_md + '\n');
});

test('tools give the agent fixable feedback instead of crashing', async () => {
  const o = await setup();
  assert.match(await run('count_themes', [], o, { themes: [{ id: 't1', name: 'x', description: 'y', keywords: ['zzzz'] }] }), /^ERROR: Give 3 to 5 themes/);
  const counted = JSON.parse(await run('count_themes', [], o, JSON.stringify({ themes: THEMES })));   // string input also works
  const bad = draftFor(counted.top3, 1);
  bad.bullets[0].text = 'Brokerage: you should expect ₹15 per order.';
  const res = await run('check_draft', [], o, bad);
  assert.match(res, /^FAILED/);
  assert.match(res, /fee count exactly/);
  assert.match(res, /advice word "should"/);
  assert.match(res, /"₹15" is not written on official page/);
});

test('the final step re-checks in code: a bad final answer stops the run before approval', async () => {
  const o = await setup();
  const counted = JSON.parse(await run('count_themes', [], o, { themes: THEMES }));
  const bad = draftFor(counted.top3, 999);
  await assert.rejects(() => run('Final build + check', [{ json: { output: bad } }], o), /Checks failed — nothing was sent for approval/);
});

test('tools pause between agent steps (Groq per-minute limit)', async () => {
  const o = await setup();
  o.Settings[0].json.groq_pause_seconds = 1;
  const t0 = Date.now();
  await run('get_fee_pages', [], o, '');
  assert.ok(Date.now() - t0 >= 950);
  assert.equal(JSON.stringify(W).match(/"name": "groq_pause_seconds"/g)?.length ?? W.nodes.find((n) => n.name === 'Settings').parameters.assignments.assignments.filter((a) => a.name === 'groq_pause_seconds').length, 1);
});
