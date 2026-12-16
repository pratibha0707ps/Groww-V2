// n8n Code node: "Official sources for fee"  (Run Once for All Items)
// Input : "Describe fee confusion" (LLM) output {output: {what_users_think}}; fee from "Pick fee issue".
//         The LLM's one-line description replaces the code's generic one when it is usable.
// Output: ONE item {fee_issue, sources: [{title, url}, {title, url}]}
// Two OFFICIAL pages per fee type (Groww's own pricing/help pages — the company's published charges).
// Each URL was opened and checked on 16 Dec 2026. Unknown fee types fall back to the general pair.

const PRICING = { title: 'Groww — Pricing (brokerage & charges)', url: 'https://groww.in/pricing' };
const CHARGES_IN_REPORT = {
  title: 'Groww Help — What are the different charges mentioned in the report?',
  url: 'https://groww.in/help/brokerage-and-taxes/charges-for-delivery/what-are-the-different-charges-mentioned-in-the-report',
};
const STOCK_CHARGES = {
  title: 'Groww Help — How much does Groww charge for stocks?',
  url: 'https://groww.in/help/stocks,-f&o,-ipo-&-mtf/sx-demat-account/how-much-does-groww-charge-for-stocks-1',
};
const INTRADAY_CHARGES = {
  title: 'Groww Help — What are intraday charges?',
  url: 'https://groww.in/help/stocks/sx-pricing/what-are-intraday-charges',
};
const FNO_PRICING = { title: 'Groww — Pricing: Futures & Options', url: 'https://groww.in/pricing/futures-and-options' };
const STOCKS_PRICING = { title: 'Groww — Pricing: Stocks', url: 'https://groww.in/pricing/stocks' };
const WHAT_FEES = {
  title: 'Groww Help — What fees does Groww charge?',
  url: 'https://groww.in/help/payments/payments-charges/what-fees-does-groww-charge--58',
};

const TABLE = {
  brokerage_and_charges: [PRICING, CHARGES_IN_REPORT],
  intraday_charges: [INTRADAY_CHARGES, PRICING],
  fno_charges: [FNO_PRICING, WHAT_FEES],
  dp_charges: [STOCK_CHARGES, PRICING],
  account_maintenance: [STOCKS_PRICING, PRICING],
  mtf_interest: [STOCKS_PRICING, PRICING],
  payment_or_withdrawal_charges: [WHAT_FEES, PRICING],
};
const FALLBACK = [PRICING, WHAT_FEES];

const picked = $('Pick fee issue').first().json.fee_issue;
const llm = $input.first().json.output ?? $input.first().json;
const described = String(llm?.what_users_think || '').replace(/\s+/g, ' ').trim();
const usable = described.length >= 20 && described.split(' ').length <= 45 && !/\brv_\d+|@|https?:/i.test(described);
const fee_issue = { ...picked, what_users_think: usable ? described : picked.what_users_think, described_by: usable ? 'llm' : 'code' };
const sources = TABLE[fee_issue.fee_key] || FALLBACK;
return [{
  json: {
    fee_issue,
    sources,
    sources_from: TABLE[fee_issue.fee_key] ? 'table' : 'fallback',
  },
}];
