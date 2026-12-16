// AGENT WORKFLOW · Code node "Prepare data"  (Run Once for All Items)
// Input : one item per CSV row {review_id, date, rating, text, app_version, thumbs_up}
// Does  : 1) keep reviews from the last 8–12 weeks, mask personal data, drop short/duplicate ones
//         2) pick ~40 short reviews the agent reads to name the themes (small: Groq free plan)
//         3) find charge complaints, count them by fee type, pick the most-mentioned fee
// Output: TWO items, one per official page to fetch {url, title}; item 1 also carries
//         {reviews, stats, sample_text, fee, fee_examples_text, sources}
const s = $('Settings').first().json;
const weeks = Math.min(12, Math.max(8, Number(s.weeks) || 12));
const runDate = new Date(s.run_date + 'T00:00:00Z');
const cutoff = new Date(runDate.getTime() - weeks * 7 * 864e5);

// ---------- 1. clean ----------
const PII = [
  [/[\w.+-]+@[\w-]+\.[\w.]+/g, '[removed email]'],
  [/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[removed id]'],
  [/(?:\+91[\s-]?)?\b[6-9]\d{9}\b/g, '[removed phone]'],
  [/\b\d{4}\s\d{4}\s\d{4}\b/g, '[removed id]'],
  [/\b\d{9,18}\b/g, '[removed number]'],
  [/@\s?(?![Gg][Rr][Oo][Ww][Ww]?\b)[A-Z][a-z]+(?:\s[A-Z][a-z]+)?/g, '@[removed name]'],
  [/\b([Mm]y [Nn]ame [Ii]s|MY NAME IS|[Mm]yself)\s+[A-Z][a-z]+(?:\s[A-Z][a-z]+)?/g, '$1 [removed name]'],
  [/\b((?:[Mm]rs?|MRS?|[Mm]s|[Mm]iss|[Ss]hri|[Ss]mt)\.?)\s+[A-Za-z][a-z]+(?:\s(?!(?:who|is|was|from|and|the|of|has|had|said|sir)\b)[A-Za-z][a-z]+){0,2}/g, '$1 [removed name]'],
];
const mask = (t) => PII.reduce((a, [re, rep]) => a.replace(re, rep), t);
const cut = (t, n) => (t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t);

const seen = new Set();
const reviews = [];
for (const { json: r } of $input.all()) {
  const date = String(r.date || '').slice(0, 10);
  const d = new Date(date + 'T00:00:00Z');
  if (!(d >= cutoff && d <= runDate)) continue;
  const text = mask(String(r.text || '').replace(/\s+/g, ' ').trim());
  if (text.split(' ').length < 4) continue;
  const key = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (seen.has(key)) continue;
  seen.add(key);
  reviews.push({ id: String(r.review_id), date, rating: Number(r.rating), text: cut(text, 300), thumbs_up: Number(r.thumbs_up) || 0 });
}
if (reviews.length < 100) throw new Error(`Only ${reviews.length} usable reviews in the last ${weeks} weeks — check the CSV link in Settings.`);
const dates = reviews.map((r) => r.date).sort();
const stats = {
  analysed: reviews.length, weeks, date_from: dates[0], date_to: dates[dates.length - 1],
  avg_rating: Math.round((reviews.reduce((a, r) => a + r.rating, 0) / reviews.length) * 100) / 100,
};

// ---------- 2. sample for the AI (50 low-rated + 15 high-rated, most helpful first) ----------
const byHelp = (a, b) => b.thumbs_up - a.thumbs_up;
const low = reviews.filter((r) => r.rating <= 3).sort(byHelp).slice(0, 30);
const high = reviews.filter((r) => r.rating >= 4 && r.text.split(' ').length >= 8).sort(byHelp).slice(0, 10);
const sample_text = [...low, ...high].map((r) => `(${r.rating}★) ${cut(r.text, 160)}`).join('\n');

// ---------- 3. fee confusion: flag, group by fee type (each review counted once), pick top ----------
const CHARGE = /charge[sd]?|charging|\bfees?\b|deduct|brokerage|\bdp\b|\bamc\b|maintenance|\bgst\b|stamp duty|exit load|pledge|\bmtf\b|interest|mandate|hidden|extra (money|amount|charge)|platform fee|square[- ]?off|convenience fee|transaction (charge|fee)|\bstt\b/i;
const FEES = [   // specific fees first, the broad brokerage rule after them, payments last
  ['dp_charges', 'DP charges on selling', /\bdp\b|depository|demat (charge|fee)/i],
  ['mtf_interest', 'MTF / pledge interest and charges', /\bmtf\b|pledge|margin (trading|funding)|\binterest\b(?!ed|ing)/i],
  ['mutual_fund_charges', 'Mutual fund charges (exit load / expense ratio)', /exit load|expense ratio|\bter\b/i],
  ['account_maintenance', 'Account maintenance charges', /\bamc\b|maintenance (charge|fee)|annual (maintenance|charge|fee)/i],
  ['brokerage_and_charges', 'Brokerage and other per-order charges', /brokerage|per[- ]?order|charges? (on|for) (buy|sell|every|each|f&o|fno|intraday|option|delivery|trade)|square[- ]?off|hidden (charge|fee)|other (charges|deductions)|transaction (charge|fee)|\bstt\b|stamp duty|platform fee|\bgst\b/i],
  ['payment_or_withdrawal_charges', 'Payment, mandate or withdrawal charges', /withdraw|mandate|autopay|\bupi\b|payment (charge|fee)|convenience fee/i],
];
const flagged = reviews.filter((r) => CHARGE.test(r.text));
const counts = FEES.map(([key, name]) => ({ key, name, ids: [] }));
for (const r of flagged) {
  const i = FEES.findIndex(([, , re]) => re.test(r.text));
  if (i >= 0) counts[i].ids.push(r.id);
}
counts.sort((a, b) => b.ids.length - a.ids.length);
const top = counts[0];
if (!top || top.ids.length === 0) throw new Error('No fee-related reviews found in this window.');
const byId = Object.fromEntries(reviews.map((r) => [r.id, r]));
const ex = top.ids.map((id) => byId[id]).sort((a, b) => a.rating - b.rating || b.thumbs_up - a.thumbs_up);

// two official Groww pages per fee type (opened and checked 16 Dec 2026)
const P = {
  pricing: { title: 'Groww — Pricing (brokerage & charges)', url: 'https://groww.in/pricing' },
  report: { title: 'Groww Help — What are the different charges mentioned in the report?', url: 'https://groww.in/help/brokerage-and-taxes/charges-for-delivery/what-are-the-different-charges-mentioned-in-the-report' },
  stocks: { title: 'Groww — Pricing: Stocks', url: 'https://groww.in/pricing/stocks' },
  fees: { title: 'Groww Help — What fees does Groww charge?', url: 'https://groww.in/help/payments/payments-charges/what-fees-does-groww-charge--58' },
};
const SOURCES = {
  brokerage_and_charges: [P.pricing, P.report], dp_charges: [P.report, P.pricing], mtf_interest: [P.stocks, P.pricing],
  account_maintenance: [P.stocks, P.pricing], payment_or_withdrawal_charges: [P.fees, P.pricing], mutual_fund_charges: [P.pricing, P.fees],
};

const data = {
    reviews,
    stats,
    sample_text,
    fee: {
      key: top.key, name: top.name, mentions: top.ids.length,
      low_rated: ex.filter((r) => r.rating <= 2).length,
      charge_reviews: flagged.length,
      other_fees: counts.slice(1).filter((c) => c.ids.length).map((c) => `${c.name} (${c.ids.length})`).join('; '),
    },
    fee_examples_text: ex.slice(0, 6).map((r) => `(${r.rating}★) ${cut(r.text, 180)}`).join('\n'),
    sources: SOURCES[top.key] || [P.pricing, P.fees],
  };
const sources = data.sources;
return sources.map((src, i) => ({ json: { url: src.url, title: src.title, ...(i === 0 ? data : {}) } }));
