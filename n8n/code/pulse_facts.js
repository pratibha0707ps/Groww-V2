// n8n Code node: "Pulse facts"  (Run Once for All Items)
// Collects everything the pulse may say into one item. The LLM only writes short sentences;
// all numbers and quotes are placed into the final text by code ("Check outputs").
// Input : normally the item from "Official page text". On the one allowed retry, the input
//         comes from "Check outputs" and carries {retry_problems:[...]}.
const ctx = $('Set run context').first().json;
const { stats } = $('Clean reviews').first().json;
const counted = $('Count themes').first().json;
const { quotes } = $('Verify quotes').first().json;
const { fee_issue } = $('Pick fee issue').first().json;

const retry = $input.first().json.retry_problems || [];
const attempt = retry.length ? 2 : 1;

const top = counted.top3.map((id, i) => {
  const t = counted.themes.find((x) => x.id === id);
  return { rank: i + 1, id, name: t.name, description: t.description, count: t.count, share: t.share, avg_rating: t.avg_rating };
});

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };

const lines = [
  `Period: ${fmt(stats.date_from)} – ${fmt(stats.date_to)} (${stats.weeks} weeks); ${stats.analysed} reviews analysed; average rating ${stats.avg_rating}★.`,
  'Top 3 themes (counts are final — do not change them):',
  ...top.map((t) => `- ${t.id} "${t.name}": ${t.count} reviews (${t.share}%), average ${t.avg_rating}★ — ${t.description}`),
  'Verified quotes (already chosen — do not quote anything else):',
  ...quotes.map((q) => `- [${q.theme}] ${q.rating}★: "${q.text}"`),
  `Most confusing fee: ${fee_issue.fee_name} — ${fee_issue.mentions} reviews (${fee_issue.low_rated} rated 1–2★). What users think: ${fee_issue.what_users_think}`,
];
if (fee_issue.signal === 'low') lines.push('Note: the fee signal is weak this week (fewer than 3 mentions) — say so.');

return [{
  json: {
    attempt,
    retry_problems: retry,
    retry_text: retry.length
      ? `Your previous answer failed these checks — fix them:\n${retry.map((p) => `- ${p}`).join('\n')}`
      : '',
    run_date: ctx.run_date,
    run_date_label: fmt(ctx.run_date),
    period_label: `${fmt(stats.date_from)} – ${fmt(stats.date_to)}`,
    stats,
    top,
    quotes,
    fee_issue,
    facts_text: lines.join('\n'),
  },
}];
