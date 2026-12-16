// Phase 3 tests: official page text, pulse facts and the output checks (good + deliberately bad).
// Run:  node --test tests/test_outputs.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runNode } = require('./harness');
const fixture = require('./fixtures/official_pages.json');

const SOURCES = [
  { title: 'Groww — Pricing', url: 'https://groww.in/pricing' },
  { title: 'Groww Help — charges in the report', url: 'https://groww.in/help/x' },
];
const FEE = { fee_key: 'brokerage_and_charges', fee_name: 'Brokerage and other per-order charges', what_users_think: 'Charges show up only after trading.', mentions: 96, low_rated: 54, signal: 'ok' };
const BASE = {
  'Set run context': [{ json: { run_date: '2026-12-16', weeks: 12 } }],
  'Official sources for fee': [{ json: { fee_issue: FEE, sources: SOURCES } }],
  'Clean reviews': [{ json: { stats: { analysed: 3002, date_from: '2026-09-23', date_to: '2026-12-15', weeks: 12, avg_rating: 3.65 } } }],
  'Count themes': [{ json: {
    top3: ['t1', 't2', 't3'],
    themes: [
      { id: 't1', name: 'Easy to use', description: 'praise', count: 680, share: 22.7, avg_rating: 4.8 },
      { id: 't2', name: 'App performance', description: 'lag', count: 451, share: 15, avg_rating: 2.8 },
      { id: 't3', name: 'Brokerage & charges', description: 'charges', count: 221, share: 7.4, avg_rating: 2.5 },
    ] } }],
  'Verify quotes': [{ json: { quotes: [
    { theme: 't1', theme_name: 'Easy to use', text: 'The interface is simple and easy to understand.', rating: 5 },
    { theme: 't2', theme_name: 'App performance', text: 'The app freezes right when the market opens.', rating: 1 },
    { theme: 't3', theme_name: 'Brokerage & charges', text: 'Per-order charges are not clearly displayed.', rating: 2 },
  ] } }],
  'Pick fee issue': [{ json: { fee_issue: FEE } }],
};

function pages(htmls = fixture.pages) {
  const nodes = { ...BASE };
  nodes['Official page text'] = runNode('page_text.js', htmls.map((h) => ({ json: { data: h } })), nodes);
  return nodes;
}
function facts(nodes, input = nodes['Official page text']) {
  nodes['Pulse facts'] = runNode('pulse_facts.js', input, nodes);
  return nodes;
}
const GOOD_PULSE = {
  theme_summaries: [
    { theme_id: 't1', summary: 'Users like the simple, beginner-friendly design.' },
    { theme_id: 't2', summary: 'Users report freezes and lag during market hours.' },
    { theme_id: 't3', summary: 'Users say per-order charges become clear only after trading.' },
  ],
  key_observation: 'Ease of use is strong, but 96 reviews are confused about per-order charges.',
  action_ideas: ['Show a charges breakdown before order confirmation.', 'Load-test before market open.', 'Add a status banner during incidents.'],
};
const GOOD_FEE = { bullets: [
  { text: 'Brokerage: ₹20 or 0.1% of trade value per order, whichever is lower.', source: 2 },
  { text: 'DP charges: ₹16.5 plus a depository fee of ₹3.5 per sell transaction.', source: 2 },
  { text: 'GST: 18% GST applies on brokerage and DP charges.', source: 1 },
  { text: 'Auto square-off: ₹50 per position for open intraday positions.', source: 1 },
] };
function check(pulse = GOOD_PULSE, fee = GOOD_FEE, retryProblems) {
  const nodes = facts(pages(), retryProblems ? [{ json: { retry_problems: retryProblems } }] : undefined);
  nodes['Write pulse'] = [{ json: { output: pulse } }];
  nodes['Write fee explainer'] = [{ json: { output: fee } }];
  return runNode('check_outputs.js', [], nodes)[0].json;
}

// ---------- page_text.js ----------
test('page text strips scripts, tags and entities', () => {
  const p = pages()['Official page text'][0].json;
  assert.equal(p.pages.length, 2);
  assert.ok(!p.pages[0].text.includes('var x=1'));
  assert.ok(!/<[a-z]/i.test(p.pages[0].text));
  assert.ok(p.pages[0].text.includes('₹20 or 0.1%'));
  assert.ok(p.pages_text.includes('=== PAGE 2:'));
  assert.equal(p.last_checked, '2026-12-16');
});

test('long pages keep fee lines first, within 4,500 characters', () => {
  const filler = Array.from({ length: 400 }, (_, i) => `<p>Menu link number ${i} about careers and blogs</p>`).join('');
  const html = `<html><body>${filler}<p>Brokerage: &#8377;20 or 0.1% per executed order, whichever is lower.</p>${filler}</body></html>`;
  const p = pages([html, fixture.pages[1]])['Official page text'][0].json.pages[0];
  assert.ok(p.text.length <= 4500);
  assert.ok(p.text.includes('Brokerage: ₹20 or 0.1% per executed order'));
});

