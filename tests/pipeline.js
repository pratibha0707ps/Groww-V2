// The whole workflow-A chain up to "Check outputs", offline (stand-in LLM + fixture pages).
// Used by tests/run_analysis.js and the approval tests.
const { loadCsvItems, runNode } = require('./harness');
const llm = require('./stand_in_llm');
const fixture = require('./fixtures/official_pages.json');

let cache = null;
function runPipeline({ RUN_DATE = '2026-12-16', channel = 'form' } = {}) {
  if (cache && cache.key === RUN_DATE + channel) return { ...cache.out };
  const out = { 'Set run context': [{ json: { run_date: RUN_DATE, weeks: 12, channel } }] };

  out['Clean reviews'] = runNode('clean.js', loadCsvItems(), out);
  out['Sample for theme discovery'] = runNode('sample_for_discovery.js', out['Clean reviews'], out);
  out['Discover themes'] = [{ json: llm.discoverThemes(out['Sample for theme discovery'][0]) }];
  out['Classify all reviews'] = runNode('classify.js', out['Discover themes'], out);
  out['Count themes'] = runNode('count_themes.js', out['Classify all reviews'], out);
  const quotesLlm = [{ json: llm.pickQuotes(out['Count themes'][0]) }];
  out['Verify quotes'] = runNode('verify_quotes.js', quotesLlm, out);
  out['Flag charge reviews'] = runNode('flag_charges.js', out['Verify quotes'], out);
  out['Group fee complaints'] = runNode('group_fees.js', out['Flag charge reviews'], out);
  out['Pick fee issue'] = runNode('pick_fee.js', out['Group fee complaints'], out);
  out['Describe fee confusion'] = [{ json: llm.describeFee(out['Pick fee issue'][0]) }];
  out['Official sources for fee'] = runNode('fee_sources.js', out['Describe fee confusion'], out);

  // ---- Phase 3: pulse + explainer ----
  out['Official page text'] = runNode('page_text.js', fixture.pages.map((html) => ({ json: { data: html } })), out);
  out['Pulse facts'] = runNode('pulse_facts.js', out['Official page text'], out);
  out['Write pulse'] = [{ json: llm.writePulse(out['Pulse facts'][0]) }];
  out['Write fee explainer'] = [{ json: llm.writeExplainer() }];
  out['Check outputs'] = runNode('check_outputs.js', [], out);
  cache = { key: RUN_DATE + channel, out };
  return { ...out };
}
module.exports = { runPipeline };
