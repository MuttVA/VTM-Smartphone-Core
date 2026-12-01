"""
VtM Chronicle Suite — Scene Scout helper.

A small local server the Foundry panel talks to. Foundry runs in a browser, so it
can't search other sites, resize big photos, or run the Higgsfield CLI. This does.

    python scout_server.py            (or double-click "Start Scene Scout.bat")

Listens on http://127.0.0.1:30777 only (never on the network).

Endpoints (all JSON):
  GET  /health                     -> {ok, higgsfield, credits, dataRoot}
  POST /search   {query, city, sources, limit, stream?, fresh?, avoid?}
                 -> {candidates:[...]}, or with stream: one JSON event per line (start, card..., done)
  POST /prepare  {candidate, outDir, name, focusX, focusY, upscale, widen}
                                                           -> {path, width, height, bytes}
  POST /generate {mode:'new'|'restyle'|'fixup'|'revise', prompt, change? (revise), candidate?, model? ('or:<slug>' = OpenRouter), orKey?, orSize?, style?, avoid?}
                                                           -> {candidate}
  GET  /cache/<file>               -> a generated image (for thumbnails)
"""

import base64
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import queue
import threading
import time
import traceback
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlparse, unquote

import requests
from PIL import Image, ImageFilter, ImageOps
import numpy as np

Image.MAX_IMAGE_PIXELS = 400_000_000

PORT = int(os.environ.get('SCOUT_PORT', '30777'))
HERE = Path(__file__).resolve().parent
# helper/ -> vtm-chronicle-scout/ -> modules/ -> Data/
DATA_ROOT = Path(os.environ.get('FOUNDRY_DATA', HERE.parent.parent.parent)).resolve()
CACHE = Path(os.environ.get('LOCALAPPDATA', tempfile.gettempdir())) / 'VtmSceneScout' / 'cache'
CACHE.mkdir(parents=True, exist_ok=True)
CONFIG_FILE = Path(os.environ.get('LOCALAPPDATA', tempfile.gettempdir())) / 'VtmSceneScout' / 'config.json'

TARGET_W, TARGET_H = 3840, 2160
UA = {'User-Agent': 'VtmSceneScout/0.1 (Foundry VTT module vtm-chronicle-scout; single-user, low-volume)'}
HTTP = requests.Session()
HTTP.headers.update(UA)


def load_config():
    try:
        return json.loads(CONFIG_FILE.read_text('utf-8'))
    except Exception:
        return {}


def higgsfield_bin():
    return shutil.which('higgsfield') or shutil.which('higgsfield.exe')


# ----------------------------------------------------------------------------
# Search sources
# ----------------------------------------------------------------------------

def search_wikimedia(q, limit):
    r = HTTP.get('https://commons.wikimedia.org/w/api.php', timeout=20, params=dict(
        action='query', format='json', generator='search',
        gsrsearch=f'{q} filetype:bitmap', gsrnamespace=6, gsrlimit=min(50, limit * 2),
        prop='imageinfo', iiprop='url|size|extmetadata', iiurlwidth=500))
    r.raise_for_status()
    pages = (r.json().get('query') or {}).get('pages') or {}
    out = []
    for p in sorted(pages.values(), key=lambda p: p.get('index', 0)):
        ii = (p.get('imageinfo') or [{}])[0]
        if not ii.get('url'):
            continue
        meta = ii.get('extmetadata') or {}
        thumb = ii.get('thumburl') or ii['url']
        full = ii['url']
        # Wikimedia throttles bots that pull originals; it asks for its standard
        # thumbnail sizes instead. 3840 px is one, and it's all a 4K scene needs.
        if ii.get('width', 0) > 3840 and re.search(r'/\d+px-', thumb):
            full = re.sub(r'/\d+px-', '/3840px-', thumb)
        out.append(dict(
            source='wikimedia', title=p['title'].removeprefix('File:').rsplit('.', 1)[0],
            full=full, thumb=thumb, original=ii['url'],
            width=ii.get('width', 0), height=ii.get('height', 0),
            page=ii.get('descriptionurl', ''),
            license=re.sub('<[^>]+>', '', (meta.get('LicenseShortName') or {}).get('value', '')),
            credit=re.sub('<[^>]+>', '', (meta.get('Artist') or {}).get('value', ''))[:80]))
    return out


def search_openverse(q, limit):
    r = HTTP.get('https://api.openverse.org/v1/images/', timeout=20, params=dict(
        q=q, aspect_ratio='wide', size='large', page_size=min(20, limit * 2)))
    r.raise_for_status()
    out = []
    for x in r.json().get('results', []):
        out.append(dict(
            source='openverse', title=x.get('title') or 'Untitled',
            full=x['url'], thumb=x.get('thumbnail') or x['url'],
            width=x.get('width') or 0, height=x.get('height') or 0,
            page=x.get('foreign_landing_url', ''), license=(x.get('license') or '').upper(),
            credit=(x.get('creator') or '')[:80]))
    return out


def search_pexels(q, limit):
    key = load_config().get('pexelsKey')
    if not key:
        return []
    r = HTTP.get('https://api.pexels.com/v1/search', timeout=20, headers={'Authorization': key},
                 params=dict(query=q, orientation='landscape', size='large', per_page=min(40, limit * 2)))
    r.raise_for_status()
    out = []
    for x in r.json().get('photos', []):
        out.append(dict(
            source='pexels', title=x.get('alt') or 'Pexels photo',
            full=x['src']['original'], thumb=x['src'].get('large') or x['src']['medium'],
            width=x.get('width', 0), height=x.get('height', 0), page=x.get('url', ''),
            license='Pexels', credit=(x.get('photographer') or '')[:80]))
    return out


def search_unsplash(q, limit):
    key = load_config().get('unsplashKey')
    if not key:
        return []
    r = HTTP.get('https://api.unsplash.com/search/photos', timeout=20,
                 headers={'Authorization': f'Client-ID {key}', 'Accept-Version': 'v1'},
                 params=dict(query=q, orientation='landscape', per_page=min(30, limit * 2)))
    r.raise_for_status()
    out = []
    for x in r.json().get('results', []):
        u = x.get('urls') or {}
        out.append(dict(
            source='unsplash', title=x.get('alt_description') or x.get('description') or 'Unsplash photo',
            # raw is imgix: ask for 3840 px wide instead of a 30 MB original
            full=(u['raw'] + ('&' if '?' in u['raw'] else '?') + 'w=3840&q=90&fm=jpg') if u.get('raw') and (x.get('width') or 0) > 3840 else (u.get('raw') or u.get('full')),
            thumb=u.get('regular') or u.get('small'),
            width=x.get('width', 0), height=x.get('height', 0),
            page=(x.get('links') or {}).get('html', ''), license='Unsplash',
            credit=((x.get('user') or {}).get('name') or '')[:80],
            download_location=(x.get('links') or {}).get('download_location')))
    return out


def search_flickr(q, limit):
    key = load_config().get('flickrKey')
    if not key:
        return []
    r = HTTP.get('https://www.flickr.com/services/rest/', timeout=20, params=dict(
        method='flickr.photos.search', api_key=key, text=q, sort='relevance', media='photos',
        content_type=1, per_page=min(50, limit * 2), format='json', nojsoncallback=1,
        extras='url_o,url_k,url_h,url_l,url_z,owner_name,license'))
    r.raise_for_status()
    data = r.json()
    if data.get('stat') != 'ok':
        raise RuntimeError(data.get('message') or 'Flickr error')
    out = []
    for x in (data.get('photos') or {}).get('photo', []):
        best = next((s for s in ('o', 'k', 'h', 'l') if x.get(f'url_{s}')), None)
        if not best:
            continue
        out.append(dict(
            source='flickr', title=x.get('title') or 'Flickr photo',
            full=x[f'url_{best}'], thumb=x.get('url_z') or x.get('url_l') or x[f'url_{best}'],
            width=int(x.get(f'width_{best}') or 0), height=int(x.get(f'height_{best}') or 0),
            page=f"https://www.flickr.com/photos/{x.get('owner')}/{x.get('id')}",
            license=f"Flickr licence {x.get('license')}", credit=(x.get('ownername') or '')[:80]))
    return out


_brave_last = 0.0
# Stock-photo sites only expose small watermarked previews; skip them
STOCK = ('istockphoto', 'gettyimages', 'shutterstock', 'dreamstime', 'alamy', '123rf', 'depositphotos',
         'stock.adobe', 'adobestock', 'pinterest', 'etsy', 'vecteezy', 'freepik', 'agefotostock', 'pond5')
# News and social sites: TV stills with captions, people and police tape, never a clean backdrop (0.10.2)
NEWS = ('news', 'ktnv', 'fox5vegas', 'kvvu', 'klas', 'reviewjournal', 'lasvegassun', 'kolotv', 'cnn.', 'nypost', 'dailymail',
        'apnews', 'reuters', 'usatoday', 'arcpublishing', 'gannett', 'nexstar', 'graydc', 'scrippsdigital', 'brightspotcdn',
        'youtube', 'ytimg', 'tiktok', 'facebook', 'fbcdn', 'instagram', 'twimg', 'twitter', 'reddit', 'redd.it', 'patch.com')
