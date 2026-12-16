// AGENT WORKFLOW · Code node "Final build + check"  (Run Once for All Items)
// Input : the Orchestrator agent's final answer {output: {themes, fee_confusion, theme_summaries,
//         key_observation, action_ideas, bullets}}
// Re-does the counting and every check in code (the agent cannot skip them). If anything fails,
// the run STOPS here, before approval. Output: texts, what approval shows, MCP tool arguments.
const d = $('Prepare data').first().json;
const { pages } = $('Official pages to text').first().json;
const s = $('Settings').first().json;
const draft = parseArg($input.first().json.output ?? $input.first().json);
const analysis = classifyAndQuote(draft.themes, d.reviews);
const fee = { ...d.fee, what_users_think: one(draft.fee_confusion) || 'Users are unsure what this charge is and when it applies.' };
const built = buildAndCheck(draft, analysis, fee, pages, d.stats, s.run_date);
if (built.problems.length) throw new Error(`Checks failed — nothing was sent for approval. Run again.\n- ${built.problems.join('\n- ')}`);
const pulse = built.pulse;
const explainer = built.explainer;
const pulseWords = built.pulseWords;
const bullets = built.bullets;
const lastChecked = built.lastChecked;
const p = { run_label: fmt(s.run_date), run_date: s.run_date, pages };

// ---------- what approval shows + what the MCP tools receive ----------
const escH = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (x) => escH(x).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|\s)\*(\S.*?)\*/g, '$1<em>$2</em>')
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
    review_html: `<p>${escH(promise)}</p><p>────────────</p>${toHtml(pulse)}<p>────────────</p>${toHtml(explainer)}`,
    email_subject: `Approve weekly pulse — ${p.run_label}`,
    email_text: `The Groww Review Pulse for ${p.run_label} is ready. Nothing has been written yet.\n\n${promise} With no answer within 48 hours, nothing is written.\n\n────────────\n${plain(pulse)}\n\n────────────\n${plain(explainer)}`,
    append_args: {
      date: p.run_date,
      top_themes: analysis.top3.map((t) => `${t.name} (${t.count})`).join('; '),
      weekly_pulse: plain(pulse),
      identified_fee_issue: `${fee.name} — ${fee.mentions} reviews (${fee.low_rated} rated 1–2★). ${fee.what_users_think}`,
      explanation_bullets: `${bullets.map((b) => `- ${b.text}`).join('\n')}\n${lastChecked}`,
      source_links: p.pages.map((pg) => pg.url).join('\n'),
    },
    draft_args: { subject, body: toHtml(emailMd, 'blockquote') },
  },
}];
