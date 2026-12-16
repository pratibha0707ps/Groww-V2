// n8n Code node: "Check outputs"  (Run Once for All Items)
// Builds the final weekly pulse + fee explainer from the LLM sentences and the code-made facts,
// then checks them. Output (ONE item):
//   passed=true  -> everything the approval step and the MCP tools need (doc fields + email)
//   passed=false -> {retry_problems:[...]} — the IF node sends it back to "Pulse facts" ONCE
//   2nd failure  -> the run stops with an error, before approval.
const MAX_PULSE_WORDS = 250;
const MAX_BULLETS = 6;
const MAX_BULLET_WORDS = 35;
const HEADINGS = ['## Top themes', '## What users are saying', '## Key observation', '## 3 action ideas'];
const ADVICE = /\b(should|recommend(?:ed|s)?|best|advis(?:e|ed|able)|cheap(?:er|est)?|expensive|you must|we suggest|invest in|guaranteed?)\b/i;
const PII = [
  [/[\w.+-]+@[\w-]+\.[\w.]+/, 'an email address'],
  [/(?:\+91[\s-]?)?\b[6-9]\d{9}\b/, 'a phone number'],
  [/\b[A-Z]{5}\d{4}[A-Z]\b/, 'a PAN-like number'],
  [/\b\d{9,18}\b/, 'a long account-like number'],
  [/\brv_\d+\b/, 'a review ID'],
];

const facts = $('Pulse facts').first().json;
const pages = $('Official page text').first().json;
const read = (name) => { const j = $(name).first().json; return j.output ?? j; };
const pulseLlm = read('Write pulse');
const feeLlm = read('Write fee explainer');

