// n8n Code node: "Build approval message"  (Run Once for All Items)
// Input : the passed item from "Check outputs".
// Output: ONE item with everything both approval channels show:
//   review_html  -> Options > Form Description of the "Review and approve" form page
//                   (the Custom HTML field can't take expressions, the description can)
//   email_subject / email_text -> Gmail "Send message and wait for approval" (schedule runs)
// Checked in n8n's source (n8n-nodes-base 3.6): the form description is sanitised to a short
// list of tags (h1–h6, p, ul/ol/li, b/strong, i/em, a, br, table, code, pre, span, div) — no
// <blockquote>, <hr> or <style>. The approval email HTML-escapes its message and shows it as
// plain text with line breaks, so the email gets a plain-text version. All text from the LLM
// and from reviews is HTML-escaped before it goes into the form HTML.
const checked = $input.first().json;
if (checked.passed !== true) throw new Error('Approval can only be requested for outputs that passed the checks.');
const ctx = $('Set run context').first().json;
const facts = $('Pulse facts').first().json;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (s) => esc(s)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>')
  .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, (m, t, u) => `<a href="${u.replace(/&amp;/g, '&')}">${t}</a>`);

// Small Markdown -> HTML for exactly the layout check_outputs.js produces.
function mdToHtml(md) {
  const out = [];
  let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of md.split('\n')) {
    let m;
    if (!line.trim()) { close(); continue; }
    if (/^-{3,}$/.test(line.trim())) { close(); out.push('<hr>'); continue; }
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) { close(); const h = m[1].length + 1; out.push(`<h${h}>${inline(m[2])}</h${h}>`); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { close(); out.push(`<p><i>${inline(m[1])}</i></p>`); continue; }
    if ((m = line.match(/^\d+\.\s+(.*)$/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if ((m = line.match(/^-\s+(.*)$/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    close();
    out.push(`<p>${inline(line)}</p>`);
  }
  close();
  return out.join('\n');
}

const pulseHtml = mdToHtml(checked.weekly_pulse_md);
const explainerHtml = mdToHtml(checked.fee_explainer_md);
const whatHappens = '<p><strong>If you approve:</strong> one entry is appended to the Google Doc “Groww Weekly Pulse Log” and one email <em>draft</em> is created in your Gmail (it is not sent). <strong>If you reject</strong>, nothing is written anywhere.</p>';

const DIVIDER = '<p>────────────</p>';
const review_html = [
  `<p>Please review this week's output (run ${esc(facts.run_date_label)}, attempt ${checked.attempt}).</p>`,
  DIVIDER,
  pulseHtml,
  DIVIDER,
  explainerHtml,
  DIVIDER,
  whatHappens,
].join('\n');

// Plain text for the Gmail approval email (Markdown symbols removed for readability).
const plain = (md) => md
  .replace(/^#{1,3}\s+/gm, '')
  .replace(/\*\*(.+?)\*\*/g, '$1')
  .replace(/(^|\s)\*(\S.*?)\*/g, '$1$2')
  .replace(/^>\s?/gm, '   ')
  .replace(/\[([^\]]+)\]\((https:[^)\s]+)\)/g, '$1: $2');
const email_text = [
  `The Groww Review Pulse for ${facts.run_date_label} is ready. Nothing has been written yet.`,
  '',
  'If you approve: one entry is appended to the Google Doc "Groww Weekly Pulse Log" and one email DRAFT is created in your Gmail (it is not sent). If you reject, nothing is written anywhere. With no answer within 48 hours, the run ends and nothing is written.',
  '',
  '────────────',
  plain(checked.weekly_pulse_md),
  '',
  '────────────',
  plain(checked.fee_explainer_md),
].join('\n');

// What the MCP tools will write if approved (built here so the formatting lives in one node):
//  - doc entry: plain text (Markdown symbols would look messy in Google Docs)
//  - email draft: HTML (Gmail drafts can be HTML; quotes shown as blockquotes)
const doc_fields = {
  ...checked.doc_fields,
  weekly_pulse: plain(checked.doc_fields.weekly_pulse),
  explanation_bullets: plain(checked.doc_fields.explanation_bullets) + '\n' + checked.last_checked,
};
const draft = {
  subject: checked.email.subject,
  body_html: mdToHtml(checked.email.body).replace(/<p><i>(.*?)<\/i><\/p>/g, '<blockquote>$1</blockquote>'),
};

return [{
  json: {
    ...checked,
    doc_fields,
    email: draft,
    channel: ctx.channel === 'form' ? 'form' : 'schedule',
    requested_at: new Date().toISOString(),
    review_html,
    email_subject: `Approve weekly pulse — ${facts.run_date_label}`,
    email_text,
  },
}];
