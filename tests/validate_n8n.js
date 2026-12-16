// Checks every node in the two workflow files against n8n's own generated parameter schemas
// (the "node-definitions" shipped inside the n8n-nodes-base / @n8n/n8n-nodes-langchain packages).
// Also reports parameters n8n would not recognise (the schemas silently drop unknown keys).
//
// Optional dev tool — needs the unpacked packages and zod:
//   N8N_DEFS=/tmp/n8npkgs ZOD_PATH=/tmp/n8ntools/node_modules/zod node tests/validate_n8n.js
const fs = require('fs');
const path = require('path');

const DEFS = process.env.N8N_DEFS || '/tmp/n8npkgs';
const z = require(process.env.ZOD_PATH || '/tmp/n8ntools/node_modules/zod');
const ROOT = path.join(__dirname, '..');

const PKG_DIR = {
  'n8n-nodes-base': path.join(DEFS, 'base/package/dist/node-definitions/nodes/n8n-nodes-base'),
  '@n8n/n8n-nodes-langchain': path.join(DEFS, 'lc/package/dist/node-definitions/nodes/n8n-nodes-langchain'),
};

// Our stand-ins for the helpers n8n's schema-validator passes in.
// displayOptions: a setting only applies when its "show" conditions hold and no "hide" condition does.
function displayed(parameters, displayOptions = {}, defaults = {}) {
  const value = (k) => {
    const key = k.replace(/^\//, '');
    return parameters[key] !== undefined ? parameters[key] : defaults[key];
  };
  const matches = (k, allowed) => allowed.some((a) => (a && typeof a === 'object' && a._cnd ? true : a === value(k)));
  const show = displayOptions.show || {};
  const hide = displayOptions.hide || {};
  return Object.entries(show).every(([k, v]) => k.startsWith('@') || matches(k, v))
    && !Object.entries(hide).some(([k, v]) => !k.startsWith('@') && matches(k, v));
}
function resolveSchema({ parameters, schema, required, displayOptions, defaults }) {
  if (!displayOptions || displayed(parameters, displayOptions, defaults)) return required ? schema : schema.optional();
  return z.any().optional();
}
function resolveOneOfSchemas({ parameters, variants }) {
  const hit = variants.find((v) => !v.displayOptions || displayed(parameters, v.displayOptions, v.defaults));
  return hit ? (hit.required ? hit.schema : hit.schema.optional()) : z.any().optional();
}
const instance = z.any().optional();
const expressionSchema = z.string().regex(/^=/, 'expression must start with "="');
const helpers = (parameters) => ({
  parameters, z,
  expressionSchema,
  stringOrExpression: z.string(),
  numberOrExpression: z.union([z.number(), expressionSchema]),
  booleanOrExpression: z.union([z.boolean(), expressionSchema]),
  resourceLocatorValueSchema: z.union([z.object({ __rl: z.literal(true), mode: z.string(), value: z.any(), cachedResultName: z.string().optional(), cachedResultUrl: z.string().optional() }), expressionSchema]),
  resourceMapperValueSchema: z.object({ mappingMode: z.string() }).passthrough(),
  filterValueSchema: z.object({
    options: z.object({}).passthrough().optional(),
    conditions: z.array(z.object({ id: z.string().optional(), leftValue: z.any(), rightValue: z.any(), operator: z.object({ type: z.string(), operation: z.string(), singleValue: z.boolean().optional() }) })),
    combinator: z.enum(['and', 'or']).optional(),
  }),
  assignmentCollectionValueSchema: z.object({ assignments: z.array(z.object({ id: z.string().optional(), name: z.string(), value: z.any(), type: z.string().optional() })) }),
  iDataObjectSchema: z.union([z.record(z.any()), z.string()]),
  resolveSchema, resolveOneOfSchemas,
  toolInstanceSchema: instance, embeddingInstanceSchema: instance, memoryInstanceSchema: instance, rerankerInstanceSchema: instance,
  languageModelInstanceSchema: instance, documentLoaderInstanceSchema: instance, outputParserInstanceSchema: instance,
});

function schemaFile(type, version) {
  const [pkg, short] = [type.slice(0, type.lastIndexOf('.')), type.slice(type.lastIndexOf('.') + 1)];
  // "...Tool" variants (usableAsTool) share the base node's parameters
  const baseShort = short.endsWith('Tool') && !fs.existsSync(path.join(PKG_DIR[pkg], short)) ? short.slice(0, -4) : short;
  const dir = path.join(PKG_DIR[pkg], baseShort);
  const v = 'v' + String(version).replace('.', '');
  for (const f of [path.join(dir, `${v}.schema.js`), path.join(dir, v, 'index.schema.js')]) if (fs.existsSync(f)) return { file: f, tool: baseShort !== short };
  return null;
}

// keys present in `input` but not in `parsed` = unknown parameters
function droppedKeys(input, parsed, prefix = '') {
  const out = [];
  if (!input || typeof input !== 'object' || Array.isArray(input) || !parsed || typeof parsed !== 'object') return out;
  for (const k of Object.keys(input)) {
    if (!(k in parsed)) out.push(prefix + k);
    else out.push(...droppedKeys(input[k], parsed[k], `${prefix}${k}.`));
  }
  return out;
}

const TOOL_ONLY = new Set(['descriptionType', 'toolDescription']);
let problems = 0;
for (const file of (process.env.FILES ? process.env.FILES.split(',') : ['n8n/groww_review_pulse.json', 'n8n/pulse_tools_mcp.json'])) {
  const wf = JSON.parse(fs.readFileSync(path.resolve(ROOT, file), 'utf8'));
  console.log(`\n${file} — ${wf.nodes.length} nodes`);
  for (const n of wf.nodes) {
    if (n.type === 'n8n-nodes-base.stickyNote') continue;
    const found = schemaFile(n.type, n.typeVersion);
    if (!found) { console.log(`  ✗ ${n.name}: no schema for ${n.type} v${n.typeVersion}`); problems++; continue; }
    const params = { ...n.parameters };
    if (found.tool) for (const k of TOOL_ONLY) delete params[k];
    const schema = require(found.file)(helpers(params));
    // AI sub-nodes attached through ai_* connections (model, output parser, tools)
    const subnodes = {};
    const KIND = { ai_languageModel: 'model', ai_outputParser: 'outputParser', ai_tool: 'tools' };
    for (const [from, conns] of Object.entries(wf.connections)) {
      for (const [type, outs] of Object.entries(conns)) {
        if (!KIND[type]) continue;
        for (const c of outs.flat()) if (c.node === n.name) (subnodes[KIND[type]] = subnodes[KIND[type]] || []).push(from);
      }
    }
    for (const k of ['model', 'outputParser']) if (subnodes[k]?.length === 1) subnodes[k] = subnodes[k][0];
    const res = schema.safeParse({ parameters: params, subnodes });
    if (!res.success) {
      problems++;
      console.log(`  ✗ ${n.name} (${n.type} v${n.typeVersion})`);
      for (const iss of res.error.issues.slice(0, 6)) console.log(`      ${iss.path.join('.')}: ${iss.message}`);
      continue;
    }
    const dropped = droppedKeys(params, res.data.parameters || {});
    if (dropped.length) { problems++; console.log(`  ✗ ${n.name}: unknown parameter(s) ${dropped.join(', ')}`); continue; }
    console.log(`  ✓ ${n.name}`);
  }
}
console.log(problems ? `\n${problems} problem(s)` : '\nAll nodes match n8n\'s schemas.');
process.exit(problems ? 1 : 0);
