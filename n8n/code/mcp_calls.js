// n8n Code node: "Prepare MCP calls"  (Run Once for All Items)
// Sits on the TRUE branch of "Approved?". Builds the arguments for the two MCP Client nodes:
//   "MCP: append_to_doc"       -> JSON input {{ $json.append_args }}
//   "MCP: create_email_draft"  -> JSON input {{ $('Prepare MCP calls').first().json.draft_args }}
// Second safety check: refuses to build anything unless the decision was an explicit approval.
const d = $input.first().json;
if (d.approved !== true || !d.doc_fields || !d.email) {
  throw new Error('Not approved — refusing to call the MCP tools. Nothing was written.');
}
const f = d.doc_fields;
const REQUIRED = ['date', 'top_themes', 'weekly_pulse', 'identified_fee_issue', 'explanation_bullets', 'source_links'];
const missing = REQUIRED.filter((k) => !String(f[k] ?? '').trim());
if (missing.length) throw new Error(`Doc fields missing: ${missing.join(', ')}`);
if (!/^Weekly Product Pulse \+ Customer Clarification — /.test(d.email.subject)) {
  throw new Error('Email subject does not match the required format.');
}

return [{
  json: {
    approval: d.approval,
    append_args: {
      date: f.date,
      top_themes: f.top_themes,
      weekly_pulse: f.weekly_pulse,
      identified_fee_issue: f.identified_fee_issue,
      explanation_bullets: f.explanation_bullets,
      source_links: f.source_links,
      approval_note: d.approval.record,
    },
    draft_args: {
      subject: d.email.subject,
      body: d.email.body_html,
    },
  },
}];
