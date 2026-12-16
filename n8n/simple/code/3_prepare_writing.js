// SIMPLE WORKFLOW · Code node "Prepare writing"  (Run Once for All Items)
// Input : 2 items from "Fetch official pages" (field `data` = page HTML), same order as the sources
// Output: ONE item {facts_text, pages_text, pages, ...} for the second AI step
const s = $('Settings').first().json;
const a = $('Analyse reviews').first().json;
const c = $('Count themes + pick quotes').all();
const analysis = c[0].json.analysis;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };

// page HTML -> plain text, fee lines first, max 3,000 characters per page
const ENT = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#8377;': '₹', '&#x20b9;': '₹', '&rsquo;': '’' };
const toText = (html) => String(html || '')
  .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<\/(p|div|li|tr|h[1-6]|section|td|th)>|<br\s*\/?>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&[#\w]+;/g, (e) => ENT[e.toLowerCase()] ?? ' ')
  .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const FEE_LINE = /₹|%|brokerage|charge|fee|gst|stt|stamp|depository|\bdp\b|exchange|sebi|turnover|square|order|delivery|intraday|sell|buy|minimum/i;
const keep = (text, max = 3000) => {
  const lines = text.split('\n').filter(Boolean);
  const pick = new Array(lines.length).fill(false);
  let used = 0;
  for (const test of [(l) => FEE_LINE.test(l), () => true]) {
    lines.forEach((l, i) => { if (!pick[i] && test(l) && used + l.length < max) { pick[i] = true; used += l.length + 1; } });
  }
  return lines.filter((_, i) => pick[i]).join('\n');
};
const fetched = $input.all();
if (fetched.length !== c.length) throw new Error(`Expected ${c.length} official pages, got ${fetched.length}.`);
const pages = fetched.map((it, i) => {
  const text = keep(toText(it.json.data));
  if (text.length < 200) throw new Error(`Official page ${c[i].json.url} returned too little text — stopping before approval.`);
  return { n: i + 1, title: c[i].json.title, url: c[i].json.url, text };
});

const facts_text = [
  `Period: ${fmt(a.stats.date_from)} – ${fmt(a.stats.date_to)} (${a.stats.weeks} weeks); ${a.stats.analysed} reviews analysed; average ${a.stats.avg_rating}★.`,
  'Top 3 themes (counts are final):',
  ...analysis.top3.map((t) => `- ${t.id} "${t.name}": ${t.count} reviews (${t.share}%), average ${t.avg_rating}★ — ${t.description}`),
  'Quotes already chosen (do not quote anything):',
  ...analysis.quotes.map((q) => `- [${q.theme}] "${q.text}"`),
  `Most confusing fee: ${analysis.fee.name} — ${analysis.fee.mentions} reviews (${analysis.fee.low_rated} rated 1–2★). What users think: ${analysis.fee.what_users_think}`,
].join('\n');

return [{
  json: {
    run_date: s.run_date,
    run_label: fmt(s.run_date),
    period_label: `${fmt(a.stats.date_from)} – ${fmt(a.stats.date_to)}`,
    stats: a.stats,
    analysis,
    pages,
    facts_text,
    pages_text: pages.map((p) => `=== PAGE ${p.n}: ${p.title} ===\n${p.text}`).join('\n\n'),
  },
}];
