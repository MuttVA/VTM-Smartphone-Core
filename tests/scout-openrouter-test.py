"""Scene Scout 0.9.0: Generate / Restyle through OpenRouter, against a stand-in OpenRouter on this PC.
Run: python tests/scout-openrouter-test.py   (needs requests, pillow, numpy)
"""
import base64
import io
import json
import os
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

os.environ['LOCALAPPDATA'] = tempfile.mkdtemp()
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'vtm-chronicle-scout' / 'helper'))
import scout_server as S  # noqa: E402
from PIL import Image  # noqa: E402

SEEN = []
MODE = {'images': 'ok'}  # ok | missing (404, so the helper asks through chat) | broke | poor


def png(w=1376, h=768, color=(20, 18, 40)):
    buf = io.BytesIO()
    Image.new('RGB', (w, h), color).save(buf, 'PNG')
    return base64.b64encode(buf.getvalue()).decode()


class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def answer(self, code, obj):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        SEEN.append((self.path, self.headers.get('Authorization'), body))
        if self.headers.get('Authorization') != 'Bearer sk-or-good':
            return self.answer(401, {'error': {'message': 'No auth credentials found', 'code': 401}})
        if self.path.endswith('/images'):
            if MODE['images'] == 'missing':
                return self.answer(404, {'error': {'message': 'Not Found'}})
            if MODE['images'] == 'poor':
                return self.answer(402, {'error': {'message': 'Insufficient credits'}})
            return self.answer(200, {'created': 1, 'data': [{'b64_json': png(), 'media_type': 'image/png'}], 'usage': {'cost': 0.134}})
        if self.path.endswith('/chat/completions'):
            url = 'data:image/png;base64,' + png(2752, 1536)
            return self.answer(200, {'choices': [{'message': {'role': 'assistant', 'content': '', 'images': [{'type': 'image_url', 'image_url': {'url': url}}]}}], 'usage': {'cost': 0.05}})
        self.answer(404, {})


srv = ThreadingHTTPServer(('127.0.0.1', 0), Fake)
threading.Thread(target=srv.serve_forever, daemon=True).start()
S.OR_URL = f'http://127.0.0.1:{srv.server_port}/api/v1'
REAL_IS_OR = S.is_openrouter
S.is_openrouter = lambda base: base.startswith(S.OR_URL)  # the stand-in plays OpenRouter at this address
S.requests.Session.trust_env = False
os.environ['NO_PROXY'] = '127.0.0.1'
os.environ.pop('HTTPS_PROXY', None); os.environ.pop('HTTP_PROXY', None); os.environ.pop('https_proxy', None); os.environ.pop('http_proxy', None)

# ---- Generate: the Images API, the model, 16:9, the size, the key from the window
out = S.do_generate({'mode': 'new', 'prompt': 'Fremont Street at 3 AM', 'city': 'Las Vegas', 'model': 'or:google/gemini-3-pro-image',
                     'orKey': 'sk-or-good', 'orSize': '4K', 'style': 'Dark.', 'avoid': 'people'})
c = out['candidate']
path, auth, body = SEEN[-1]
assert path == '/api/v1/images', path
assert body['model'] == 'google/gemini-3-pro-image'
assert body['aspect_ratio'] == '16:9' and body['resolution'] == '4K' and body['n'] == 1
assert 'Fremont Street at 3 AM' in body['prompt'] and 'Do not include' in body['prompt']
assert 'input_references' not in body, 'no pictures sent when there are none'
assert c['source'] == 'openrouter' and c['credit'] == 'OpenRouter' and c['cost'] == 0.134
assert c['model'] == 'or:google/gemini-3-pro-image'
assert c['width'] == 1376 and c['full'].startswith('cache:')
print('generate via the Images API: ok')

# ---- Restyle: the photo goes along as the first reference, as a data: URL
src = Image.new('RGB', (5000, 2800), (200, 200, 220))
name = S.to_cache(src, 'test')
out = S.do_generate({'mode': 'restyle', 'prompt': 'at 3 AM', 'model': 'or:google/gemini-nano-banana-2.1', 'orKey': 'sk-or-good',
                     'candidate': {'full': f'cache:{name}', 'title': 'Daytime street'}})
