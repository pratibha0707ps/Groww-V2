// n8n Code node: "Official page text"  (Run Once for All Items)
// Input : 2 items from the HTTP Request node "Fetch official pages" (Response format: Text,
//         output field `data`), in the same order as the sources list.
// Output: ONE item {fee_issue, sources, pages:[{n, title, url, text}], pages_text, last_checked}
// Rule  : the explainer is written ONLY from these two texts. If either page is missing or
//         nearly empty, the run stops here — before approval.
const MAX_CHARS = 4500;   // per page: keeps the explainer request small for Groq's free plan
// Lines with fee facts are kept first (in page order), then other lines until the cap.
const FEE_LINE = /₹|%|\b(rs|inr)\b|brokerage|charge|fee|gst|stt|stamp|depository|\bdp\b|exchange|sebi|turnover|square|order|delivery|intraday|sell|buy|minimum|lower/i;
function keepRelevant(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const chosen = new Array(lines.length).fill(false);
  let used = 0;
  const take = (test) => lines.forEach((l, i) => {
    if (!chosen[i] && test(l) && used + l.length + 1 <= MAX_CHARS) { chosen[i] = true; used += l.length + 1; }
  });
  take((l) => FEE_LINE.test(l));
  take(() => true);
  return lines.filter((_, i) => chosen[i]).join('\n');
}

const { fee_issue, sources } = $('Official sources for fee').first().json;
const ctx = $('Set run context').first().json;
const fetched = $input.all();
if (fetched.length !== sources.length) {
  throw new Error(`Expected ${sources.length} official pages, got ${fetched.length}. Not writing the explainer without its sources.`);
}

const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&rsquo;': '’', '&lsquo;': '‘', '&ndash;': '–', '&mdash;': '—', '&#8377;': '₹', '&#x20b9;': '₹' };
function htmlToText(html) {
  return String(html || '')
    .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6]|br|section|td|th)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[#\w]+;/g, (e) => ENTITIES[e.toLowerCase()] ?? ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

const pages = fetched.map((item, i) => {
  const raw = item.json.data ?? item.json.body ?? item.json.text ?? '';
  const text = /<[a-z!]/i.test(raw) ? htmlToText(raw) : String(raw).trim();
  if (text.length < 200) {
    throw new Error(`Official page ${i + 1} (${sources[i].url}) returned too little text (${text.length} chars). Stopping before approval.`);
  }
  return { n: i + 1, title: sources[i].title, url: sources[i].url, text: keepRelevant(text) };
});

return [{
  json: {
    fee_issue,
    sources,
    pages,
    pages_text: pages.map((p) => `=== PAGE ${p.n}: ${p.title} (${p.url}) ===\n${p.text}`).join('\n\n'),
    last_checked: ctx.run_date,
  },
}];