const problems = [];
const words = (s) => (String(s).match(/[\p{L}\p{N}₹%][\p{L}\p{N}₹%.,'’\-]*/gu) || []).length;
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// ---------- weekly pulse (numbers + quotes inserted by code) ----------
const summaries = Object.fromEntries((pulseLlm.theme_summaries || []).map((t) => [t.theme_id, oneLine(t.summary)]));
const actions = (pulseLlm.action_ideas || []).map(oneLine).filter(Boolean);
const observation = oneLine(pulseLlm.key_observation);
const themeName = Object.fromEntries(facts.top.map((t) => [t.id, t.name]));

for (const t of facts.top) if (!summaries[t.id]) problems.push(`theme_summaries is missing theme_id "${t.id}".`);
if (actions.length !== 3) problems.push(`action_ideas must have exactly 3 items (got ${actions.length}).`);
if (!observation) problems.push('key_observation is empty.');
else if (!observation.includes(String(facts.fee_issue.mentions))) {
  problems.push(`key_observation must mention the fee confusion with its exact count (${facts.fee_issue.mentions} reviews).`);
}

const pulse = [
  `# Groww Weekly Review Pulse — ${facts.run_date_label}`,
  `*${facts.stats.analysed.toLocaleString('en-IN')} Play Store reviews · ${facts.period_label} · avg ${facts.stats.avg_rating}★*`,
  '',
  HEADINGS[0],
  ...facts.top.map((t) => `${t.rank}. **${t.name}** — ${t.count} reviews (${t.share}%), avg ${t.avg_rating}★. ${summaries[t.id] || ''}`.trim()),
  '',
  HEADINGS[1],
  ...facts.quotes.map((q) => `> "${q.text}" — ${q.rating}★, ${themeName[q.theme] || q.theme_name}`),
  '',
  HEADINGS[2],
  observation,
  '',
  HEADINGS[3],
  ...actions.map((a, i) => `${i + 1}. ${a}`),
].join('\n');

const pulseWords = words(pulse);
if (pulseWords > MAX_PULSE_WORDS) problems.push(`The pulse is ${pulseWords} words; the limit is ${MAX_PULSE_WORDS}. Shorten the summaries, observation and actions.`);
for (const h of HEADINGS) if (!pulse.includes(h)) problems.push(`Pulse heading missing: ${h}`);
for (const q of facts.quotes) if (!pulse.includes(q.text)) problems.push(`A verified quote is missing from the pulse.`);
const llmPulseText = [...Object.values(summaries), observation, ...actions].join(' ');
for (const [re, what] of PII) if (re.test(llmPulseText)) problems.push(`The pulse contains ${what}; remove it.`);

// ---------- fee explainer ----------
const bullets = (feeLlm.bullets || []).map((b) => ({ text: oneLine(b.text).replace(/^[-•*]\s*/, ''), source: Number(b.source) }));
if (bullets.length < 3 || bullets.length > MAX_BULLETS) problems.push(`The explainer must have 3–${MAX_BULLETS} bullets (got ${bullets.length}).`);

// numbers in a bullet must be written in the page it cites (₹20, 0.1%, 18% …) — compared as
// whole numbers, so "15" does not match inside "0.015%".
const NUM = /(?:₹|rs\.?\s?)\s?\d[\d,]*(?:\.\d+)?|\d+(?:\.\d+)?\s?%|\d+(?:\.\d+)?/gi;
const normNum = (raw) => raw.toLowerCase().replace(/rs\.?\s*/g, '₹').replace(/[\s,]/g, '');
function numbersIn(text) {
  const set = new Set();
  for (const raw of String(text).match(NUM) || []) {
    const n = normNum(raw);
    set.add(n);
    set.add(n.replace(/^₹/, ''));
  }
  return set;
}
const pageNums = Object.fromEntries(pages.pages.map((p) => [p.n, numbersIn(p.text)]));

bullets.forEach((b, i) => {
  const n = i + 1;
  if (!pageNums[b.source]) problems.push(`Bullet ${n}: source must be 1 or 2.`);
  if (words(b.text) > MAX_BULLET_WORDS) problems.push(`Bullet ${n} is longer than ${MAX_BULLET_WORDS} words.`);
  const advice = b.text.match(ADVICE);
  if (advice) problems.push(`Bullet ${n} uses the advice/opinion word "${advice[0]}". Keep it facts-only.`);
  for (const [re, what] of PII) if (re.test(b.text)) problems.push(`Bullet ${n} contains ${what}.`);
  for (const raw of b.text.match(NUM) || []) {
    const num = normNum(raw);
    if (pageNums[b.source] && pageNums[b.source].has(num)) continue;
    const elsewhere = Object.values(pageNums).some((set) => set.has(num));
    problems.push(elsewhere
      ? `Bullet ${n}: "${raw.trim()}" is not on page ${b.source}; set source to the page that has it.`
      : `Bullet ${n}: "${raw.trim()}" is not written on either official page. Use only the pages' numbers.`);
  }
});

const links = pages.sources.map((s) => `[${s.title}](${s.url})`);
if (links.length !== 2 || !pages.sources.every((s) => /^https:\/\//.test(s.url))) problems.push('The explainer needs exactly 2 official https links.');
const lastChecked = `Last checked: ${facts.run_date_label}`;
const explainer = [
  `## ${facts.fee_issue.fee_name}: what the charges are`,
  ...bullets.map((b) => `- ${b.text}`),
  '',
  `Sources: ${links.join(' · ')}`,
  lastChecked,
].join('\n');

// ---------- result ----------
if (problems.length) {
  if (facts.attempt >= 2) {
    throw new Error(`Outputs still fail checks after one retry — stopping before approval:\n- ${problems.join('\n- ')}`);
  }
  return [{ json: { passed: false, attempt: facts.attempt, retry_problems: problems } }];
}

const subject = `Weekly Product Pulse + Customer Clarification — ${facts.run_date_label}`;
const emailBody = [
  'Hi team,',
  '',
  pulse,
  '',
  '---',
  '',
  'Customer clarification (fee explainer snippet):',
  '',
  explainer,
  '',
  '(Draft created by the Groww Review Pulse workflow after approval. Not sent automatically.)',
].join('\n');

return [{
  json: {
    passed: true,
    attempt: facts.attempt,
    pulse_words: pulseWords,
    weekly_pulse_md: pulse,
    fee_explainer_md: explainer,
    // the 6 fields the doc entry needs
    doc_fields: {
      date: facts.run_date,
      top_themes: facts.top.map((t) => `${t.name} (${t.count})`).join('; '),
      weekly_pulse: pulse,
      identified_fee_issue: `${facts.fee_issue.fee_name} — ${facts.fee_issue.mentions} reviews (${facts.fee_issue.low_rated} rated 1–2★). ${facts.fee_issue.what_users_think}`,
      explanation_bullets: bullets.map((b) => `- ${b.text}`).join('\n'),
      source_links: pages.sources.map((s) => s.url).join('\n'),
    },
    email: { subject, body: emailBody },
    last_checked: lastChecked,
  },
}];
