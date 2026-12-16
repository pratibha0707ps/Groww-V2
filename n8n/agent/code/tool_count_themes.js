// AGENT TOOL "count_themes" (Code Tool). Input (query): {themes: [{id, name, description, keywords[]}]}
// Code places EVERY review in a theme, counts them, picks the top 3 and copies 1 real quote each.
const d = $('Prepare data').first().json;
await pause($('Settings').first().json.groq_pause_seconds);   // spaces out the agent's AI calls (Groq per-minute limit)
const q = parseArg(query);
try {
  const a = classifyAndQuote(q.themes, d.reviews);
  return JSON.stringify({
    total_reviews: d.stats.analysed,
    counts: a.all_themes.map((t) => `${t.id} ${t.name}: ${t.count} (${t.share}%), avg ${t.avg_rating}★`),
    no_theme: a.other_count,
    top3: a.top3.map((t) => t.id),
    quotes_chosen_by_code: a.quotes.map((x) => `[${x.theme_id}] ${x.text}`),
  });
} catch (e) {
  return `ERROR: ${e.message} Call count_themes again with better themes/keywords.`;
}
