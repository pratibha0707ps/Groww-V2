// ===== shared helpers (the builder pastes this block at the top of every agent-version code step) =====
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const one = (x) => String(x || '').replace(/\s+/g, ' ').trim();
const pause = (sec) => new Promise((r) => setTimeout(r, Math.max(0, Number(sec) || 0) * 1000));
const parseArg = (q) => { if (q && typeof q === 'object') return q; try { return JSON.parse(String(q)); } catch (e) { return {}; } };

// Place every review in the theme whose keywords it matches most; count; top 3; 1 real quote each.
function classifyAndQuote(themesIn, reviews) {
  const themes = (Array.isArray(themesIn) ? themesIn : []).slice(0, 5);
  if (themes.length < 3) throw new Error('Give 3 to 5 themes, each with keywords.');
  const GENERIC = new Set(['app', 'groww', 'grow', 'good', 'bad', 'worst', 'best', 'nice', 'money', 'please', 'very', 'not', 'the', 'and', 'use', 'user', 'users']);
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rules = themes.map((t, i) => {
    const id = String(t.id || `t${i + 1}`);
    let words = (t.keywords || []).map((k) => String(k).toLowerCase().trim()).filter((k) => k.length >= 2 && !GENERIC.has(k));
    if (words.length < 3) words = words.concat((`${t.name} ${t.description}`.toLowerCase().match(/[a-z&]{4,}/g) || []).filter((w) => !GENERIC.has(w)));
    words = [...new Set(words)];
    return { id, name: one(t.name), description: one(t.description), words, res: words.map((w) => new RegExp(`(^|[^a-z0-9])${esc(w)}(s|es|al|als|ed|ing)?(?![a-z0-9])`, 'i')) };
  });
  const bucket = Object.fromEntries(rules.map((t) => [t.id, []]));
  let other = 0;
  for (const r of reviews) {
    const text = r.text.toLowerCase();
    let best = null; let bestScore = 0;
    for (const t of rules) {
      const score = t.res.reduce((n, re) => n + (re.test(text) ? 1 : 0), 0);
      if (score > bestScore) { best = t; bestScore = score; }
    }
    if (best) bucket[best.id].push(r); else other++;
  }
  const rows = rules.map((t) => {
    const rs = bucket[t.id];
    return { id: t.id, name: t.name, description: t.description, count: rs.length, share: Math.round((rs.length / reviews.length) * 1000) / 10, avg_rating: rs.length ? Math.round((rs.reduce((x, r) => x + r.rating, 0) / rs.length) * 10) / 10 : null, words: t.words };
  }).sort((x, y) => y.count - x.count || (x.avg_rating ?? 5) - (y.avg_rating ?? 5));
  const top = rows.filter((t) => t.count > 0).slice(0, 3);
  if (top.length < 3) throw new Error('Fewer than 3 themes matched any review — use more specific keywords that users actually write.');
  const used = new Set();
  const quotes = top.map((t) => {
    const negative = (t.avg_rating ?? 3) < 3.5;
    const stems = new Set(t.words.flatMap((w) => w.split(' ')).map((w) => w.slice(0, 5)));
    const pool = bucket[t.id].filter((r) => !used.has(r.id) && !r.text.includes('[removed') && (negative ? r.rating <= 3 : r.rating >= 4)).sort((x, y) => y.thumbs_up - x.thumbs_up);
    for (const r of pool.slice(0, 30)) {
      const sentences = r.text.split(/(?<=[.!?])\s+/).filter((x) => !x.endsWith('…') && !/^(and|but|so|also|then|or|because)\b/i.test(x) && x.split(' ').length >= 8 && x.split(' ').length <= 20);
      if (!sentences.length) continue;
      const score = (x) => (x.toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => stems.has(w.slice(0, 5))).length;
      const best = sentences.map((x) => ({ x, n: score(x) })).sort((p, q) => q.n - p.n)[0];
      if (best.n === 0) continue;
      used.add(r.id);
      return { theme_id: t.id, theme: t.name, text: best.x, rating: r.rating };
    }
    throw new Error(`No suitable quote for theme "${t.name}" — its keywords may be too broad.`);
  });
  const strip = ({ words, ...x }) => x;
  return { top3: top.map(strip), all_themes: rows.map(strip), other_count: other, quotes };
}

