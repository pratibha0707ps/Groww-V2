// STAND-IN for the Groq LLM nodes, used only for offline tests in the build workspace.
// It returns answers in exactly the JSON shape the real prompts require, so every Code
// node can be tested end to end. The real answers come from Groq inside n8n.

// Themes as read from the 250-review discovery sample (what "Discover themes" is expected to return).
const THEMES = [
  { id: 't1', keywords: ['support', 'customer care', 'customer service', 'kyc', 'rekyc', 'activation', 'account blocked', 'account closed', 'ticket', 'no response', 'executive', 'complaint', 'verification', 'reply'], name: 'Customer support & account issues', description: 'Slow or unhelpful support, KYC, account activation, blocked or closed accounts.' },
  { id: 't2', keywords: ['withdraw', 'withdrawl', 'credited', 'not credited', 'refund', 'payment failed', 'deducted', 'stuck', 'bank account', 'upi', 'add money', 'balance', 'settlement'], name: 'Withdrawals, payments & missing money', description: 'Withdrawal delays, funds not credited, payment failures, unexplained deductions from balance.' },
  { id: 't3', keywords: ['bug', 'freeze', 'freezing', 'hang', 'slow', 'lag', 'glitch', 'crash', 'update', 'chart', 'order', 'option chain', 'stop loss', 'f&o', 'fno', 'login', 'otp', 'not working', 'error', 'loading', 'feature', 'gtt'], name: 'App performance & trading tools', description: 'Freezes or lag in market hours, bugs after updates, charts, order execution and F&O screens.' },
  { id: 't4', keywords: ['brokerage', 'charges', 'charge', 'fees', 'fee', 'hidden charges', 'gst', 'dp charges', 'stt', 'square off', 'deduction'], name: 'Brokerage & charges', description: 'High, unclear or unexpected brokerage and other per-order charges.' },
  { id: 't5', keywords: ['easy', 'simple', 'user friendly', 'user-friendly', 'beginner', 'beginners', 'smooth', 'interface', 'ui', 'helpful', 'convenient', 'sip', 'mutual fund'], name: 'Easy to use for investing', description: 'Praise for a simple, beginner-friendly app for stocks, SIPs and mutual funds.' },
];

function discoverThemes() {
  return { output: { themes: THEMES.map(({ id, name, description, keywords }) => ({ id, name, description, keywords })) } };
}
// One-sentence fee description (what "Describe fee confusion" is expected to return).
function describeFee() {
  return { output: { what_users_think: 'Users do not see the full per-order charges (brokerage, taxes and other deductions) before trading, so trades that look profitable end with a smaller final amount.' } };
}

// Picks the first sentence (≤ 20 words) of each theme's top candidate — and deliberately
// returns one PARAPHRASED excerpt so the verification fallback is exercised.
function pickQuotes(countItem) {
  const { top3, candidates } = countItem.json;
  const quotes = top3.map((theme, i) => {
    // look across the top 3 candidates and take the most on-theme sentence
    const stems0 = new Set((THEMES.find((t) => t.id === theme).description.toLowerCase().match(/[a-z]{4,}/g) || []).map((w) => w.slice(0, 5)));
    const score = (x) => (x.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => stems0.has(w.slice(0, 5))).length;
    const okSentence = (x) => !x.endsWith('…') && x.split(' ').length >= 8 && x.split(' ').length <= 20;
    const usable = candidates[theme].filter((r) => r.text.split(/(?<=[.!?])\s+/).some(okSentence));
    const c = (usable.length ? usable : candidates[theme]).slice(0, 3)
      .map((r) => ({ r, n: Math.max(0, ...r.text.split(/(?<=[.!?])\s+/).filter(okSentence).map(score)) }))
      .sort((a, b) => b.n - a.n)[0].r;
    // the sentence that shares most words with the theme (what a careful LLM would pick)
    const stems = new Set((THEMES.find((t) => t.id === theme).description.toLowerCase().match(/[a-z]{4,}/g) || []).map((w) => w.slice(0, 5)));
    const sentences = c.text.split(/(?<=[.!?])\s+/).filter((x) => !x.endsWith('…') && x.split(' ').length >= 8 && x.split(' ').length <= 20);
    const best = (sentences.length ? sentences : [c.text])
      .map((x) => ({ x, n: (x.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => stems.has(w.slice(0, 5))).length }))
      .sort((a, b) => b.n - a.n)[0].x;
    let excerpt = best.split(' ').slice(0, 20).join(' ');
    if (i === 2) excerpt = 'The app is really great and I love using it every single day for trading';  // not in the review
    return { theme, review_id: c.id, excerpt };
  });
  return { output: { quotes } };
}

// Pulse sentences, written the way the prompt asks (short; no numbers except the fee count).
const SUMMARY = {
  t1: 'Users report slow or no replies from support and accounts stuck in KYC or activation.',
  t2: 'Users describe withdrawals taking days and money not showing up in their bank or Groww balance.',
  t3: 'Users report freezes and lag during market hours, plus chart and order-screen bugs after updates.',
  t4: 'Users say per-order charges only become clear after trading, so profits look smaller than expected.',
  t5: 'Users praise a simple, clean app that makes stocks, SIPs and mutual funds easy for beginners.',
};
const ACTION = {
  t1: 'Publish expected support reply times in-app and add ticket status tracking for KYC and activation cases.',
  t2: 'Show a withdrawal timeline with the expected credit date on every withdrawal request.',
  t3: 'Run load tests before market open and add an in-app status banner during incidents.',
  t4: 'Show a full per-order charges breakdown on the order screen before the user confirms.',
  t5: 'Keep the beginner flow simple; test any new trading feature with first-time investors before launch.',
};
function writePulse(factsItem) {
  const f = factsItem.json;
  const ids = f.top.map((t) => t.id);
  const actions = ids.filter((id) => id !== 't5').map((id) => ACTION[id]);
  if (!ids.includes('t4')) actions.push(ACTION.t4);          // the fee confusion always gets an action
  for (const id of ['t3', 't1', 't2', 't5']) if (actions.length < 3 && !actions.includes(ACTION[id])) actions.push(ACTION[id]);
  return { output: {
    theme_summaries: ids.map((id) => ({ theme_id: id, summary: SUMMARY[id] })),
    key_observation: `Most users like how easy Groww is, but trust drops when money or charges are unclear: ${f.fee_issue.mentions} reviews are confused about ${f.fee_issue.fee_name.toLowerCase()}.`,
    action_ideas: actions.slice(0, 3),
  } };
}
// Explainer bullets: every number copied from the fixture pages.
function writeExplainer() {
  return { output: { bullets: [
    { text: 'Brokerage: Groww charges ₹20 or 0.1% of the trade value per executed order, whichever is lower, with a minimum of ₹5.', source: 2 },
    { text: 'Where to see them: the order report lists Groww charges (brokerage, DP), external charges (stamp duty, exchange, SEBI) and taxes (STT, GST) separately.', source: 2 },
    { text: 'DP charges: selling shares from a demat account adds ₹16.5 plus a depository fee of ₹3.5 or ₹3.25 per sell transaction.', source: 2 },
    { text: 'Government and exchange charges: STT, stamp duty, exchange transaction charges and SEBI turnover charges are added on top of brokerage.', source: 1 },
    { text: 'GST: 18% GST applies on brokerage, DP charges, exchange transaction charges and SEBI turnover charges.', source: 1 },
    { text: 'Intraday: open intraday positions squared off by the system are charged ₹50 per position.', source: 1 },
  ] } };
}

module.exports = { discoverThemes, describeFee, pickQuotes, writePulse, writeExplainer, THEMES };
