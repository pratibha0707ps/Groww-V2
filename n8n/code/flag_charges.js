// n8n Code node: "Flag charge reviews"  (Run Once for All Items)
// Reads : "Clean reviews" {reviews} by node name (it runs after "Verify quotes" in the chain)
// Output: ONE item {flagged_count, flagged_ids, flagged: [{id, rating, text}]}
// Keyword pass (cheap, transparent); "Group fee complaints" then sorts these by fee type in code.
const CHARGE_WORDS = new RegExp(
  [
    'charge[sd]?', 'charging', 'fees?', 'deduct\\w*', 'brokerage', '\\bdp\\b', 'demat (charge|fee)',
    '\\bamc\\b', 'maintenance', '\\bgst\\b', 'stamp duty', 'exit load', 'pledge', '\\bmtf\\b',
    'interest', 'mandate', 'hidden', 'extra (money|amount|charge)', 'cut (my )?money', 'platform fee',
    'square[- ]?off', 'auto square', 'convenience fee', 'transaction (charge|fee)', '\\bstt\\b',
  ].join('|'),
  'i',
);

const { reviews } = $('Clean reviews').first().json;
const flagged = reviews
  .filter((r) => CHARGE_WORDS.test(r.text))
  .sort((a, b) => a.rating - b.rating || b.thumbs_up - a.thumbs_up);

return [{
  json: {
    flagged_count: flagged.length,
    flagged_ids: flagged.map((r) => r.id),
    flagged: flagged.map(({ id, rating, text }) => ({ id, rating, text })),
  },
}];