path, auth, body = SEEN[-1]
refs = body['input_references']
assert len(refs) == 1 and refs[0]['type'] == 'image_url' and refs[0]['image_url']['url'].startswith('data:image/jpeg;base64,')
small = Image.open(io.BytesIO(base64.b64decode(refs[0]['image_url']['url'].split(',', 1)[1])))
assert max(small.size) <= 3072, 'big photos are shrunk before sending'
assert body['resolution'] == '2K', 'size defaults to 2K'
assert body['prompt'].startswith('Re-photograph the place in the first image')
assert out['candidate']['title'] == 'Daytime street (restyled)'
print('restyle sends the photo: ok')

# ---- 0.12.0 Night fix: a portrait photo is widened to 16:9, made night, the house style goes along
tall = S.to_cache(Image.new('RGB', (800, 1200), (200, 200, 220)), 'test')
out = S.do_generate({'mode': 'fixup', 'prompt': '', 'model': 'or:google/gemini-nano-banana-2.1', 'orKey': 'sk-or-good',
                     'style': 'Gritty neon noir.', 'avoid': 'people, logos',
                     'candidate': {'id': 'abc', 'full': f'cache:{tall}', 'title': 'Old motel (restyled)'}})
body = SEEN[-1][2]
assert len(body['input_references']) == 1 and body['aspect_ratio'] == '16:9'
assert 'extend the scene past its left and right edges' in body['prompt'] and '3 AM' in body['prompt']
assert 'Gritty neon noir.' in body['prompt'] and 'people' in body['prompt']
assert out['candidate']['title'] == 'Old motel (fixed up)' and out['candidate']['from'] == 'abc' and out['candidate']['scene'] == ''
print('night fix: ok')

# ---- 0.12.0 Revise: only the change, no house style, the same place
out = S.do_generate({'mode': 'revise', 'change': 'add rain', 'model': 'or:google/gemini-nano-banana-2.1', 'orKey': 'sk-or-good',
                     'style': 'Gritty neon noir.', 'refs': [{'full': f'cache:{tall}'}],
                     'candidate': {'id': 'abc', 'full': f'cache:{name}', 'title': 'Daytime street (fixed up)'}})
body = SEEN[-1][2]
assert body['prompt'].startswith('Edit the first image: add rain. Change only that.')
assert 'Gritty' not in body['prompt'] and len(body['input_references']) == 1, 'no style, no match-look pictures'
assert 'Keep the same 16:9 framing' in body['prompt']
assert out['candidate']['title'] == 'Daytime street (revised)'
try:
    S.do_generate({'mode': 'revise', 'change': ' ', 'model': 'or:x', 'orKey': 'sk-or-good', 'candidate': {'full': f'cache:{name}'}})
    raise AssertionError('an empty change should be refused')
except ValueError:
    pass
print('revise: ok')

# ---- 0.13.0 Touch up: the same picture, its own shape, sharper; a small change only when asked
four3 = S.to_cache(Image.new('RGB', (1024, 768), (200, 200, 220)), 'test')
out = S.do_generate({'mode': 'touchup', 'model': 'or:google/gemini-nano-banana-2.1', 'orKey': 'sk-or-good', 'style': 'Gritty neon noir.',
                     'refs': [{'full': f'cache:{tall}'}], 'candidate': {'id': 'q', 'full': f'cache:{four3}', 'title': 'Old diner (touched up)'}})
body = SEEN[-1][2]
assert body['aspect_ratio'] == '4:3', 'keeps its own shape'
assert 'exactly the same picture' in body['prompt'] and 'Change nothing else' in body['prompt'] and 'Gritty' not in body['prompt']
assert len(body['input_references']) == 1 and out['candidate']['title'] == 'Old diner (touched up)' and out['candidate']['aspect'] == '4:3'
S.do_generate({'mode': 'touchup', 'change': 'fix the broken sign', 'model': 'or:google/gemini-nano-banana-2.1', 'orKey': 'sk-or-good',
               'candidate': {'id': 'q', 'full': f'cache:{name}', 'title': 'x'}})
assert 'The only change: fix the broken sign.' in SEEN[-1][2]['prompt'] and SEEN[-1][2]['aspect_ratio'] == '16:9'
assert S.nearest_ratio(800, 1200) == '2:3' and S.nearest_ratio(2560, 1080) == '21:9'
print('touch up: ok')

