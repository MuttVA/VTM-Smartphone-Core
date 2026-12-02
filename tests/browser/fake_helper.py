"""The real Scene Scout helper with stand-in photo sources and downloads (no network), for the browser smoke test."""
import os, sys, tempfile, time, json, shutil
from pathlib import Path
os.environ['LOCALAPPDATA'] = tempfile.mkdtemp()
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'vtm-chronicle-scout' / 'helper'))
import scout_server as S
from PIL import Image

def src(name, delay):
    def fn(q, limit):
        time.sleep(delay)
        return [dict(source=name, title=f'{q} {name} {i}', full=f'https://x/{name}/{q}/{i}.jpg', thumb=f'https://x/{name}/{q}/{i}_t.jpg', width=3000, height=1600 + i * 40, page='') for i in range(4)]
    return fn
S.SOURCES = {'wikimedia': src('wikimedia', 0.3), 'openverse': src('openverse', 0.6), 'brave': src('brave', 0.2)}
def fetch(url, **k):
    time.sleep(0.05 + (hash(url) % 7) * 0.03)
    return Image.new('RGB', (480, 256), (hash(url) % 60, 10, 40))
S.fetch_image = fetch
S.higgsfield_bin = lambda: None
def prepare(body):
    time.sleep(0.4)
    return dict(path=f"{body['outDir']}/{body['name'].lower().replace(' ', '-')}.webp", width=3840, height=2160, bytes=1)
S.do_prepare = prepare
def or_run(slug, prompt, images=(), size='2K', key='', base='', **k):
    # 0.9.0: stand-in OpenRouter: only the Forge's key works, and the model, size and key are written into the title for the test
    if key != 'sk-or-forge':
        raise RuntimeError('OpenRouter: the key was refused.')
    return Image.new('RGB', (1920, 1080), (12, 10, 30)), 0.134
S.or_run = or_run
def vision(body):
    cs = body.get('candidates') or []
    return dict(model='gemini-3-flash-preview', service='unorouter.com', cost=0.004, errors=[],
                ratings={c['id']: dict(fit=8 if i % 2 == 0 else 2, why='the right place' if i % 2 == 0 else 'a news still') for i, c in enumerate(cs)})
S.do_vision = vision
S.pick_vision_model = lambda base, key, wanted='': 'gemini-3-flash-preview'   # 0.14.0: the watermark look
S.ask_watermark = lambda img, base, key, model: (False, '', 0.0004)
S.ai_place = lambda query, city, base, key: {"specific": False}   # 0.13.0: no AI or map lookups in the smoke test
S.osm_lookup = lambda name, city: {}
S.do_ai_models = lambda body: dict(service='unorouter.com', models=['gemini-3-pro-image-preview', 'gemini-nano-banana-2.1'], total=40)
# 0.15.0: web pictures (Send to Scout, pages, paste) without the network; the inbox folder in a temp folder
S.fetch_quick = lambda url, referer='': None if 'tiny' in url else Image.new('RGB', (1600, 900), (40, 20, 60))
S.bigger_urls = lambda url: []
S.CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
S.CONFIG_FILE.write_text(json.dumps({'inboxDir': os.path.join(os.environ['LOCALAPPDATA'], 'inbox')}))
srv = S.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), S.Handler)
print('ready', flush=True)
srv.serve_forever()
