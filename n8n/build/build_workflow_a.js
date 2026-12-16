// Builds n8n/groww_review_pulse.json (workflow A: "Groww Review Pulse") from the tested Code-node
// files in n8n/code/ and the prompts in prompts/. Run:  node n8n/build/build_workflow_a.js
// Node types, versions and parameter names were checked against n8n-nodes-base 3.6.3 and
// @n8n/n8n-nodes-langchain 3.6.4 (tests/validate_n8n.js checks them against n8n's own schemas).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const code = (f) => fs.readFileSync(path.join(ROOT, 'n8n/code', f), 'utf8');
const RULES = fs.readFileSync(path.join(ROOT, 'prompts/_rules.md'), 'utf8').replace(/^# .*\n+/, '').trim();

// ---- prompts/*.md -> {system, user, schema} ----
function prompt(file) {
  const md = fs.readFileSync(path.join(ROOT, 'prompts', file), 'utf8');
  const section = (name) => {
    const m = md.match(new RegExp(`^## ${name}\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'));
    if (!m) throw new Error(`${file}: section "${name}" not found`);
    return m[1].trim();
  };
  const fill = (s) => s.replace('{{ shared rules from _rules.md }}', RULES);
  const schema = section('Output schema').match(/```json\n([\s\S]*?)```/)[1].trim();
  JSON.parse(schema);   // must be valid JSON
  return { system: fill(section('System')), user: fill(section('User')), schema };
}

// ---- helpers ----
const id = (name) => {
  const h = crypto.createHash('sha1').update('groww-pulse-a:' + name).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const nodes = [];
const connections = {};
const add = (node) => { nodes.push({ id: id(node.name), ...node }); return node.name; };
const link = (from, to, { out = 0, type = 'main', toIndex = 0 } = {}) => {
  connections[from] = connections[from] || {};
  connections[from][type] = connections[from][type] || [];
  while (connections[from][type].length <= out) connections[from][type].push([]);
  connections[from][type][out].push({ node: to, type, index: toIndex });
};
const chain = (...names) => names.slice(1).forEach((n, i) => link(names[i], n));
const RETRY = { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 };
const cond = (leftValue, operator, rightValue) => ({
  options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
  conditions: [{ id: id(`cond:${leftValue}:${rightValue}`), leftValue, rightValue, operator }],
  combinator: 'and',
});
const isTrue = (expr) => cond(expr, { type: 'boolean', operation: 'true', singleValue: true }, '');
const equals = (expr, value) => cond(expr, { type: 'string', operation: 'equals' }, value);

const codeNode = (name, file, position) => add({
  name, type: 'n8n-nodes-base.code', typeVersion: 2, position,
  parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: code(file) },
});

const GROQ_MODEL = 'openai/gpt-oss-120b';
function llm(name, file, position, { temperature = 0, maxTokens = 1500, batching } = {}) {
  const p = prompt(file);
  add({
    name, type: '@n8n/n8n-nodes-langchain.chainLlm', typeVersion: 1.7, position, ...RETRY,
    parameters: {
      promptType: 'define',
      text: '=' + p.user,
      hasOutputParser: true,
      messages: { messageValues: [{ type: 'SystemMessagePromptTemplate', message: p.system }] },
      ...(batching ? { batching } : {}),
    },
  });
  const model = add({
    name: `Groq · ${name}`, type: '@n8n/n8n-nodes-langchain.lmChatGroq', typeVersion: 1,
    position: [position[0] - 60, position[1] + 200],
    parameters: { model: GROQ_MODEL, options: { temperature, maxTokensToSample: maxTokens } },
  });
  const parser = add({
    name: `JSON · ${name}`, type: '@n8n/n8n-nodes-langchain.outputParserStructured', typeVersion: 1.2,
    position: [position[0] + 100, position[1] + 200],
    parameters: { schemaType: 'manual', inputSchema: p.schema },
  });
  link(model, name, { type: 'ai_languageModel' });
  link(parser, name, { type: 'ai_outputParser' });
  return name;
}
const pause = (name, position, seconds = 20) => add({
  name, type: 'n8n-nodes-base.wait', typeVersion: 1.1, position, webhookId: id('wh:' + name),
  parameters: { resume: 'timeInterval', amount: seconds, unit: 'seconds' },
});
const sticky = (name, position, width, height, content, color) => add({
  name, type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position,
  parameters: { content, width, height, ...(color ? { color } : {}) },
});

// Rows on the canvas
const X = (i) => 240 * i;
const R1 = 0; const R2 = 520; const R3 = 1040; const R4 = 1560;

// ===================== 1. Triggers + settings =====================
add({
  name: 'Run now (form)', type: 'n8n-nodes-base.formTrigger', typeVersion: 2.3, position: [X(0), R1 - 100], webhookId: id('wh:form'),
  parameters: {
    formTitle: 'Groww Weekly Review Pulse',
    formDescription: 'Analyses recent Groww Play Store reviews, writes the weekly pulse and a fee explainer, and asks you to approve before anything is written to Google Docs or Gmail.',
    formFields: { values: [{ fieldLabel: 'Weeks to analyse', fieldType: 'number', defaultValue: '12', placeholder: '8 to 12', requiredField: true }] },
    options: { buttonLabel: 'Start analysis' },
  },
});
add({
  name: 'Every Friday 10:00', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [X(0), R1 + 100],
  parameters: { rule: { interval: [{ field: 'weeks', weeksInterval: 1, triggerAtDay: [5], triggerAtHour: 10, triggerAtMinute: 0 }] } },
});
const SETTINGS = [
  ['run_date', "={{ $now.setZone('Asia/Kolkata').toFormat('yyyy-MM-dd') }}", 'string'],
  ['weeks', "={{ Math.min(12, Math.max(8, Number($json['Weeks to analyse'] ?? 12) || 12)) }}", 'number'],
  ['channel', "={{ ($json.submittedAt !== undefined || $json['Weeks to analyse'] !== undefined) ? 'form' : 'schedule' }}", 'string'],
  ['csv_url', 'https://raw.githubusercontent.com/pratibha0707ps/Groww-V2/main/data/groww_reviews.csv', 'string'],
  ['approver_email', 'PASTE_YOUR_GMAIL_ADDRESS_HERE', 'string'],
  ['doc_url', 'PASTE_YOUR_GOOGLE_DOC_URL_HERE', 'string'],
  ['mcp_url', 'PASTE_WORKFLOW_B_MCP_PRODUCTION_URL_HERE', 'string'],
];
add({
  name: 'Set run context', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [X(1), R1],
  parameters: {
    mode: 'manual',
    assignments: { assignments: SETTINGS.map(([name, value, type]) => ({ id: id('set:' + name), name, value, type })) },
    includeOtherFields: false,
    options: {},
  },
});
link('Run now (form)', 'Set run context');
link('Every Friday 10:00', 'Set run context');

// ===================== 2. Load + analyse =====================
add({
  name: 'Download reviews CSV', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [X(2), R1], ...RETRY,
  parameters: { method: 'GET', url: '={{ $json.csv_url }}', options: { response: { response: { responseFormat: 'file' } } } },
});
add({
  name: 'Read CSV', type: 'n8n-nodes-base.extractFromFile', typeVersion: 1, position: [X(3), R1],
  parameters: { operation: 'csv', binaryPropertyName: 'data', options: {} },
});
codeNode('Clean reviews', 'clean.js', [X(4), R1]);
codeNode('Sample for theme discovery', 'sample_for_discovery.js', [X(5), R1]);
llm('Discover themes', 'discover_themes.md', [X(6), R1], { maxTokens: 3000 });
codeNode('Classify all reviews', 'classify.js', [X(7), R1]);
codeNode('Count themes', 'count_themes.js', [X(8), R1]);
pause('Pause for Groq limit 1', [X(9), R1]);
llm('Pick quotes', 'pick_quotes.md', [X(10), R1]);
codeNode('Verify quotes', 'verify_quotes.js', [X(11), R1]);
chain('Set run context', 'Download reviews CSV', 'Read CSV', 'Clean reviews', 'Sample for theme discovery', 'Discover themes',
  'Classify all reviews', 'Count themes', 'Pause for Groq limit 1', 'Pick quotes', 'Verify quotes');

// ===================== 3. Fee confusion + official pages =====================
codeNode('Flag charge reviews', 'flag_charges.js', [X(0), R2]);
codeNode('Group fee complaints', 'group_fees.js', [X(1), R2]);
codeNode('Pick fee issue', 'pick_fee.js', [X(2), R2]);
pause('Pause for Groq limit 2', [X(3), R2]);
llm('Describe fee confusion', 'describe_fee.md', [X(4), R2], { maxTokens: 800 });
codeNode('Official sources for fee', 'fee_sources.js', [X(5), R2]);
add({
  name: 'One item per source', type: 'n8n-nodes-base.splitOut', typeVersion: 1, position: [X(6), R2],
  parameters: { fieldToSplitOut: 'sources', include: 'noOtherFields', options: {} },
});
add({
  name: 'Fetch official pages', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [X(7), R2], ...RETRY,
  parameters: { method: 'GET', url: '={{ $json.url }}', options: { response: { response: { responseFormat: 'text', outputPropertyName: 'data' } } } },
});
codeNode('Official page text', 'page_text.js', [X(8), R2]);
chain('Verify quotes', 'Flag charge reviews', 'Group fee complaints', 'Pick fee issue', 'Pause for Groq limit 2', 'Describe fee confusion',
  'Official sources for fee', 'One item per source', 'Fetch official pages', 'Official page text');

// ===================== 4. Write + check (one retry) =====================
codeNode('Pulse facts', 'pulse_facts.js', [X(0), R3]);
pause('Pause for Groq limit 3', [X(1), R3]);
llm('Write pulse', 'weekly_pulse.md', [X(2), R3], { temperature: 0.2, maxTokens: 1200 });
pause('Pause for Groq limit 4', [X(3), R3]);
llm('Write fee explainer', 'fee_explainer.md', [X(4), R3], { maxTokens: 1200 });
codeNode('Check outputs', 'check_outputs.js', [X(5), R3]);
add({
  name: 'Outputs OK?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [X(6), R3],
  parameters: { conditions: isTrue('={{ $json.passed }}'), options: {} },
});
chain('Official page text', 'Pulse facts', 'Pause for Groq limit 3', 'Write pulse', 'Pause for Groq limit 4', 'Write fee explainer', 'Check outputs', 'Outputs OK?');
link('Outputs OK?', 'Pulse facts', { out: 1 });   // one retry with the problems list (attempt 2 throws if it fails again)

// ===================== 5. Approval =====================
codeNode('Build approval message', 'approval_message.js', [X(7), R3]);
link('Outputs OK?', 'Build approval message', { out: 0 });
add({
  name: 'Which approval channel?', type: 'n8n-nodes-base.switch', typeVersion: 3.2, position: [X(8), R3],
  parameters: {
    mode: 'rules',
    rules: { values: [
      { conditions: equals('={{ $json.channel }}', 'form'), renameOutput: true, outputKey: 'form' },
      { conditions: equals('={{ $json.channel }}', 'schedule'), renameOutput: true, outputKey: 'schedule' },
    ] },
    options: {},
  },
});
link('Build approval message', 'Which approval channel?');
add({
  name: 'Review and approve', type: 'n8n-nodes-base.form', typeVersion: 2.3, position: [X(9), R3 - 100], webhookId: id('wh:review'),
  parameters: {
    operation: 'page',
    formFields: { values: [{
      fieldLabel: 'Decision', fieldType: 'radio', requiredField: true,
      fieldOptions: { values: [{ option: 'Approve — append to the doc and create the email draft' }, { option: 'Reject — write nothing' }] },
    }] },
    options: { formTitle: "Approve this week's pulse?", formDescription: '={{ $json.review_html }}', buttonLabel: 'Submit decision' },
  },
});
add({
  name: 'Ask for approval by email', type: 'n8n-nodes-base.gmail', typeVersion: 2.1, position: [X(9), R3 + 100], webhookId: id('wh:gmail'),
  parameters: {
    resource: 'message', operation: 'sendAndWait',
    sendTo: "={{ $('Set run context').first().json.approver_email }}",
    subject: '={{ $json.email_subject }}',
    message: '={{ $json.email_text }}',
    responseType: 'approval',
    approvalOptions: { values: { approvalType: 'double', approveLabel: 'Approve — write to doc + draft', disapproveLabel: 'Reject' } },
    options: { limitWaitTime: { values: { limitType: 'afterTimeInterval', resumeAmount: 48, resumeUnit: 'hours' } } },
  },
});
link('Which approval channel?', 'Review and approve', { out: 0 });
link('Which approval channel?', 'Ask for approval by email', { out: 1 });
codeNode('Read decision', 'read_decision.js', [X(10), R3]);
link('Review and approve', 'Read decision');
link('Ask for approval by email', 'Read decision');
add({
  name: 'Approved?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [X(11), R3],
  parameters: { conditions: isTrue('={{ $json.approved }}'), options: {} },
});
link('Read decision', 'Approved?');

// ===================== 6. MCP calls (approved only) =====================
codeNode('Prepare MCP calls', 'mcp_calls.js', [X(0), R4]);
const mcp = (name, tool, json, position) => add({
  name, type: '@n8n/n8n-nodes-langchain.mcpClient', typeVersion: 1.1, position, ...RETRY,
  parameters: {
    serverTransport: 'httpStreamable',
    endpointUrl: "={{ $('Set run context').first().json.mcp_url }}",
    authentication: 'bearerAuth',
    tool: { __rl: true, mode: 'id', value: tool },
    inputMode: 'json',
    jsonInput: json,
    options: { timeout: 60000 },
  },
});
mcp('MCP: append_to_doc', 'append_to_doc', '={{ $json.append_args }}', [X(1), R4]);
mcp('MCP: create_email_draft', 'create_email_draft', "={{ $('Prepare MCP calls').first().json.draft_args }}", [X(2), R4]);
codeNode('Run record', 'run_record.js', [X(3), R4]);
link('Approved?', 'Prepare MCP calls', { out: 0 });
chain('Prepare MCP calls', 'MCP: append_to_doc', 'MCP: create_email_draft', 'Run record');

// ===================== 7. Endings =====================
const viaForm = (name, position) => add({
  name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position,
  parameters: { conditions: equals("={{ $('Set run context').first().json.channel }}", 'form'), options: {} },
});
viaForm('Done: started from form?', [X(4), R4]);
add({
  name: 'Done page', type: 'n8n-nodes-base.form', typeVersion: 2.3, position: [X(5), R4 - 100], webhookId: id('wh:done'),
  parameters: { operation: 'completion', respondWith: 'text', completionTitle: 'Approved and written', completionMessage: '={{ $json.done_text }}' },
});
add({ name: 'Finished (schedule run)', type: 'n8n-nodes-base.noOp', typeVersion: 1, position: [X(5), R4 + 100], parameters: {} });
link('Run record', 'Done: started from form?');
link('Done: started from form?', 'Done page', { out: 0 });
link('Done: started from form?', 'Finished (schedule run)', { out: 1 });

viaForm('Stopped: started from form?', [X(7), R4]);
add({
  name: 'Rejected page', type: 'n8n-nodes-base.form', typeVersion: 2.3, position: [X(8), R4 - 100], webhookId: id('wh:rejected'),
  parameters: { operation: 'completion', respondWith: 'text', completionTitle: 'Rejected — nothing written', completionMessage: '={{ $json.approval.record }}. Nothing was written to the Google Doc or Gmail.' },
});
add({ name: 'Stopped — nothing written', type: 'n8n-nodes-base.noOp', typeVersion: 1, position: [X(8), R4 + 100], parameters: {} });
link('Approved?', 'Stopped: started from form?', { out: 1 });
link('Stopped: started from form?', 'Rejected page', { out: 0 });
link('Stopped: started from form?', 'Stopped — nothing written', { out: 1 });

// ===================== Sticky notes =====================
sticky('Note: setup', [X(0) - 40, R1 - 420], 520, 300,
  '## ① Start + settings\n**Run now (form)** or **Every Friday 10:00** (Asia/Kolkata).\n\nOpen **Set run context** and replace the 3 `PASTE_…` values (`csv_url` already points to the CSV in this repo):\n- `approver_email` – your Gmail (Friday approvals)\n- `doc_url` – the "Groww Weekly Pulse Log" doc\n- `mcp_url` – workflow B\'s **Production URL**', 4);
sticky('Note: analysis', [X(2) - 40, R1 - 420], 1700, 300,
  '## ② Analyse reviews (8–12 weeks)\nClean → the AI names **≤ 5 themes + keywords** from ~65 reviews → **code places every review** in a theme and counts them (top 3 by count) → the AI picks 3 quotes → **code checks each quote word-for-word** against the CSV.\n\nCounts always come from code, never from the AI. Short **pauses** keep within Groq\'s free-plan limits (8K tokens/min).', 7);
sticky('Note: fee', [X(0) - 40, R2 - 300], 2000, 260,
  '## ③ Fee confusion + official sources\nCode flags charge-related reviews and **counts them by fee type**; the most-mentioned fee is the issue. The AI only writes one sentence about what users misunderstand.\nThe explainer uses **only the 2 official Groww pages** fetched here (run stops if a page fails).', 5);
sticky('Note: write', [X(0) - 40, R3 - 300], 1500, 260,
  '## ④ Pulse (≤ 250 words) + fee explainer (≤ 6 bullets)\nThe AI writes short sentences; **code inserts every number, quote, link and "Last checked"** and checks word count, headings, advice words, personal data and that each number is on the cited page. **One retry**, then the run stops before approval.', 6);
sticky('Note: approval', [X(7) - 40, R3 - 300], 1250, 260,
  '## ⑤ Approval gate (nothing is written before this)\n**Form runs** → review page with Approve / Reject.\n**Friday runs** → Gmail approval email, waits up to **48 h**.\nOnly an explicit **Approve** continues; Reject / timeout → nothing written.', 3);
sticky('Note: mcp', [X(0) - 40, R4 - 300], 1000, 260,
  '## ⑥ MCP actions (approved runs only)\nCalls workflow B **Pulse Tools (MCP Server)** with a Bearer token:\n- `append_to_doc` → appends the entry to the Google Doc\n- `create_email_draft` → creates a Gmail **draft** (never sent)', 4);

const workflow = {
  name: 'Groww Review Pulse',
  nodes,
  connections,
  settings: { executionOrder: 'v1', timezone: 'Asia/Kolkata', saveManualExecutions: true, callerPolicy: 'workflowsFromSameOwner' },
  pinData: {},
  meta: { templateCredsSetupCompleted: false },
};
const out = path.join(ROOT, 'n8n/groww_review_pulse.json');
fs.writeFileSync(out, JSON.stringify(workflow, null, 2) + '\n');
console.log(`wrote ${path.relative(ROOT, out)} — ${nodes.length} nodes`);
module.exports = { workflow };