# ---- An OpenRouter without the Images API: asked through chat instead
MODE['images'] = 'missing'
out = S.do_generate({'mode': 'new', 'prompt': 'a motel', 'model': 'or:google/gemini-3.1-flash-image', 'orKey': 'sk-or-good'})
path, auth, body = SEEN[-1]
assert path == '/api/v1/chat/completions'
assert body['modalities'] == ['image', 'text'] and body['image_config'] == {'aspect_ratio': '16:9', 'image_size': '2K'}
assert out['candidate']['width'] == 2752 and out['candidate']['cost'] == 0.05
print('chat fallback: ok')
MODE['images'] = 'ok'

# ---- Errors say what to do
for key, mode, want in [('sk-or-bad', 'ok', 'key was refused'), ('sk-or-good', 'poor', 'not enough credit'), ('', 'ok', 'No OpenRouter key')]:
    MODE['images'] = mode
    try:
        S.do_generate({'mode': 'new', 'prompt': 'x', 'model': 'or:google/gemini-3-pro-image', 'orKey': key})
        raise AssertionError('should have failed')
    except RuntimeError as e:
        assert want in str(e), str(e)
MODE['images'] = 'ok'
print('errors: ok')

# ---- The key from config.json when the window sends none; health says so
S.CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
S.CONFIG_FILE.write_text(json.dumps({'openrouterKey': 'sk-or-good'}))
S.do_generate({'mode': 'new', 'prompt': 'x', 'model': 'or:google/gemini-3-pro-image'})
assert SEEN[-1][1] == 'Bearer sk-or-good'
S.higgsfield_bin = lambda: None
assert S.do_health()['openrouter'] is True
print('config key + health: ok')

# ---- 0.9.1: the Forge's own proxy (any OpenAI-style service): chat first, its own model names, pictures inside the text
PROXY = f'http://127.0.0.1:{srv.server_port}/proxy/v1'
assert REAL_IS_OR('https://openrouter.ai/api/v1') and not REAL_IS_OR(PROXY)
MODELS = {'list': ['gpt-5', 'gemini-3-pro-image-preview', 'gemini-nano-banana-2.1', 'claude-opus-5-5']}
Fake.do_GET = lambda self: self.answer(200, {'data': [{'id': i} for i in MODELS['list']]}) if self.path.endswith('/models') else self.answer(404, {})
out = S.do_generate({'mode': 'new', 'prompt': 'x', 'model': 'or:google/gemini-3-pro-image', 'orKey': 'sk-or-good', 'orBase': PROXY + '/chat/completions'})
path, auth, body = SEEN[-1]
assert path == '/proxy/v1/chat/completions', path
assert body['model'] == 'gemini-3-pro-image-preview', 'the OpenRouter name is matched to the proxy\'s own'
assert out['candidate']['credit'] == '127.0.0.1' and out['candidate']['cost'] == 0.05
assert S.do_ai_models({'orBase': PROXY, 'orKey': 'sk-or-good'})['models'] == ['gemini-3-pro-image-preview', 'gemini-nano-banana-2.1']
# a picture inside the answer text (markdown data URL), the way many Gemini proxies send it
pic = S.chat_pictures({'content': 'Here you go ![img](data:image/png;base64,' + png(64, 36) + ')'})
assert len(pic) == 1 and S.or_image_from(pic[0]).size == (64, 36)
assert S.chat_pictures({'content': 'no picture, sorry'}) == []
# 0.9.4: a Gemini model is asked through Gemini's own API at <root>/v1beta first (the size arrives there)
NOCHAT = {'on': True}
orig_post = Fake.do_POST
def post(self):
    if NOCHAT['on'] and '/proxy/' in self.path and self.path.endswith('/chat/completions'):
        self.rfile.read(int(self.headers['Content-Length']))
        return self.answer(200, {'choices': [{'message': {'content': 'I cannot draw.'}}]})
    if self.path.startswith('/proxy/v1beta/models/'):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        SEEN.append((self.path, self.headers.get('x-goog-api-key'), body))
        return self.answer(200, {'candidates': [{'content': {'parts': [{'text': 'here'}, {'inlineData': {'mimeType': 'image/png', 'data': png(320, 180)}}]}}]})
    return orig_post(self)
