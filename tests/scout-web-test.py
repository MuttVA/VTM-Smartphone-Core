"""Scene Scout 0.15.0: pictures from anywhere on the web. Full-size addresses (bigger_urls/upsize), whole pages (/page,
/import of a page), the inbox (Send to Scout + the folder), the quality check finding a bigger copy, Mapillary street
photos and /setkey. A stand-in web site on this PC. Run: python tests/scout-web-test.py"""
import io, json, os, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
TMP = tempfile.mkdtemp()
os.environ['LOCALAPPDATA'] = TMP
for v in ('HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'):
    os.environ.pop(v, None)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'vtm-chronicle-scout' / 'helper'))
import scout_server as S
import numpy as np
from PIL import Image

B = S.bigger_urls
assert B('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Fremont.jpg/320px-Fremont.jpg')[0] == 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Fremont.jpg'
assert B('https://site.com/wp-content/uploads/2024/05/strip-1024x683.jpg')[0] == 'https://site.com/wp-content/uploads/2024/05/strip.jpg'
assert B('https://site.com/wp-content/uploads/strip-scaled.jpg')[0] == 'https://site.com/wp-content/uploads/strip.jpg'
assert B('https://cdn.shopify.com/s/files/1/neon_600x.jpg?v=1')[0] == 'https://cdn.shopify.com/s/files/1/neon.jpg?v=1'
assert B('https://res.cloudinary.com/x/image/upload/w_400,h_300,c_fill/v1/motel.jpg')[0] == 'https://res.cloudinary.com/x/image/upload/v1/motel.jpg'
assert B('https://live.staticflickr.com/65535/123_abcdef_m.jpg')[0] == 'https://live.staticflickr.com/65535/123_abcdef_b.jpg'
assert B('https://lh3.googleusercontent.com/p/AF1Qip=w400-h300-k-no')[0] == 'https://lh3.googleusercontent.com/p/AF1Qip=s0'
assert B('https://i.pinimg.com/236x/aa/bb/cc.jpg')[0] == 'https://i.pinimg.com/originals/aa/bb/cc.jpg'
assert B('https://s3-media0.fl.yelpcdn.com/bphoto/XYZ/348s.jpg')[0] == 'https://s3-media0.fl.yelpcdn.com/bphoto/XYZ/o.jpg'
assert B('https://dynamic-media-cdn.tripadvisor.com/media/photo-s/1a/2b/lobby.jpg')[0].endswith('/media/photo-o/1a/2b/lobby.jpg')
assert B('https://m.media-amazon.com/images/I/81abc._SX300_.jpg')[0] == 'https://m.media-amazon.com/images/I/81abc.jpg'
assert B('https://pbs.twimg.com/media/X?format=jpg&name=small')[0] == 'https://pbs.twimg.com/media/X?format=jpg&name=orig'
assert B('https://images.squarespace-cdn.com/a/b.jpg?format=300w')[0].endswith('format=2500w')
imgix = B('https://images.unsplash.com/photo-1?w=400&h=300&fit=crop&q=80')
assert imgix[0] == 'https://images.unsplash.com/photo-1?w=3840&q=80' and imgix[1] == 'https://images.unsplash.com/photo-1', imgix
assert B('https://example.com/plain.jpg') == [], 'no guesses for a plain address'
assert B('https://example.com/a/lobby_thumb.jpg') == ['https://example.com/a/lobby.jpg']
print('bigger addresses: ok')


def pic(w, h, seed=1):
    rng = np.random.default_rng(seed)
    a = np.clip(rng.normal(60, 40, (h, w, 3)), 0, 255).astype(np.uint8)
    b = io.BytesIO()
    Image.fromarray(a).save(b, 'JPEG', quality=80)
    return b.getvalue()


FILES = {
    '/wp-content/uploads/strip-640x360.jpg': pic(640, 360),
    '/wp-content/uploads/strip.jpg': pic(2400, 1350),
    '/gallery/lobby.jpg': pic(1920, 1080, 2),
    '/gallery/lobby_thumb.jpg': pic(300, 169, 2),
    '/img/logo.png': pic(400, 100),
    '/img/portrait.jpg': pic(800, 1200, 3),
    '/img/tiny.jpg': pic(200, 120, 4),
    '/js-gallery/pool.jpg': pic(2000, 1000, 5),
    '/only-small.jpg': pic(900, 500, 6),
}
PAGE = '''<html><head><title>The Spectra Paradise Motel</title>
<meta property="og:image" content="/wp-content/uploads/strip-640x360.jpg"></head><body>
<img src="/gallery/lobby_thumb.jpg" srcset="/gallery/lobby_thumb.jpg 300w, /gallery/lobby.jpg 1920w" alt="Lobby at night">
<img src="/img/logo.png"><img src="/img/portrait.jpg"><img data-src="/img/tiny.jpg">
<script type="application/json">{"photos":["http:\\/\\/HOST\\/js-gallery\\/pool.jpg"]}</script>
</body></html>'''
HITS = []


