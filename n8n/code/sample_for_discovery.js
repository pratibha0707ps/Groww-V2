// n8n Code node: "Sample for theme discovery"  (Run Once for All Items)
// Input : the single item from "Clean reviews" {reviews, stats}
// Output: ONE item {sample_text: "...", sample_ids: [...], sample_size}
// Picks ~65 reviews that represent the whole window (kept small for Groq's free plan:
// one request must stay well under 8,000 tokens):
//   - 50 from 1–3★ (most "helpful" first), taken round-robin across weeks
//   - 15 from 4–5★ with at least 8 words (so praise / feature requests are visible too)
// Each review is shortened to 200 characters for this step only.

const SIZE_LOW = 50;
const SIZE_HIGH = 15;
const SHORT = 200;
const short = (t) => (t.length > SHORT ? t.slice(0, SHORT).replace(/\s+\S*$/, '') + '…' : t);
const { reviews } = $input.first().json;

function roundRobinByWeek(list, n) {
  const byWeek = {};
  for (const r of list) (byWeek[r.week] = byWeek[r.week] || []).push(r);
  for (const w of Object.keys(byWeek)) byWeek[w].sort((a, b) => b.thumbs_up - a.thumbs_up || a.id.localeCompare(b.id));
  const weeks = Object.keys(byWeek).sort();
  const out = [];
  let i = 0;
  while (out.length < n && weeks.some((w) => byWeek[w].length)) {
    const w = weeks[i % weeks.length];
    if (byWeek[w].length) out.push(byWeek[w].shift());
    i++;
  }
  return out;
}

const low = roundRobinByWeek(reviews.filter((r) => r.rating <= 3), SIZE_LOW);
const high = roundRobinByWeek(
  reviews.filter((r) => r.rating >= 4 && r.text.split(' ').length >= 8), SIZE_HIGH);
const sample = [...low, ...high];

return [{
  json: {
    sample_size: sample.length,
    sample_ids: sample.map((r) => r.id),
    sample_text: sample.map((r) => `[${r.id}] (${r.rating}★) ${short(r.text)}`).join('\n'),
  },
}];
