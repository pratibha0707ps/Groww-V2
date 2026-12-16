// AGENT TOOL "check_draft" (Code Tool). Input (query): the full draft
//   {themes, fee_confusion, theme_summaries, key_observation, action_ideas, bullets}
// Builds the final pulse + explainer exactly like the final step does and lists every problem.
const d = $('Prepare data').first().json;
const { pages } = $('Official pages to text').first().json;
const s = $('Settings').first().json;
await pause(s.groq_pause_seconds);
const draft = parseArg(query);
try {
  const a = classifyAndQuote(draft.themes, d.reviews);
  const r = buildAndCheck(draft, a, d.fee, pages, d.stats, s.run_date);
  if (r.problems.length) return `FAILED — fix these and call check_draft again:\n- ${r.problems.join('\n- ')}`;
  return `PASSED (${r.pulseWords} words). Now give this same draft as your final answer.`;
} catch (e) {
  return `FAILED — ${e.message}`;
}
