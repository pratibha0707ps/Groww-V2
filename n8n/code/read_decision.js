// n8n Code node: "Read decision"  (Run Once for All Items)
// Input : the item coming back from whichever approval node ran:
//   form     -> "Review and approve" (n8n Form page) with field "Decision"
//   schedule -> "Ask for approval by email" (Gmail, Send message and wait for approval)
//               resumes with {data: {approved: true|false}}; after the 48 h limit it resumes
//               with no decision (or the execution simply ends — also "nothing written").
// Output: ONE item {approved, approval:{approved, channel, decision, at, record}, doc_fields, email}
// Rule  : ONLY an explicit Approve counts. Reject, timeout, an empty or unexpected answer -> not approved.
const msg = $('Build approval message').first().json;
const input = $input.all();
const j = input.length ? (input[0].json || {}) : {};

let decision;
if (msg.channel === 'form') {
  const raw = String(j.Decision ?? j.decision ?? '').trim();
  decision = /^approve\b/i.test(raw) ? 'approved' : /^reject\b/i.test(raw) ? 'rejected' : 'no_answer';
} else {
  const a = j.data?.approved ?? j.approved;
  decision = a === true || a === 'true' ? 'approved' : a === false || a === 'false' ? 'rejected' : 'no_answer';
}
const approved = decision === 'approved';

// time of the decision, written in India time (e.g. 2026-12-19T10:42:00+05:30)
const now = new Date();
const ist = new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 19) + '+05:30';
const how = msg.channel === 'form' ? 'the Run-now form review page' : 'the Gmail approval email';
const record = approved
  ? `Approved via ${how} at ${ist}`
  : decision === 'rejected'
    ? `Rejected via ${how} at ${ist} — nothing written`
    : `No answer via ${how} by ${ist} (48 h limit) — nothing written`;

return [{
  json: {
    approved,
    approval: { approved, channel: msg.channel, decision, at: ist, record },
    // only passed on when approved, so later nodes cannot write anything by mistake
    doc_fields: approved ? { ...msg.doc_fields, approval: record } : null,
    email: approved ? msg.email : null,
  },
}];
