// SIMPLE WORKFLOW · Code node "Build + check"  (Run Once for All Items)
// Input : "Write pulse + explainer" AI output
//         {output: {theme_summaries[3], key_observation, action_ideas[3], bullets[{text, source}]}}
// Does  : builds the weekly pulse (≤ 250 words) and the fee explainer (≤ 6 bullets, 2 links,
//         "Last checked") — every number, quote and link is inserted by code — then checks them.
//         If any check fails the run STOPS here (before approval) and lists the problems.
// Output: ONE item with the texts, what the approval step shows, and the MCP tool arguments.
const p = $('Prepare writing').first().json;
const ai = $input.first().json.output ?? $input.first().json;
const { analysis } = p;
const problems = [];
const one = (x) => String(x || '').replace(/\s+/g, ' ').trim();
const words = (x) => (String(x).match(/[\p{L}\p{N}₹%][\p{L}\p{N}₹%.,'’\-]*/gu) || []).length;

// ---------- weekly pulse ----------
const summary = Object.fromEntries((ai.theme_summaries || []).map((t) => [t.theme_id, one(t.summary)]));
const actions = (ai.action_ideas || []).map(one).filter(Boolean);
const observation = one(ai.key_observation);
const pulse = [
  `# Groww Weekly Review Pulse — ${p.run_label}`,
  `*${p.stats.analysed.toLocaleString('en-IN')} Play Store reviews · ${p.period_label} · avg ${p.stats.avg_rating}★*`,
  '',
  '## Top themes',
  ...analysis.top3.map((t, i) => `${i + 1}. **${t.name}** — ${t.count} reviews (${t.share}%), avg ${t.avg_rating}★. ${summary[t.id] || ''}`.trim()),
  '',
  '## What users are saying',
  ...analysis.quotes.map((q) => `> "${q.text}" — ${q.rating}★, ${q.theme}`),
  '',
  '## Key observation',
  observation,
  '',
  '## 3 action ideas',
  ...actions.map((x, i) => `${i + 1}. ${x}`),
].join('\n');
for (const t of analysis.top3) if (!summary[t.id]) problems.push(`No summary for theme ${t.id}.`);
if (actions.length !== 3) problems.push(`Need exactly 3 action ideas (got ${actions.length}).`);
if (!observation.includes(String(analysis.fee.mentions))) problems.push(`Key observation must mention the fee count (${analysis.fee.mentions}).`);
const pulseWords = words(pulse);
if (pulseWords > 250) problems.push(`Pulse is ${pulseWords} words (max 250).`);

// ---------- fee explainer ----------
const bullets = (ai.bullets || []).map((b) => ({ text: one(b.text).replace(/^[-•*]\s*/, ''), source: Number(b.source) }));
if (bullets.length < 3 || bullets.length > 6) problems.push(`Explainer needs 3–6 bullets (got ${bullets.length}).`);
const ADVICE = /\b(should|recommend\w*|best|advis\w*|cheap\w*|expensive|you must|invest in|guarantee\w*)\b/i;
const NUM = /(?:₹|rs\.?\s?)\s?\d[\d,]*(?:\.\d+)?|\d+(?:\.\d+)?\s?%|\d+(?:\.\d+)?/gi;
const normNum = (x) => x.toLowerCase().replace(/rs\.?\s*/g, '₹').replace(/[\s,]/g, '');
const numsOn = (text) => { const set = new Set(); for (const x of String(text).match(NUM) || []) { const n = normNum(x); set.add(n); set.add(n.replace(/^₹/, '')); } return set; };
const pageNums = Object.fromEntries(p.pages.map((pg) => [pg.n, numsOn(pg.text)]));
bullets.forEach((b, i) => {
  if (!pageNums[b.source]) problems.push(`Bullet ${i + 1}: source must be 1 or 2.`);
  const adv = b.text.match(ADVICE);
  if (adv) problems.push(`Bullet ${i + 1} uses the advice word "${adv[0]}".`);
  for (const x of b.text.match(NUM) || []) if (pageNums[b.source] && !pageNums[b.source].has(normNum(x))) problems.push(`Bullet ${i + 1}: "${x.trim()}" is not on official page ${b.source}.`);
});
const PII = /[\w.+-]+@[\w-]+\.[\w.]+|\b[6-9]\d{9}\b|\b\d{9,18}\b/;
if (PII.test([observation, ...actions, ...Object.values(summary), ...bullets.map((b) => b.text)].join(' '))) problems.push('Personal data found in the AI text.');

const lastChecked = `Last checked: ${p.run_label}`;
const explainer = [
  `## ${analysis.fee.name}: what the charges are`,
  ...bullets.map((b) => `- ${b.text}`),
  '',
  `Sources: ${p.pages.map((pg) => `[${pg.title}](${pg.url})`).join(' · ')}`,
  lastChecked,
].join('\n');

if (problems.length) throw new Error(`Checks failed — nothing was sent for approval. Run again.\n- ${problems.join('\n- ')}`);

// ---------- what approval shows + what the MCP tools receive ----------
const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (x) => esc(x).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|\s)\*(\S.*?)\*/g, '$1<em>$2</em>')
  .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, (m, t, u) => `<a href="${u.replace(/&amp;/g, '&')}">${t}</a>`);
