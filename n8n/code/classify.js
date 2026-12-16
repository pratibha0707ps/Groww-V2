// n8n Code node: "Classify all reviews"  (Run Once for All Items)
// Input : "Discover themes" output {output: {themes: [{id, name, description, keywords[]}]}}
// Output: ONE item {output: {assignments: [{id, theme}]}, keyword_report}
//         (same shape an LLM classifier would return, so "Count themes" reads it unchanged)
// Every analysed review is placed in the theme whose keywords it matches most often; no match ->
// "other". Done in code so it covers ALL reviews within Groq's free-plan limits, and so the
// result is repeatable and explainable.
const { reviews } = $('Clean reviews').first().json;
const raw = $input.first().json;
const themes = (raw.output?.themes || raw.themes || []).slice(0, 5);
if (!themes.length) throw new Error('No themes from "Discover themes".');

const GENERIC = new Set(['app', 'groww', 'grow', 'good', 'bad', 'worst', 'best', 'nice', 'money', 'please', 'very', 'not', 'the', 'and', 'use', 'using', 'user', 'users']);
const STOP = new Set(['with', 'from', 'that', 'this', 'about', 'their', 'they', 'when', 'what', 'into', 'more', 'than', 'such', 'like', 'other', 'also', 'issues', 'issue', 'problems', 'problem', 'users']);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const rules = themes.map((t) => {
  let words = (Array.isArray(t.keywords) ? t.keywords : [])
    .map((k) => String(k).toLowerCase().trim())
    .filter((k) => k.length >= 2 && !GENERIC.has(k));
  let source = 'llm';
  if (words.length < 3) {   // too few keywords: add words from the theme's own name + description
    const extra = `${t.name} ${t.description}`.toLowerCase().match(/[a-z&]{4,}/g)?.filter((w) => !STOP.has(w) && !GENERIC.has(w)) || [];
    source = words.length ? 'llm+name+description' : 'name+description';
    words = [...words, ...extra];
  }
  words = [...new Set(words)];
  // whole-word match; a keyword may be a phrase; "withdraw" also matches "withdrawal(s)"
  const res = words.map((w) => new RegExp(`(^|[^a-z0-9])${escapeRe(w)}(s|es|al|als|ed|ing)?(?![a-z0-9])`, 'i'));
  return { id: t.id, name: t.name, words, res, source, hits: 0 };
});

const assignments = reviews.map((r) => {
  const text = r.text.toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const rule of rules) {
    const score = rule.res.reduce((n, re) => n + (re.test(text) ? 1 : 0), 0);
    if (score > bestScore) { best = rule; bestScore = score; }   // ties keep the earlier theme
  }
  if (best) best.hits++;
  return { id: r.id, theme: best ? best.id : 'other' };
});

return [{
  json: {
    output: { assignments },
    keyword_report: rules.map(({ id, name, words, source, hits }) => ({ id, name, keyword_count: words.length, source, matched_reviews: hits, keywords: words })),
  },
}];
