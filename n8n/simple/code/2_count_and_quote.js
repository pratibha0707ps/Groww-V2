// SIMPLE WORKFLOW · Code node "Count themes + pick quotes"  (Run Once for All Items)
// Input : "Find themes" AI output {output: {themes: [{id, name, description, keywords[]}], fee_confusion}}
// Does  : 1) places EVERY review in the theme whose keywords it matches most (no match -> other)
//         2) counts per theme, average rating, top 3 (ties -> lower rating)
//         3) picks 1 real quote per top theme: a whole sentence (8–20 words) copied from the most
//            helpful review of that theme -> exact by construction, never paraphrased
// Output: TWO items (one per official page to fetch), each {url, title}; the analysis is in item 1
const a = $('Analyse reviews').first().json;
const ai = $input.first().json.output ?? $input.first().json;
const themes = (ai.themes || []).slice(0, 5);
if (!themes.length) throw new Error('The AI returned no themes.');

const GENERIC = new Set(['app', 'groww', 'grow', 'good', 'bad', 'worst', 'best', 'nice', 'money', 'please', 'very', 'not', 'the', 'and', 'use', 'user', 'users']);
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rules = themes.map((t) => {
  let words = (t.keywords || []).map((k) => String(k).toLowerCase().trim()).filter((k) => k.length >= 2 && !GENERIC.has(k));
  if (words.length < 3) words = words.concat((`${t.name} ${t.description}`.toLowerCase().match(/[a-z&]{4,}/g) || []).filter((w) => !GENERIC.has(w)));
  words = [...new Set(words)];
  return { ...t, words, res: words.map((w) => new RegExp(`(^|[^a-z0-9])${esc(w)}(s|es|al|als|ed|ing)?(?![a-z0-9])`, 'i')) };
});

// ---------- 1 + 2. classify every review and count ----------
const stat = Object.fromEntries(rules.map((t) => [t.id, { reviews: [] }]));
let other = 0;
for (const r of a.reviews) {
  const text = r.text.toLowerCase();
  let best = null; let bestScore = 0;
  for (const t of rules) {
    const score = t.res.reduce((n, re) => n + (re.test(text) ? 1 : 0), 0);
    if (score > bestScore) { best = t; bestScore = score; }
  }
  if (best) stat[best.id].reviews.push(r); else other++;
}
const total = a.reviews.length;
const rows = rules.map((t) => {
  const rs = stat[t.id].reviews;
  return {
    id: t.id, name: t.name, description: t.description, count: rs.length,
    share: Math.round((rs.length / total) * 1000) / 10,
    avg_rating: rs.length ? Math.round((rs.reduce((x, r) => x + r.rating, 0) / rs.length) * 10) / 10 : null,
    words: t.words,
  };
}).sort((x, y) => y.count - x.count || (x.avg_rating ?? 5) - (y.avg_rating ?? 5));
const top3 = rows.filter((t) => t.count > 0).slice(0, 3);
if (top3.length < 3) throw new Error('Fewer than 3 themes have reviews — run again.');

// ---------- 3. one real quote per top theme ----------
const used = new Set();
const quotes = top3.map((t) => {
  const negative = (t.avg_rating ?? 3) < 3.5;
  const stems = new Set(t.words.flatMap((w) => w.split(' ')).map((w) => w.slice(0, 5)));
  const pool = stat[t.id].reviews
    .filter((r) => !used.has(r.id) && !r.text.includes('[removed') && (negative ? r.rating <= 3 : r.rating >= 4))
    .sort((x, y) => y.thumbs_up - x.thumbs_up);
  for (const r of pool.slice(0, 30)) {
    const sentences = r.text.split(/(?<=[.!?])\s+/).filter((x) => !x.endsWith('…') && !/^(and|but|so|also|then|or|because)\b/i.test(x) && x.split(' ').length >= 8 && x.split(' ').length <= 20);
    if (!sentences.length) continue;
    const score = (x) => (x.toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => stems.has(w.slice(0, 5))).length;
    const best = sentences.map((x) => ({ x, n: score(x) })).sort((p, q) => q.n - p.n)[0];
    if (best.n === 0) continue;
    used.add(r.id);
    return { theme: t.name, text: best.x, rating: r.rating, date: r.date };
  }
  throw new Error(`No suitable quote found for theme "${t.name}".`);
});
// every quote is a substring of a real review (double check)
for (const q of quotes) if (!a.reviews.some((r) => r.text.includes(q.text))) throw new Error('Quote check failed.');

const analysis = {
  top3: top3.map(({ words, ...t }) => t),
  all_themes: rows.map(({ words, ...t }) => t),
  other_count: other,
  quotes,
  fee: { ...a.fee, what_users_think: String(ai.fee_confusion || '').replace(/\s+/g, ' ').trim() },
};
return a.sources.map((src, i) => ({ json: { url: src.url, title: src.title, ...(i === 0 ? { analysis } : {}) } }));
