// n8n Code node: "Group fee complaints"  (Run Once for All Items)
// Input : "Flag charge reviews" {flagged: [{id, rating, text}]}
// Output: ONE item {output: {fees: [{fee_key, fee_name, what_users_think, review_ids}]}}
//         (same shape "Pick fee issue" expects)
// Each charge-related review goes to the FIRST fee type whose pattern it matches (so it is
// counted once). Specific fees are checked first, the broad brokerage/per-order rule after them,
// and payment/withdrawal last (withdrawal complaints often mention charges in passing). Counting is done in code over ALL flagged reviews; the LLM later describes
// the top fee's confusion from real examples ("Describe fee confusion").
const FEE_RULES = [
  {
    fee_key: 'dp_charges',
    fee_name: 'DP charges on selling',
    what_users_think: 'Users do not expect a separate charge when they sell shares.',
    re: /\bdp\b|depository|demat (charge|fee)/i,
  },
  {
    fee_key: 'mtf_interest',
    fee_name: 'MTF / pledge interest and charges',
    what_users_think: 'Users are surprised by interest or charges on MTF or pledged positions.',
    re: /\bmtf\b|pledge|margin (trading|funding)|\binterest\b(?!ed|ing)/i,
  },
  {
    fee_key: 'mutual_fund_charges',
    fee_name: 'Mutual fund charges (exit load / expense ratio)',
    what_users_think: 'Users are unsure about exit load or expense ratio on mutual funds.',
    re: /exit load|expense ratio|\bter\b/i,
  },
  {
    fee_key: 'account_maintenance',
    fee_name: 'Account maintenance charges',
    what_users_think: 'Users think an annual or maintenance charge is being taken.',
    re: /\bamc\b|maintenance (charge|fee)|annual (maintenance|charge|fee)/i,
  },
  {
    fee_key: 'brokerage_and_charges',
    fee_name: 'Brokerage and other per-order charges',
    what_users_think: 'Users are unsure what is charged per order (brokerage, taxes and other deductions) and find the final amount lower than expected.',
    re: /brokerage|per[- ]?order|charges? (on|for) (buy|sell|every|each|f&o|fno|intraday|option|delivery|trade)|square[- ]?off|hidden (charge|fee)|other (charges|deductions)|transaction (charge|fee)|\bstt\b|stamp duty|platform fee|\bgst\b/i,
  },
  {
    fee_key: 'payment_or_withdrawal_charges',
    fee_name: 'Payment, mandate or withdrawal charges',
    what_users_think: 'Users see deductions linked to payments, mandates or withdrawals.',
    re: /withdraw|mandate|autopay|\bupi\b|payment (charge|fee)|convenience fee/i,
  },
];

const { flagged } = $input.first().json;
const groups = FEE_RULES.map(({ re, ...g }) => ({ ...g, review_ids: [] }));
const other = { fee_key: 'other', fee_name: 'Other / unspecified charge', what_users_think: 'Mentions a charge or fee without naming which one.', review_ids: [] };
for (const r of flagged) {
  const i = FEE_RULES.findIndex((rule) => rule.re.test(r.text));
  (i >= 0 ? groups[i] : other).review_ids.push(r.id);
}
return [{ json: { output: { fees: [...groups, other] } } }];
