// Phase 2 unit tests for the n8n Code nodes.  Run:  node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const { runNode, loadCsvItems } = require('./harness');
const llm = require('./stand_in_llm');

const CTX = { 'Set run context': [{ json: { run_date: '2026-12-16', weeks: 12 } }] };
const row = (id, date, rating, text, thumbs = 0) => ({ json: { review_id: id, date, rating: String(rating), text, app_version: '', thumbs_up: String(thumbs) } });
const THEMES = [{ id: 't1', name: 'Charges', description: 'brokerage and charges' }, { id: 't2', name: 'Support', description: 'customer support' }];

// ---------- clean.js ----------
test('clean drops short, duplicate and out-of-window reviews', () => {
  const items = [
    row('rv_1', '2026-12-10', 1, 'brokerage charges are too high here'),
    row('rv_2', '2026-12-10', 1, 'Brokerage   charges are too HIGH here!'),   // duplicate after normalising
    row('rv_3', '2026-12-10', 5, 'good app'),                                  // too short
    row('rv_4', '2026-08-01', 1, 'this is from far too long ago'),             // outside 12 weeks
  ];
  const { reviews, stats } = runNode('clean.js', items, CTX)[0].json;
  assert.deepEqual(reviews.map((r) => r.id), ['rv_1']);
  assert.deepEqual(stats.dropped, { out_of_window: 1, too_short: 1, duplicate: 1 });
});

test('clean clamps weeks to 8–12', () => {
  const ctx = { 'Set run context': [{ json: { run_date: '2026-12-16', weeks: 40 } }] };
  const out = runNode('clean.js', [row('rv_1', '2026-12-10', 1, 'one two three four')], ctx)[0].json;
  assert.equal(out.stats.weeks, 12);
});

// ---------- classify.js (code, keywords from the LLM) ----------
const classify = (themes, reviews) => runNode('classify.js', [{ json: { output: { themes } } }], { 'Clean reviews': [{ json: { reviews } }] })[0].json;

test('classify places every review by keyword; no match -> other', () => {
  const themes = [
    { id: 't1', name: 'Charges', description: 'x', keywords: ['brokerage', 'charges', 'hidden fee'] },
    { id: 't2', name: 'Withdrawals', description: 'x', keywords: ['withdraw', 'refund'] },
  ];
  const reviews = [R('a', 1, 'Brokerage CHARGES are too high'), R('b', 1, 'my withdrawals take 5 days'), R('c', 5, 'nice colours'), R('d', 1, 'hidden fee on refund and brokerage')];
  const out = classify(themes, reviews);
  assert.deepEqual(out.output.assignments, [
    { id: 'a', theme: 't1' }, { id: 'b', theme: 't2' }, { id: 'c', theme: 'other' }, { id: 'd', theme: 't1' },
  ]);
  assert.equal(out.keyword_report[0].matched_reviews, 2);
});

test('classify matches whole words only and ignores generic keywords', () => {
  const themes = [{ id: 't1', name: 'DP', description: 'x', keywords: ['dp', 'app', 'good', 'groww'] }];
  const out = classify(themes, [R('a', 1, 'dp charge again'), R('b', 1, 'adpater is good app on groww')]);
  assert.deepEqual(out.output.assignments.map((x) => x.theme), ['t1', 'other']);
  assert.deepEqual(out.keyword_report[0].keywords, ['dp']);
});

test('classify falls back to name + description words when keywords are missing', () => {
  const out = classify([{ id: 't1', name: 'Withdrawal delays', description: 'money stuck during withdrawal' }], [R('a', 1, 'withdrawal stuck for a week')]);
  assert.equal(out.keyword_report[0].source, 'name+description');
  assert.equal(out.output.assignments[0].theme, 't1');
});

// ---------- count_themes.js ----------
function countWith(assignments, reviews) {
  const nodes = { 'Clean reviews': [{ json: { reviews } }], 'Discover themes': [{ json: { output: { themes: THEMES } } }] };
  return runNode('count_themes.js', [{ json: { output: { assignments } } }], nodes)[0].json;
}
const R = (id, rating, text = 'one two three four five six seven eight nine', thumbs = 0) => ({ id, rating, text, thumbs_up: thumbs, date: '2026-12-01' });

