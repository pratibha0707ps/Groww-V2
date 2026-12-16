// Runs n8n Code-node files outside n8n, with $input and $('Node name') stubbed.
// The file content is executed exactly as n8n would run it ("Run Once for All Items").
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function parseCSV(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows;
  return body.filter((r) => r.length === header.length).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}

function loadCsvItems(rel = 'data/groww_reviews.csv') {
  return parseCSV(fs.readFileSync(path.join(ROOT, rel), 'utf8')).map((json) => ({ json }));
}

// nodeOutputs: { 'Node name': [ {json}, ... ] }
function runNode(file, inputItems, nodeOutputs = {}) {
  const code = fs.readFileSync(path.join(ROOT, 'n8n/code', file), 'utf8');
  const $input = { all: () => inputItems, first: () => inputItems[0], item: inputItems[0] };
  const $ = (name) => {
    const items = nodeOutputs[name];
    if (!items) throw new Error(`Node "${name}" has no output in this test`);
    return { first: () => items[0], all: () => items, item: items[0] };
  };
  const fn = new Function('$input', '$', `"use strict";\n${code}`);
  const out = fn($input, $);
  if (!Array.isArray(out) || out.some((o) => typeof o !== 'object' || !('json' in o))) {
    throw new Error(`${file} must return an array of {json} items`);
  }
  return out;
}

module.exports = { parseCSV, loadCsvItems, runNode, ROOT };
