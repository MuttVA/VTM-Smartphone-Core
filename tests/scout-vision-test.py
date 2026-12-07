"""Scene Scout 0.11.0: the AI look (a vision model on the Forge's AI service marks search results) and the
broader second search. Stand-in service on this PC. Run: python tests/scout-vision-test.py"""
import io, json, os, sys, tempfile, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
os.environ['LOCALAPPDATA'] = tempfile.mkdtemp()
for v in ('HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'):
    os.environ.pop(v, None)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'vtm-chronicle-scout' / 'helper'))
import scout_server as S
from PIL import Image

CALLS = []


class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def answer(self, code, obj):
        d = json.dumps(obj).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(d))); self.end_headers(); self.wfile.write(d)

    def do_GET(self):
        if self.path.endswith('/models'):
            return self.answer(200, {'data': [{'id': i} for i in ['claude-opus-5-5', 'gemini-3-pro-image-preview', 'gemini-3-flash-preview', 'gemini-3-flash-lite', 'gpt-5']]})
        self.answer(404, {})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        CALLS.append(body)
        parts = body['messages'][0]['content']
        n = sum(1 for p in parts if p['type'] == 'image_url')
        text = 'Sure! ```json\n' + json.dumps({'ratings': [{'n': i, 'fit': 9 if i % 2 else 2, 'why': 'a parking lot' if i % 2 else 'a news still'} for i in range(1, n + 1)]}) + '\n```'
        self.answer(200, {'choices': [{'message': {'content': text}}], 'usage': {'cost': 0.002}})


srv = ThreadingHTTPServer(('127.0.0.1', 0), Fake)
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{srv.server_port}/v1'

names = []
for i in range(25):
    names.append(S.to_cache(Image.new('RGB', (1200, 675), (i * 9, 20, 40)), f't{i}'))
cands = [{'id': f'c{i}', 'thumb': f'/cache/{n}'} for i, n in enumerate(names)]
r = S.do_vision({'orBase': BASE, 'orKey': 'k', 'scene': 'Parking lot outside of Walmart', 'candidates': cands})
assert r['model'] == 'gemini-3-flash-preview', r['model']          # cheap, can see, not an image maker or a lite one
assert len(CALLS) == 3, len(CALLS)                                   # 25 pictures, 10 a look
first = CALLS[0]['messages'][0]['content']
assert 'Parking lot outside of Walmart' in first[0]['text']
assert first[2]['image_url']['url'].startswith('data:image/jpeg;base64,')
assert len(r['ratings']) == 25 and {v['fit'] for v in r['ratings'].values()} == {9, 2}
assert abs(r['cost'] - 0.006) < 1e-9 and r['errors'] == []
# the same look again: remembered, no calls
CALLS.clear()
r2 = S.do_vision({'orBase': BASE, 'orKey': 'k', 'scene': 'Parking lot outside of Walmart', 'candidates': cands})
assert CALLS == [] and r2['ratings'] == r['ratings']
# a chosen model is used as given (matched to the service's own name)
S.do_vision({'orBase': BASE, 'orKey': 'k', 'scene': 'another scene', 'model': 'gpt-5', 'candidates': cands[:2]})
assert CALLS[-1]['model'] == 'gpt-5'
print('vision: ok')

# the broad second search when the exact words find too little
assert S.broad_query('Parking lot outside of Walmart', 'Las Vegas') == 'parking lot night'
assert S.broad_query('an abandoned motel off Boulder Highway', 'Las Vegas') == 'abandoned motel night'
asked = []
def src(q, limit):
    asked.append(q)
    if q == 'parking lot night':
        return [dict(source='wikimedia', title=f'parking lot {i}', full=f'https://x/p{i}.jpg', thumb=f'https://x/p{i}t.jpg', width=3000, height=1600) for i in range(12)]
    return [dict(source='wikimedia', title='Walmart', full='https://x/w.jpg', thumb='https://x/wt.jpg', width=3000, height=1600)]
S.SOURCES = {'wikimedia': src}
S.fetch_image = lambda url, **k: Image.new('RGB', (480, 256), (10, 10, 30))
ev = list(S.search_events({'query': 'Parking lot outside of Walmart', 'city': 'Las Vegas', 'sources': ['wikimedia'], 'limit': 30,
                           'queries': ['Walmart parking lot Las Vegas night', 'Walmart Supercenter Las Vegas night', 'Las Vegas Walmart Nellis night']}))
start = ev[0]
assert 'Parking lot outside of Walmart' in start['queries'], 'the plain subject goes along with the Forge\'s terms'
assert start['queries'][-1] == 'parking lot night' and 'parking lot night' in asked
assert start['total'] == 13, start['total']
print('broad search: ok')