const toHtml = (md, quoteTag) => {
  const out = []; let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of md.split('\n')) {
    let m;
    if (!line.trim()) { close(); continue; }
    if (/^-{3,}$/.test(line)) { close(); out.push('<hr>'); continue; }
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) { close(); const h = m[1].length + 1; out.push(`<h${h}>${inline(m[2])}</h${h}>`); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { close(); out.push(quoteTag === 'blockquote' ? `<blockquote>${inline(m[1])}</blockquote>` : `<p><i>${inline(m[1])}</i></p>`); continue; }
    if ((m = line.match(/^\d+\.\s+(.*)$/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if ((m = line.match(/^-\s+(.*)$/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    close(); out.push(`<p>${inline(line)}</p>`);
  }
  close(); return out.join('\n');
};
const plain = (md) => md.replace(/^#{1,3}\s+/gm, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/(^|\s)\*(\S.*?)\*/g, '$1$2')
  .replace(/^>\s?/gm, '   ').replace(/\[([^\]]+)\]\((https:[^)\s]+)\)/g, '$1: $2');
const promise = 'If you approve: one entry is appended to the Google Doc "Groww Weekly Pulse Log" and one email DRAFT is created in Gmail (not sent). If you reject, nothing is written.';
const subject = `Weekly Product Pulse + Customer Clarification — ${p.run_label}`;
const emailMd = `Hi team,\n\n${pulse}\n\n---\n\nCustomer clarification (fee explainer snippet):\n\n${explainer}\n\n(Draft created after approval. Not sent automatically.)`;

return [{
  json: {
    weekly_pulse_md: pulse,
    fee_explainer_md: explainer,
    pulse_words: pulseWords,
    review_html: `<p>${esc(promise)}</p><p>────────────</p>${toHtml(pulse)}<p>────────────</p>${toHtml(explainer)}`,
    email_subject: `Approve weekly pulse — ${p.run_label}`,
    email_text: `The Groww Review Pulse for ${p.run_label} is ready. Nothing has been written yet.\n\n${promise} With no answer within 48 hours, nothing is written.\n\n────────────\n${plain(pulse)}\n\n────────────\n${plain(explainer)}`,
    append_args: {
      date: p.run_date,
      top_themes: analysis.top3.map((t) => `${t.name} (${t.count})`).join('; '),
      weekly_pulse: plain(pulse),
      identified_fee_issue: `${analysis.fee.name} — ${analysis.fee.mentions} reviews (${analysis.fee.low_rated} rated 1–2★). ${analysis.fee.what_users_think}`,
      explanation_bullets: `${bullets.map((b) => `- ${b.text}`).join('\n')}\n${lastChecked}`,
      source_links: p.pages.map((pg) => pg.url).join('\n'),
    },
    draft_args: { subject, body: toHtml(emailMd, 'blockquote') },
  },
}];
