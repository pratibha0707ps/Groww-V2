// Regenerates the preview files in outputs/ from the offline test run (stand-in AI answers):
//   approval_form_preview.html, approval_email_preview.html, email_draft_preview.html, doc_entry_preview.txt
// Run:  node tests/make_previews.js
const fs = require('fs');
const path = require('path');
const { runNode, ROOT } = require('./harness');
const { runPipeline } = require('./pipeline');

const OUT = path.join(ROOT, 'outputs');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const NOTE = 'Sample from the offline test run: sentences by the stand-in AI; numbers, quotes and links by the real Code nodes.';

const out = runPipeline({ channel: 'form' });
out['Build approval message'] = runNode('approval_message.js', out['Check outputs'], out);
const m = out['Build approval message'][0].json;

// 1. "Run now" review page
fs.writeFileSync(path.join(OUT, 'approval_form_preview.html'), `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Approve this week's pulse?</title></head>
<body style="font-family:Arial,sans-serif;max-width:560px;margin:24px auto;padding:0 16px;color:#333">
<p style="color:#555;font-size:13px"><b>Preview of the "Run now" review page.</b> The HTML below is exactly what goes into the form description; n8n adds its own styling and a working Submit button.</p>
<h1>Approve this week's pulse?</h1>${m.review_html}
<p><b>Decision *</b><br><label><input type="radio" name="d"> Approve — append to the doc and create the email draft</label><br><label><input type="radio" name="d"> Reject — write nothing</label></p>
<p><span style="display:inline-block;background:#ff6d5a;color:#fff;padding:10px 18px;border-radius:4px">Submit decision</span></p>
<p style="color:#999;font-size:12px">${NOTE}</p></body></html>`);

// 2. Friday approval email (n8n shows the message as plain text in its own card)
fs.writeFileSync(path.join(OUT, 'approval_email_preview.html'), `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(m.email_subject)}</title></head>
<body style="font-family:Arial,sans-serif;background:#fbfcfe;margin:0;padding:16px">
<p style="max-width:560px;margin:0 auto 12px;color:#555;font-size:13px"><b>Preview of the Friday approval email</b>, laid out the way n8n sends it. Subject: ${esc(m.email_subject)}. The buttons do nothing in this preview.</p>
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#fff;border:1px solid #dbdfe7;border-radius:8px;padding:24px">
<tr><td style="text-align:center;font-size:14px;color:#7e8186"><p style="white-space:pre-line">${esc(m.email_text)}</p></td></tr>
<tr><td align="center" style="padding-top:12px"><span style="display:inline-block;background:#ff6d5a;color:#fff;padding:10px 18px;border-radius:4px;margin:4px">Approve — write to doc + draft</span><span style="display:inline-block;border:1px solid #999;color:#333;padding:10px 18px;border-radius:4px;margin:4px">Reject</span></td></tr>
</table></td></tr></table><p style="max-width:560px;margin:12px auto;color:#999;font-size:12px">${NOTE}</p></body></html>`);

// 3 + 4. After Approve: the Gmail draft and the doc entry
out['Read decision'] = runNode('read_decision.js', [{ json: { Decision: 'Approve — append to the doc and create the email draft' } }], out);
const calls = runNode('mcp_calls.js', out['Read decision'], out)[0].json;
fs.writeFileSync(path.join(OUT, 'email_draft_preview.html'), `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(calls.draft_args.subject)}</title></head><body style="font-family:Arial,sans-serif;max-width:680px;margin:24px auto;padding:0 16px">`
  + `<p style="color:#666;font-size:13px;border-bottom:1px solid #ddd;padding-bottom:8px"><b>Preview of the Gmail draft</b> (not sent) · Subject: ${esc(calls.draft_args.subject)}</p>${calls.draft_args.body}</body></html>`);
const B = JSON.parse(fs.readFileSync(path.join(ROOT, 'n8n/pulse_tools_mcp.json'), 'utf8'));
const expr = B.nodes.find((n) => n.name === 'append_to_doc').parameters.actionsUi.actionFields[0].text;
const body = expr.trim().replace(/^=\{\{/, '').replace(/\}\}$/, '');
const entry = new Function('$fromAI', `return (${body});`)((k) => calls.append_args[k]);
fs.writeFileSync(path.join(OUT, 'doc_entry_preview.txt'), entry.trimStart());
fs.writeFileSync(path.join(OUT, 'email_draft.md'), `**Subject:** ${calls.draft_args.subject}\n\n*(Gmail draft — not sent. Text version of the HTML body; ${NOTE})*\n\n${out['Check outputs'][0].json.email.body}\n`);
console.log('previews written to outputs/');
