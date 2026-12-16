// Builds n8n/groww_pulse_simple.json — ONE workflow to paste/import into n8n:
//   form + Friday schedule -> analysis (code) -> 2 AI calls -> checks -> approval (form page or
//   Gmail approval email) -> MCP Client calls -> MCP Server Trigger + 2 tools (same workflow).
// Run:  node n8n/build/build_workflow_simple.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const SIMPLE = path.join(ROOT, 'n8n/simple');
const code = (f) => fs.readFileSync(path.join(SIMPLE, 'code', f), 'utf8');
function prompt(f) {
  const md = fs.readFileSync(path.join(SIMPLE, 'prompts', f), 'utf8');
  const sec = (n) => md.match(new RegExp(`^## ${n}\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'))[1].trim();
  const schema = sec('Output schema').match(/```json\n([\s\S]*?)```/)[1].trim();
  JSON.parse(schema);
  return { system: sec('System'), user: sec('User'), schema };
}
const id = (n) => { const h = crypto.createHash('sha1').update('groww-simple:' + n).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };

const nodes = [];
const connections = {};
const add = (n) => { nodes.push({ id: id(n.name), ...n }); return n.name; };
const link = (from, to, out = 0, type = 'main') => {
  connections[from] = connections[from] || {};
  connections[from][type] = connections[from][type] || [];
  while (connections[from][type].length <= out) connections[from][type].push([]);
  connections[from][type][out].push({ node: to, type, index: 0 });
};
const chain = (...ns) => ns.slice(1).forEach((n, i) => link(ns[i], n));
const RETRY = { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 };
const ifTrue = (expr) => ({
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
  conditions: [{ id: id('c:' + expr), leftValue: expr, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
  combinator: 'and',
});
const codeNode = (name, file, pos) => add({ name, type: 'n8n-nodes-base.code', typeVersion: 2, position: pos, parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: code(file) } });
function ai(name, file, pos, maxTokens) {
  const p = prompt(file);
  add({
    name, type: '@n8n/n8n-nodes-langchain.chainLlm', typeVersion: 1.7, position: pos, ...RETRY,
    parameters: { promptType: 'define', text: '=' + p.user, hasOutputParser: true, messages: { messageValues: [{ type: 'SystemMessagePromptTemplate', message: p.system }] } },
  });
  link(add({ name: `Groq · ${name}`, type: '@n8n/n8n-nodes-langchain.lmChatGroq', typeVersion: 1, position: [pos[0] - 80, pos[1] + 200], parameters: { model: 'openai/gpt-oss-120b', options: { temperature: 0.1, maxTokensToSample: maxTokens } } }), name, 0, 'ai_languageModel');
  link(add({ name: `JSON · ${name}`, type: '@n8n/n8n-nodes-langchain.outputParserStructured', typeVersion: 1.2, position: [pos[0] + 80, pos[1] + 200], parameters: { schemaType: 'manual', inputSchema: p.schema } }), name, 0, 'ai_outputParser');
}
const X = (i) => 220 * i;

// ---------------- row 1: start + analyse ----------------
add({
  name: 'Run now (form)', type: 'n8n-nodes-base.formTrigger', typeVersion: 2.3, position: [X(0), -100], webhookId: id('wh:form'),
  parameters: {
    formTitle: 'Groww Weekly Review Pulse',
    formDescription: 'Analyses recent Groww Play Store reviews and shows you the weekly pulse + fee explainer to approve. Nothing is written before you approve.',
    formFields: { values: [{ fieldLabel: 'Weeks to analyse', fieldType: 'number', defaultValue: '12', placeholder: '8 to 12', requiredField: true }] },
    options: { buttonLabel: 'Start analysis' },
  },
});
add({ name: 'Every Friday 10:00', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [X(0), 100], parameters: { rule: { interval: [{ field: 'weeks', weeksInterval: 1, triggerAtDay: [5], triggerAtHour: 10, triggerAtMinute: 0 }] } } });
const SET = [
  ['run_date', "={{ $now.setZone('Asia/Kolkata').toFormat('yyyy-MM-dd') }}", 'string'],
  ['weeks', "={{ Math.min(12, Math.max(8, Number($json['Weeks to analyse'] ?? 12) || 12)) }}", 'number'],
  ['channel', "={{ ($json.submittedAt !== undefined || $json['Weeks to analyse'] !== undefined) ? 'form' : 'schedule' }}", 'string'],
  ['csv_url', 'https://raw.githubusercontent.com/pratibha0707ps/Groww-V2/main/data/groww_reviews.csv', 'string'],
  ['approver_email', 'PASTE_YOUR_GMAIL_ADDRESS_HERE', 'string'],
  ['mcp_url', 'PASTE_THIS_WORKFLOWS_MCP_PRODUCTION_URL_HERE', 'string'],
];
add({ name: 'Settings', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [X(1), 0], parameters: { mode: 'manual', assignments: { assignments: SET.map(([name, value, type]) => ({ id: id('s:' + name), name, value, type })) }, includeOtherFields: false, options: {} } });
link('Run now (form)', 'Settings');
link('Every Friday 10:00', 'Settings');
add({ name: 'Download reviews CSV', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [X(2), 0], ...RETRY, parameters: { method: 'GET', url: '={{ $json.csv_url }}', options: { response: { response: { responseFormat: 'file' } } } } });
add({ name: 'Read CSV', type: 'n8n-nodes-base.extractFromFile', typeVersion: 1, position: [X(3), 0], parameters: { operation: 'csv', binaryPropertyName: 'data', options: {} } });
codeNode('Analyse reviews', '1_analyse_reviews.js', [X(4), 0]);
ai('Find themes', '1_find_themes.md', [X(5), 0], 2500);
codeNode('Count themes + pick quotes', '2_count_and_quote.js', [X(6), 0]);
add({ name: 'Fetch official pages', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [X(7), 0], ...RETRY, parameters: { method: 'GET', url: '={{ $json.url }}', options: { response: { response: { responseFormat: 'text', outputPropertyName: 'data' } } } } });
codeNode('Prepare writing', '3_prepare_writing.js', [X(8), 0]);
// Groq's free plan counts tokens over a rolling 60 s window: wait it out fully between the 2 AI calls
add({ name: 'Pause 65s (Groq limit)', type: 'n8n-nodes-base.wait', typeVersion: 1.1, position: [X(9), 0], webhookId: id('wh:wait'), parameters: { resume: 'timeInterval', amount: 65, unit: 'seconds' } });
ai('Write pulse + explainer', '2_write_pulse_and_explainer.md', [X(10), 0], 2000);
codeNode('Build + check', '4_build_and_check.js', [X(11), 0]);
chain('Settings', 'Download reviews CSV', 'Read CSV', 'Analyse reviews', 'Find themes', 'Count themes + pick quotes', 'Fetch official pages', 'Prepare writing', 'Pause 65s (Groq limit)', 'Write pulse + explainer', 'Build + check');

// ---------------- row 2: approval + MCP calls ----------------
const R = 520;
add({
  name: 'Started from form?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [X(5), R],
  parameters: { conditions: ifTrue("={{ $('Settings').first().json.channel === 'form' }}"), options: {} },
});
add({
  name: 'Approve on form', type: 'n8n-nodes-base.form', typeVersion: 2.3, position: [X(6), R - 100], webhookId: id('wh:approve'),
  parameters: {
    operation: 'page',
    formFields: { values: [{ fieldLabel: 'Decision', fieldType: 'radio', requiredField: true, fieldOptions: { values: [{ option: 'Approve — append to the doc and create the email draft' }, { option: 'Reject — write nothing' }] } }] },
    options: { formTitle: "Approve this week's pulse?", formDescription: '={{ $json.review_html }}', buttonLabel: 'Submit decision' },
  },
});
add({
  name: 'Approve by email', type: 'n8n-nodes-base.gmail', typeVersion: 2.1, position: [X(6), R + 100], webhookId: id('wh:gmail'),
  parameters: {
    resource: 'message', operation: 'sendAndWait',
    sendTo: "={{ $('Settings').first().json.approver_email }}",
    subject: '={{ $json.email_subject }}', message: '={{ $json.email_text }}',
    responseType: 'approval',
    approvalOptions: { values: { approvalType: 'double', approveLabel: 'Approve — write to doc + draft', disapproveLabel: 'Reject' } },
    options: { limitWaitTime: { values: { limitType: 'afterTimeInterval', resumeAmount: 48, resumeUnit: 'hours' } } },
  },
});
add({
  name: 'Approved?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [X(7), R],
  parameters: { conditions: ifTrue("={{ $json.Decision !== undefined ? String($json.Decision).startsWith('Approve') : $json.data?.approved === true }}"), options: {} },
});
const mcp = (name, tool, json, pos) => add({
  name, type: '@n8n/n8n-nodes-langchain.mcpClient', typeVersion: 1.1, position: pos, ...RETRY,
  parameters: { serverTransport: 'httpStreamable', endpointUrl: "={{ $('Settings').first().json.mcp_url }}", authentication: 'bearerAuth', tool: { __rl: true, mode: 'id', value: tool }, inputMode: 'json', jsonInput: json, options: { timeout: 60000 } },
});
mcp('MCP: append_to_doc', 'append_to_doc',
  "={{ Object.assign({}, $('Build + check').first().json.append_args, { approval_note: 'Approved via ' + ($json.Decision !== undefined ? 'the Run-now form review page' : 'the Gmail approval email') + ' at ' + $now.setZone('Asia/Kolkata').toFormat(\"yyyy-MM-dd'T'HH:mm:ssZZ\") }) }}",
  [X(8), R - 60]);
mcp('MCP: create_email_draft', 'create_email_draft', "={{ $('Build + check').first().json.draft_args }}", [X(9), R - 60]);
add({ name: 'Rejected — nothing written', type: 'n8n-nodes-base.noOp', typeVersion: 1, position: [X(8), R + 120], parameters: {} });
link('Build + check', 'Started from form?');
link('Started from form?', 'Approve on form', 0);
link('Started from form?', 'Approve by email', 1);
link('Approve on form', 'Approved?');
link('Approve by email', 'Approved?');
link('Approved?', 'MCP: append_to_doc', 0);
link('Approved?', 'Rejected — nothing written', 1);
link('MCP: append_to_doc', 'MCP: create_email_draft');

// ---------------- row 3: the MCP server (same workflow) ----------------
const B = require('./build_workflow_b.js').workflow;
const R3 = 1000;
const serverNodes = B.nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote');
serverNodes.forEach((n) => {
  const pos = { 'MCP Server Trigger': [X(1), R3], append_to_doc: [X(0), R3 + 220], create_email_draft: [X(2), R3 + 220] }[n.name];
  add({ ...n, id: undefined, position: pos });
});
for (const t of ['append_to_doc', 'create_email_draft']) link(t, 'MCP Server Trigger', 0, 'ai_tool');
nodes.forEach((n) => { if (!n.id) n.id = id(n.name); });

// ---------------- notes ----------------
const sticky = (name, pos, w, h, content, color) => add({ name, type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: pos, parameters: { content, width: w, height: h, color } });
sticky('Note 1', [X(0) - 40, -420], 2700, 300,
  '## ① Analyse (runs on the form or every Friday 10:00 IST)\n'
  + '**Settings**: fill `approver_email` and `mcp_url` (this workflow\'s MCP Server Trigger **Production URL**). '
  + 'Code cleans the last 8–12 weeks of reviews and counts fee complaints → **AI 1** names ≤ 5 themes + keywords and describes the fee confusion → '
  + '**code** puts every review in a theme, counts, takes the top 3 and copies 3 real quotes → official Groww pages → **AI 2** writes the pulse sentences + fee bullets → '
  + '**code** builds the final text and checks it (≤ 250 words, ≤ 6 bullets, numbers on the official page, no advice/personal data).', 7);
sticky('Note 2', [X(5) - 40, R - 300], 1300, 230,
  '## ② Approval → MCP actions\nForm runs approve on the **form page**; Friday runs get a **Gmail approval email** (waits 48 h). '
  + 'Only **Approve** reaches the two MCP calls; Reject / no answer → nothing is written. The email is only a **draft**.', 3);
sticky('Note 3', [X(0) - 40, R3 - 230], 900, 200,
  '## ③ MCP server (Bearer token)\nExposes exactly 2 tools to the MCP calls above: **append_to_doc** (Google Doc) and **create_email_draft** (Gmail draft, never sent). '
  + 'Set your doc URL in append_to_doc and your Gmail in create_email_draft → Options → To Email.', 4);

const wf = { name: 'Groww Review Pulse (simple)', nodes, connections, settings: { executionOrder: 'v1', timezone: 'Asia/Kolkata' }, pinData: {}, meta: { templateCredsSetupCompleted: false } };
fs.writeFileSync(path.join(ROOT, 'n8n/groww_pulse_simple.json'), JSON.stringify(wf, null, 2) + '\n');
console.log(`wrote n8n/groww_pulse_simple.json — ${nodes.length} nodes (${nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote' && !/^(Groq|JSON) · /.test(n.name)).length} main + AI sub-nodes + notes)`);
module.exports = { workflow: wf };