test('counts come from code; unknown ids and repeats are ignored', () => {
  const reviews = [R('a', 1), R('b', 2), R('c', 5)];
  const res = countWith([{ id: 'a', theme: 't1' }, { id: 'a', theme: 't2' }, { id: 'b', theme: 't1' }, { id: 'zzz', theme: 't1' }, { id: 'c', theme: 'nope' }], reviews);
  const t1 = res.themes.find((t) => t.id === 't1');
  assert.equal(t1.count, 2);
  assert.equal(t1.avg_rating, 1.5);
  assert.equal(res.other_count, 1);   // invalid theme id -> other
  assert.equal(res.unassigned, 0);
});

test('top3 ties broken by lower average rating', () => {
  const reviews = [R('a', 5), R('b', 1)];
  const res = countWith([{ id: 'a', theme: 't1' }, { id: 'b', theme: 't2' }], reviews);
  assert.deepEqual(res.top3, ['t2', 't1']);
});

test('complaint themes get low-rated quote candidates', () => {
  const reviews = [R('p', 5, 'great app easy to use for everyone always nice', 99), R('n1', 1), R('n2', 2), R('n3', 1), R('n4', 3)];
  const res = countWith(reviews.map((r) => ({ id: r.id, theme: 't1' })), reviews);
  assert.ok(res.candidates.t1.every((c) => c.rating <= 3));
});

// ---------- verify_quotes.js ----------
function verifyWith(quotes) {
  const reviews = [
    R('r1', 1, 'Charges are not shown before the order. I lost money on brokerage again and again.', 9),
    R('r2', 1, 'Customer support never replies to my ticket even after five days of waiting.', 5),
    R('r3', 1, 'Another complaint about brokerage being very high on every single trade here.', 3),
  ];
  const nodes = {
    'Clean reviews': [{ json: { reviews } }],
    'Count themes': [{ json: { top3: ['t1', 't2', 't1b'], themes: [...THEMES, { id: 't1b', name: 'Brokerage', description: 'brokerage trade' }],
      candidates: { t1: [reviews[0]], t2: [reviews[1]], t1b: [reviews[2]] } } }],
  };
  return runNode('verify_quotes.js', [{ json: { output: { quotes } } }], nodes)[0].json.quotes;
}

test('exact excerpts are kept (case and spacing ignored)', () => {
  const q = verifyWith([
    { theme: 't1', review_id: 'r1', excerpt: 'i lost money on  BROKERAGE again and again' },
    { theme: 't2', review_id: 'r2', excerpt: 'Customer support never replies to my ticket' },
    { theme: 't1b', review_id: 'r3', excerpt: 'brokerage being very high on every single trade here' },
  ]);
  assert.deepEqual(q.map((x) => x.source), ['llm', 'llm', 'llm']);
  assert.ok(q.every((x) => x.verified));
});

test('paraphrased or invented excerpts are replaced by a real sentence', () => {
  const q = verifyWith([
    { theme: 't1', review_id: 'r1', excerpt: 'Groww hides all its charges from users' },          // not in text
    { theme: 't2', review_id: 'missing', excerpt: 'Customer support never replies to my ticket' }, // unknown id
    { theme: 't1b', review_id: 'r3', excerpt: 'brokerage being very high on every single trade here' },
  ]);
  assert.equal(q[0].source, 'fallback');
  // replaced by a whole, on-theme sentence taken from the review itself
  assert.ok(['Charges are not shown before the order.', 'I lost money on brokerage again and again.'].includes(q[0].text));
  assert.equal(q[1].source, 'fallback');
  assert.ok(q.every((x) => x.verified));
});

