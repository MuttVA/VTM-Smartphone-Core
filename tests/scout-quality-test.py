"""Scene Scout 0.14.0: the quality check before Save (helper /quality): small, blurry, watermarked.
Stand-in vision service on this PC. Run: python tests/scout-quality-test.py"""
import json, os, sys, tempfile, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
os.environ['LOCALAPPDATA'] = tempfile.mkdtemp()
for v in ('HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'):
    os.environ.pop(v, None)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'vtm-chronicle-scout' / 'helper'))
import scout_server as S
import numpy as np
from PIL import Image, ImageFilter

ASKED = []


class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def answer(self, code, obj):
        d = json.dumps(obj).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(d))); self.end_headers(); self.wfile.write(d)

    def do_GET(self):
        if self.path.endswith('/models'):
            return self.answer(200, {'data': [{'id': i} for i in ['gemini-3-pro-image-preview', 'gemini-3-flash-preview']]})
        self.answer(404, {})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        ASKED.append(body['model'])
        self.answer(200, {'choices': [{'message': {'content': '```json\n{"watermark": true, "why": "stock stamp in the corner"}\n```'}}],
                          'usage': {'cost': 0.0004}})


srv = ThreadingHTTPServer(('127.0.0.1', 0), Fake)
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{srv.server_address[1]}/v1'


def detailed(w, h, seed=1):
    """A busy, sharp night picture: dark, with crisp lit windows and edges at every scale."""
    rng = np.random.default_rng(seed)
    a = np.zeros((h, w, 3), np.float32) + 20
    for _ in range(int(w * h / 900)):
        x, y = rng.integers(0, w - 8), rng.integers(0, h - 8)
        sw, sh = rng.integers(2, 9), rng.integers(2, 9)
        a[y:y + sh, x:x + sw] = rng.integers(60, 255, 3)
    a += rng.normal(0, 6, a.shape)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def cand(img, name, **kw):
    img.save(S.CACHE / f'{name}.png')
    return dict(full=f'cache:{name}.png', **kw)


sharp = cand(detailed(2400, 1350), 'sharp')
small = cand(detailed(800, 450), 'small')
soft = cand(detailed(800, 450, 2).resize((2400, 1350), Image.BICUBIC), 'soft')   # blown up 3x
blurred = cand(detailed(2400, 1350, 3).filter(ImageFilter.GaussianBlur(3)), 'blurred')

q = S.do_quality({'candidate': sharp, 'watermark': False})
assert q['needs'] is False and q['reasons'] == [] and q['cropW'] == 2400, q
q = S.do_quality({'candidate': small, 'watermark': False})
assert q['reasons'] == ['small (800×450)'], q
q = S.do_quality({'candidate': soft, 'watermark': False})
assert 'blurry' in q['reasons'], q
q = S.do_quality({'candidate': blurred, 'watermark': False})
assert 'blurry' in q['reasons'], q
q = S.do_quality({'candidate': sharp, 'watermark': False, 'upTo': '4K'})
assert q['reasons'] == ['small (2400×1350)'], q
print('size and blur: ok')

# a stock-photo site counts as watermarked without asking anyone
q = S.do_quality({'candidate': dict(sharp, page='https://www.shutterstock.com/image-photo/x'), 'watermark': False})
assert q['reasons'] == ['watermark'] and q['why'] == 'from a stock-photo site' and not ASKED, q
# the vision model is asked (a cheap one it picks), once; the answer is remembered
q = S.do_quality({'candidate': dict(sharp, full=sharp['full']), 'orBase': BASE, 'orKey': 'k'})
assert q['reasons'] == ['watermark'] and q['why'] == 'stock stamp in the corner' and q['cost'] == 0.0004, q
assert ASKED == ['gemini-3-flash-preview'], ASKED
S.do_quality({'candidate': sharp, 'orBase': BASE, 'orKey': 'k'})
assert len(ASKED) == 1, 'a second check of the same picture is free'
print('watermark: ok')

# Touch up, quality check and Save fetch the same picture once
calls = []
real = S.fetch_image
S.fetch_image = lambda url, *a, **k: (calls.append(url), real(url, *a, **k))[1]
S.FULL_MEMO.clear()
S.fetch_full(small['full']); S.fetch_full(small['full'])
assert calls == [small['full']], calls
S.fetch_image = real
print('scout quality: all passed')
