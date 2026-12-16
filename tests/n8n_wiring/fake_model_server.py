"""Fake OpenAI-compatible chat model for the LOCAL wiring test of the orchestrator agent.
It plays the agent: count_themes -> get_fee_pages -> check_draft -> format_final_json_response,
using whatever the real code tools (running inside n8n) return. Never used in the real workflow.
Usage: python3 fake_model_server.py <script.json> [port]"""
import json, re, sys, time
from http.server import BaseHTTPRequestHandler, HTTPServer

SCRIPT = json.load(open(sys.argv[1]))
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8766
LOG = open('/tmp/n8ntest/fake_model.log', 'a')

def tool_results(messages):
    out = {}
    calls = {}
    for m in messages:
        if m.get('role') == 'assistant':
            for c in m.get('tool_calls') or []:
                calls[c['id']] = c['function']['name']
        if m.get('role') == 'tool':
            content = m.get('content')
            if isinstance(content, list):
                content = ''.join(p.get('text', '') for p in content if isinstance(p, dict))
            out.setdefault(calls.get(m.get('tool_call_id'), '?'), []).append(content)
    return out

def next_call(body):
    res = tool_results(body.get('messages', []))
    names = [t['function']['name'] for t in body.get('tools', [])]
    if 'count_themes' not in res:
        return 'count_themes', {'themes': SCRIPT['themes']}
    if 'get_fee_pages' not in res:
        return 'get_fee_pages', {'input': ''}
    counted = json.loads(res['count_themes'][-1])
    mentions = int(re.search(r'— (\d+) reviews', res['get_fee_pages'][-1]).group(1))
    draft = {
        'themes': SCRIPT['themes'], 'fee_confusion': SCRIPT['fee_confusion'],
        'theme_summaries': [{'theme_id': t, 'summary': SCRIPT['summaries'][t]} for t in counted['top3']],
        'key_observation': f'Ease of use is strong, but {mentions} reviews are confused about per-order charges.',
        'action_ideas': SCRIPT['actions'], 'bullets': SCRIPT['bullets'],
    }
    if 'check_draft' not in res or not res['check_draft'][-1].startswith('PASSED'):
        return 'check_draft', draft
    fmt = next((t for t in body.get('tools', []) if t['function']['name'] == 'format_final_json_response'), None)
    props = (fmt or {}).get('function', {}).get('parameters', {}).get('properties', {})
    return 'format_final_json_response', ({'output': draft} if 'output' in props else draft)

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or b'{}')
        name, args = next_call(body)
        LOG.write(f"{time.strftime('%H:%M:%S')} tools={[t['function']['name'] for t in body.get('tools', [])]} -> {name}\n"); LOG.flush()
        call = {'id': f'call_{name}_{int(time.time()*1000)}', 'type': 'function', 'function': {'name': name, 'arguments': json.dumps(args)}}
        if body.get('stream'):
            self.send_response(200); self.send_header('Content-Type', 'text/event-stream'); self.end_headers()
            chunk = {'id': 'x', 'object': 'chat.completion.chunk', 'created': 0, 'model': 'fake', 'choices': [{'index': 0, 'delta': {'role': 'assistant', 'tool_calls': [{'index': 0, **call}]}, 'finish_reason': None}]}
            end = {'id': 'x', 'object': 'chat.completion.chunk', 'created': 0, 'model': 'fake', 'choices': [{'index': 0, 'delta': {}, 'finish_reason': 'tool_calls'}]}
            for c in (chunk, end): self.wfile.write(f'data: {json.dumps(c)}\n\n'.encode())
            self.wfile.write(b'data: [DONE]\n\n'); return
        out = {'id': 'x', 'object': 'chat.completion', 'created': 0, 'model': 'fake',
               'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': None, 'tool_calls': [call]}, 'finish_reason': 'tool_calls'}],
               'usage': {'prompt_tokens': 1, 'completion_tokens': 1, 'total_tokens': 2}}
        data = json.dumps(out).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(data))); self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        data = json.dumps({'object': 'list', 'data': [{'id': 'fake-model', 'object': 'model'}]}).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(data)

HTTPServer(('127.0.0.1', PORT), H).serve_forever()