// ---------- pick_fee.js ----------
test('fee counts only use flagged, unique ids', () => {
  const reviews = [R('a', 1), R('b', 2), R('c', 1), R('d', 5)];
  const nodes = { 'Clean reviews': [{ json: { reviews } }], 'Flag charge reviews': [{ json: { flagged_ids: ['a', 'b', 'c'] } }] };
  const fees = [
    { fee_key: 'dp_charges', fee_name: 'DP', what_users_think: 'x', review_ids: ['a', 'd', 'zzz'] },   // d not flagged, zzz unknown
    { fee_key: 'brokerage_and_charges', fee_name: 'Brokerage', what_users_think: 'y', review_ids: ['a', 'b', 'c'] },  // a already claimed
    { fee_key: 'other', fee_name: 'Other', what_users_think: 'z', review_ids: [] },
  ];
  const out = runNode('pick_fee.js', [{ json: { output: { fees } } }], nodes)[0].json;
  assert.equal(out.fee_issue.fee_key, 'brokerage_and_charges');
  assert.equal(out.fee_issue.mentions, 2);
  assert.equal(out.fee_issue.signal, 'low');
  assert.ok(!out.all_fees.some((f) => f.fee_key === 'other'));
});

// ---------- fee_sources.js ----------
const feeSources = (fee_key, llmSentence) => runNode('fee_sources.js', [{ json: { output: { what_users_think: llmSentence } } }],
  { 'Pick fee issue': [{ json: { fee_issue: { fee_key, fee_name: 'X', what_users_think: 'Code description of the confusion.' } } }] })[0].json;

test('known fee gets 2 official Groww URLs; unknown fee falls back', () => {
  const known = feeSources('brokerage_and_charges', 'Users do not expect several separate charges on every order they place.');
  assert.equal(known.sources.length, 2);
  assert.ok(known.sources.every((s) => s.url.startsWith('https://groww.in/')));
  assert.equal(known.fee_issue.described_by, 'llm');
  const unknown = feeSources('something_new', '');
  assert.equal(unknown.sources_from, 'fallback');
  assert.equal(unknown.sources.length, 2);
  assert.equal(unknown.fee_issue.what_users_think, 'Code description of the confusion.');   // empty LLM answer -> code text
});

test('group fees: each charge review is counted once, under the first matching fee', () => {
  const flagged = [
    { id: 'a', rating: 1, text: 'brokerage and dp charges both' },
    { id: 'b', rating: 1, text: 'dp charges on selling' },
    { id: 'c', rating: 2, text: 'some charge was cut' },
    { id: 'd', rating: 1, text: 'MTF interest is high' },
    { id: 'e', rating: 1, text: 'not interested, app under maintenance and they charge money' },
  ];
  const fees = runNode('group_fees.js', [{ json: { flagged } }])[0].json.output.fees;
  const ids = Object.fromEntries(fees.map((f) => [f.fee_key, f.review_ids]));
  assert.deepEqual(ids.dp_charges, ['a', 'b']);            // specific fee wins over the broad brokerage rule
  assert.deepEqual(ids.brokerage_and_charges, []);
  assert.deepEqual(ids.mtf_interest, ['d']);
  assert.deepEqual(ids.other, ['c', 'e']);                 // "interested" / "under maintenance" are not fees
});

// ---------- whole pipeline on the real CSV ----------
test('real CSV: ≤5 themes, top 3, 3 verified quotes, fee found from the data', () => {
  const { runPipeline } = require('./pipeline');
  const out = runPipeline({ channel: 'test' });
  assert.ok(out['Sample for theme discovery'][0].json.sample_size <= 65);
  assert.ok(out['Sample for theme discovery'][0].json.sample_text.length < 16000, 'discovery prompt must stay small for Groq');
  const c = out['Count themes'][0].json;
  assert.ok(c.themes.length <= 5 && c.top3.length === 3);
  assert.equal(c.unassigned, 0);
  assert.equal(out['Classify all reviews'][0].json.output.assignments.length, out['Clean reviews'][0].json.reviews.length);
  const quotes = out['Verify quotes'][0].json.quotes;
  assert.equal(quotes.length, 3);
  assert.ok(quotes.every((q) => q.verified));
  const fee = out['Official sources for fee'][0].json.fee_issue;
  assert.equal(fee.signal, 'ok');
  assert.ok(fee.mentions >= 10);
  assert.ok(out['Pick fee issue'][0].json.examples_text.split('\n').length <= 10);
});