// Build the final pulse + explainer from the agent's draft; numbers, quotes and links come from code.
function buildAndCheck(draft, analysis, fee, pages, stats, runDate) {
  const problems = [];
  const words = (x) => (String(x).match(/[\p{L}\p{N}₹%][\p{L}\p{N}₹%.,'’\-]*/gu) || []).length;
  const summary = Object.fromEntries((draft.theme_summaries || []).map((t) => [String(t.theme_id), one(t.summary)]));
  const actions = (draft.action_ideas || []).map(one).filter(Boolean);
  const observation = one(draft.key_observation);
  const pulse = [
    `# Groww Weekly Review Pulse — ${fmt(runDate)}`,
    `*${stats.analysed.toLocaleString('en-IN')} Play Store reviews · ${fmt(stats.date_from)} – ${fmt(stats.date_to)} · avg ${stats.avg_rating}★*`,
    '', '## Top themes',
    ...analysis.top3.map((t, i) => `${i + 1}. **${t.name}** — ${t.count} reviews (${t.share}%), avg ${t.avg_rating}★. ${summary[t.id] || ''}`.trim()),
    '', '## What users are saying',
    ...analysis.quotes.map((q) => `> "${q.text}" — ${q.rating}★, ${q.theme}`),
    '', '## Key observation', observation,
    '', '## 3 action ideas',
    ...actions.map((x, i) => `${i + 1}. ${x}`),
  ].join('\n');
  for (const t of analysis.top3) if (!summary[t.id]) problems.push(`theme_summaries has no entry for theme_id "${t.id}" (${t.name}).`);
  if (actions.length !== 3) problems.push(`action_ideas must have exactly 3 items (got ${actions.length}).`);
  if (!observation.includes(String(fee.mentions))) problems.push(`key_observation must mention the fee count exactly: ${fee.mentions}.`);
  const pulseWords = words(pulse);
  if (pulseWords > 250) problems.push(`The pulse is ${pulseWords} words; max 250 — shorten summaries, observation or actions.`);

  const bullets = (draft.bullets || []).map((b) => ({ text: one(b.text).replace(/^[-•*]\s*/, ''), source: Number(b.source) }));
  if (bullets.length < 3 || bullets.length > 6) problems.push(`bullets must have 3–6 items (got ${bullets.length}).`);
  const ADVICE = /\b(should|recommend\w*|best|advis\w*|cheap\w*|expensive|you must|invest in|guarantee\w*)\b/i;
  const NUM = /(?:₹|rs\.?\s?)\s?\d[\d,]*(?:\.\d+)?|\d+(?:\.\d+)?\s?%|\d+(?:\.\d+)?/gi;
  const normNum = (x) => x.toLowerCase().replace(/rs\.?\s*/g, '₹').replace(/[\s,]/g, '');
  const numsOn = (t) => { const set = new Set(); for (const x of String(t).match(NUM) || []) { const n = normNum(x); set.add(n); set.add(n.replace(/^₹/, '')); } return set; };
  const pageNums = Object.fromEntries(pages.map((p) => [p.n, numsOn(p.text)]));
  bullets.forEach((b, i) => {
    if (!pageNums[b.source]) problems.push(`Bullet ${i + 1}: source must be 1 or 2.`);
    const adv = b.text.match(ADVICE);
    if (adv) problems.push(`Bullet ${i + 1} uses the advice word "${adv[0]}".`);
    for (const x of b.text.match(NUM) || []) if (pageNums[b.source] && !pageNums[b.source].has(normNum(x))) problems.push(`Bullet ${i + 1}: "${x.trim()}" is not written on official page ${b.source}.`);
  });
  if (/[\w.+-]+@[\w-]+\.[\w.]+|\b[6-9]\d{9}\b|\b\d{9,18}\b/.test([observation, ...actions, ...Object.values(summary), ...bullets.map((b) => b.text)].join(' '))) problems.push('Remove personal data (email, phone or long numbers).');
  const lastChecked = `Last checked: ${fmt(runDate)}`;
  const explainer = [
    `## ${fee.name}: what the charges are`,
    ...bullets.map((b) => `- ${b.text}`),
    '', `Sources: ${pages.map((p) => `[${p.title}](${p.url})`).join(' · ')}`,
    lastChecked,
  ].join('\n');
  return { problems, pulse, explainer, pulseWords, bullets, lastChecked };
}
// ===== end of shared helpers =====
