// n8n Code node: "Verify quotes"  (Run Once for All Items)
// Input : the "Pick quotes" LLM output {output: {quotes: [{theme, review_id, excerpt}]}}
// Reads : $('Count themes') -> {top3, candidates, themes} ; $('Clean reviews') -> reviews
// Output: ONE item {quotes: [{theme, theme_name, review_id, text, rating, date, verified, source}]}
// Rule: every quote must appear WORD-FOR-WORD in that review (case/space-insensitive).
//       If the LLM's excerpt fails, use the most on-theme sentence of the theme's most helpful
//       matching review (chosen by code).

const MAX_WORDS = 20;
const { reviews } = $('Clean reviews').first().json;
const { top3, candidates, themes } = $('Count themes').first().json;
const byId = Object.fromEntries(reviews.map((r) => [r.id, r]));
const themeName = Object.fromEntries(themes.map((t) => [t.id, t.name]));
const picked = $input.first().json.output?.quotes || $input.first().json.quotes || [];

const squash = (s) => String(s || '').toLowerCase().replace(/[“”"']/g, '').replace(/\s+/g, ' ').trim();
const themeWords = Object.fromEntries(themes.map((t) => [
  t.id,
  new Set(`${t.name} ${t.description}`.toLowerCase().match(/[a-z]{4,}/g) || []),
]));
// Fallback excerpt: the sentence of the review that shares the most words with the theme
// (stems of 5 letters, so "charges" matches "charge"), cut to MAX_WORDS.
const bestSentence = (text, themeId, n) => {
  const stems = new Set([...themeWords[themeId]].map((w) => w.slice(0, 5)));
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => !s.endsWith('…') && s.split(' ').length >= 5);
  const scored = (sentences.length ? sentences : [text]).map((s, i) => ({
    s, i, score: (s.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => stems.has(w.slice(0, 5))).length,
  }));
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  const words = scored[0].s.split(' ');
  return words.length > n ? words.slice(0, n).join(' ') + '…' : scored[0].s;
};

const quotes = [];
const usedReviews = new Set();
for (const themeId of top3) {
  const llm = picked.find((q) => q.theme === themeId);
  let quote = null;
  if (llm && byId[llm.review_id] && !usedReviews.has(llm.review_id)) {
    const review = byId[llm.review_id];
    const excerpt = String(llm.excerpt || '').replace(/…$/, '').trim();
    // an excerpt that runs into the "…" where a long review was cut is a half-sentence
    const runsIntoCut = review.text.endsWith('…') && squash(review.text).endsWith(squash(excerpt) + '…');
    const okLength = excerpt.split(' ').length <= MAX_WORDS && excerpt.length >= 15 && !runsIntoCut
      && !/\[removed|my name is|myself/i.test(excerpt);
    if (okLength && squash(review.text).includes(squash(excerpt))) {
      quote = { review, text: excerpt, source: 'llm' };
    }
  }
  if (!quote) {                                     // fallback chosen by code
    const best = (candidates[themeId] || []).find((c) => !usedReviews.has(c.id) && !c.text.includes('[removed'));
    if (best) quote = { review: byId[best.id], text: bestSentence(byId[best.id].text, themeId, MAX_WORDS), source: 'fallback' };
  }
  if (quote) {
    usedReviews.add(quote.review.id);
    quotes.push({
      theme: themeId,
      theme_name: themeName[themeId],
      review_id: quote.review.id,
      text: quote.text,
      rating: quote.review.rating,
      date: quote.review.date,
      verified: squash(quote.review.text).includes(squash(quote.text.replace(/…$/, ''))),
      source: quote.source,
    });
  }
}

if (quotes.length < 3 || quotes.some((q) => !q.verified)) {
  throw new Error(`Need 3 verified quotes, got ${quotes.filter((q) => q.verified).length}`);
}
return [{ json: { quotes } }];