// ---------- privacy ----------
test('clean masks names, emails and phone numbers again (safety net)', () => {
  const items = [row('rv_1', '2026-12-10', 5, 'My name is Ravi Kumar. Mail me at ravi.k@example.com or 9876543210 please'),
    row('rv_2', '2026-12-10', 1, 'Thanks @Groww but @Anita Sharma from support never replied myself Suresh')];
  const texts = runNode('clean.js', items, CTX)[0].json.reviews.map((r) => r.text);
  assert.equal(texts[0], 'My name is [removed name]. Mail me at [removed email] or [removed phone] please');
  assert.equal(texts[1], 'Thanks @Groww but @[removed name] from support never replied myself [removed name]');
  const t3 = runNode('clean.js', [row('rv_3', '2026-12-10', 1, 'Mr saroj Kumar behar who was looking after the ticket denied it')], CTX)[0].json.reviews[0].text;
  assert.equal(t3, 'Mr [removed name] who was looking after the ticket denied it');
});

test('a quote is never taken from a review with a removed name', () => {
  const reviews = [
    R('m', 1, 'My name is [removed name]. Charges are not shown before I place an order here.', 50),
    R('k', 1, 'Brokerage charges are not shown before I place an order on this app.', 1),
    R('s', 1, 'Customer support never replies to my ticket even after five days.', 5),
    R('b', 1, 'Another complaint about brokerage being very high on every single trade.', 3),
  ];
  const nodes = { 'Clean reviews': [{ json: { reviews } }],
    'Count themes': [{ json: { top3: ['t1', 't2', 't1b'], themes: [...THEMES, { id: 't1b', name: 'Brokerage', description: 'brokerage trade' }],
      candidates: { t1: [reviews[0], reviews[1]], t2: [reviews[2]], t1b: [reviews[3]] } } }] };
  const q = runNode('verify_quotes.js', [{ json: { output: { quotes: [
    { theme: 't1', review_id: 'm', excerpt: 'My name is [removed name].' },
    { theme: 't2', review_id: 's', excerpt: 'Customer support never replies to my ticket' },
    { theme: 't1b', review_id: 'b', excerpt: 'brokerage being very high on every single trade' },
  ] } } }], nodes)[0].json.quotes;
  assert.equal(q[0].review_id, 'k');          // skipped the review with a removed name
  assert.ok(!q.some((x) => /removed/.test(x.text)));
});

test('a quote may not run into the "…" where a long review was cut', () => {
  const long = 'Charges are not shown before the order. ' + 'The final amount is lower than I expected after every single trade and nobody explains why this keeps happening to me';
  const reviews = [
    R('c', 1, long.slice(0, 120) + '…', 9),
    R('s', 1, 'Customer support never replies to my ticket even after five days.', 5),
    R('b', 1, 'Another complaint about brokerage being very high on every single trade.', 3),
  ];
  const nodes = { 'Clean reviews': [{ json: { reviews } }],
    'Count themes': [{ json: { top3: ['t1', 't2', 't1b'], themes: [...THEMES, { id: 't1b', name: 'Brokerage', description: 'brokerage trade' }],
      candidates: { t1: [reviews[0]], t2: [reviews[1]], t1b: [reviews[2]] } } }] };
  const cutTail = reviews[0].text.slice(40, -1);   // ends exactly at the cut
  const q = runNode('verify_quotes.js', [{ json: { output: { quotes: [
    { theme: 't1', review_id: 'c', excerpt: cutTail },
    { theme: 't2', review_id: 's', excerpt: 'Customer support never replies to my ticket' },
    { theme: 't1b', review_id: 'b', excerpt: 'brokerage being very high on every single trade' },
  ] } } }], nodes)[0].json.quotes;
  assert.equal(q[0].source, 'fallback');
  assert.equal(q[0].text, 'Charges are not shown before the order.');
});
