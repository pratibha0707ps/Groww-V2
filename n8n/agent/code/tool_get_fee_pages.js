// AGENT TOOL "get_fee_pages" (Code Tool). No input needed.
// Returns the most-confusing fee (found and counted by code) and the text of its 2 official Groww pages.
const d = $('Prepare data').first().json;
const { pages } = $('Official pages to text').first().json;
await pause($('Settings').first().json.groq_pause_seconds);
return [
  `FEE: ${d.fee.name} — ${d.fee.mentions} reviews (${d.fee.low_rated} rated 1–2★).`,
  ...pages.map((p) => `=== PAGE ${p.n}: ${p.title} ===\n${p.text}`),
].join('\n\n');