NEWS_TITLE = re.compile(r'\b(breaking|shooting|shots fired|killed|stabbing|arrest(ed)?|police (say|said|investigat\w*)|'
                        r'suspect|crash|fire crews?|briefing|covid|vigil|lawsuit|news|reports?|watch:|video:|live:)\b', re.I)
STOCK_EXCLUDE = ' '.join(f'-site:{d}' for d in ('istockphoto.com', 'gettyimages.com', 'shutterstock.com',
                                                 'dreamstime.com', 'stock.adobe.com', 'alamy.com', 'pinterest.com'))


def search_brave(q, limit):
    """Whole-web image search through Brave's official Search API (free monthly credit)."""
    key = load_config().get('braveKey')
    if not key:
        return []
    global _brave_last
    wait = 1.1 - (time.time() - _brave_last)      # free plan: 1 request per second
    if wait > 0:
        time.sleep(wait)
    _brave_last = time.time()
    r = HTTP.get('https://api.search.brave.com/res/v1/images/search', timeout=20,
                 headers={'X-Subscription-Token': key, 'Accept': 'application/json'},
                 params=dict(q=f'{q} 4k {STOCK_EXCLUDE}', count=100, safesearch='off'))   # one request, as many results as allowed
    r.raise_for_status()
    out = []
    for x in r.json().get('results', []):
        props = x.get('properties') or {}
        th = x.get('thumbnail') or {}
        full = props.get('url') or x.get('url')
        if not full:
            continue
        where = f"{x.get('source', '')} {full} {x.get('url', '')}".lower()
        if any(k in where for k in STOCK) or any(k in where for k in NEWS):
            continue
        if NEWS_TITLE.search(x.get('title') or ''):
            continue                         # a news story's photo: people, captions, crime scenes
        if not (props.get('width') and props.get('height')):
            continue                         # no size given: almost always a small article or video thumbnail
        out.append(dict(
            source='web', title=x.get('title') or x.get('source') or 'Web image',
            full=full, thumb=th.get('src') or full,
            width=int(props.get('width') or 0), height=int(props.get('height') or 0),
            page=x.get('url', ''), license='', credit=(x.get('source') or '')[:80]))
    return out


SOURCES = {'brave': search_brave, 'wikimedia': search_wikimedia, 'openverse': search_openverse,
           'pexels': search_pexels, 'unsplash': search_unsplash, 'flickr': search_flickr}
PAID_ONE_QUERY = {'brave'}
KEYED = {'brave': 'braveKey', 'pexels': 'pexelsKey', 'unsplash': 'unsplashKey', 'flickr': 'flickrKey'}

TIME_WORDS = re.compile(r'\b(at\s+)?(\d{1,2}(:\d\d)?\s*(am|pm|a\.m\.|p\.m\.)|midnight|noon|morning|afternoon|dawn|dusk|tonight|late at night)\b', re.I)


def subject_of(query):
    """'Fremont Street at 3 AM' -> 'Fremont Street'"""
    base = TIME_WORDS.sub(' ', query)
    return re.sub(r'\s+', ' ', base).strip(' ,.-') or query


def build_queries(query, city):
    """
    'police station' -> ['police station Las Vegas', 'police station', 'police station night']
    The subject leads; "night" is only one variant, because adding it to every query buried the
    subject (a search for a police station came back as generic neon streets).
    """
    base = subject_of(query)
    has_city = city and city.lower() in base.lower()
    nightish = re.search(r'\b(night|neon|dark|evening)\b', base, re.I)
    qs = [base if has_city or not city else f'{base} {city}', base]
    if not nightish:
        qs.append(f'{base} night')
    seen, out = set(), []
    for q in qs:
        k = q.lower()
        if k not in seen:
            seen.add(k)
            out.append(q)
    return out


STOPWORDS = set('a an the at in on of and or to for with by near from inside outside interior exterior '
                'around into over under its his her their our my your this that some off behind beside next across along'.split())


def broad_query(query, city):
    """The plain kind of place, for when the exact words find too little: 'Parking lot outside of Walmart' -> 'parking lot night'.
    Names (capitalised words after the first) and the city are left out."""
    words = re.findall(r"[A-Za-z0-9']+", subject_of(query))
    city_words = set(re.findall(r'[a-z0-9]+', (city or '').lower()))
    keep = [w for i, w in enumerate(words) if w.lower() not in STOPWORDS and w.lower() not in city_words
            and len(w) > 1 and not (i > 0 and w[0].isupper())]
    if not keep:
        return ''
    return ' '.join(keep[:4]).lower() + ('' if re.search(r'\b(night|neon|dark)\b', ' '.join(keep), re.I) else ' night')


def subject_words(query, city):
    city_words = set(re.findall(r'[a-z0-9]+', (city or '').lower()))
    words = re.findall(r'[a-z0-9]+', subject_of(query).lower())
    return [w for w in words if w not in STOPWORDS and w not in city_words and len(w) > 1]


def relevance(c, words):
    """Share of the subject's words that appear in the image's title, page or file name (0..1)."""
    if not words:
        return 1.0
    hay = ' '.join(str(c.get(k) or '') for k in ('title', 'page', 'full', 'credit')).lower()
    hay = re.sub(r'[^a-z0-9]+', ' ', hay)
    hit = 0
    for w in words:
        stem = w[:-1] if len(w) > 4 and w.endswith('s') else w
        if re.search(rf'\b{re.escape(stem)}', hay):
            hit += 1
    return hit / len(words)


# ----------------------------------------------------------------------------
# Image helpers
# ----------------------------------------------------------------------------

def fetch_image(url, max_bytes=80_000_000, tries=4):
    """Download an image (http(s) URL or one of our /cache files) into a PIL Image."""
    if url.startswith('cache:'):
        p = (CACHE / Path(url[6:]).name)
        return Image.open(p).convert('RGB')
    if not url.startswith(('http://', 'https://')):
        raise ValueError('Only web images can be fetched.')
    for attempt in range(tries):
        r = HTTP.get(url, timeout=60 if tries > 1 else 20, stream=True)
        if r.status_code not in (429, 503) or attempt == tries - 1:
            break
        # Wikimedia and others throttle bursts; wait and try again
        try:
            wait = min(15, float(r.headers.get('Retry-After') or 0)) or 3 * (attempt + 1)
        except ValueError:
            wait = 3 * (attempt + 1)
        r.close()
        time.sleep(wait)
    r.raise_for_status()
    buf = io.BytesIO()
    for chunk in r.iter_content(1 << 16):
        buf.write(chunk)
        if buf.tell() > max_bytes:
            raise ValueError('Image is larger than 80 MB.')
    img = Image.open(io.BytesIO(buf.getvalue()))
    img = ImageOps.exif_transpose(img)
    if img.mode in ('P', 'LA') or 'transparency' in img.info:
        img = img.convert('RGBA')
    return img.convert('RGB')


def luminance(arr):
    return (0.2126 * arr[..., 0] + 0.7152 * arr[..., 1] + 0.0722 * arr[..., 2]) / 255.0