Fake.do_POST = post
out = S.do_generate({'mode': 'new', 'prompt': 'x', 'model': 'or:google/gemini-nano-banana-2.1', 'orKey': 'sk-or-good', 'orBase': PROXY})
path, gkey, body = SEEN[-1]
assert path == '/proxy/v1beta/models/gemini-nano-banana-2.1:generateContent', path
assert gkey == 'sk-or-good' and body['generationConfig']['imageConfig'] == {'aspectRatio': '16:9', 'imageSize': '2K'}
assert out['candidate']['width'] == 320
assert body['generationConfig']['thinkingConfig'] == {'thinkingLevel': 'high'}, 'Nano Banana 2.1 thinks hard'
NOCHAT['on'] = False
# a proxy that refuses the thinking setting: asked again without it
REFUSE = {'n': 0}
orig2 = Fake.do_POST
def post2(self):
    if self.path.startswith('/proxy/v1beta/'):   # this proxy has no Gemini API: chat it is
        self.rfile.read(int(self.headers['Content-Length']))
        return self.answer(404, {'error': {'message': 'Not Found'}})
    if '/proxy/' in self.path and self.path.endswith('/chat/completions'):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        SEEN.append((self.path, None, body))
        if 'reasoning' in body:
            REFUSE['n'] += 1
            return self.answer(400, {'error': {'message': 'Unknown field: reasoning'}})
        return self.answer(200, {'choices': [{'message': {'images': [{'image_url': {'url': 'data:image/png;base64,' + png(200, 112)}}]}}]})
    return orig2(self)
Fake.do_POST = post2
out = S.do_generate({'mode': 'new', 'prompt': 'x', 'model': 'or:google/gemini-nano-banana-2.1', 'orKey': 'sk-or-good', 'orBase': PROXY})
assert REFUSE['n'] == 1 and 'reasoning' not in SEEN[-1][2] and out['candidate']['width'] == 200
assert SEEN[-1][2]['extra_body'] == {'google': {'image_config': {'aspect_ratio': '16:9', 'image_size': '2K'}}}, 'the size also goes the way Google\'s OpenAI form reads it'
S.do_generate({'mode': 'new', 'prompt': 'x', 'model': 'or:google/gemini-3-pro-image', 'orKey': 'sk-or-good', 'orBase': PROXY})
assert 'reasoning' not in SEEN[-1][2], 'Pro thinks by itself: nothing extra sent'
Fake.do_POST = orig2
print('proxy: ok')

# ---- 0.18.0: a real photo of the place leads a new picture; style refs follow; the card says so; NB3 thinks
place = S.to_cache(Image.new('RGB', (1600, 900), (90, 80, 70)), 'web')
look = S.to_cache(Image.new('RGB', (1600, 900), (10, 10, 30)), 'web')
out = S.do_generate({'mode': 'new', 'prompt': 'The Golden Gate Hotel at 3 AM', 'model': 'or:google/gemini-nano-banana-3', 'orKey': 'sk-or-good',
                     'placeRef': {'full': f'cache:{place}'}, 'refs': [{'full': f'cache:{look}'}]})
path, auth, body = SEEN[-1]
assert len(body['input_references']) == 2, 'the place photo and the style picture both go'
assert 'The first image is a real photograph of this place' in body['prompt'] and 'image after it set only the colour grade' in body['prompt']
assert 'only as a style guide' not in body['prompt']
assert out['candidate']['guide'] is True
assert S.DEFAULT_STYLE.startswith('A real night photograph') and 'grain' in S.DEFAULT_STYLE
out = S.do_generate({'mode': 'new', 'prompt': 'x', 'model': 'or:google/gemini-nano-banana-3', 'orKey': 'sk-or-good'})
assert 'guide' not in out['candidate'] and 'input_references' not in SEEN[-1][2]
print('place guide: ok')

# ---- Higgsfield models still go to Higgsfield
called = []
S.hf_run = lambda model, **k: called.append(model) or {'result_url': 'cache:' + name}
S.fetch_image_orig = S.fetch_image
S.do_generate({'mode': 'new', 'prompt': 'x', 'model': 'nano_banana_pro'})
assert called == ['nano_banana_pro']
print('Higgsfield untouched: ok')
print('scout openrouter: all passed')