test('page text stops the run when a page is missing or empty', () => {
  assert.throws(() => pages([fixture.pages[0]]), /Expected 2 official pages/);
  assert.throws(() => pages([fixture.pages[0], '<html><body>Access denied</body></html>']), /too little text/);
});

// ---------- pulse_facts.js ----------
test('pulse facts carry counts and quotes; retry is attempt 2', () => {
  const f = facts(pages())['Pulse facts'][0].json;
  assert.equal(f.attempt, 1);
  assert.equal(f.retry_text, '');
  assert.match(f.facts_text, /680 reviews \(22.7%\)/);
  assert.equal(f.period_label, '23 Sep 2026 – 15 Dec 2026');
  const r = facts(pages(), [{ json: { retry_problems: ['too long'] } }])['Pulse facts'][0].json;
  assert.equal(r.attempt, 2);
  assert.match(r.retry_text, /too long/);
});

// ---------- check_outputs.js: good ----------
test('good outputs pass and produce the 6 doc fields + email', () => {
  const out = check();
  assert.equal(out.passed, true, JSON.stringify(out.retry_problems));
  assert.ok(out.pulse_words <= 250);
  for (const h of ['## Top themes', '## What users are saying', '## Key observation', '## 3 action ideas']) assert.ok(out.weekly_pulse_md.includes(h));
  assert.ok(out.weekly_pulse_md.includes('"The app freezes right when the market opens."'));
  assert.ok(out.fee_explainer_md.endsWith('Last checked: 16 Dec 2026'));
  assert.equal((out.fee_explainer_md.match(/^- /gm) || []).length, 4);
  assert.deepEqual(Object.keys(out.doc_fields), ['date', 'top_themes', 'weekly_pulse', 'identified_fee_issue', 'explanation_bullets', 'source_links']);
  assert.equal(out.email.subject, 'Weekly Product Pulse + Customer Clarification — 16 Dec 2026');
  assert.ok(out.email.body.includes(out.weekly_pulse_md) && out.email.body.includes(out.fee_explainer_md));
});

// ---------- check_outputs.js: bad ----------
test('advice words, invented numbers, wrong source and too many bullets are caught', () => {
  const bad = { bullets: [
    { text: 'Brokerage: you should compare plans; it is ₹20 or 0.1% per order.', source: 2 },      // advice
    { text: 'Brokerage is capped at ₹15 per order.', source: 2 },                                 // invented number
    { text: 'Auto square-off costs ₹50 per position.', source: 2 },                               // number is on page 1
    { text: 'GST: 18% GST applies on brokerage.', source: 1 },
    { text: 'STT: 0.1% on delivery.', source: 2 },
    { text: 'Stamp duty: 0.015% for buying.', source: 2 },
    { text: 'SEBI turnover charges: 0.0001%.', source: 2 },                                       // 7th bullet
  ] };
  const out = check(GOOD_PULSE, bad);
  assert.equal(out.passed, false);
  const p = out.retry_problems.join('\n');
  assert.match(p, /3–6 bullets \(got 7\)/);
  assert.match(p, /Bullet 1 uses the advice\/opinion word "should"/);
  assert.match(p, /Bullet 2: "₹15" is not written on either official page/);
  assert.match(p, /Bullet 3: "₹50" is not on page 2; set source/);
});

test('a pulse over 250 words, a missing count and personal data are caught', () => {
  const long = 'Users describe many detailed problems with the app in great detail every single week. '.repeat(6);
  const pulse = { ...GOOD_PULSE,
    theme_summaries: GOOD_PULSE.theme_summaries.map((t) => ({ ...t, summary: long })),
    key_observation: 'Charges confuse people; contact ravi@example.com.',
  };
  const out = check(pulse);
  assert.equal(out.passed, false);
  const p = out.retry_problems.join('\n');
  assert.match(p, /The pulse is \d+ words; the limit is 250/);
  assert.match(p, /exact count \(96 reviews\)/);
  assert.match(p, /email address/);
});

test('missing action ideas are caught', () => {
  const out = check({ ...GOOD_PULSE, action_ideas: ['Only one idea.'] });
  assert.match(out.retry_problems.join('\n'), /exactly 3 items \(got 1\)/);
});

test('a second failure stops the run before approval', () => {
  assert.throws(
    () => check({ ...GOOD_PULSE, action_ideas: [] }, GOOD_FEE, ['earlier problem']),
    /still fail checks after one retry — stopping before approval/,
  );
});

test('a second attempt that passes goes through', () => {
  const out = check(GOOD_PULSE, GOOD_FEE, ['earlier problem']);
  assert.equal(out.passed, true);
  assert.equal(out.attempt, 2);
});