class Site(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        path = self.path.split('?')[0]
        HITS.append((path, self.headers.get('Referer'), self.headers.get('User-Agent', '')))
        if path in ('/page', '/blocked'):
            if path == '/blocked':
                self.send_response(403); self.end_headers(); return
            d = PAGE.replace('HOST', f'127.0.0.1:{self.server.server_address[1]}').encode()
            self.send_response(200); self.send_header('Content-Type', 'text/html'); self.send_header('Content-Length', str(len(d))); self.end_headers(); self.wfile.write(d)
            return
        if path == '/images':                                  # graph.mapillary.com stand-in
            d = json.dumps({'data': [
                {'id': '1', 'thumb_1024_url': f'{BASE}/gallery/lobby.jpg', 'thumb_2048_url': f'{BASE}/gallery/lobby.jpg', 'captured_at': 1.7e12, 'width': 1920, 'height': 1080, 'creator': {'username': 'walker'}},
                {'id': '2', 'thumb_2048_url': f'{BASE}/x.jpg', 'is_pano': True}]}).encode()
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(d)
            return
        if path in FILES:
            self.send_response(200); self.send_header('Content-Type', 'image/jpeg'); self.end_headers(); self.wfile.write(FILES[path])
            return
        self.send_response(404); self.end_headers()


srv = ThreadingHTTPServer(('127.0.0.1', 0), Site)
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{srv.server_address[1]}'

# a picture comes at the biggest size its site keeps, fetched like a browser on the page would
img, best = S.upsize(f'{BASE}/wp-content/uploads/strip-640x360.jpg', referer=f'{BASE}/page')
assert best == f'{BASE}/wp-content/uploads/strip.jpg' and img.width == 2400, best
assert any(h[1] == f'{BASE}/page' and 'Chrome' in h[2] for h in HITS), 'asks with the page as Referer and a browser name'
print('upsize: ok')

# a whole page: the big, wide pictures, full size, no logo / tall / tiny ones
out = S.do_page({'url': f'{BASE}/page'})
fulls = sorted(c['full'].replace(BASE, '') for c in out['candidates'])
assert fulls == ['/gallery/lobby.jpg', '/js-gallery/pool.jpg', '/wp-content/uploads/strip.jpg'], fulls
assert out['title'] == 'The Spectra Paradise Motel' and out['skipped'] >= 2
lobby = next(c for c in out['candidates'] if c['full'].endswith('lobby.jpg'))
assert lobby['title'] == 'Lobby at night' and lobby['thumb'].startswith('/cache/') and 'from the page' in lobby['tags']
assert (S.CACHE / lobby['thumb'][7:]).exists()
try:
    S.do_page({'url': f'{BASE}/blocked'}); raise AssertionError('blocked page')
except ValueError as e:
    assert 'Send to Scout' in str(e)
print('page: ok')

# pasting a page address into Add does the same; pasting a picture brings the full-size one
got = S.do_import({'url': f'{BASE}/page'})
assert len(got['candidates']) == 3
got = S.do_import({'url': f'{BASE}/wp-content/uploads/strip-640x360.jpg'})
assert got['candidate']['full'].endswith('/strip.jpg') and got['candidate']['width'] == 2400 and 'full size found' in got['candidate']['tags']
print('import: ok')

# the quality check looks for a bigger copy before calling it small
S.QUALITY_MEMO.clear()
q = S.do_quality({'candidate': {'full': f'{BASE}/wp-content/uploads/strip-640x360.jpg'}, 'watermark': False})
assert q['bigger'] and q['bigger']['full'].endswith('/strip.jpg') and q['bigger']['width'] == 2400, q
assert not any(r.startswith('small') for r in q['reasons']), q
q = S.do_quality({'candidate': {'full': f'{BASE}/only-small.jpg'}, 'watermark': False})
assert q['bigger'] is None and q['reasons'][0].startswith('small'), q
print('quality finds bigger: ok')

# the inbox: Send to Scout, and files dropped in the folder (each once)
box = Path(TMP) / 'inbox'
cfg = {'inboxDir': str(box)}
S.CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
S.CONFIG_FILE.write_text(json.dumps(cfg))
first = S.do_inbox('after=0&boot=old')
assert first['candidates'] == [] and first['dir'] == str(box) and box.is_dir()
r = S.do_inbox_add({'page': f'{BASE}/page', 'title': 'Spectra', 'items': [{'url': f'{BASE}/gallery/lobby_thumb.jpg', 'title': 'lobby'}, {'url': f'{BASE}/img/tiny.jpg'}]})
assert r == {'added': 1, 'skipped': 1}, r
Image.open(io.BytesIO(FILES['/js-gallery/pool.jpg'])).save(box / 'my pool.png')
os.utime(box / 'my pool.png', (time.time() - 5, time.time() - 5))
got = S.do_inbox(f'after={first["seq"]}&boot={first["boot"]}')
titles = [c['title'] for c in got['candidates']]
assert titles == ['lobby', 'my pool'], titles
assert got['candidates'][0]['tags'][0] == 'sent' and got['candidates'][1]['tags'][0] == 'inbox'
assert S.do_inbox(f'after={got["seq"]}&boot={got["boot"]}')['candidates'] == [], 'each picture arrives once'
assert len(S.do_inbox('after=0&boot=other')['candidates']) == 2, 'a reloaded panel (new boot) gets what is kept'
r = S.do_inbox_add({'page': f'{BASE}/page', 'items': [], 'whole': True})
assert r['added'] == 3
print('inbox: ok')

# Mapillary street photos of a mapped place; /setkey keeps the key in config.json
S.do_setkey({'name': 'mapillaryKey', 'value': ' MLY|123 '})
assert json.loads(S.CONFIG_FILE.read_text())['mapillaryKey'] == 'MLY|123' and json.loads(S.CONFIG_FILE.read_text())['inboxDir'] == str(box)
try:
    S.do_setkey({'name': 'braveKey', 'value': 'x'}); raise AssertionError('only the Mapillary key')
except ValueError:
    pass
real_get = S.HTTP.get
S.HTTP.get = lambda url, **k: real_get(url.replace('https://graph.mapillary.com', BASE), **k)
street = S.mapillary_near({'name': 'Spectra Paradise Motel', 'lat': 36.1, 'lon': -115.1}, 'Las Vegas')
S.HTTP.get = real_get
assert len(street) == 1 and street[0]['source'] == 'mapillary' and street[0]['license'] == 'CC BY-SA 4.0' and street[0]['credit'] == 'walker'
assert street[0]['title'].startswith('Spectra Paradise Motel street photo'), street[0]['title']
S.do_setkey({'name': 'mapillaryKey', 'value': ''})
assert 'mapillaryKey' not in json.loads(S.CONFIG_FILE.read_text())
# in a search: street photos of a named place come in as "the place", even small, with a Night fix hint
S.find_place = lambda q, city, base='', key='': {'name': 'Spectra Paradise Motel', 'strict': True, 'queries': ['Spectra Paradise Motel'], 'words': [['spectra', 'paradise']], 'lat': 36.1, 'lon': -115.1}
S.SOURCES['wikimedia'] = lambda q, limit, loose=False: []
S.mapillary_near = lambda place, city, limit=12: [dict(source='mapillary', title='Spectra Paradise Motel street photo 2024', full=f'{BASE}/only-small.jpg', thumb=f'{BASE}/only-small.jpg', width=900, height=500, page='', license='CC BY-SA 4.0', credit='walker')]
ev = list(S.search_events({'query': 'Spectra Paradise Motel at 3 AM', 'city': 'Las Vegas', 'sources': ['wikimedia', 'mapillary'], 'fresh': True}))
cards = [e['candidate'] for e in ev if e['type'] == 'card']
assert len(cards) == 1 and cards[0]['tags'][:2] == ['the place', 'street photo'] and 'daytime? Night fix it' in cards[0]['notes'], cards
print('street photos: ok')

# the Send to Scout window is served
assert 'Send to Scene Scout' in S.SEND_PAGE and '/inbox/add' in S.SEND_PAGE
print('scout web: all passed')
