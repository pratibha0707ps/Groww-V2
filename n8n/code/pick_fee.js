// n8n Code node: "Pick fee issue"  (Run Once for All Items)
// Input : "Group fee complaints" output {output: {fees: [{fee_key, fee_name, what_users_think, review_ids[]}]}}
// Reads : $('Flag charge reviews') -> flagged ; $('Clean reviews') -> reviews
// Output: ONE item {fee_issue: {...}, all_fees: [...]}
// Counts come from the grouped review ids, after checking every id really was flagged.
// Also prepares up to 10 real examples for "Describe fee confusion" (LLM).

const MIN_MENTIONS = 3;
const flaggedIds = new Set($('Flag charge reviews').first().json.flagged_ids);
const { reviews } = $('Clean reviews').first().json;
const byId = Object.fromEntries(reviews.map((r) => [r.id, r]));
const groups = $input.first().json.output?.fees || $input.first().json.fees || [];

const claimed = new Set();
const fees = groups.map((g) => {
  const ids = [...new Set((g.review_ids || []).map(String))]
    .filter((id) => flaggedIds.has(id) && !claimed.has(id));
  ids.forEach((id) => claimed.add(id));
  const lowRated = ids.filter((id) => byId[id].rating <= 2).length;
  return {
    fee_key: String(g.fee_key || '').toLowerCase().replace(/[^a-z0-9_]+/g, '_'),
    fee_name: g.fee_name,
    what_users_think: g.what_users_think,
    mentions: ids.length,
    low_rated: lowRated,
    review_ids: ids,
  };
}).filter((f) => f.mentions > 0 && f.fee_key && f.fee_key !== 'other');

fees.sort((a, b) => b.mentions - a.mentions || b.low_rated - a.low_rated);
if (!fees.length) throw new Error('No fee/charge confusion found in the flagged reviews');

const top = fees[0];
const ranked = top.review_ids
  .map((id) => byId[id])
  .sort((a, b) => a.rating - b.rating || b.thumbs_up - a.thumbs_up);
const examples = ranked.slice(0, 3).map(({ id, rating, date, text }) => ({ id, rating, date, text }));
const examples_text = ranked.slice(0, 10).map((r) => `- (${r.rating}★) ${r.text.slice(0, 250)}`).join('\n');

return [{
  json: {
    fee_issue: {
      fee_key: top.fee_key,
      fee_name: top.fee_name,
      what_users_think: top.what_users_think,
      mentions: top.mentions,
      low_rated: top.low_rated,
      examples,
      signal: top.mentions >= MIN_MENTIONS ? 'ok' : 'low',
    },
    all_fees: fees.map(({ review_ids, ...rest }) => rest),
    examples_text,
  },
}];
