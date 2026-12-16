// n8n Code node: "Run record"  (Run Once for All Items)
// After both MCP calls succeed. (If a tool fails, the MCP Client node stops the run with the
// server's error, so this node only ever sees successes.)
// Output: ONE item with a short record of the run + the text for the form's final "Done" page.
const ctx = $('Set run context').first().json;
const calls = $('Prepare MCP calls').first().json;
const facts = $('Pulse facts').first().json;

// MCP Client output: {content: [{type: 'text', text: <parsed JSON or string>}], structuredContent?}
const firstText = (nodeName) => {
  const j = $(nodeName).first().json;
  const t = (j.content || []).find((c) => c.type === 'text');
  return j.structuredContent ?? (t ? t.text : null);
};
const docResult = firstText('MCP: append_to_doc');
const draftResult = firstText('MCP: create_email_draft');
const pick = (r, ...keys) => {
  const obj = Array.isArray(r) ? r[0] : r;
  if (!obj || typeof obj !== 'object') return null;
  for (const k of keys) {
    const v = k.split('.').reduce((o, p) => (o == null ? o : o[p]), obj);
    if (v != null) return v;
  }
  return null;
};
const draftId = pick(draftResult, 'id', 'draftId');

const record = {
  run_date: ctx.run_date,
  channel: ctx.channel,
  analysed_reviews: facts.stats.analysed,
  top_themes: calls.append_args.top_themes,
  fee_issue: facts.fee_issue.fee_name,
  approval: calls.approval.record,
  doc_url: ctx.doc_url || null,
  doc_appended: true,
  email_draft_created: true,
  email_draft_id: draftId,
  email_subject: calls.draft_args.subject,
};

const done_text = [
  `Done. Approved and written on ${facts.run_date_label}.`,
  '',
  '1. One entry was appended to the Google Doc "Groww Weekly Pulse Log"' + (ctx.doc_url ? `: ${ctx.doc_url}` : '.'),
  `2. An email draft was created in Gmail (not sent): "${record.email_subject}"` + (draftId ? ` (draft id ${draftId}).` : '.'),
  '',
  record.approval,
].join('\n');

return [{ json: { ...record, done_text, doc_result: docResult } }];
