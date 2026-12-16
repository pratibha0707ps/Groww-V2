// Phase 2 end-to-end test: real CSV -> every Code node -> outputs/analysis_preview.json
// LLM steps use tests/stand_in_llm.js (offline). In n8n the same nodes get Groq's answers.
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./harness');

const RUN_DATE = process.env.RUN_DATE || '2026-12-16';
const { runPipeline } = require('./pipeline');
const out = runPipeline({ RUN_DATE, channel: 'test' });
const checked = out['Check outputs'][0].json;
if (!checked.passed) { console.error('CHECKS FAILED', checked.retry_problems); process.exit(1); }

const c = out['Count themes'][0].json;
const preview = {
  note: 'LLM steps (themes + keywords, quotes, fee sentence) answered by the offline stand-in (tests/stand_in_llm.js); classification of every review, counts, quote checks and fee choice are the real n8n Code nodes.',
  run_date: RUN_DATE,
  stats: out['Clean reviews'][0].json.stats,
  keyword_report: out['Classify all reviews'][0].json.keyword_report.map(({ keywords, ...k }) => k),
  themes: c.themes,
  top3: c.top3.map((id) => c.themes.find((t) => t.id === id).name),
  other_count: c.other_count,
  unassigned: c.unassigned,
  quotes: out['Verify quotes'][0].json.quotes,
  flagged_charge_reviews: out['Flag charge reviews'][0].json.flagged_count,
  fee_issue: out['Official sources for fee'][0].json.fee_issue,
  all_fees: out['Pick fee issue'][0].json.all_fees,
  sources: out['Official sources for fee'][0].json.sources,
};
fs.mkdirSync(path.join(ROOT, 'outputs'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'outputs/analysis_preview.json'), JSON.stringify(preview, null, 2));
const STAND_IN = '<!-- Sample from the offline test run: sentences by the stand-in LLM; numbers and quotes by the real Code nodes. The weekly n8n run writes the real version with Groq. -->\n\n';
fs.writeFileSync(path.join(ROOT, 'outputs/weekly_pulse.md'), STAND_IN + checked.weekly_pulse_md + '\n');
fs.writeFileSync(path.join(ROOT, 'outputs/fee_explainer.md'), STAND_IN + checked.fee_explainer_md + '\n');
fs.writeFileSync(path.join(ROOT, 'outputs/doc_and_email_preview.json'), JSON.stringify({ doc_fields: checked.doc_fields, email: checked.email }, null, 2));
console.error(`pulse: ${checked.pulse_words} words`);
console.log(JSON.stringify(preview, (k, v) => (k === 'examples' ? undefined : v), 2));
