// Builds n8n/pulse_tools_mcp.json (workflow B: "Pulse Tools (MCP Server)").
// Run:  node n8n/build/build_workflow_b.js
// Node types/parameters checked against n8n-nodes-base 3.6.3 and @n8n/n8n-nodes-langchain 3.6.4.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const docEntryExpr = fs.readFileSync(path.join(ROOT, 'n8n/templates/doc_entry.expr'), 'utf8').trim();

// Placeholders you replace after import (docs/setup_n8n.md):
const DOC_URL = 'PASTE_YOUR_GOOGLE_DOC_URL_HERE';
const MY_EMAIL = 'PASTE_YOUR_GMAIL_ADDRESS_HERE';

// stable ids so re-building gives the same file
const id = (name) => {
  const h = crypto.createHash('sha1').update('groww-pulse-b:' + name).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const nodes = [
  {
    id: id('trigger'),
    name: 'MCP Server Trigger',
    type: '@n8n/n8n-nodes-langchain.mcpTrigger',
    typeVersion: 2,
    position: [0, 0],
    webhookId: id('webhook'),
    parameters: {
      authentication: 'bearerAuth',
      path: 'groww-pulse-tools',
      instructions:
        'Tools for the Groww weekly review pulse. Call them only after a human has approved the pulse in workflow A. '
        + 'append_to_doc appends one entry to the Google Doc "Groww Weekly Pulse Log". '
        + 'create_email_draft creates a Gmail DRAFT only; nothing is ever sent.',
    },
    // credentials: choose your "Groww pulse MCP token" (Bearer Auth) after import
  },
  {
    id: id('append_to_doc'),
    name: 'append_to_doc',
    type: 'n8n-nodes-base.googleDocsTool',
    typeVersion: 2,
    position: [-160, 240],
    parameters: {
      descriptionType: 'manual',
      toolDescription:
        'Append one approved weekly-pulse entry to the end of the Google Doc "Groww Weekly Pulse Log". '
        + 'Fields: date, top_themes, weekly_pulse, identified_fee_issue, explanation_bullets, source_links, approval_note. '
        + 'Only inserts text at the end of the document; never edits or deletes existing text.',
      resource: 'document',
      operation: 'update',
      documentURL: DOC_URL,
      simple: true,
      actionsUi: {
        actionFields: [
          { object: 'text', action: 'insert', locationChoice: 'endOfSegmentLocation', text: docEntryExpr },
        ],
      },
    },
    // credentials: choose your Google Docs account after import
  },
  {
    id: id('create_email_draft'),
    name: 'create_email_draft',
    type: 'n8n-nodes-base.gmailTool',
    typeVersion: 2.1,
    position: [160, 240],
    parameters: {
      descriptionType: 'manual',
      toolDescription:
        'Create a Gmail DRAFT (never sends) addressed to the product team owner. '
        + 'Arguments: subject ("Weekly Product Pulse + Customer Clarification — <date>") and body (HTML: weekly pulse + fee explanation snippet).',
      resource: 'draft',
      operation: 'create',
      subject: "={{ $fromAI('subject', 'Email subject: Weekly Product Pulse + Customer Clarification — <date>', 'string') }}",
      emailType: 'html',
      message: "={{ $fromAI('body', 'Email body in HTML: the approved weekly pulse and the fee explanation snippet', 'string') }}",
      options: { sendTo: MY_EMAIL },
    },
    // credentials: choose your Gmail account after import
  },
  {
    id: id('note'),
    name: 'Sticky Note',
    type: 'n8n-nodes-base.stickyNote',
    typeVersion: 1,
    position: [-420, -200],
    parameters: {
      width: 380,
      height: 360,
      content:
        '## Pulse Tools (MCP Server)\n'
        + 'Exposes exactly **2 tools** to workflow A:\n'
        + '- **append_to_doc** → Google Docs, insert text at the end of "Groww Weekly Pulse Log"\n'
        + '- **create_email_draft** → Gmail **Create draft** only (there is no send step anywhere)\n\n'
        + 'Protected by a **Bearer token** (credential "Groww pulse MCP token"). Workflow A uses the same token.\n\n'
        + 'Workflow A only calls these tools **after you click Approve**.\n\n'
        + 'After import: set the doc URL in append_to_doc and your Gmail in create_email_draft → Options → To, pick the 3 credentials, then **Publish**.',
    },
  },
];

const connections = {
  append_to_doc: { ai_tool: [[{ node: 'MCP Server Trigger', type: 'ai_tool', index: 0 }]] },
  create_email_draft: { ai_tool: [[{ node: 'MCP Server Trigger', type: 'ai_tool', index: 0 }]] },
};

const workflow = {
  name: 'Pulse Tools (MCP Server)',
  nodes,
  connections,
  settings: { executionOrder: 'v1', timezone: 'Asia/Kolkata' },
  pinData: {},
  meta: { templateCredsSetupCompleted: false },
};

const out = path.join(ROOT, 'n8n/pulse_tools_mcp.json');
fs.writeFileSync(out, JSON.stringify(workflow, null, 2) + '\n');
console.log('wrote', path.relative(ROOT, out));
module.exports = { workflow };
