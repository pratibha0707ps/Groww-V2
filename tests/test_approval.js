// Phase 4 tests: the approval step. Run:  node --test tests/test_approval.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runNode } = require('./harness');
const { runPipeline } = require('./pipeline');

function upToApproval(channel) {
  const out = runPipeline({ channel });
  out['Build approval message'] = runNode('approval_message.js', out['Check outputs'], out);
  return out;
}
const decide = (channel, answerItems) => {
  const out = upToApproval(channel);
  return runNode('read_decision.js', answerItems, out)[0].json;
};

// ---------- the message both channels show ----------
test('review page and email contain the pulse, the explainer and what approval does', () => {
  const m = upToApproval('form')['Build approval message'][0].json;
  assert.equal(m.channel, 'form');
  const html = m.review_html;
  assert.match(html, /<h3>Top themes<\/h3>/);
  assert.match(html, /<p><i>&quot;/);
  assert.match(html, /<a href="https:\/\/groww\.in\/pricing">/);
  assert.match(html, /Last checked: 16 Dec 2026/);
  assert.match(html, /nothing is written anywhere/);
  // only tags n8n's form description keeps
  const ALLOWED = new Set(['h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li', 'strong', 'em', 'i', 'b', 'a', 'br']);
  for (const [, tag] of html.matchAll(/<\/?([a-z0-9]+)/g)) assert.ok(ALLOWED.has(tag), `tag <${tag}> would be stripped`);
  // the email is plain text (n8n escapes HTML in this message)
  const t = m.email_text;
  assert.ok(!/<[a-z]/i.test(t));
  assert.match(t, /^Top themes$/m);
  assert.match(t, /Groww — Pricing \(brokerage & charges\): https:\/\/groww\.in\/pricing/);
  assert.match(t, /Last checked: 16 Dec 2026/);
  assert.match(t, /email DRAFT/);
  assert.equal(m.email_subject, 'Approve weekly pulse — 16 Dec 2026');
});

test('text from reviews and the LLM is HTML-escaped', () => {
  const out = upToApproval('form');
  const checked = JSON.parse(JSON.stringify(out['Check outputs']));
  checked[0].json.weekly_pulse_md += '\n> "<script>alert(1)</script> <b>bold</b>"';
  const m = runNode('approval_message.js', checked, out)[0].json;
  assert.ok(!m.review_html.includes('<script>'));
  assert.ok(m.review_html.includes('&lt;script&gt;'));
});

test('approval is never requested for outputs that failed the checks', () => {
  const out = upToApproval('form');
  assert.throws(() => runNode('approval_message.js', [{ json: { passed: false } }], out), /passed the checks/);
});

test('schedule runs use the email channel', () => {
  assert.equal(upToApproval('schedule')['Build approval message'][0].json.channel, 'schedule');
});

// ---------- form channel ----------
test('form: Approve lets the run continue with the doc fields and email', () => {
  const d = decide('form', [{ json: { Decision: 'Approve — append to the doc and create the email draft' } }]);
  assert.equal(d.approved, true);
  assert.equal(d.approval.channel, 'form');
  assert.match(d.approval.record, /^Approved via the Run-now form review page at \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+05:30$/);
  assert.deepEqual(Object.keys(d.doc_fields), ['date', 'top_themes', 'weekly_pulse', 'identified_fee_issue', 'explanation_bullets', 'source_links', 'approval']);
  assert.match(d.email.subject, /^Weekly Product Pulse \+ Customer Clarification — /);
});

test('form: Reject or an empty answer writes nothing', () => {
  for (const ans of ['Reject — write nothing', '', 'maybe']) {
    const d = decide('form', [{ json: { Decision: ans } }]);
    assert.equal(d.approved, false, ans);
    assert.equal(d.doc_fields, null);
    assert.equal(d.email, null);
  }
});

// ---------- email channel ----------
test('email: only data.approved === true counts as approval', () => {
  assert.equal(decide('schedule', [{ json: { data: { approved: true } } }]).approved, true);
  const rejected = decide('schedule', [{ json: { data: { approved: false } } }]);
  assert.equal(rejected.approved, false);
  assert.equal(rejected.approval.decision, 'rejected');
  assert.match(rejected.approval.record, /^Rejected via the Gmail approval email/);
});

test('email: the 48 h timeout (no answer) writes nothing', () => {
  for (const items of [[{ json: {} }], [{ json: { data: {} } }], []]) {
    const d = decide('schedule', items);
    assert.equal(d.approved, false);
    assert.equal(d.approval.decision, 'no_answer');
    assert.match(d.approval.record, /48 h limit\) — nothing written$/);
    assert.equal(d.doc_fields, null);
  }
});

test('a form-style answer on a schedule run is not treated as approval', () => {
  assert.equal(decide('schedule', [{ json: { Decision: 'Approve' } }]).approved, false);
});
