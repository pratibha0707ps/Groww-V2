// n8n Code node: "Count themes"  (Run Once for All Items)
// Input : one item per classified batch, each {output: {assignments: [{id, theme}]}} (or {assignments})
// Reads : $('Clean reviews') -> reviews ; $('Discover themes') -> themes
// Output: ONE item {themes: [...with counts], top3: [ids], other_count, unassigned, candidates: {themeId: [reviews]}}
// All counting is done here — never by the LLM.

const CANDIDATES_PER_THEME = 8;
const { reviews } = $('Clean reviews').first().json;
const themes = $('Discover themes').first().json.output?.themes || $('Discover themes').first().json.themes;
const themeIds = new Set(themes.map((t) => t.id));
const byId = Object.fromEntries(reviews.map((r) => [r.id, r]));

const assignment = {};                       // review id -> theme id
for (const { json } of $input.all()) {
  const list = json.output?.assignments || json.assignments || [];
  for (const a of list) {
    const id = String(a.id || '').trim();
    if (!byId[id] || assignment[id]) continue;          // unknown id or already assigned: ignore
    assignment[id] = themeIds.has(a.theme) ? a.theme : 'other';
  }
}

const stats = Object.fromEntries(themes.map((t) => [t.id, { count: 0, ratingSum: 0, reviews: [] }]));
let other = 0;
for (const r of reviews) {
  const t = assignment[r.id];
  if (!t || t === 'other') { other += t === 'other' ? 1 : 0; continue; }
  stats[t].count++;
  stats[t].ratingSum += r.rating;
  stats[t].reviews.push(r);
}
const unassigned = reviews.filter((r) => !assignment[r.id]).length;

const themeRows = themes.map((t) => ({
  id: t.id,
  name: t.name,
  description: t.description,
  count: stats[t.id].count,
  share: Math.round((stats[t.id].count / (reviews.length || 1)) * 1000) / 10,   // % of analysed reviews
  avg_rating: stats[t.id].count ? Math.round((stats[t.id].ratingSum / stats[t.id].count) * 10) / 10 : null,
}));

const top3 = [...themeRows]
  .filter((t) => t.count > 0)
  .sort((a, b) => b.count - a.count || (a.avg_rating ?? 5) - (b.avg_rating ?? 5))
  .slice(0, 3)
  .map((t) => t.id);

// quote candidates: most helpful, reasonably long reviews of each top theme whose rating
// matches the theme's tone — complaint themes (avg < 3.5★) quote 1–3★ reviews, praise themes 4–5★.
const candidates = {};
for (const id of top3) {
  const row = themeRows.find((t) => t.id === id);
  const negative = (row.avg_rating ?? 3) < 3.5;
  const pool = stats[id].reviews.filter((r) => r.text.split(' ').length >= 8 && !r.text.includes('[removed'));
  const matching = pool.filter((r) => (negative ? r.rating <= 3 : r.rating >= 4));
  candidates[id] = (matching.length >= 3 ? matching : pool)
    .sort((a, b) => b.thumbs_up - a.thumbs_up || (negative ? a.rating - b.rating : b.rating - a.rating))
    .slice(0, CANDIDATES_PER_THEME)
    .map(({ id: rid, text, rating, date, thumbs_up }) => ({ id: rid, text, rating, date, thumbs_up }));
}

return [{
  json: {
    themes: themeRows,
    top3,
    other_count: other,
    unassigned,
    candidates,
    candidates_text: top3.map((id) => {
      const t = themeRows.find((x) => x.id === id);
      return `THEME ${id}: ${t.name}\n` + candidates[id].map((r) => `[${r.id}] (${r.rating}★) ${r.text}`).join('\n');
    }).join('\n\n'),
  },
}];
