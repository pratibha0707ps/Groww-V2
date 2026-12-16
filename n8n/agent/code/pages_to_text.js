// AGENT WORKFLOW · Code node "Official pages to text"  (Run Once for All Items)
// Input : 2 items from "Fetch official pages" (field `data` = page HTML), same order as the sources
// Output: ONE item {pages: [{n, title, url, text}]} — fee lines first, max 2,000 characters per page
//         (kept small so the agent's conversation stays under Groq's 8K tokens/minute)
const src = $('Prepare data').all();
const ENT = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#8377;': '₹', '&#x20b9;': '₹', '&rsquo;': '’' };
const toText = (html) => String(html || '')
  .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<\/(p|div|li|tr|h[1-6]|section|td|th)>|<br\s*\/?>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&[#\w]+;/g, (e) => ENT[e.toLowerCase()] ?? ' ')
  .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const FEE_LINE = /₹|%|brokerage|charge|fee|gst|stt|stamp|depository|\bdp\b|exchange|sebi|turnover|square|order|delivery|intraday|sell|buy|minimum/i;
const keep = (text, max = 2000) => {
  const lines = text.split('\n').filter(Boolean);
  const pick = new Array(lines.length).fill(false);
  let used = 0;
  for (const test of [(l) => FEE_LINE.test(l), () => true]) lines.forEach((l, i) => { if (!pick[i] && test(l) && used + l.length < max) { pick[i] = true; used += l.length + 1; } });
  return lines.filter((_, i) => pick[i]).join('\n');
};
const fetched = $input.all();
if (fetched.length !== src.length) throw new Error(`Expected ${src.length} official pages, got ${fetched.length}.`);
const pages = fetched.map((it, i) => {
  const text = keep(toText(it.json.data));
  if (text.length < 200) throw new Error(`Official page ${src[i].json.url} returned too little text — stopping before approval.`);
  return { n: i + 1, title: src[i].json.title, url: src[i].json.url, text };
});
return [{ json: { pages } }];