def score_image(img, width, height, size_known=True):
    """
    Heuristic VtM-fit score, 0-100. GUESS-WEIGHTED: tuned by eye, not trained.
    Looks for: dark overall, a night (not blue/white) sky, pools of neon/sodium light,
    good contrast, enough pixels for 4K, and an aspect that crops to 16:9 without losing much.
    """
    small = img.copy()
    small.thumbnail((320, 320))
    a = np.asarray(small, dtype=np.float32)
    L = luminance(a)
    mean_l = float(L.mean())
    contrast = float(L.std())
    mx = a.max(axis=2) / 255.0
    mn = a.min(axis=2) / 255.0
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    lights = float(((mx > 0.7) & (sat > 0.3)).mean())       # neon, signage, sodium lamps
    top = a[: max(1, a.shape[0] // 5)]
    top_l = float(luminance(top).mean())
    top_blue = float((top[..., 2] > top[..., 0] + 15).mean())
    day_sky = top_l > 0.55 and top_blue > 0.4

    tags, notes = [], []
    # Darkness: best between 0.08 and 0.32
    if mean_l < 0.035:
        dark = 0.5; notes.append('almost black')
    elif mean_l < 0.08:
        dark = 0.9; tags.append('night'); notes.append('very dark')
    elif mean_l <= 0.32:
        dark = 1.0; tags.append('night')
    elif mean_l <= 0.45:
        dark = 0.6; tags.append('dusk?')
    else:
        dark = 0.15; tags.append('daylight')
    if day_sky:
        dark *= 0.4; notes.append('blue sky')
    neon = min(1.0, lights / 0.04) if lights < 0.2 else 0.6
    if mean_l > 0.38 or day_sky:        # bright signs in daylight aren't a night glow
        neon *= 0.25
    elif lights > 0.01:
        tags.append('neon')
    con = min(1.0, contrast / 0.22)
    if size_known:
        res = min(1.0, (width or img.width) / TARGET_W)
        if (width or img.width) >= TARGET_W:
            tags.append('4K+')
    else:
        res = 0.6
        notes.append('size unknown')
    ar = (width or img.width) / max(1, (height or img.height))
    keep = min(ar / (16 / 9), (16 / 9) / ar)               # share of image kept after crop
    if ar < 1.2:
        notes.append('narrow, heavy crop')

    score = 100 * (0.40 * dark + 0.20 * neon + 0.12 * con + 0.16 * res + 0.12 * keep)
    return dict(score=round(score), tags=tags, notes=notes,
                stats=dict(lum=round(mean_l, 3), contrast=round(contrast, 3), lights=round(lights, 4),
                           aspect=round(ar, 3)))


def focus_point(img):
    """Where the interesting part is: weighted by edges and bright saturated light. Returns (fx, fy) 0..1."""
    small = img.copy()
    small.thumbnail((256, 256))
    a = np.asarray(small, dtype=np.float32) / 255.0
    edges = np.asarray(small.convert('L').filter(ImageFilter.FIND_EDGES), dtype=np.float32) / 255.0
    mx, mn = a.max(axis=2), a.min(axis=2)
    light = (mx > 0.7) * (mx - mn)
    w = edges + 1.5 * light + 1e-4
    ys, xs = np.mgrid[0:w.shape[0], 0:w.shape[1]]
    fx = float((w * xs).sum() / w.sum() / max(1, w.shape[1] - 1))
    fy = float((w * ys).sum() / w.sum() / max(1, w.shape[0] - 1))
    # Pull toward centre a little so we don't hug an edge
    return 0.5 + (fx - 0.5) * 0.7, 0.5 + (fy - 0.5) * 0.5


def crop_16_9(img, fx=None, fy=None):
    W, H = img.size
    if fx is None or fy is None:
        afx, afy = focus_point(img)
        fx = afx if fx is None else fx
        fy = afy if fy is None else fy
    if W / H > 16 / 9:
        cw, ch = round(H * 16 / 9), H
    else:
        cw, ch = W, round(W * 9 / 16)
    x0 = int(round(min(max(fx * W - cw / 2, 0), W - cw)))
    y0 = int(round(min(max(fy * H - ch / 2, 0), H - ch)))
    return img.crop((x0, y0, x0 + cw, y0 + ch)), dict(fx=round(fx, 3), fy=round(fy, 3), box=[x0, y0, cw, ch])


def quick_upscale(img):
    out = img.resize((TARGET_W, TARGET_H), Image.LANCZOS)
    if img.width < TARGET_W * 0.9:
        out = out.filter(ImageFilter.UnsharpMask(radius=1.6, percent=70, threshold=2))
    return out


# ----------------------------------------------------------------------------
# Higgsfield
# ----------------------------------------------------------------------------

def hf_run(model, prompt=None, image_path=None, extra=None, timeout='15m'):
    exe = higgsfield_bin()
    if not exe:
        raise RuntimeError('The Higgsfield CLI is not installed on this PC.')
    cmd = [exe, 'generate', 'create', model]
    if prompt:
        cmd += ['--prompt', prompt]
    for img in ([image_path] if isinstance(image_path, (str, Path)) else (image_path or [])):
        cmd += ['--image', str(img)]
    for k, v in (extra or {}).items():
        cmd += [f'--{k}', str(v)]
    cmd += ['--wait', '--wait-timeout', timeout, '--json']
    p = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=1200)
    if p.returncode != 0:
        msg = (p.stderr or p.stdout or '').strip().splitlines()
        raise RuntimeError('Higgsfield: ' + (msg[-1] if msg else f'exit code {p.returncode}'))
    jobs = json.loads(p.stdout)
    job = jobs[0] if isinstance(jobs, list) else jobs
    if job.get('status') != 'completed' or not job.get('result_url'):
        raise RuntimeError(f"Higgsfield job ended as {job.get('status')}.")
    return job


# ----------------------------------------------------------------------------
# An AI service instead of Higgsfield: OpenRouter, or the GM's own proxy (the one the Forge talks to).
# OpenRouter has an Images API; other OpenAI-style services are asked through chat (Gemini image models answer
# with a picture) and then through OpenAI's /images/generations.
# ----------------------------------------------------------------------------

OR_URL = 'https://openrouter.ai/api/v1'
OR_SIZES = {'1K', '2K', '4K'}
B64_IN_TEXT = re.compile(r'data:image/[a-z+]+;base64,([A-Za-z0-9+/=\s]+)')
URL_IN_TEXT = re.compile(r'!\[[^\]]*\]\((https?://[^)\s]+)\)')


def or_key(body=None):
    """The key: the one the Scout window sends (its own, or the Forge's), else config.json's openrouterKey."""
    return ((body or {}).get('orKey') or load_config().get('openrouterKey') or '').strip()


def or_base(body=None):
    """The service's address: the one the Scout window sends (the Forge's), else config.json's aiBaseUrl, else OpenRouter."""
    b = ((body or {}).get('orBase') or load_config().get('aiBaseUrl') or OR_URL).strip().rstrip('/')
    if b.endswith('/chat/completions'):
        b = b[:-len('/chat/completions')]
    return b


def is_openrouter(base):
    return 'openrouter.ai' in (base or '')


def service_name(base):
    return 'OpenRouter' if is_openrouter(base) else re.sub(r'^(api|www)\.', '', urlparse(base).hostname or '') or 'your AI service'


def data_url(img_or_path, max_side=3072):
    img = Image.open(img_or_path) if isinstance(img_or_path, (str, Path)) else img_or_path
    img = ImageOps.exif_transpose(img).convert('RGB')
    if max(img.size) > max_side:
        img.thumbnail((max_side, max_side))
    buf = io.BytesIO()
    img.save(buf, 'JPEG', quality=90)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode('ascii')


def or_image_from(item):
    """One picture out of an answer: base64, a data: URL, or a download link."""
    if isinstance(item, dict):
        b64 = item.get('b64_json')
        url = item.get('url') or (item.get('image_url') or {}).get('url')
    else:
        b64, url = None, str(item)
    if not b64 and url and url.startswith('data:'):
        b64 = url.split(',', 1)[1]
    if b64:
        return Image.open(io.BytesIO(base64.b64decode(re.sub(r'\s', '', b64)))).convert('RGB')
    if url:
        return fetch_image(url)
    raise RuntimeError('No picture came back.')


def chat_pictures(msg):
    """Pictures in a chat answer, wherever the service put them: message.images, image parts, or inside the text."""
    out = list(msg.get('images') or [])
    content = msg.get('content')
    parts = content if isinstance(content, list) else [{'type': 'text', 'text': content or ''}]
    for part in parts:
        if not isinstance(part, dict):
            continue
        if part.get('type') in ('image_url', 'output_image', 'image') and (part.get('image_url') or part.get('url') or part.get('b64_json')):
            out.append(part)
        text = part.get('text') or ''
        out += [{'b64_json': m} for m in B64_IN_TEXT.findall(text)]
        out += [{'url': u} for u in URL_IN_TEXT.findall(text)]
    return out


def or_error(r, base=OR_URL):
    name = service_name(base)
    try:
        e = r.json().get('error') or {}
        msg = e.get('message') if isinstance(e, dict) else str(e)
    except Exception:
        msg = (r.text or '')[:200]
    if r.status_code == 401:
        return f'{name}: the key was refused. Check the Forge connection (or the key in Scout\'s Options).'
    if r.status_code == 402:
        return f'{name}: not enough credit on the account.'
    return f'{name} ({r.status_code}): {msg or "it refused the request"}'


MODELS_CACHE = {}


def service_models(base, key):
    """The model ids the service offers (kept 10 minutes)."""
    hit = MODELS_CACHE.get(base)
    if hit and time.time() - hit[0] < 600:
        return hit[1]
    r = requests.get(f'{base}/models', headers={'Authorization': f'Bearer {key}'} if key else {}, timeout=20)
    if not r.ok:
        raise RuntimeError(or_error(r, base))
    j = r.json()
    rows = j.get('data') if isinstance(j, dict) else j
    ids = [str(m.get('id') if isinstance(m, dict) else m) for m in (rows or [])]
    MODELS_CACHE[base] = (time.time(), ids)
    return ids


IMAGE_WORDS = ('image', 'banana', 'imagen', 'flux', 'seedream', 'dall', 'gpt-image', 'recraft')


def do_ai_models(body):
    """POST /aimodels {orBase, orKey}: the service's picture models, for the Options list."""
    base, key = or_base(body), or_key(body)
    ids = service_models(base, key)
    pics = [i for i in ids if any(w in i.lower() for w in IMAGE_WORDS) and 'vision' not in i.lower()]
    return dict(service=service_name(base), models=sorted(set(pics)), total=len(ids))


def proxy_model(slug, base, key):
    """A model named the OpenRouter way (google/gemini-3-pro-image) as this service calls it, when it lists it otherwise."""
    if is_openrouter(base):
        return slug
    try:
        ids = service_models(base, key)
    except Exception:
        return slug
    if slug in ids:
        return slug
    tail = slug.split('/')[-1]
    for want in (tail, f'{tail}-preview'):
        for i in ids:
            if i.split('/')[-1] == want:
                return i
    near = [i for i in ids if tail in i]
    return min(near, key=len) if near else slug


def or_run(slug, prompt, images=(), size='2K', key='', base=OR_URL, think=None):
    """Make one 16:9 picture with an AI service's image model. Returns (PIL image, cost in USD or None)."""
    base = (base or OR_URL).rstrip('/')
    name = service_name(base)
    if not key and is_openrouter(base):
        raise RuntimeError('No OpenRouter key. Paste one under Options, or connect the Forge first.')
    size = size if size in OR_SIZES else '2K'
    model = proxy_model(slug, base, key)
    # "Think hard" (what Higgsfield turned on): the flash Nano Bananas plan the picture before drawing it. Pro always thinks.
    if think is None:
        think = any(w in model.lower() for w in ('nano-banana-2', 'flash-image'))
    hard = {'on': bool(think)}
    head = {'Content-Type': 'application/json', 'HTTP-Referer': 'https://foundryvtt.com', 'X-Title': 'VtM Scene Scout'}
    if key:
        head['Authorization'] = f'Bearer {key}'
    refs = [{'type': 'image_url', 'image_url': {'url': data_url(f)}} for f in images]

    def via_images():
        body = {'model': model, 'prompt': prompt, 'aspect_ratio': '16:9', 'resolution': size, 'n': 1, 'response_format': 'b64_json'}
        if refs:
            body['input_references'] = refs
        return requests.post(f'{base}/images', headers=head, json=body, timeout=600)

    def via_chat():
        content = [{'type': 'text', 'text': prompt}] + refs
        chat = {'model': model, 'modalities': ['image', 'text'], 'messages': [{'role': 'user', 'content': content}],
                'image_config': {'aspect_ratio': '16:9', 'image_size': size},
                # Google's own OpenAI-style endpoint and Gemini proxies read these
                'generationConfig': {'responseModalities': ['TEXT', 'IMAGE'], 'imageConfig': {'aspectRatio': '16:9', 'imageSize': size}}}
        # Google's OpenAI-compatible form (what Gemini gateways often pass on): extra_body.google
        chat['extra_body'] = {'google': {'image_config': {'aspect_ratio': '16:9', 'image_size': size}}}
        if hard['on']:
            chat['reasoning'] = {'effort': 'high'}
            chat['generationConfig']['thinkingConfig'] = {'thinkingLevel': 'high'}
            chat['extra_body']['google']['thinking_config'] = {'thinking_level': 'high'}
        return requests.post(f'{base}/chat/completions', headers=head, json=chat, timeout=600)

    def via_openai_images():
        body = {'model': model, 'prompt': prompt, 'n': 1, 'size': '1536x1024', 'response_format': 'b64_json'}
        return requests.post(f'{base}/images/generations', headers=head, json=body, timeout=600)

    def via_gemini():
        # Gemini's own API, which many proxies pass through at <root>/v1beta (UnoRouter does)
        root = re.sub(r'/v1$', '', base)
        parts = [{'text': prompt}] + [{'inline_data': {'mime_type': 'image/jpeg', 'data': x['image_url']['url'].split(',', 1)[1]}} for x in refs]
        g = {'contents': [{'role': 'user', 'parts': parts}],
             'generationConfig': {'responseModalities': ['TEXT', 'IMAGE'], 'imageConfig': {'aspectRatio': '16:9', 'imageSize': size}}}
        if hard['on']:
            g['generationConfig']['thinkingConfig'] = {'thinkingLevel': 'high'}
        h = dict(head, **({'x-goog-api-key': key} if key else {}))
        return requests.post(f'{root}/v1beta/models/{model.split("/")[-1]}:generateContent', headers=h, json=g, timeout=600)

    missing = lambda r: r.status_code in (404, 405) or (r.status_code == 400 and 'not' in (r.text or '').lower() and ('support' in (r.text or '').lower() or 'found' in (r.text or '').lower()))
    if is_openrouter(base):
        order = [via_images, via_chat]
    elif 'gemini' in model.lower() or 'banana' in model.lower():
        # Gemini's own API first: it is the one route where the picture size (2K / 4K) is sure to arrive. A proxy turning
        # chat into Gemini tends to drop it (UnoRouter sent 1K back through chat).
        order = [via_gemini, via_chat] + ([] if refs else [via_openai_images])
    else:
        order = [via_chat, via_gemini] + ([] if refs else [via_openai_images])
    said = ''
    last = None
    for ask in order:
        r = ask()
        print(f'[scout] {name} {model} via {ask.__name__}: HTTP {r.status_code}')
        if not r.ok and r.status_code == 400 and hard['on'] and not missing(r):
            hard['on'] = False                  # the service refused the thinking setting: ask again without it
            r = ask()
        last = r
        if not r.ok:
            if missing(r):
                continue
            raise RuntimeError(or_error(r, base))
        j = r.json()
        cost = (j.get('usage') or {}).get('cost')
        if j.get('data'):
            return or_image_from(j['data'][0]), cost
        for cand in j.get('candidates') or []:     # Gemini's own answer
            for part in (cand.get('content') or {}).get('parts') or []:
                inline = part.get('inlineData') or part.get('inline_data')
                if inline and inline.get('data'):
                    return or_image_from({'b64_json': inline['data']}), cost
        msg = ((j.get('choices') or [{}])[0].get('message') or {})
        pics = chat_pictures(msg)
        if pics:
            return or_image_from(pics[0]), cost
        said = str(msg.get('content') or '')[:160]
    if last is not None and not last.ok:
        raise RuntimeError(or_error(last, base))
    raise RuntimeError(f'{name}: {model} answered without a picture' + (f': "{said}"' if said else '.') +
                       ' The service may not pass pictures through for this model; try another one in Options.')


def to_cache(img, prefix):
    name = f'{prefix}-{int(time.time() * 1000)}.png'
    img.save(CACHE / name)
    return name


def cache_candidate(img, title, source, extra=None):
    name = to_cache(img, source)
    th = img.copy()
    th.thumbnail((960, 960))
    tname = name.replace('.png', '-thumb.jpg')
    th.save(CACHE / tname, quality=85)
    c = dict(source=source, title=title, full=f'cache:{name}', thumb=f'/cache/{tname}',
             width=img.width, height=img.height, page='', license='generated', credit=(extra or {}).get('service') or {'openrouter': 'OpenRouter'}.get(source, 'Higgsfield'))
    c.update(extra or {})
    c.update(score_image(img, img.width, img.height))
    c['auto'] = [round(v, 3) for v in focus_point(img)]
    c['id'] = hashlib.sha1(c['full'].encode()).hexdigest()[:12]
    return c


def do_import(body):
    """An image the GM found themselves: a pasted/dragged link, or a dropped file (data URL)."""
    url = (body.get('url') or '').strip()
    data = body.get('dataUrl') or ''
    if data:
        import base64
        raw = base64.b64decode(data.split(',', 1)[1])
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert('RGB')
        title = Path(body.get('name') or 'dropped image').stem
        page = ''
    elif url:
        if not url.startswith(('http://', 'https://')):
            raise ValueError('That is not a web link. Right-click the image and pick "Copy image address".')
        try:
            img = fetch_image(url)
        except Exception as e:
            raise ValueError(f'That site would not hand the image over ({e.__class__.__name__}). '
                             'Save the image to your PC and drag the file in instead.')
        title = unquote(Path(urlparse(url).path).stem) or urlparse(url).netloc
        page = url
    else:
        raise ValueError('Paste an image link or drop an image.')
    return dict(candidate=cache_candidate(img, title[:80], 'web', {
        'page': page, 'license': '', 'credit': urlparse(page).netloc if page else 'your PC'}))


# ----------------------------------------------------------------------------
# Actions
# ----------------------------------------------------------------------------

SEARCH_CACHE = CACHE / 'searches'
SEARCH_CACHE.mkdir(parents=True, exist_ok=True)
SEARCH_TTL = 24 * 3600


def search_key(query, city, sources, queries, limit, min_w):
    raw = json.dumps([query.lower(), (city or '').lower(), sorted(sources), queries, limit, min_w])
    return hashlib.sha1(raw.encode('utf-8')).hexdigest()[:20]


def rank_key(c):
    """Not showing anything on the Avoid list first, then on-topic, then how on-topic, then the VtM night score."""
    return (not c.get('avoided'), c.get('relevance', 0) >= 0.5, c.get('relevance', 0), c.get('score', 0))


def avoid_list(text):
    """The GM's Avoid box ('people, daytime\\ncars') as a list of phrases."""
    out = []
    for part in re.split(r'[,;\n]+', str(text or '')):
        p = re.sub(r'\s+', ' ', part).strip(' .-').strip()
        p = re.sub(r'^(no|without|not any)\s+', '', p, flags=re.I)   # "no people" reads as "people" (the sentence already says "Do not include")
        if p and p.lower() not in [x.lower() for x in out]:
            out.append(p)
    return out[:60]


def avoided_in(c, avoid):
    """The first Avoid phrase found in a picture's title, page or file name, or ''."""
    hay = ' ' + re.sub(r'[^a-z0-9]+', ' ', ' '.join(str(c.get(k) or '') for k in ('title', 'page', 'full', 'credit')).lower()) + ' '
    for a in avoid:
        words = re.sub(r'[^a-z0-9]+', ' ', a.lower()).strip()
        if not words:
            continue
        stem = words[:-1] if len(words) > 4 and words.endswith('s') else words
        if re.search(rf' {re.escape(stem)}', hay):
            return a
    return ''


def avoid_sentence(avoid):
    return f' Do not include: {", ".join(avoid)}.' if avoid else ''


def ask_sources(queries, sources, limit):
    """Every query on every source at the same time (they used to run one after another, each allowed
    20 seconds, so a slow source held up the rest). Results keep the order query by query, source by source."""
    jobs = [(qi, q, s) for qi, q in enumerate(queries[:4]) for s in sources
            if not (s in PAID_ONE_QUERY and qi > 0)]     # paid per request: one query per Scout search
    results, errors = {}, []
    if not jobs:
        return [], errors
    with ThreadPoolExecutor(max_workers=min(12, len(jobs))) as pool:
        futures = {pool.submit(SOURCES[s], q, limit): (qi, s) for qi, q, s in jobs}
        for fut in as_completed(futures):
            qi, s = futures[fut]
            try:
                results[(qi, s)] = fut.result() or []
            except Exception as e:
                msg = f'{s}: {e.__class__.__name__}'
                if msg not in errors:
                    errors.append(msg)
    raw = []
    for qi, _q, s in jobs:
        raw += results.get((qi, s), [])
    return raw, errors


def search_events(body):
    """
    A search, as events the panel can show as they come:
      {type:'start', queries, total, errors, cached}   the sources answered; `total` pictures are being scored
      {type:'card', candidate}                         one picture, scored (in the order they finish)
      {type:'done', errors, cached}                    all scored
    A finished search is kept for a day (same words, city and sources), so asking again is instant;
    body.fresh skips that.
    """
    query = (body.get('query') or '').strip()
    if not query:
        raise ValueError('Describe the scene first.')
    city = (body.get('city') or '').strip()
    limit = max(4, min(50, int(body.get('limit') or 16)))
    sources = [s for s in (body.get('sources') or list(SOURCES)) if s in SOURCES]
    queries = list(body.get('queries') or build_queries(query, city))
    # 0.11.0: the Forge's search terms are often very specific; the plain subject always goes along too
    plain = subject_of(query)
    if all(q.lower() != plain.lower() for q in queries):
        queries = queries[:3] + [plain]
    min_w = int(body.get('minWidth') or 1600)

    avoid = avoid_list(body.get('avoid'))
    key = search_key(query, city, sources, queries + ['avoid:' + '|'.join(avoid)], limit, min_w)
    cached_file = SEARCH_CACHE / f'{key}.json'
    if not body.get('fresh') and cached_file.exists() and time.time() - cached_file.stat().st_mtime < SEARCH_TTL:
        try:
            old = json.loads(cached_file.read_text('utf-8'))
            yield dict(type='start', queries=old['queries'], total=len(old['candidates']), errors=old.get('errors', []), cached=True)
            for c in old['candidates']:
                yield dict(type='card', candidate=c)
            yield dict(type='done', errors=old.get('errors', []), cached=True)
            return
        except Exception:
            pass                                    # a damaged cache file: search again

    raw, errors = ask_sources(queries, sources, limit)
    seen, cands = set(), []

    def keep(batch):
        for c in batch:
            k = c['full'].split('?')[0]
            if k in seen:
                continue
            seen.add(k)
            w, h = c.get('width') or 0, c.get('height') or 0
            if w and w < (min(min_w, 1280) if c.get('source') == 'web' else min_w):
                continue
            if w and h and w / h < 1.15:      # keep wide shots only
                continue
            cands.append(c)

    keep(raw)
    # 0.11.0: too few? Ask again for the plain kind of place ("parking lot night"), without names
    broad = broad_query(query, city)
    if len(cands) < 24 and broad and all(q.lower() != broad for q in queries):
        more, errs2 = ask_sources([broad], [x for x in sources if x not in PAID_ONE_QUERY], limit)
        keep(more)
        errors += [e for e in errs2 if e not in errors]
        queries = queries + [broad]
    # Score more than we show, so relevance has something to choose from (on-topic ones first)
    words = subject_words(query, city)
    for c in cands:
        c['relevance'] = round(relevance(c, words), 2)
    on = [c for c in cands if c['relevance'] >= 0.5]
    off = [c for c in cands if c['relevance'] < 0.5]
    cands = (on + off)[: min(90, limit * 3)]
    yield dict(type='start', queries=queries, total=len(cands), errors=errors, cached=False)

    # Score from thumbnails. Wikimedia throttles bursts, so at most 2 at a time there; others 6.
    deadline = time.time() + 45
    wiki_gate = threading.Semaphore(2)
    all_gate = threading.Semaphore(6)
    finished = queue.Queue()

    def work(c):
        try:
            score_one(c, deadline, wiki_gate, all_gate)
        finally:
            finished.put(c)

    for c in cands:
        threading.Thread(target=work, args=(c,), daemon=True).start()
    done = []
    for _ in cands:
        c = finished.get()
        if c.get('drop'):
            continue
        if c['relevance'] >= 0.5:
            c.setdefault('tags', []).insert(0, 'on topic')
        else:
            c.setdefault('notes', []).append('may be off topic')
        hit = avoided_in(c, avoid)
        if hit:
            c['avoided'] = hit
            c.setdefault('notes', []).insert(0, f'shows {hit}?')
        done.append(c)
        yield dict(type='card', candidate=c)
    done.sort(key=rank_key, reverse=True)
    try:
        cached_file.write_text(json.dumps(dict(queries=queries, candidates=done, errors=errors)), 'utf-8')
    except Exception:
        pass
    yield dict(type='done', errors=errors, cached=False)


def score_one(c, deadline, wiki_gate, all_gate):
    c['id'] = hashlib.sha1(c['full'].encode()).hexdigest()[:12]
    if time.time() > deadline:
        c.update(score=0, tags=[], notes=['not scored (search ran long)'], stats={})
        return
    gate = wiki_gate if 'wikimedia.org' in c['thumb'] else None
    try:
        with all_gate:
            if gate:
                gate.acquire()
            try:
                if time.time() > deadline:
                    raise TimeoutError('search ran long')
                try:
                    img = fetch_image(c['thumb'], max_bytes=8_000_000, tries=2)
                except Exception:
                    # Openverse's thumbnail service rate-limits; fall back to the original if it's small
                    img = fetch_image(c['full'], max_bytes=12_000_000, tries=1)
                    c['thumb'] = c['full']
            finally:
                if gate:
                    gate.release()
        known = bool(c.get('width') and c.get('height'))
        c.update(score_image(img, c.get('width'), c.get('height'), size_known=known))
        if not known and img.width / max(1, img.height) < 1.15:
            c['drop'] = True                 # turned out to be a tall/square image
        c['auto'] = [round(v, 3) for v in focus_point(img)]
    except Exception as e:
        c.update(score=0, tags=[], notes=[f'thumbnail failed ({e.__class__.__name__})'], stats={})


def do_search(body):
    """The whole search at once (for callers that don't read the stream)."""
    out = dict(queries=[], candidates=[], errors=[])
    limit = max(4, min(40, int(body.get('limit') or 16)))
    for ev in search_events(body):
        if ev['type'] == 'start':
            out['queries'] = ev['queries']
        elif ev['type'] == 'card':
            out['candidates'].append(ev['candidate'])
        elif ev['type'] == 'done':
            out['errors'] = ev['errors']
            out['cached'] = ev['cached']
    out['candidates'].sort(key=rank_key, reverse=True)
    out['candidates'] = out['candidates'][:limit]
    return out


SAFE_NAME = re.compile(r'[^a-z0-9]+')


def resolve_out(out_dir):
    rel = Path(str(out_dir or '').replace('\\', '/').strip('/'))
    full = (DATA_ROOT / rel).resolve()
    if DATA_ROOT not in full.parents and full != DATA_ROOT:
        raise ValueError('The output folder must be inside the Foundry Data folder.')
    full.mkdir(parents=True, exist_ok=True)
    return full


def do_prepare(body):
    c = body.get('candidate') or {}
    if not c.get('full'):
        raise ValueError('No image picked.')
    out = resolve_out(body.get('outDir') or 'assets/scenes')
    name = SAFE_NAME.sub('-', (body.get('name') or c.get('title') or 'scene').lower()).strip('-')[:60] or 'scene'
    fmt = (body.get('format') or 'webp').lower()
    upscale = body.get('upscale') or 'quick'       # quick | higgsfield | none
    widen = body.get('widen') or 'crop'            # crop | ai
    log = []

    try:
        img = fetch_image(c['full'])
    except Exception as e:
        raise ValueError(f'The site hosting this image would not hand it over ({e.__class__.__name__}). '
                         'Try another result, or save it from the page and drop the file into Scout.')
    log.append(f'source {img.width}x{img.height}')
    if c.get('source') == 'unsplash' and c.get('download_location'):
        # Unsplash asks API users to report downloads
        try:
            HTTP.get(c['download_location'], timeout=10,
                     headers={'Authorization': f"Client-ID {load_config().get('unsplashKey')}"})
        except Exception:
            pass

    ar = img.width / img.height
    if widen == 'ai' and ar < 16 / 9 - 0.02:
        # Outpaint both sides to reach 16:9 instead of cutting top/bottom
        add = round(img.height * 16 / 9) - img.width
        tmp = CACHE / f'widen-src-{int(time.time())}.png'
        src = img
        if max(src.size) > 4096:
            src = src.copy(); src.thumbnail((4096, 4096)); add = round(src.height * 16 / 9) - src.width
        src.save(tmp)
        job = hf_run('flux_2_pro_outpaint', image_path=tmp,
                     extra={'expand_left': add // 2, 'expand_right': add - add // 2})
        img = fetch_image(job['result_url'])
        log.append(f'widened with AI to {img.width}x{img.height}')

    fx, fy = body.get('focusX'), body.get('focusY')
    img, crop = crop_16_9(img, None if fx is None else float(fx), None if fy is None else float(fy))
    log.append(f'cropped 16:9 {img.width}x{img.height}')

    if img.width >= TARGET_W:
        img = img.resize((TARGET_W, TARGET_H), Image.LANCZOS)
        log.append('downscaled to 3840x2160')
    elif upscale == 'higgsfield':
        tmp = CACHE / f'up-src-{int(time.time())}.png'
        img.save(tmp)
        job = hf_run('bytedance_image_upscale', image_path=tmp, extra={'resolution': '4k'})
        up = fetch_image(job['result_url'])
        img, _ = crop_16_9(up, 0.5, 0.5)
        img = img.resize((TARGET_W, TARGET_H), Image.LANCZOS)
        log.append('upscaled with Higgsfield to 4K')
    elif upscale == 'quick':
        img = quick_upscale(img)
        log.append('upscaled (quick, Lanczos + sharpen)')
    else:
        log.append('kept original size')

    path = out / f'{name}.{fmt}'
    i = 2
    while path.exists() and not body.get('overwrite'):
        path = out / f'{name}-{i}.{fmt}'
        i += 1
    if fmt == 'webp':
        img.save(path, 'WEBP', quality=90, method=5)
    elif fmt in ('jpg', 'jpeg'):
        img.save(path, 'JPEG', quality=92, optimize=True)
    else:
        img.save(path, 'PNG', optimize=True)
    rel = path.relative_to(DATA_ROOT).as_posix()
    # Sidecar with where it came from
    meta = dict(source=c.get('source'), title=c.get('title'), page=c.get('page'), license=c.get('license'),
                credit=c.get('credit'), original=c.get('full') if not str(c.get('full')).startswith('cache:') else None,
                crop=crop, log=log, score=c.get('score'), saved=time.strftime('%Y-%m-%d %H:%M'))
    path.with_suffix('.json').write_text(json.dumps(meta, indent=2), 'utf-8')
    return dict(path=rel, width=img.width, height=img.height, bytes=path.stat().st_size, log=log)


DEFAULT_STYLE = (
    'Documentary 4K 16:9 location-scout photograph for a grounded Vampire: the Masquerade crime-thriller '
    'chronicle. Late at night unless the scene says otherwise. Eye-level camera, 32mm full-frame lens, natural '
    'off-center framing, physically plausible architecture and real-world materials and wear. Very dark and '
    'low-key but with readable shadow detail; light only from real sources in the scene (street lamps, signage, '
    'fluorescent tubes, screens, headlights). Realistic sensor grain and slightly imperfect exposure, natural '
    'colors. No people, no silhouettes, no readable faces, no text overlays or watermarks, no painted or CGI '
    'look, no fantasy embellishment, no theatrical fog.')

MODEL_EXTRA = {
    'nano_banana_2_1': {'aspect_ratio': '16:9', 'resolution': '4k', 'thinking_level': 'high'},
    'nano_banana_pro': {'aspect_ratio': '16:9', 'resolution': '4k'},
    'gpt_image_2': {'aspect_ratio': '16:9', 'resolution': '4k', 'quality': 'high'},
    'seedream_v5_pro': {'aspect_ratio': '16:9'},
    'soul_location': {'aspect_ratio': '16:9'},
}
TAKES_IMAGES = {'nano_banana_2_1', 'nano_banana_pro', 'gpt_image_2', 'seedream_v5_pro'}


def ref_files(refs, prefix):
    """Candidates the GM marked 'match this look' -> local image files for --image."""
    out = []
    for i, r in enumerate((refs or [])[:3]):
        try:
            img = fetch_image(r['full'] if isinstance(r, dict) else str(r))
            if max(img.size) > 2048:
                img.thumbnail((2048, 2048))
            f = CACHE / f'{prefix}-ref{i}-{int(time.time())}.jpg'
            img.save(f, quality=90)
            out.append(f)
        except Exception as e:
            print('[scout] style reference skipped:', e)
    return out


def wider_note(w, h):
    """What to say when the picture is not already 16:9."""
    ar = (w / h) if w and h else 16 / 9
    if ar < 16 / 9 - 0.05:
        return ('The finished frame is a wide 16:9 landscape, wider than the first image: extend the scene past its left and right edges, '
                'continuing the street, buildings, ground and sky as they would really carry on. Keep everything from the original, '
                'whole and unsquashed, near the middle. Do not crop it, stretch it or add borders.')
    if ar > 16 / 9 + 0.05:
        return ('The finished frame is 16:9, taller than the first image: extend the scene above and below it (more sky, more ground) '
                'as it would really carry on, keeping everything from the original whole. Do not stretch it or add borders.')
    return 'Keep the same 16:9 framing.'


def fixup_prompt(w, h, style, match=''):
    """0.12.0 "Fix up": the same place, made a 16:9 night backdrop at high quality."""
    return (f'Edit the first image into a backdrop for a night scene. It must stay the same real place: keep its architecture, '
            f'layout, signage, landmarks and camera angle. {wider_note(w, h)} '
            'Make it deep night, around 3 AM: dark sky, and the place lit only by what would really be lit there at that hour '
            '(street lights, signs, windows, neon, headlights), with believable light falling on wet or dry surfaces. '
            'If it is already night, keep it night and only improve it. '
            'Render it as a sharp, detailed, high-resolution photograph: remove blur, noise, compression blocks, watermarks, captions '
            f'and text overlays, and take out people in the foreground.{match} {style}').strip()


def revise_prompt(change, w, h, avoid=''):
    """0.12.0 "Revise": change one thing in the picture, leave the rest alone."""
    return (f'Edit the first image: {change.rstrip(". ")}. Change only that. Keep everything else as it is: the place, '
            f'the camera angle, the composition, the light and the colours. {wider_note(w, h)} '
            f'Keep it a sharp, photographic, high-resolution picture.{avoid}').strip()


def do_generate(body):
    mode = body.get('mode') or 'new'
    scene = (body.get('prompt') or '').strip()
    city = (body.get('city') or '').strip()
    if mode in ('fixup', 'revise') and not scene:
        scene = (body.get('change') or (body.get('candidate') or {}).get('title') or 'the place').strip()
    if not scene:
        raise ValueError('Describe the scene first.')
    style = (body.get('style') if body.get('style') is not None else DEFAULT_STYLE).strip()
    style += avoid_sentence(avoid_list(body.get('avoid')))
    # A short scene gets the city added; a long, hand-written one is left exactly as written
    if city and city.lower() not in scene.lower() and len(scene) < 200:
        scene = f'{scene.rstrip(". ")}, {city}'
    model = body.get('model') or 'nano_banana_2_1'
    via_or = model.startswith('or:')
    extra = {} if via_or else dict(MODEL_EXTRA.get(model, {'aspect_ratio': '16:9'}))
    if model == 'nano_banana_2_1' and body.get('lookup', True):
        extra['enable_image_search'] = 'true'      # look up real photos of the place first
    refs = ref_files(body.get('refs'), 'gen') if (via_or or model in TAKES_IMAGES) else []
    match = (' Match the lighting, color grade and photographic style of the reference image'
             + ('s' if len(refs) > 1 else '') + ' that follow the first.') if refs else ''
    key = or_key(body) if via_or else ''
    base = or_base(body) if via_or else ''

    def make(prompt, images):
        nonlocal model, extra
        if via_or:
            img, cost = or_run(model[3:], prompt, images, size=body.get('orSize') or '2K', key=key, base=base)
            return img, cost
        if mode != 'new' and model not in TAKES_IMAGES:
            model, extra = 'nano_banana_2_1', dict(MODEL_EXTRA['nano_banana_2_1'])
        job = hf_run(model, prompt=prompt, image_path=images, extra=extra)
        return fetch_image(job['result_url']), None

    if mode in ('restyle', 'fixup', 'revise'):
        c = body.get('candidate') or {}
        img = fetch_image(c['full'])
        if max(img.size) > 4096:
            img.thumbnail((4096, 4096))
        tmp = CACHE / f'{mode}-src-{int(time.time())}.png'
        img.save(tmp)
        base_title = re.sub(r'( \((restyled|fixed up|revised)\))+$', '', c.get('title') or 'photo')
        if mode == 'fixup':
            full_prompt = fixup_prompt(img.width, img.height, style, match)
            title = f'{base_title} (fixed up)'
        elif mode == 'revise':
            change = (body.get('change') or '').strip()
            if not change:
                raise ValueError('Say what to change first, like "add rain" or "take out the cars".')
            full_prompt = revise_prompt(change, img.width, img.height, avoid_sentence(avoid_list(body.get('avoid'))))
            title = f'{base_title} (revised)'
        else:
            full_prompt = (f'Re-photograph the place in the first image as: {scene}. Keep its architecture, layout, '
                           f'signage and camera angle.{match} {style}').strip()
            title = f'{base_title} (restyled)'
        out, cost = make(full_prompt, [tmp] + ([] if mode == 'revise' else refs))
    else:
        lead = 'Use the first reference image only as a style guide, not for its content.' if refs else ''
        full_prompt = f'{scene}. {style}{match} {lead}'.strip()
        out, cost = make(full_prompt, refs)
        title = f'{(body.get("title") or body.get("prompt") or "scene")[:60]} (generated)'
    info = {'model': model, 'prompt': full_prompt, 'scene': (body.get('prompt') or '').strip() if mode in ('new', 'restyle') else ''}
    if mode in ('fixup', 'revise'):
        info['from'] = (body.get('candidate') or {}).get('id') or ''
    if cost is not None:
        info['cost'] = cost
    if via_or:
        info['service'] = service_name(base)
    return dict(candidate=cache_candidate(out, title, 'openrouter' if via_or else 'higgsfield', info))


# ----------------------------------------------------------------------------
# The AI look (0.11.0): a vision model on the Forge's AI service looks at the search results and says which fit
# ----------------------------------------------------------------------------

VISION_PREFER = ('gemini-3-flash', 'gemini-3.1-flash', 'gemini-2.5-flash', 'gemini-flash', 'claude-haiku', 'gpt-5-mini',
                 'gpt-4.1-mini', 'gpt-4o-mini', 'qwen-vl', 'llama-4')
VISION_CACHE_FILE = CACHE / 'vision.json'
VISION_LOCK = threading.Lock()


def pick_vision_model(base, key, wanted=''):
    """The model to look with: the one asked for, else a cheap, quick one the service has, else the Forge's own."""
    if wanted and not wanted.startswith('forge:'):
        return proxy_model(wanted, base, key)
    try:
        ids = service_models(base, key)
    except Exception:
        ids = []
    for pref in VISION_PREFER:
        hits = [i for i in ids if pref in i.lower() and not any(x in i.lower() for x in ('image', 'lite', 'audio', 'tts', 'embed', 'live', ':free'))]
        if hits:
            return min(hits, key=len)
    return wanted[len('forge:'):] if wanted.startswith('forge:') else ''


def thumb_data(url, side=448):
    if url.startswith('/cache/'):
        url = 'cache:' + url[len('/cache/'):]
    img = fetch_image(url, max_bytes=8_000_000, tries=2)
    return data_url(img, max_side=side)


def vision_json(text):
    m = re.search(r'\{.*\}', text or '', re.S)
    if not m:
        return {}
    try:
        return json.loads(m.group(0))
    except Exception:
        return {}


def ask_vision(base, key, model, scene, batch):
    """One look at up to 10 pictures. Returns {id: {fit, why}}."""
    content = [{'type': 'text', 'text': (
        'You pick photographs to use as full-screen backdrops for a scene in a tabletop roleplaying game.\n'
        f'The scene: "{scene}".\n'
        'Rate each numbered picture from 0 to 10 for how well it works as that backdrop:\n'
        '- most important: it really shows that kind of place (the right building, room or street, not something that only shares a word);\n'
        '- a wide view of the place itself, not a close-up of one object, a sign, food or a product;\n'
        '- no people as the subject, no news captions, logos, watermarks, text overlays, collages, maps, diagrams or screenshots;\n'
        '- night, or a picture that could pass for night, is a small plus.\n'
        'Reply with JSON only: {"ratings":[{"n":1,"fit":7,"why":"a few words"}, ...]} with one entry per picture.')}]
    for i, (cid, url) in enumerate(batch, 1):
        content.append({'type': 'text', 'text': f'Picture {i}:'})
        content.append({'type': 'image_url', 'image_url': {'url': url}})
    head = {'Content-Type': 'application/json', 'HTTP-Referer': 'https://foundryvtt.com', 'X-Title': 'VtM Scene Scout'}
    if key:
        head['Authorization'] = f'Bearer {key}'
    body = {'model': model, 'messages': [{'role': 'user', 'content': content}], 'temperature': 0, 'max_tokens': 1200}
    r = requests.post(f'{base}/chat/completions', headers=head, json=body, timeout=120)
    if not r.ok:
        raise RuntimeError(or_error(r, base))
    j = r.json()
    msg = ((j.get('choices') or [{}])[0].get('message') or {})
    text = msg.get('content') if isinstance(msg.get('content'), str) else ' '.join(p.get('text', '') for p in (msg.get('content') or []) if isinstance(p, dict))
    out = {}
    for row in vision_json(text).get('ratings') or []:
        try:
            n = int(row.get('n'))
            fit = max(0, min(10, int(round(float(row.get('fit'))))))
        except Exception:
            continue
        if 1 <= n <= len(batch):
            out[batch[n - 1][0]] = dict(fit=fit, why=str(row.get('why') or '')[:80])
    return out, (j.get('usage') or {}).get('cost')


def do_vision(body):
    """POST /vision {orBase, orKey, model?, scene, candidates:[{id, thumb}]} -> {model, ratings:{id:{fit, why}}, cost, errors}"""
    base, key = or_base(body), or_key(body)
    scene = (body.get('scene') or '').strip()
    if not scene:
        raise ValueError('No scene to look for.')
    model = pick_vision_model(base, key, (body.get('model') or '').strip())
    if not model:
        raise RuntimeError(f'{service_name(base)}: no model that can look at pictures was found. Set one under Options → AI look model.')
    cands = [c for c in (body.get('candidates') or []) if c.get('id') and c.get('thumb')][:90]
    with VISION_LOCK:
        try:
            memo = json.loads(VISION_CACHE_FILE.read_text('utf-8'))
        except Exception:
            memo = {}
    mkey = lambda c: hashlib.sha1(f'{model}|{scene.lower()}|{c["thumb"]}'.encode()).hexdigest()[:16]
    ratings, todo = {}, []
    for c in cands:
        hit = memo.get(mkey(c))
        if hit:
            ratings[c['id']] = hit
        else:
            todo.append(c)
    # the pictures, small, in parallel
    pics = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = {pool.submit(thumb_data, c['thumb']): c for c in todo}
        for f in as_completed(futs):
            try:
                pics[futs[f]['id']] = f.result()
            except Exception:
                pass
    todo = [c for c in todo if c['id'] in pics]
    batches = [[(c['id'], pics[c['id']]) for c in todo[i:i + 10]] for i in range(0, len(todo), 10)]
    errors, cost = [], 0.0
    with ThreadPoolExecutor(max_workers=4) as pool:
        futs = [pool.submit(ask_vision, base, key, model, scene, b) for b in batches]
        for f in as_completed(futs):
            try:
                got, c_ = f.result()
                ratings.update(got)
                cost += float(c_ or 0)
            except Exception as e:
                if str(e) not in errors:
                    errors.append(str(e))
    by_id = {c['id']: c for c in cands}
    for cid, r in ratings.items():
        if cid in by_id:
            memo[mkey(by_id[cid])] = r
    with VISION_LOCK:
        try:
            if len(memo) > 5000:
                memo = dict(list(memo.items())[-4000:])
            VISION_CACHE_FILE.write_text(json.dumps(memo), 'utf-8')
        except Exception:
            pass
    return dict(model=model, service=service_name(base), ratings=ratings, cost=round(cost, 4) if cost else None, errors=errors)


HEALTH_CACHE = {'at': 0, 'hf': None}


def do_health(fresh=False):
    info = dict(defaultStyle=DEFAULT_STYLE, ok=True, version=VERSION, dataRoot=str(DATA_ROOT), higgsfield=bool(higgsfield_bin()),
                openrouter=bool(or_key()), aiService=service_name(or_base()) if or_key() else '', keys={s: bool(load_config().get(k)) for s, k in KEYED.items()},
                pexels=bool(load_config().get('pexelsKey')), credits=None)
    if info['higgsfield']:
        # Asking the Higgsfield CLI takes a few seconds, so its answer is kept for a minute (opening Scout is instant)
        if not fresh and HEALTH_CACHE['hf'] and time.time() - HEALTH_CACHE['at'] < 60:
            info.update(HEALTH_CACHE['hf'])
            return info
        try:
            p = subprocess.run([higgsfield_bin(), 'account', 'status'], capture_output=True, text=True, timeout=20)
            m = re.search(r'([\d.]+)\s+credits', p.stdout or '')
            hf = dict(credits=float(m.group(1)) if m else None, higgsfieldSignedIn=p.returncode == 0)
        except Exception:
            hf = dict(credits=None, higgsfieldSignedIn=False)
        HEALTH_CACHE.update(at=time.time(), hf=hf)
        info.update(hf)
    return info


# ----------------------------------------------------------------------------
# HTTP
# ----------------------------------------------------------------------------

class Handler(BaseHTTPRequestHandler):
    server_version = 'VtmSceneScout/0.1'

    def _cors(self):
        origin = self.headers.get('Origin') or '*'
        self.send_header('Access-Control-Allow-Origin', origin)
        self.send_header('Vary', 'Origin')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Allow-Private-Network', 'true')

    def _json(self, code, obj):
        data = json.dumps(obj).encode('utf-8')
        self.send_response(code)
        self._cors()
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _stream(self, events):
        """Newline-separated JSON, one event per line, sent as each happens; the connection closes at the end."""
        self.send_response(200)
        self._cors()
        self.send_header('Content-Type', 'application/x-ndjson')
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        self.close_connection = True
        try:
            for ev in events:
                self.wfile.write((json.dumps(ev) + '\n').encode('utf-8'))
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            return                      # the panel stopped listening (a new search, or it closed)
        except Exception as e:
            traceback.print_exc()
            try:
                self.wfile.write((json.dumps(dict(type='error', error=str(e) or e.__class__.__name__)) + '\n').encode('utf-8'))
            except Exception:
                pass

    def log_message(self, fmt, *args):
        sys.stderr.write('[scout] ' + (fmt % args) + '\n')

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if path == '/health':
            return self._json(200, do_health(fresh='fresh' in (urlparse(self.path).query or '')))
        if path.startswith('/cache/'):
            f = CACHE / Path(unquote(path[7:])).name
            if not f.exists():
                return self._json(404, {'error': 'not found'})
            data = f.read_bytes()
            self.send_response(200)
            self._cors()
            self.send_header('Content-Type', 'image/jpeg' if f.suffix == '.jpg' else 'image/png')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        self._json(404, {'error': 'unknown endpoint'})

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            n = int(self.headers.get('Content-Length') or 0)
            body = json.loads(self.rfile.read(n) or b'{}')
            if path == '/shutdown':
                # Only a program on this PC can send this header without the browser asking first (our CORS
                # answer doesn't allow it), so a web page can't stop the helper.
                if self.headers.get('X-Scout-Shutdown') != '1':
                    return self._json(403, {'error': 'not allowed'})
                self._json(200, {'ok': True})
                print('Asked to stop by a newer helper. Bye.')
                threading.Thread(target=lambda: SERVER.get('srv') and SERVER['srv'].shutdown(), daemon=True).start()
                return
            if path == '/search' and body.get('stream'):
                return self._stream(search_events(body))
            fn = {'/search': do_search, '/prepare': do_prepare, '/generate': do_generate, '/import': do_import, '/aimodels': do_ai_models, '/vision': do_vision}.get(path)
            if not fn:
                return self._json(404, {'error': 'unknown endpoint'})
            self._json(200, fn(body))
        except Exception as e:
            traceback.print_exc()
            self._json(400, {'error': str(e) or e.__class__.__name__})


VERSION = '0.12.0'
FALLBACK_PORTS = [30787, 30797, 30807]   # tried when Windows won't let us have PORT (the Scout panel looks for these too)


LOCAL = requests.Session()
LOCAL.trust_env = False                  # talking to ourselves on this PC: never through a proxy


def ask_running(port, timeout=1.5):
    """What answers on this port: the helper's /health as a dict, or None if nothing (or something else) does."""
    try:
        r = LOCAL.get(f'http://127.0.0.1:{port}/health', timeout=timeout)
        data = r.json()
        return data if isinstance(data, dict) and data.get('ok') and 'dataRoot' in data else None
    except Exception:
        return None


def windows_pid_on(port):
    """Windows: the process listening on 127.0.0.1:port, from netstat, or None."""
    try:
        out = subprocess.run(['netstat', '-ano', '-p', 'TCP'], capture_output=True, text=True, timeout=10).stdout
    except Exception:
        return None
    for line in out.splitlines():
        parts = line.split()
        if len(parts) >= 5 and parts[1].endswith(f':{port}') and parts[3].upper() == 'LISTENING':
            return int(parts[4])
    return None


def windows_command_line(pid):
    try:
        out = subprocess.run(['powershell', '-NoProfile', '-Command',
                              f'(Get-CimInstance Win32_Process -Filter "ProcessId={int(pid)}").CommandLine'],
                             capture_output=True, text=True, timeout=15).stdout
        return out.strip()
    except Exception:
        return ''


def stop_old_helper(port):
    """
    An older Scene Scout helper holds the port (often the one Foundry Companion started minimized when
    Foundry opened, still running the old code). Ask it to stop; helpers before 0.6.1 can't be asked,
    so on Windows the process listening on the port is ended, but only if it is a scout_server.py.
    Returns True when the port is free again.
    """
    try:
        LOCAL.post(f'http://127.0.0.1:{port}/shutdown', headers={'X-Scout-Shutdown': '1'}, timeout=3)
    except Exception:
        pass
    for _ in range(10):
        if not ask_running(port, timeout=0.5):
            return True
        time.sleep(0.3)
    if os.name == 'nt':
        pid = windows_pid_on(port)
        if pid and pid != os.getpid() and 'scout_server.py' in windows_command_line(pid):
            print(f'Stopping the old Scene Scout helper (process {pid})…')
            subprocess.run(['taskkill', '/PID', str(pid), '/F'], capture_output=True)
            for _ in range(20):
                time.sleep(0.25)
                if not ask_running(port, timeout=0.5):
                    return True
    return False


def bind(port):
    try:
        return ThreadingHTTPServer(('127.0.0.1', port), Handler)
    except OSError as e:
        return e


def main():
    # 1. Is a Scene Scout helper already running on our port?
    running = ask_running(PORT)
    if running:
        if running.get('version') == VERSION:
            print(f'Scene Scout helper {VERSION} is already running on http://127.0.0.1:{PORT} (perhaps minimized, or started by Foundry Companion).')
            print('Nothing to do: this window can be closed.')
            return
        print(f'An older Scene Scout helper ({running.get("version", "?")}) is running on port {PORT}. Replacing it with {VERSION}…')
        if not stop_old_helper(PORT):
            print('Could not stop it. Close the other "Scene Scout helper" window (check the taskbar for a minimized one), then start this again.')
            return

    # 2. Take the port; if Windows refuses it, say why and try a few others the Scout panel also looks at
    srv = bind(PORT)
    port = PORT
    if isinstance(srv, OSError):
        err = srv
        print(f'Windows would not let the helper use port {PORT} ({err.__class__.__name__}: {err}).')
        if os.name == 'nt':
            pid = windows_pid_on(PORT)
            if pid:
                cmd = windows_command_line(pid)
                print(f'Port {PORT} is held by process {pid}: {cmd or "(unknown program)"}')
            else:
                print('No program is using it, so Windows has probably reserved it (Hyper-V, WSL or Docker reserve blocks of ports).')
                print('To see the reserved ranges:  netsh interface ipv4 show excludedportrange protocol=tcp')
        for alt in FALLBACK_PORTS:
            srv = bind(alt)
            if not isinstance(srv, OSError):
                port = alt
                print(f'Using port {alt} instead. The Scout panel finds it by itself.')
                break
        else:
            print('No free port found. Set SCOUT_PORT to a free port, start again, and put that address under Scene Scout\'s "Helper address" setting.')
            return

    print(f'Scene Scout helper {VERSION} on http://127.0.0.1:{port}')
    print(f'Foundry Data folder: {DATA_ROOT}')
    print(f'Higgsfield CLI: {higgsfield_bin() or "not found"}')
    print('Leave this window open while you use Scene Scout in Foundry. Ctrl+C to stop.')
    SERVER['srv'] = srv
    try:
        srv.serve_forever()
    finally:
        srv.server_close()             # let a newer helper have the port at once


SERVER = {}


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'search':
        print(json.dumps(do_search({'query': ' '.join(sys.argv[2:]), 'city': 'Las Vegas'}), indent=1)[:4000])
    else:
        main()
