// n8n Code node: "Clean reviews"  (mode: Run Once for All Items)
// Input : one item per CSV row  {review_id, date, rating, text, app_version, thumbs_up}
// Reads : $('Set run context').first().json  -> {run_date: 'YYYY-MM-DD', weeks: 8..12}
// Output: ONE item {reviews: [...], stats: {...}}
//   reviews[] = {id, date, rating, text, thumbs_up, week}  (text trimmed to 300 chars)

const ctx = $('Set run context').first().json;
const weeks = Math.min(12, Math.max(8, Number(ctx.weeks) || 12));
const runDate = new Date((ctx.run_date || new Date().toISOString().slice(0, 10)) + 'T00:00:00Z');
const cutoff = new Date(runDate.getTime() - weeks * 7 * 864e5);

const MIN_WORDS = 4;
const MAX_CHARS = 300;
// Long reviews are cut at a word boundary and marked with "…" (the analysis keeps as much text
// as possible; verify_quotes.js makes sure no quote runs into the cut).
const trimText = (t) => (t.length > MAX_CHARS ? t.slice(0, MAX_CHARS).replace(/\s+\S*$/, '') + '…' : t);

const norm = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const isoWeek = (d) => {           // Monday of that week, e.g. "2026-11-23"
  const x = new Date(d + 'T00:00:00Z');
  const day = (x.getUTCDay() + 6) % 7;
  x.setUTCDate(x.getUTCDate() - day);
  return x.toISOString().slice(0, 10);
};

// Safety net: the CSV is already masked by scripts/collect_reviews.py; mask again in case a
// different CSV is supplied. Same rules as the Python script.
const PII_RULES = [
  [/[\w.+-]+@[\w-]+\.[\w.]+/g, '[removed email]'],
  [/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[removed id]'],
  [/(?:\+91[\s-]?)?\b[6-9]\d{9}\b/g, '[removed phone]'],
  [/\b\d{4}\s\d{4}\s\d{4}\b/g, '[removed id]'],
  [/\b\d{9,18}\b/g, '[removed number]'],
  [/@\s?(?![Gg][Rr][Oo][Ww][Ww]?\b)[A-Z][a-z]+(?:\s[A-Z][a-z]+)?/g, '@[removed name]'],
  [/\b([Mm]y [Nn]ame [Ii]s|MY NAME IS|[Mm]yself)\s+[A-Z][a-z]+(?:\s[A-Z][a-z]+)?/g, '$1 [removed name]'],
  [/\b((?:[Mm]rs?|MRS?|[Mm]s|[Mm]iss|[Ss]hri|[Ss]mt)\.?)\s+[A-Za-z][a-z]+(?:\s(?!(?:who|is|was|from|and|the|of|has|had|said|sir)\b)[A-Za-z][a-z]+){0,2}/g, '$1 [removed name]'],
];
const maskPii = (t) => PII_RULES.reduce((acc, [re, rep]) => acc.replace(re, rep), t);

const seen = new Set();
const reviews = [];
let dropped = { out_of_window: 0, too_short: 0, duplicate: 0 };

for (const { json: r } of $input.all()) {
  const date = String(r.date || '').slice(0, 10);
  const d = new Date(date + 'T00:00:00Z');
  if (!(d >= cutoff && d <= runDate)) { dropped.out_of_window++; continue; }
  const text = maskPii(String(r.text || '').replace(/\s+/g, ' ').trim());
  if (text.split(' ').filter(Boolean).length < MIN_WORDS) { dropped.too_short++; continue; }
  const key = norm(text);
  if (seen.has(key)) { dropped.duplicate++; continue; }
  seen.add(key);
  reviews.push({
    id: String(r.review_id),
    date,
    rating: Number(r.rating),
    text: trimText(text),
    thumbs_up: Number(r.thumbs_up) || 0,
    week: isoWeek(date),
  });
}

const ratingMix = {};
for (const r of reviews) ratingMix[r.rating] = (ratingMix[r.rating] || 0) + 1;
const avg = reviews.reduce((s, r) => s + r.rating, 0) / (reviews.length || 1);
const dates = reviews.map((r) => r.date).sort();

return [{
  json: {
    reviews,
    stats: {
      total_rows: $input.all().length,
      analysed: reviews.length,
      weeks,
      date_from: dates[0] || null,
      date_to: dates[dates.length - 1] || null,
      avg_rating: Math.round(avg * 100) / 100,
      rating_mix: ratingMix,
      dropped,
    },
  },
}];
