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
  POST /generate {mode:'new'|'restyle'|'fixup'|'revise'|'touchup', prompt, change? (revise), candidate?, model? ('or:<slug>' = OpenRouter), orKey?, orSize?, style?, avoid?}
                                                           -> {candidate}
  POST /quality  {candidate, upTo?, orBase?, orKey?, model?}  (0.14.0)
                                                           -> {needs, reasons, width, height, cropW, sharp, watermark}
  POST /page     {url}            -> {candidates, title, page, skipped}   every big picture on a web page (0.15.0)
  GET  /inbox?after=N&boot=B       -> {boot, seq, candidates, dir}        pictures sent by the bookmark or dropped in the inbox folder
  POST /inbox/add {items, page, title, whole?} -> {added, skipped}        (the Send to Scout window)
  POST /inbox/open                 -> opens the Scout inbox folder
  GET  /send#<json>                -> the Send to Scout window the bookmark opens
  POST /setkey   {name, value}     -> saves the Mapillary key in config.json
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
from html.parser import HTMLParser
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

def search_wikimedia(q, limit, loose=False):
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


def search_openverse(q, limit, loose=False):
    r = HTTP.get('https://api.openverse.org/v1/images/', timeout=20, params=dict(
        q=q, page_size=min(20, limit * 2), **({} if loose else dict(aspect_ratio='wide', size='large'))))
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


def search_pexels(q, limit, loose=False):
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


def search_unsplash(q, limit, loose=False):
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


def search_flickr(q, limit, loose=False):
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


def search_brave(q, limit, loose=False):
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
                 params=dict(q=f'{q} {"" if loose else "4k "}{STOCK_EXCLUDE}', count=100, safesearch='off'))   # one request, as many results as allowed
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
           'pexels': search_pexels, 'unsplash': search_unsplash, 'flickr': search_flickr,
           'mapillary': lambda q, limit, loose=False: []}     # 0.15.0: not a word search; street photos of a named place (mapillary_near)
PAID_ONE_QUERY = {'brave'}
KEYED = {'brave': 'braveKey', 'pexels': 'pexelsKey', 'unsplash': 'unsplashKey', 'flickr': 'flickrKey', 'mapillary': 'mapillaryKey'}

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


# ----------------------------------------------------------------------------
# 0.13.0: named places. "Spectra Paradise Motel" is one real motel, not any motel: find its real name and address,
# search for it several ways, and put the photos that really are it first.
# ----------------------------------------------------------------------------

PLACE_KINDS = ('motel', 'motor inn', 'inn', 'hotel', 'casino', 'resort', 'lodge', 'suites', 'bar', 'tavern', 'saloon', 'pub',
               'lounge', 'club', 'nightclub', 'diner', 'cafe', 'café', 'coffee', 'restaurant', 'grill', 'steakhouse', 'buffet',
               'chapel', 'church', 'cathedral', 'temple', 'mosque', 'synagogue', 'station', 'hospital', 'clinic', 'school',
               'college', 'university', 'museum', 'theater', 'theatre', 'arena', 'stadium', 'mall', 'plaza', 'center', 'centre',
               'tower', 'building', 'apartments', 'apartment', 'condos', 'hall', 'park', 'library', 'bank', 'pawn', 'liquor',
               'market', 'store', 'shop', 'warehouse', 'bridge', 'dam', 'airport', 'terminal', 'garage', 'cemetery', 'mortuary',
               'funeral home', 'gym', 'spa', 'salon', 'bowling', 'arcade', 'cinema', 'bakery', 'pharmacy', 'laundromat',
               'gas station', 'strip club', 'gentlemen\'s club', 'cabaret', 'courthouse', 'jail', 'detention center', 'substation',
               'boulevard', 'street', 'avenue', 'road', 'highway', 'drive', 'lane', 'way', 'square', 'district')
STREET_KINDS = {'boulevard', 'street', 'avenue', 'road', 'highway', 'drive', 'lane', 'way', 'district', 'square'}
NAME_GLUE = {'of', 'the', 'de', 'la', 'le', 'and', '&', "n'", 'at', 'on'}
PLACE_FILE = CACHE / 'places.json'
PLACE_LOCK = threading.Lock()
PLACE_TTL = 30 * 24 * 3600


def heuristic_place(query, city):
    """A named place in the search words, or '': a quoted name, or two or more words in a row that start with a capital
    ('Spectra Paradise Motel at 3 AM' -> 'Spectra Paradise Motel'). The city on its own is not a place."""
    m = re.search(r'["“”]([^"“”]{3,80})["“”]', query)
    if m:
        return m.group(1).strip()
    words = re.findall(r"[A-Za-z0-9&'’.-]+", subject_of(query))
    city_l = (city or '').lower()
    best, run = '', []

    def close():
        nonlocal best, run
        while run and run[-1].lower() in NAME_GLUE:
            run.pop()
        caps = [w for w in run if w[0].isupper() or w[0].isdigit()]
        name = ' '.join(run)
        if len(caps) >= 2 and name.lower() != city_l and name.lower() not in city_l and len(name) > len(best):
            best = name
        run = []

    for w in words:
        if w[0].isupper() or (w[0].isdigit() and run):
            run.append(w)
        elif run and w.lower() in NAME_GLUE:
            run.append(w)
        else:
            close()
    close()
    if best and city and best.lower().endswith(' ' + city_l):
        best = best[: -len(city) - 1].strip()
    return best


def kind_of(name):
    low = (name or '').lower()
    for k in sorted(PLACE_KINDS, key=len, reverse=True):
        if re.search(rf'\b{re.escape(k)}\b', low):
            return k
    return ''


def distinct_words(name, city=''):
    """The words that tell this place from others of its kind: 'Spectra Paradise Motel' -> ['spectra', 'paradise']."""
    kinds = set(w for k in PLACE_KINDS for w in k.split())
    city_w = set(re.findall(r'[a-z0-9]+', (city or '').lower()))
    words = re.findall(r'[a-z0-9]+', (name or '').lower())
    keep = [w for w in words if w not in STOPWORDS and w not in kinds and w not in city_w and w not in NAME_GLUE and len(w) > 1]
    return keep or [w for w in words if len(w) > 2][:2]


def osm_lookup(name, city):
    """OpenStreetMap's free place search: the place's name and address as mapped ({} when not found or offline)."""
    try:
        r = HTTP.get('https://nominatim.openstreetmap.org/search', timeout=8, headers=UA, params=dict(
            q=f'{name}, {city}' if city else name, format='jsonv2', addressdetails=1, limit=3, namedetails=1))
        r.raise_for_status()
        want = set(distinct_words(name, city))
        for row in r.json() or []:
            nm = (row.get('namedetails') or {}).get('name') or row.get('name') or ''
            if want and not want & set(re.findall(r'[a-z0-9]+', nm.lower())):
                continue
            a = row.get('address') or {}
            street = a.get('road') or ''
            num = a.get('house_number') or ''
            town = a.get('city') or a.get('town') or a.get('village') or city
            out = dict(name=nm, street=street, address=' '.join(x for x in (num, street) if x) + (f', {town}' if town else ''),
                       kind=row.get('type') or '')
            try:
                out['lat'], out['lon'] = float(row['lat']), float(row['lon'])
            except (KeyError, TypeError, ValueError):
                pass
            return out
    except Exception as e:
        print('[scout] place lookup (OpenStreetMap) skipped:', e.__class__.__name__)
    return {}


def ai_place(query, city, base, key):
    """Ask the Forge's AI service whether the words name one real place, and for its real name, other names and address."""
    model = pick_vision_model(base, key, '')
    if not model:
        return {}
    prompt = (f'Search words for a photo of a place in {city or "any city"}: "{query}".\n'
              'If they name, or clearly mean, one specific real place (a business, hotel, motel, casino, bar, club, building, '
              'street or landmark), identify it, even if the words are a bit off (a shortened, older or misspelled name). '
              'If they describe a kind of place (a seedy motel, a police station), it is not specific.\n'
              'Reply with JSON only: {"specific": true, "name": "its name as on its sign", "aka": ["other or older names"], '
              '"address": "street address, city", "street": "the street it is on", "kind": "motel", "sure": true}. '
              'Use "sure": false when you are guessing; leave out what you do not know. Not specific: {"specific": false}.')
    head = {'Content-Type': 'application/json', 'HTTP-Referer': 'https://foundryvtt.com', 'X-Title': 'VtM Scene Scout'}
    if key:
        head['Authorization'] = f'Bearer {key}'
    r = requests.post(f'{base}/chat/completions', headers=head, timeout=20, json={
        'model': model, 'messages': [{'role': 'user', 'content': prompt}], 'temperature': 0, 'max_tokens': 400})
    if not r.ok:
        raise RuntimeError(or_error(r, base))
    msg = ((r.json().get('choices') or [{}])[0].get('message') or {})
    text = msg.get('content') if isinstance(msg.get('content'), str) else ' '.join(x.get('text', '') for x in (msg.get('content') or []) if isinstance(x, dict))
    return vision_json(text)


def place_queries(pl, city, query):
    """Ways to search for one place: its name with the city, its name alone, other names, its address, the name without
    the kind of place ('Spectra Paradise'), the street with the kind of place."""
    name, city_s = pl['name'], (f' {city}' if city else '')
    out = [f'{name}{city_s}', f'"{name}"']
    typed = heuristic_place(query, city) or subject_of(query)
    if typed.lower() != name.lower():
        out.append(f'{typed}{city_s}')
    out += [f'{a}{city_s}' for a in pl.get('aka', [])[:2]]
    if pl.get('address'):
        out.append(pl['address'] if not city or city.lower() in pl['address'].lower() else f'{pl["address"]}{city_s}')
    short = ' '.join(w for w in name.split() if w.lower() not in set(x for k in PLACE_KINDS for x in k.split()))
    if short and short.lower() != name.lower() and len(short) > 3:
        out.append(f'{short}{city_s}')
    if pl.get('street') and pl.get('kind'):
        out.append(f'{pl["kind"]} {pl["street"]}{city_s}')
    seen, res = set(), []
    for q in out:
        k = q.lower().strip()
        if k and k not in seen:
            seen.add(k)
            res.append(q.strip())
    return res


def find_place(query, city, base='', key=''):
    """The named place a search is about: {name, typed, aka, address, street, kind, words, sure, queries}, or None for a kind
    of place ("seedy motel"). Kept for a month (the same words in the same city)."""
    mkey = hashlib.sha1(f'{query.lower().strip()}|{(city or "").lower()}|{bool(base)}'.encode()).hexdigest()[:16]
    with PLACE_LOCK:
        try:
            memo = json.loads(PLACE_FILE.read_text('utf-8'))
        except Exception:
            memo = {}
    hit = memo.get(mkey)
    if hit and time.time() - hit.get('at', 0) < PLACE_TTL:
        return hit.get('place')
    typed = heuristic_place(query, city)
    pl = None
    ai_said_no = False
    if base:
        try:
            ai = ai_place(query, city, base, key)
            ai_said_no = ai.get('specific') is False
            if ai.get('specific') and ai.get('name'):
                pl = dict(name=str(ai['name']).strip(), aka=[str(a).strip() for a in (ai.get('aka') or []) if str(a).strip()][:3],
                          address=str(ai.get('address') or '').strip(), street=str(ai.get('street') or '').strip(),
                          kind=str(ai.get('kind') or '').strip().lower(), sure=bool(ai.get('sure', True)), by='ai')
        except Exception as e:
            print('[scout] place lookup (AI) skipped:', e)
    if not pl and typed:
        pl = dict(name=typed, aka=[], address='', street='', kind=kind_of(typed), sure=False, by='words')
        # "an abandoned motel off Boulder Highway" is about a motel near a named road, not the road itself: the name only adds
        # searches, and the usual on-topic rules still rank the pictures
        rest = re.sub(re.escape(typed), ' ', subject_of(query), flags=re.I)
        pl['strict'] = not ai_said_no and not (pl['kind'] in STREET_KINDS and kind_of(rest))
    elif pl:
        pl['strict'] = True
    if pl:
        osm = osm_lookup(pl['name'], city) or (osm_lookup(typed, city) if typed and typed.lower() != pl['name'].lower() else {})
        if osm:
            if osm.get('name') and osm['name'].lower() != pl['name'].lower() and osm['name'] not in pl['aka']:
                pl['aka'] = [osm['name']] + pl['aka']
            pl['address'] = pl['address'] or osm.get('address', '')
            pl['street'] = pl['street'] or osm.get('street', '')
            pl['sure'] = True
            pl['mapped'] = True
            if osm.get('lat') is not None:
                pl['lat'], pl['lon'] = osm['lat'], osm['lon']
        pl['kind'] = pl['kind'] or kind_of(pl['name']) or kind_of(query)
        pl['typed'] = typed or subject_of(query)
        names = [pl['name'], pl['typed']] + pl['aka']
        pl['words'] = [distinct_words(n, city) for n in names if n]
        pl['queries'] = place_queries(pl, city, query)
    memo[mkey] = dict(at=time.time(), place=pl)
    with PLACE_LOCK:
        try:
            if len(memo) > 2000:
                memo = dict(list(memo.items())[-1500:])
            PLACE_FILE.write_text(json.dumps(memo), 'utf-8')
        except Exception:
            pass
    return pl


def place_match(c, pl):
    """How surely a picture is of the named place (0..1), from its title, page address and file name:
    1 when every telling word of one of its names is there (or its street number and street)."""
    hay = ' ' + re.sub(r'[^a-z0-9]+', ' ', ' '.join(str(c.get(k) or '') for k in ('title', 'page', 'full', 'credit', 'original')).lower()) + ' '
    best = 0.0
    for words in pl.get('words') or []:
        if not words:
            continue
        hit = sum(1 for w in words if f' {w}' in hay or (len(w) > 4 and w in hay))
        best = max(best, hit / len(words))
    addr = re.match(r'\s*(\d+)\s+(.+?)(,|$)', pl.get('address') or '')
    if addr:
        num, street = addr.group(1), re.sub(r'[^a-z0-9]+', ' ', addr.group(2).lower()).split()
        if f' {num} ' in hay and street and street[0] in hay:
            best = max(best, 1.0)
    return best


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
        r = HTTP.get(url, timeout=60 if tries > 1 else 20, stream=True, headers=FETCH_HEADERS.get(url))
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


FULL_MEMO = {}                      # url -> picture: the quality check, Touch up and Save fetch the same one in a row
FULL_LOCK = threading.Lock()


def fetch_full(url):
    """fetch_image for the full picture, kept in memory for the next step (the last 3; each caller gets its own copy)."""
    with FULL_LOCK:
        hit = FULL_MEMO.get(url)
    if hit is None:
        hit = fetch_image(url)
        with FULL_LOCK:
            FULL_MEMO[url] = hit
            while len(FULL_MEMO) > 3:
                FULL_MEMO.pop(next(iter(FULL_MEMO)))
    return hit.copy()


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


def or_run(slug, prompt, images=(), size='2K', key='', base=OR_URL, think=None, aspect='16:9'):
    """Make one picture (16:9 unless `aspect` says otherwise) with an AI service's image model. Returns (PIL image, cost in USD or None)."""
    base = (base or OR_URL).rstrip('/')
    name = service_name(base)
    if not key and is_openrouter(base):
        raise RuntimeError('No OpenRouter key. Paste one under Options, or connect the Forge first.')
    size = size if size in OR_SIZES else '2K'
    model = proxy_model(slug, base, key)
    # "Think hard" (what Higgsfield turned on): the flash Nano Bananas plan the picture before drawing it. Pro always thinks.
    if think is None:
        think = any(w in model.lower() for w in ('nano-banana-2', 'nano-banana-3', 'flash-image'))
    hard = {'on': bool(think)}
    head = {'Content-Type': 'application/json', 'HTTP-Referer': 'https://foundryvtt.com', 'X-Title': 'VtM Scene Scout'}
    if key:
        head['Authorization'] = f'Bearer {key}'
    refs = [{'type': 'image_url', 'image_url': {'url': data_url(f)}} for f in images]

    def via_images():
        body = {'model': model, 'prompt': prompt, 'aspect_ratio': aspect, 'resolution': size, 'n': 1, 'response_format': 'b64_json'}
        if refs:
            body['input_references'] = refs
        return requests.post(f'{base}/images', headers=head, json=body, timeout=600)

    def via_chat():
        content = [{'type': 'text', 'text': prompt}] + refs
        chat = {'model': model, 'modalities': ['image', 'text'], 'messages': [{'role': 'user', 'content': content}],
                'image_config': {'aspect_ratio': aspect, 'image_size': size},
                # Google's own OpenAI-style endpoint and Gemini proxies read these
                'generationConfig': {'responseModalities': ['TEXT', 'IMAGE'], 'imageConfig': {'aspectRatio': aspect, 'imageSize': size}}}
        # Google's OpenAI-compatible form (what Gemini gateways often pass on): extra_body.google
        chat['extra_body'] = {'google': {'image_config': {'aspect_ratio': aspect, 'image_size': size}}}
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
             'generationConfig': {'responseModalities': ['TEXT', 'IMAGE'], 'imageConfig': {'aspectRatio': aspect, 'imageSize': size}}}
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
        # 0.15.0: a web page brings all its big pictures; a picture comes at the biggest size its site keeps
        img = fetch_quick(url, body.get('page') or '')
        if img is None and not IMG_EXT.search(urlparse(url).path):
            try:
                return do_page({'url': url})
            except ValueError:
                raise
            except Exception as e:
                raise ValueError(f'That site would not hand the page over ({e.__class__.__name__}). Use the Send to Scout bookmark on it instead.')
        if img is None:
            try:
                img = fetch_image(url)
            except Exception as e:
                raise ValueError(f'That site would not hand the image over ({e.__class__.__name__}). '
                                 'Save the image to your PC and drag the file in instead.')
        big, best = upsize(url, body.get('page') or '', have=img)
        title = unquote(Path(urlparse(url).path).stem) or urlparse(url).netloc
        c = web_candidate(big, best, title, body.get('page') or '')
        if best != url:
            c.setdefault('tags', []).insert(0, 'full size found')
        return dict(candidate=c)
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


def ask_sources(queries, sources, limit, most=4, paid=1, loose=False):
    """Every query on every source at the same time (they used to run one after another, each allowed
    20 seconds, so a slow source held up the rest). Results keep the order query by query, source by source.
    Brave is paid per request: only the first `paid` queries go to it (two for a named place, 0.13.0)."""
    jobs = [(qi, q, s) for qi, q in enumerate(queries[:most]) for s in sources
            if not (s in PAID_ONE_QUERY and qi >= paid)]
    results, errors = {}, []
    if not jobs:
        return [], errors
    with ThreadPoolExecutor(max_workers=min(12, len(jobs))) as pool:
        futures = {pool.submit(SOURCES[s], q, limit, **({'loose': True} if loose else {})): (qi, s) for qi, q, s in jobs}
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
    # 0.13.0: a named place ("Spectra Paradise Motel"): its real name, other names and address lead the search
    place = None
    if body.get('places', True):
        base = or_base(body) if (body.get('orBase') or body.get('orKey')) else ''
        place = find_place(query, city, base, or_key(body) if base else '')
    if place and place.get('strict', True):
        lead = place['queries']
        queries = lead + [q for q in queries if q.lower() not in {x.lower() for x in lead}]
    elif place:
        queries = queries[:3] + [q for q in place['queries'][:3] if q.lower() not in {x.lower() for x in queries}]

    avoid = avoid_list(body.get('avoid'))
    key = search_key(query, city, sources, queries + ['avoid:' + '|'.join(avoid), 'place:' + json.dumps(place, sort_keys=True)], limit, min_w)
    cached_file = SEARCH_CACHE / f'{key}.json'
    if not body.get('fresh') and cached_file.exists() and time.time() - cached_file.stat().st_mtime < SEARCH_TTL:
        try:
            old = json.loads(cached_file.read_text('utf-8'))
            yield dict(type='start', queries=old['queries'], total=len(old['candidates']), errors=old.get('errors', []), cached=True, place=old.get('place'))
            for c in old['candidates']:
                yield dict(type='card', candidate=c)
            yield dict(type='done', errors=old.get('errors', []), cached=True)
            return
        except Exception:
            pass                                    # a damaged cache file: search again

    strict = bool(place and place.get('strict', True))
    words_only = [s for s in sources if s != 'mapillary']
    if place:
        raw, errors = ask_sources(queries, words_only, limit, most=7, paid=2 if strict else 1, loose=strict)
    else:
        raw, errors = ask_sources(queries, words_only, limit)
    street = []
    if 'mapillary' in sources and place:
        try:
            street = mapillary_near(place, city)
        except Exception as e:
            errors.append(f'mapillary: {e.__class__.__name__}')
    seen, cands = set(), []

    def keep(batch):
        for c in batch:
            k = c['full'].split('?')[0]
            if k in seen:
                continue
            seen.add(k)
            w, h = c.get('width') or 0, c.get('height') or 0
            if place:
                c['place'] = round(place_match(c, place), 2)
            if strict:
                # a photo of the place itself is worth having even when it is small or not wide (Night fix widens it);
                # other pictures still have to be wide
                if c['place'] >= 1:
                    if (w and w < 480) or (w and h and w / h < 0.6):
                        continue
                    cands.append(c)
                    continue
                if (w and w < 800) or (w and h and w / h < 1.15):
                    continue
                cands.append(c)
                continue
            if w and w < (min(min_w, 1280) if c.get('source') == 'web' else min_w):
                continue
            if w and h and w / h < 1.15:      # keep wide shots only
                continue
            cands.append(c)

    keep(raw)
    for c in street:                                # 0.15.0: taken at the place itself, whatever their size or title
        if c['full'].split('?')[0] not in seen:
            seen.add(c['full'].split('?')[0])
            c['place'] = 1.0
            cands.append(c)
    # 0.11.0: too few? Ask again for the plain kind of place ("parking lot night"), without names
    broad = broad_query(query, city)
    if strict and sum(1 for c in cands if c.get('place', 0) >= 1) >= 6:
        broad = ''                                  # enough photos of the place itself: no need for any motel at night
    if len(cands) < 24 and broad and all(q.lower() != broad for q in queries):
        more, errs2 = ask_sources([broad], [x for x in sources if x not in PAID_ONE_QUERY], limit)
        keep(more)
        errors += [e for e in errs2 if e not in errors]
        queries = queries + [broad]
    # Score more than we show, so relevance has something to choose from (on-topic ones first)
    words = subject_words(query, city)
    for c in cands:
        c['relevance'] = 1.0 if c.get('source') == 'mapillary' else round(relevance(c, words), 2)
        if strict:
            # the place itself first; something that only shares the kind of place ("a motel") is not on topic
            c['relevance'] = 1.0 if c['place'] >= 1 else round(min(0.45, 0.45 * c['place'] + 0.2 * c['relevance']), 2)
    on = [c for c in cands if c['relevance'] >= 0.5]
    off = [c for c in cands if c['relevance'] < 0.5]
    cands = (on + off)[: min(90, limit * 3)]
    yield dict(type='start', queries=queries, total=len(cands), errors=errors, cached=False, place=place)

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
        if c.get('source') == 'mapillary':
            c.setdefault('tags', []).insert(0, 'street photo')
            c.setdefault('notes', []).append('daytime? Night fix it')
        if place and c.get('place', 0) >= 1:
            c.setdefault('tags', []).insert(0, 'the place')
        elif c['relevance'] >= 0.5:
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
        cached_file.write_text(json.dumps(dict(queries=queries, candidates=done, errors=errors, place=place)), 'utf-8')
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
        if not known and img.width / max(1, img.height) < (0.6 if c.get('place', 0) >= 1 else 1.15):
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
        img = fetch_full(c['full'])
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
                crop=crop, log=log, score=c.get('score'), saved=time.strftime('%Y-%m-%d %H:%M'),
                model=c.get('model'), prompt=c.get('prompt'))
    path.with_suffix('.json').write_text(json.dumps(meta, indent=2), 'utf-8')
    return dict(path=rel, width=img.width, height=img.height, bytes=path.stat().st_size, log=log)


DEFAULT_STYLE = (
    # 0.18.0: camera-first, like the panel's Default vibe (scripts/vibes.js). Grain, a little softness and clipped
    # lights are what make a night photo read as real; "clean, sharp, clear detail" gave the glossy AI look.
    'A real night photograph, handheld on a full-frame camera, 35mm lens at f/1.8, ISO 3200, eye level, natural '
    'off-centre framing. Lit only by what is really there; true blacks where nothing is lit, and bright sources may '
    'clip a little. Fine sensor grain in the shadows, slight softness toward the edges, natural mixed white balance '
    '(sodium orange, cool LED, warm tungsten). Real materials with wear, dust and scuffs. Screens are off, and signs '
    'appear only where the place really has them.')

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
    """0.12.0 "Fix up": the same place, made a 16:9 night backdrop at high quality.
    0.16.0: a relight, not a redraw. The old prompt listed outdoor night lights (street lights, neon, headlights, dark sky)
    and appended the whole house style as instructions, so for a room the model opened up windows and doors to show a lit city."""
    keep = ('Keep every wall, window, door, curtain and blind exactly where it is and exactly the size it is, open or shut as it is now: '
            'do not add, widen, open or uncover any window, door or opening, and do not add a view, sky or skyline that is not already visible. '
            'Keep every piece of furniture, object, sign and landmark where it is, and the same camera position, lens and framing.')
    return (f'Relight the first image as the same place at night. This is a lighting change only, not a new picture. {keep} '
            f'{wider_note(w, h)} In any area you extend, only continue what is already there; never add new windows, doors or openings. '
            'Make it deep night, around 3 AM. Light it only with sources that are already in the picture or would really be on there at that hour: '
            'indoors, its own lamps, screens and ceiling lights, and whatever weak light comes through the windows it already has '
            '(dark glass, at most faint far-off lights beyond); outdoors, its own street lights, signs, lit windows and headlights under a dark sky. '
            'If it is already night, keep it night and only improve it. '
            'Render it as a sharp, detailed, high-resolution photograph: remove blur, noise, compression blocks, watermarks, captions '
            'and text overlays, and take out people in the foreground.'
            f'{match} Use the following house style only for colour grade, grain, exposure and mood, never as a reason to add or move anything: {style} '
            f'Again: same room or street, same windows and doors, nothing opened up or added; only the light and time of day change.').strip()


GEMINI_RATIOS = ('1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9')


def nearest_ratio(w, h):
    """The picture shape image models can make that is closest to this one ('4:3' for 1024x768)."""
    if not (w and h):
        return '16:9'
    ar = w / h
    return min(GEMINI_RATIOS, key=lambda r: abs(ar - int(r.split(':')[0]) / int(r.split(':')[1])))


def touchup_prompt(change='', avoid=''):
    """0.13.0 "Touch up": the same picture, cleaner and sharper; at most a small change."""
    ask = f' The only change: {change.rstrip(". ")}. Keep that change small and natural.' if change else ' Change nothing else.'
    return ('Restore and enhance the first image as a high-resolution photograph. Keep it exactly the same picture: the same place, '
            'framing, camera angle, composition, colours, light, time of day, weather and mood, every building, sign and object where it is. '
            'Only make it cleaner and sharper: fine detail and texture, crisp edges, no blur, noise, JPEG blocks, banding, watermarks or '
            f'compression artefacts.{ask} Do not restyle, recolour, relight or reframe it.{avoid}').strip()


def revise_prompt(change, w, h, avoid=''):
    """0.12.0 "Revise": change one thing in the picture, leave the rest alone."""
    return (f'Edit the first image: {change.rstrip(". ")}. Change only that. Keep everything else as it is: the place, '
            f'the camera angle, the composition, the light and the colours. {wider_note(w, h)} '
            f'Keep it a sharp, photographic, high-resolution picture.{avoid}').strip()


def guide_note(n_style=0):
    """0.18.0: what to say when a real photo of the place leads the images."""
    style = (f' The {"image" if n_style == 1 else f"{n_style} images"} after it set only the colour grade and photographic look.'
             if n_style else '')
    return ('The first image is a real photograph of this place. Keep its real buildings, layout, shapes, materials and landmarks, '
            'and photograph the same place from a similar viewpoint, as described above. Take the time of day, light, weather and mood '
            f'from the description, not from the photo, and leave out its people, cars and any text on it.{style}')


def do_generate(body):
    mode = body.get('mode') or 'new'
    scene = (body.get('prompt') or '').strip()
    city = (body.get('city') or '').strip()
    if mode in ('fixup', 'revise', 'touchup') and not scene:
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
    if model == 'nano_banana_2_1' and body.get('lookup', True) and mode == 'new':
        extra['enable_image_search'] = 'true'      # look up real photos of the place first
    refs = ref_files(body.get('refs'), 'gen') if (via_or or model in TAKES_IMAGES) else []
    # 0.18.0: a real photo of the place (from the search) to build a new picture on
    guide = ref_files([body['placeRef']], 'guide') if (mode == 'new' and body.get('placeRef') and (via_or or model in TAKES_IMAGES)) else []
    match = (' Match the lighting, color grade and photographic style of the reference image'
             + ('s' if len(refs) > 1 else '') + ' that follow the first, but take nothing else from them: no rooms, windows, views or objects.') if refs else ''
    key = or_key(body) if via_or else ''
    base = or_base(body) if via_or else ''

    shape = {'aspect': '16:9'}

    def make(prompt, images):
        nonlocal model, extra
        if via_or:
            img, cost = or_run(model[3:], prompt, images, size=body.get('orSize') or '2K', key=key, base=base, aspect=shape['aspect'])
            return img, cost
        if mode != 'new' and model not in TAKES_IMAGES:
            model, extra = 'nano_banana_2_1', dict(MODEL_EXTRA['nano_banana_2_1'])
        job = hf_run(model, prompt=prompt, image_path=images, extra=extra)
        return fetch_image(job['result_url']), None

    if mode in ('restyle', 'fixup', 'revise', 'touchup'):
        c = body.get('candidate') or {}
        img = fetch_full(c['full'])
        if max(img.size) > 4096:
            img.thumbnail((4096, 4096))
        tmp = CACHE / f'{mode}-src-{int(time.time())}.png'
        img.save(tmp)
        base_title = re.sub(r'( \((restyled|fixed up|revised|touched up)\))+$', '', c.get('title') or 'photo')
        if mode == 'touchup':
            # the same shape as the picture (as near as the model allows), so nothing is reframed
            shape['aspect'] = nearest_ratio(img.width, img.height)
            if not via_or:
                extra['aspect_ratio'] = shape['aspect']
            full_prompt = touchup_prompt((body.get('change') or '').strip(), avoid_sentence(avoid_list(body.get('avoid'))))
            title = f'{base_title} (touched up)'
        elif mode == 'fixup':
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
        out, cost = make(full_prompt, [tmp] + ([] if mode in ('revise', 'touchup') else refs))
    else:
        if guide:
            lead = guide_note(len(refs))
            full_prompt = f'{scene}. {style} {lead}'.strip()
            out, cost = make(full_prompt, guide + refs)
        else:
            lead = 'Use the first reference image only as a style guide, not for its content.' if refs else ''
            full_prompt = f'{scene}. {style}{match} {lead}'.strip()
            out, cost = make(full_prompt, refs)
        title = f'{(body.get("title") or body.get("prompt") or "scene")[:60]} (generated)'
    info = {'model': model, 'prompt': full_prompt, 'scene': (body.get('prompt') or '').strip() if mode in ('new', 'restyle') else ''}
    if mode == 'touchup':
        info['aspect'] = shape['aspect']
    if mode in ('fixup', 'revise', 'touchup'):
        info['from'] = (body.get('candidate') or {}).get('id') or ''
    if cost is not None:
        info['cost'] = cost
    if mode == 'new' and guide:
        info['guide'] = True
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


def place_line(place):
    if not place or not place.get('name'):
        return ''
    where = f' at {place["address"]}' if place.get('address') else ''
    kind = place.get('kind') or 'place'
    return (f'The scene is one specific real place: {place["name"]}{where}. Pictures of THIS {kind} (its own sign, name or building) '
            f'come first; a different {kind}, or one you cannot tell is this one, gets 5 at most; one that is plainly another place gets 3 at most.\n')


def ask_vision(base, key, model, scene, batch, place=None):
    """One look at up to 10 pictures. Returns {id: {fit, why}}."""
    content = [{'type': 'text', 'text': (
        'You pick photographs to use as full-screen backdrops for a scene in a tabletop roleplaying game.\n'
        f'The scene: "{scene}".\n' + place_line(place) +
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
    place = body.get('place') if isinstance(body.get('place'), dict) else None
    pkey = (place or {}).get('name', '').lower()
    mkey = lambda c: hashlib.sha1(f'{model}|{scene.lower()}|{pkey}|{c["thumb"]}'.encode()).hexdigest()[:16]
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
        futs = [pool.submit(ask_vision, base, key, model, scene, b, place) for b in batches]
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


# ----------------------------------------------------------------------------
# Quality check (0.14.0): is this picture worth a Touch up before it is saved?
# ----------------------------------------------------------------------------

SMALL_W = 1920        # narrower than this after the 16:9 crop = small
SOFT_BELOW = 0.33     # the detail measure below this = blurry. GUESS-WEIGHTED: on the chronicle's own saved backdrops,
                      # real sharp photos measured 0.37-0.52 and AI pictures 0.54-0.68; the same photos blown up 2x
                      # measured 0.19-0.30, blurred ones 0.11-0.17.


def sharpness(img):
    """
    How much fine detail the picture has, 0..1, whatever its brightness: the detail lost by halving it and blowing
    it back up, against the detail lost by a stronger blur. A blown-up or out-of-focus picture has nothing at the
    finest scale to lose, so it scores low. Measured at no more than 1920 wide.
    """
    g = img.convert('L')
    if g.width > 1920:
        g = g.resize((1920, max(1, round(g.height * 1920 / g.width))), Image.LANCZOS)
    if g.width < 16 or g.height < 16:
        return 0.0
    a = np.asarray(g, dtype=np.float32)
    half = g.resize((max(1, g.width // 2), max(1, g.height // 2)), Image.BOX).resize(g.size, Image.BICUBIC)
    fine = float(np.abs(a - np.asarray(half, dtype=np.float32)).mean())
    coarse = float(np.abs(a - np.asarray(g.filter(ImageFilter.GaussianBlur(3)), dtype=np.float32)).mean())
    if coarse < 0.5:                  # a flat picture (all black, all fog): nothing to judge
        return 1.0
    return round(fine / coarse, 3)


def crop_width(w, h):
    """How wide the picture is once cut to 16:9."""
    return w if w / max(1, h) <= 16 / 9 else round(h * 16 / 9)


QUALITY_MEMO = {}


def ask_watermark(img, base, key, model):
    """A vision model looks for a watermark, logo stamp or caption over the picture. Returns (yes, why, cost)."""
    prompt = ('Look at this photograph. Is there a watermark, a photographer or stock-site stamp, a channel logo, '
              'a caption or other text laid over the picture (not signs or writing that are really in the scene)? '
              'Reply with JSON only: {"watermark": true or false, "why": "a few words"}')
    content = [{'type': 'text', 'text': prompt}, {'type': 'image_url', 'image_url': {'url': data_url(img, max_side=1024)}}]
    head = {'Content-Type': 'application/json', 'HTTP-Referer': 'https://foundryvtt.com', 'X-Title': 'VtM Scene Scout'}
    if key:
        head['Authorization'] = f'Bearer {key}'
    r = requests.post(f'{base}/chat/completions', headers=head, timeout=90,
                      json={'model': model, 'messages': [{'role': 'user', 'content': content}], 'temperature': 0, 'max_tokens': 200})
    if not r.ok:
        raise RuntimeError(or_error(r, base))
    j = r.json()
    msg = ((j.get('choices') or [{}])[0].get('message') or {})
    text = msg.get('content') if isinstance(msg.get('content'), str) else ' '.join(p.get('text', '') for p in (msg.get('content') or []) if isinstance(p, dict))
    got = vision_json(text)
    return bool(got.get('watermark')), str(got.get('why') or '')[:80], (j.get('usage') or {}).get('cost')


def do_quality(body):
    """
    POST /quality {candidate, upTo?: '2K'|'4K', orBase?, orKey?, model?, watermark?: bool}
    -> {needs, reasons:[...], width, height, cropW, sharp, watermark, why, cost}
    needs is true when the picture is small (under 2K wide after the 16:9 crop, or under 4K with upTo '4K'),
    blurry, or has a watermark. The watermark look is asked only with an AI service and watermark not false.
    """
    c = body.get('candidate') or {}
    if not c.get('full'):
        raise ValueError('No picture to check.')
    up_to = 'up4k' if str(body.get('upTo') or '').upper() == '4K' else 'up2k'
    look = body.get('watermark') is not False
    mkey = f'{c["full"]}|{c.get("page") or ""}|{up_to}|{look}'
    if mkey in QUALITY_MEMO:
        return QUALITY_MEMO[mkey]
    try:
        img = fetch_full(c['full'])
    except Exception as e:
        raise ValueError(f'Could not fetch the picture to check it ({e.__class__.__name__}).')
    bigger = None
    if crop_width(*img.size) < (TARGET_W if up_to == 'up4k' else SMALL_W) and c['full'].startswith(('http://', 'https://')):
        big, best = upsize(c['full'], c.get('page') or '', have=img)       # 0.15.0: the site may keep a bigger copy
        if best != c['full'] and big is not None:
            img = big
            bigger = dict(full=best, width=big.width, height=big.height)
            with FULL_LOCK:
                FULL_MEMO[best] = big
    w, h = img.size
    cw = crop_width(w, h)
    sharp = sharpness(crop_16_9(img, 0.5, 0.5)[0])
    reasons = []
    if cw < (TARGET_W if up_to == 'up4k' else SMALL_W):
        reasons.append(f'small ({w}×{h})')
    if sharp < SOFT_BELOW:
        reasons.append('blurry')
    page = f'{c.get("page") or ""} {c.get("full") or ""}'.lower()
    mark, why, cost = any(d in page for d in STOCK), '', None
    if mark:
        why = 'from a stock-photo site'
    elif look:
        base, key = or_base(body), or_key(body)
        if base or key:
            model = pick_vision_model(base, key, (body.get('model') or '').strip())
            if model:
                try:
                    mark, why, cost = ask_watermark(img, base, key, model)
                except Exception as e:
                    print(f'[scout] watermark look failed: {e}')
    if mark:
        reasons.append('watermark')
    out = dict(needs=bool(reasons), reasons=reasons, width=w, height=h, cropW=cw, sharp=sharp,
               watermark=mark, why=why, cost=cost, bigger=bigger)
    QUALITY_MEMO[mkey] = out
    if len(QUALITY_MEMO) > 500:
        QUALITY_MEMO.pop(next(iter(QUALITY_MEMO)))
    return out


# ----------------------------------------------------------------------------
# Pictures from anywhere on the web (0.15.0): full-size versions, whole pages, Send to Scout, the inbox, street photos
# ----------------------------------------------------------------------------

BROWSER_HEAD = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9'}
IMG_EXT = re.compile(r'\.(jpe?g|png|webp|avif)(?=$|[?#])', re.I)
JUNK_IMG = re.compile(r'(logo|icon|avatar|sprite|favicon|badge|emoji|spacer|pixel|1x1|blank\.|placeholder|loader|spinner|'
                      r'gravatar|profile[_-]?pic|button|banner-ad|/ads?/|doubleclick|facebook\.com/tr)', re.I)
SIZE_PARAMS = ('w', 'width', 'h', 'height', 'resize', 'fit', 'crop', 'size', 'dpr', 'quality', 'q', 'auto', 'cs', 'ar',
               'maxwidth', 'maxheight', 'mw', 'mh', 'sz', 'scale', 'thumbnail', 'thumb', 'im_w', 'imwidth', 'tr')


def _swap(p, **kw):
    from urllib.parse import urlunparse
    return urlunparse(p._replace(**kw))


def bigger_urls(url):
    """
    Other addresses the same picture is often kept at in a bigger size, most likely first. Thumbnail and resize rules
    of common sites (Wikimedia, WordPress, Shopify, Cloudinary, Flickr, Google, Pinterest, Yelp, TripAdvisor, Amazon,
    Twitter/X, Squarespace, Medium, imgix-style ?w=), then the address without its size settings. Never the address itself.
    """
    from urllib.parse import parse_qsl, urlencode
    p = urlparse(url)
    host, path = p.netloc.lower(), p.path
    out = []
    m = re.match(r'(/[^/]+/[^/]+)/thumb(/[0-9a-f]/[0-9a-f]{2}/[^/]+)/[^/]+$', path)
    if 'upload.wikimedia.org' in host and m:
        out.append(_swap(p, path=m.group(1) + m.group(2), query=''))
    m = re.match(r'(.+?)-(\d{2,4}x\d{2,4}|scaled)(\.(jpe?g|png|webp))$', path, re.I)
    if m:                                                                   # WordPress: photo-300x200.jpg
        out.append(_swap(p, path=m.group(1) + m.group(3), query=''))
    m = re.match(r'(.+?)_(\d+x\d*|\d*x\d+|pico|icon|thumb|small|compact|medium|large|grande)(@2x)?(\.(jpe?g|png|webp))$', path, re.I)
    if m and ('shopify' in host or '/cdn/shop/' in path or '/s/files/' in path):
        out.append(_swap(p, path=m.group(1) + m.group(4)))
    if '/upload/' in path and ('cloudinary' in host or '/image/upload/' in path):
        q = re.sub(r'/upload/((?:[a-z]{1,3}_[^/]+/)+)', '/upload/', path)
        if q != path:
            out.append(_swap(p, path=q))
    m = re.match(r'(.+/\d+_[0-9a-f]+)(_[sqtmnwzc])?\.jpg$', path)
    if 'staticflickr.com' in host and m and m.group(2):
        out.append(_swap(p, path=m.group(1) + '_b.jpg'))
    if 'googleusercontent.com' in host or 'ggpht.com' in host:
        if '=' in path:
            out.append(_swap(p, path=path.split('=')[0] + '=s0', query=''))
        q = re.sub(r'/(s|w)\d+(-[a-z0-9-]+)?/', '/s0/', path)
        if q != path:
            out.append(_swap(p, path=q))
    if 'pinimg.com' in host:
        q = re.sub(r'^/\d+x(\d+)?/', '/originals/', path)
        if q != path:
            out.append(_swap(p, path=q))
    if 'yelpcdn.com' in host and '/bphoto/' in path and not path.endswith('/o.jpg'):
        out.append(_swap(p, path=re.sub(r'/[^/]+\.jpg$', '/o.jpg', path)))
    if ('tacdn.com' in host or 'tripadvisor' in host) and re.search(r'/photo-[a-z]/', path):
        for size in ('o', 'w'):
            q = re.sub(r'/photo-[a-z]/', f'/photo-{size}/', path)
            if q != path:
                out.append(_swap(p, path=q))
    q = re.sub(r'\._[A-Z0-9_,]+_\.(jpe?g|png)$', r'.\1', path)
    if q != path:                                                           # Amazon: photo._SX300_.jpg
        out.append(_swap(p, path=q))
    if 'twimg.com' in host and 'name=' in p.query:
        out.append(_swap(p, query=re.sub(r'name=[a-z0-9x]+', 'name=orig', p.query)))
    if 'format=' in p.query and re.search(r'format=\d+w', p.query):       # Squarespace
        out.append(_swap(p, query=re.sub(r'format=\d+w', 'format=2500w', p.query)))
    q = re.sub(r'/max/\d+/', '/max/3840/', path)
    if 'medium.com' in host and q != path:
        out.append(_swap(p, path=q))
    m = re.match(r'(.+?)[-_.](thumb|thumbnail|thumbs|small|sm|medium|med|preview|tn|lowres|lq)(\.(jpe?g|png|webp))$', path, re.I)
    if m:                                                                   # photo_thumb.jpg, photo-small.jpg
        out.append(_swap(p, path=m.group(1) + m.group(3)))
    if p.query:
        pairs = parse_qsl(p.query, keep_blank_values=True)
        sized = [k for k, _ in pairs if k.lower() in SIZE_PARAMS]
        if sized:
            if any(k.lower() in ('w', 'width') for k in sized):              # imgix, Unsplash, Sanity, Contentful…
                big = [(k, '3840' if k.lower() in ('w', 'width') else v) for k, v in pairs if k.lower() not in ('h', 'height', 'crop', 'fit', 'ar', 'dpr')]
                out.append(_swap(p, query=urlencode(big)))
            rest = [(k, v) for k, v in pairs if k.lower() not in SIZE_PARAMS]
            out.append(_swap(p, query=urlencode(rest)))
    seen, uniq = {url}, []
    for u in out:
        if u not in seen:
            seen.add(u)
            uniq.append(u)
    return uniq[:5]


FETCH_HEADERS = {}          # url -> extra headers (a page's pictures want the page as Referer, and a browser's name)


def fetch_quick(url, referer=''):
    """One try at a picture, as a browser on `referer` would ask for it; None if it is not a picture we can read."""
    head = dict(BROWSER_HEAD, Accept='image/avif,image/webp,image/*,*/*;q=0.8')
    if referer:
        head['Referer'] = referer
    try:
        r = HTTP.get(url, timeout=20, stream=True, headers=head)
        if r.status_code != 200 or 'html' in (r.headers.get('Content-Type') or ''):
            r.close()
            return None
        buf = io.BytesIO()
        for chunk in r.iter_content(1 << 16):
            buf.write(chunk)
            if buf.tell() > 60_000_000:
                return None
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(buf.getvalue())))
        if img.mode in ('P', 'LA') or 'transparency' in img.info:
            img = img.convert('RGBA')
        img = img.convert('RGB')
        FETCH_HEADERS[url] = {k: v for k, v in head.items() if k in ('Referer', 'User-Agent')}
        return img
    except Exception:
        return None


def upsize(url, referer='', have=None):
    """
    The biggest copy of a picture we can find: its own address and the usual bigger addresses (bigger_urls).
    `have` is the picture already fetched from `url`, if any. Returns (image, url), or (None, url) when nothing loads.
    """
    best, best_url = have, url
    if best is None:
        best = fetch_quick(url, referer)
    for alt in bigger_urls(url):
        img = fetch_quick(alt, referer)
        if img is not None and (best is None or img.width * img.height > best.width * best.height * 1.1):
            best, best_url = img, alt
            if img.width >= TARGET_W:
                break
    return best, best_url


class _PageParser(HTMLParser):
    """The pictures a web page names: og/twitter images, <img> (largest srcset), <source>, links to image files, lazy-load attributes."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.found = []            # (url, alt, priority)
        self.title = ''
        self._in_title = False
        self._scripts = []
        self._in_script = False

    @staticmethod
    def largest(srcset):
        best, bw = '', -1.0
        for part in (srcset or '').split(','):
            bits = part.strip().split()
            if not bits:
                continue
            d = bits[1] if len(bits) > 1 else '1x'
            try:
                v = float(d[:-1]) * (1000 if d.endswith('x') else 1)
            except ValueError:
                v = 0
            if v >= bw:
                best, bw = bits[0], v
        return best

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or '') for k, v in attrs}
        if tag == 'title':
            self._in_title = True
        elif tag == 'script':
            self._in_script = 'json' in a.get('type', '') or not a.get('src')
        elif tag == 'meta':
            key = (a.get('property') or a.get('name') or '').lower()
            if key in ('og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src') and a.get('content'):
                self.found.append((a['content'], '', 3))
        elif tag == 'link' and a.get('rel', '').lower() == 'image_src' and a.get('href'):
            self.found.append((a['href'], '', 3))
        elif tag in ('img', 'source'):
            alt = a.get('alt') or a.get('title') or ''
            for k in ('data-srcset', 'srcset', 'data-lazy-srcset'):
                if a.get(k):
                    self.found.append((self.largest(a[k]), alt, 2))
            for k in ('data-full', 'data-large', 'data-original', 'data-zoom-image', 'data-hi-res-src', 'data-src', 'data-lazy-src', 'src'):
                if a.get(k) and not a[k].startswith('data:'):
                    self.found.append((a[k], alt, 2 if k.startswith('data-') and k != 'data-src' else 1))
        elif tag == 'a' and IMG_EXT.search(a.get('href', '')):
            self.found.append((a['href'], a.get('title') or '', 3))       # a link to the picture itself: usually the big one

    def handle_endtag(self, tag):
        if tag == 'title':
            self._in_title = False
        elif tag == 'script':
            self._in_script = False

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        elif self._in_script and len(self._scripts) < 40:
            self._scripts.append(data)

    def script_images(self):
        """Picture addresses written in the page's scripts and JSON (galleries often load from there)."""
        text = ' '.join(self._scripts).replace('\\u002F', '/').replace('\\/', '/')
        return re.findall(r'https?://[^\s"\'<>\\]+?\.(?:jpe?g|png|webp)(?:\?[^\s"\'<>\\]*)?', text, re.I)[:80]


def page_image_urls(html, page_url):
    """[(url, alt)] for the pictures on a page, best guesses first, no duplicates, no icons or logos. Also the page title."""
    from urllib.parse import urljoin
    pp = _PageParser()
    try:
        pp.feed(html)
    except Exception:
        pass
    found = list(pp.found) + [(u, '', 0) for u in pp.script_images()]
    out, seen = [], set()
    for u, alt, pri in sorted(found, key=lambda x: -x[2]):
        u = urljoin(page_url, u.strip().replace('&amp;', '&'))
        if not u.startswith(('http://', 'https://')) or JUNK_IMG.search(u) or re.search(r'\.(svg|gif|ico)(\?|$)', u, re.I):
            continue
        k = re.sub(r'[?#].*$', '', u)
        k = re.sub(r'-(\d{2,4}x\d{2,4}|scaled)(?=\.\w+$)', '', k)
        if k in seen:
            continue
        seen.add(k)
        out.append((u, alt.strip()[:80]))
    return out, re.sub(r'\s+', ' ', pp.title).strip()[:80]


def web_candidate(img, url, title, page, source='web'):
    """A card for a picture found on the web: the picture stays where it is (full = its address); the thumbnail is ours."""
    th = img.copy()
    th.thumbnail((960, 960))
    tname = f'web-{hashlib.sha1(url.encode()).hexdigest()[:16]}-thumb.jpg'
    th.save(CACHE / tname, quality=85)
    host = urlparse(page or url).netloc.replace('www.', '')
    c = dict(source=source, title=(title or Path(unquote(urlparse(url).path)).stem or host)[:80], full=url, thumb=f'/cache/{tname}',
             width=img.width, height=img.height, page=page or url, license='', credit=host)
    c.update(score_image(img, img.width, img.height))
    c['auto'] = [round(v, 3) for v in focus_point(img)]
    c['id'] = hashlib.sha1(url.encode()).hexdigest()[:12]
    with FULL_LOCK:
        FULL_MEMO[url] = img
        while len(FULL_MEMO) > 3:
            FULL_MEMO.pop(next(iter(FULL_MEMO)))
    return c


def grab_pictures(items, page='', min_w=640, wide=1.0, limit=30):
    """
    Fetch pictures (each at the biggest size upsize finds), keep the ones big and wide enough to be a backdrop,
    and make cards. items: [(url, title)]. Returns (cards, skipped) - skipped counts the small, tall or unreadable ones.
    """
    cards, skipped = [], 0

    def one(item):
        url, title = item
        img, best = upsize(url, page)
        if img is None or img.width < min_w or img.width / max(1, img.height) < wide:
            return None
        return web_candidate(img, best, title, page)

    with ThreadPoolExecutor(max_workers=6) as pool:
        for c in pool.map(one, items[:limit]):
            if c is None:
                skipped += 1
            elif all(x['id'] != c['id'] for x in cards):
                cards.append(c)
    cards.sort(key=lambda c: c['width'] * c['height'], reverse=True)
    return cards, skipped


def do_page(body):
    """POST /page {url} -> {candidates, title, page, skipped}: every big, wide picture on a web page."""
    url = (body.get('url') or '').strip()
    if not url.startswith(('http://', 'https://')):
        raise ValueError('That is not a web address.')
    r = HTTP.get(url, timeout=25, headers=dict(BROWSER_HEAD, Accept='text/html,application/xhtml+xml,*/*;q=0.8'))
    if r.status_code in (401, 403, 429, 503):
        raise ValueError(f'That site would not show its page to Scout ({r.status_code}). Use the Send to Scout bookmark on the page instead.')
    r.raise_for_status()
    if 'html' not in (r.headers.get('Content-Type') or 'html'):
        raise ValueError('That address is not a web page.')
    found, title = page_image_urls(r.text, r.url)
    if not found:
        raise ValueError('No pictures found on that page. Some sites load them later; use the Send to Scout bookmark on the page instead.')
    cards, skipped = grab_pictures([(u, alt or title) for u, alt in found], page=r.url,
                                   min_w=int(body.get('minWidth') or 640), limit=int(body.get('limit') or 40))
    for c in cards:
        c.setdefault('tags', []).insert(0, 'from the page')
    return dict(candidates=cards, title=title, page=r.url, skipped=skipped)


# --- Nightfeed: one X (Twitter) post from its link (0.15.1) ---

X_STATUS = re.compile(r'(?:x|twitter|fxtwitter|vxtwitter|fixupx)\.com/([A-Za-z0-9_]{1,15})/status(?:es)?/(\d{5,25})', re.I)


def x_data_url(url, max_bytes=8_000_000):
    """A picture from X's servers as a data: URL (so Nightfeed can keep its own copy), or ''."""
    try:
        r = HTTP.get(url, timeout=20, headers=dict(BROWSER_HEAD, Accept='image/avif,image/webp,image/*,*/*;q=0.8'))
        kind = (r.headers.get('Content-Type') or '').split(';')[0].strip()
        if r.status_code != 200 or not kind.startswith('image/') or len(r.content) > max_bytes:
            return ''
        return f'data:{kind};base64,' + base64.b64encode(r.content).decode('ascii')
    except Exception:
        return ''


class _OembedText(HTMLParser):
    """The words of an embedded tweet's <p>, without its pic.twitter.com links (counted instead)."""
    def __init__(self):
        super().__init__()
        self.depth = 0
        self.in_a = False
        self.a_text = ''
        self.parts = []
        self.pics = 0
        self.date = ''
        self.after_p = False
        self.last_a = ''

    def handle_starttag(self, tag, attrs):
        if tag == 'p':
            self.depth += 1
        elif tag == 'a':
            self.in_a, self.a_text = True, ''
        elif tag == 'br' and self.depth:
            self.parts.append('\n')

    def handle_endtag(self, tag):
        if tag == 'p':
            self.depth = max(0, self.depth - 1)
            self.after_p = True
        elif tag == 'a':
            self.in_a = False
            if self.depth:
                if self.a_text.startswith('pic.twitter.com') or self.a_text.startswith('pic.x.com'):
                    self.pics += 1
                else:
                    self.parts.append(self.a_text)
            elif self.after_p:
                self.last_a = self.a_text

    def handle_data(self, data):
        if self.in_a:
            self.a_text += data
        elif self.depth:
            self.parts.append(data)


def x_video(tid, md, max_bytes=120_000_000):
    """An X video (or GIF) as an mp4 in the cache: {cache, secs, aspect, gif}, or None. Picks the best quality up to ~2.5 Mbps."""
    variants = [v for v in ((md.get('video_info') or {}).get('variants') or []) if v.get('content_type') == 'video/mp4' and v.get('url')]
    if not variants:
        return None
    variants.sort(key=lambda v: v.get('bitrate') or 0)
    good = [v for v in variants if (v.get('bitrate') or 0) <= 2_600_000]
    pick = (good or variants[:1])[-1]
    out = CACHE / f'x-{tid}.mp4'
    try:
        if not out.exists() or out.stat().st_size == 0:
            r = HTTP.get(pick['url'], timeout=60, stream=True, headers=BROWSER_HEAD)
            if r.status_code != 200:
                r.close()
                return None
            size = 0
            with open(out, 'wb') as fh:
                for chunk in r.iter_content(1 << 16):
                    size += len(chunk)
                    if size > max_bytes:
                        break
                    fh.write(chunk)
            if size > max_bytes:
                out.unlink(missing_ok=True)
                return None
    except Exception as e:
        print(f'[scout] x video: {e}')
        try:
            out.unlink(missing_ok=True)
        except Exception:
            pass
        return None
    info = md.get('video_info') or {}
    ratio = info.get('aspect_ratio') or []
    orig = md.get('original_info') or {}
    aspect = (ratio[0] / ratio[1]) if len(ratio) == 2 and ratio[1] else ((orig.get('width') or 16) / (orig.get('height') or 9))
    return dict(cache=f'/cache/{out.name}', secs=round((info.get('duration_millis') or 0) / 1000), aspect=round(aspect, 4),
                gif=md.get('type') == 'animated_gif')


def x_oembed(url):
    r = HTTP.get('https://publish.twitter.com/oembed', params={'url': url, 'omit_script': '1', 'dnt': '1'}, timeout=20, headers=UA)
    r.raise_for_status()
    o = r.json()
    p = _OembedText()
    p.feed(o.get('html') or '')
    handle = (o.get('author_url') or '').rstrip('/').split('/')[-1]
    return dict(name=o.get('author_name') or handle, handle=handle, avatar='', verified=False,
                text=''.join(p.parts).strip(), created=p.last_a.strip(), likes=None, replies=None,
                photos=[], photoCount=p.pics, video=False, quoted=None, url=url, via='oembed')


def _x_walk(node, found):
    """Every tweet-shaped dict (id_str + text + user) anywhere in X's page data."""
    if isinstance(node, dict):
        if node.get('id_str') and ('full_text' in node or 'text' in node) and isinstance(node.get('user'), dict):
            found.append(node)
            return
        for v in node.values():
            _x_walk(v, found)
    elif isinstance(node, list):
        for v in node:
            _x_walk(v, found)


def _x_text(t):
    text = t.get('full_text') or t.get('text') or ''
    ents = t.get('entities') or {}
    for u in ents.get('urls') or []:
        if u.get('url'):
            text = text.replace(u['url'], u.get('display_url') or u.get('expanded_url') or '')
    for mm in (ents.get('media') or []) + ((t.get('extended_entities') or {}).get('media') or []):
        if mm.get('url'):
            text = text.replace(mm['url'], '')
    text = re.sub(r'\s*https://t\.co/\w+\s*$', '', text).strip()
    return text.replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>')


def do_crowdpics(body):
    """POST /crowdpics {wants: {query: count}, seen: [photo ids]} -> {ok, pics: {query: [{id, url, credit, page}]}, limited, failed}.
    Profile pictures for Nightfeed's city crowd (0.15.1), from Unsplash. The urls are Unsplash's own (hotlinked, as their
    API asks), cropped square around a face. One search per query (Unsplash's free tier allows 50 an hour)."""
    key = load_config().get('unsplashKey')
    if not key:
        return {'ok': False, 'reason': 'no-unsplash-key'}
    wants = body.get('wants') or {}
    seen = set(str(x) for x in (body.get('seen') or []))
    pics, failed, limited = {}, [], False
    for q, n in list(wants.items())[:24]:
        q = str(q)[:60]
        n = max(1, min(60, int(n or 1)))
        got = []
        page = 1 + int(time.time() // 7 + len(seen) + len(q)) % 3
        for attempt in range(2):
            try:
                r = HTTP.get('https://api.unsplash.com/search/photos', timeout=20,
                             headers={'Authorization': f'Client-ID {key}', 'Accept-Version': 'v1'},
                             params=dict(query=q, per_page=30, page=page, content_filter='high'))
            except Exception:
                failed.append(q)
                break
            if r.status_code in (403, 429):
                limited = True
                break
            if not r.ok:
                failed.append(q)
                break
            for x in r.json().get('results', []):
                pid = str(x.get('id') or '')
                raw = (x.get('urls') or {}).get('raw')
                if not pid or not raw or pid in seen:
                    continue
                seen.add(pid)
                got.append(dict(id=pid, url=raw + ('&' if '?' in raw else '?') + 'w=320&h=320&fit=crop&crop=faces,entropy&q=75&fm=jpg',
                                credit=((x.get('user') or {}).get('name') or '')[:60],
                                page=(x.get('links') or {}).get('html', '')))
            if len(got) >= n or page == 1:
                break
            page = 1
        if limited:
            break
        if got:
            pics[q] = got[:n]
    return {'ok': True, 'pics': pics, 'limited': limited, 'failed': failed}


def do_xprofile(body):
    """POST /xprofile {handle, count} -> {ok, user:{name, handle, bio, followers, following, avatarData, bannerData}, posts:[...]}.
    Reads X's public profile embed (no account). X sometimes refuses it; then ok is false with the reason."""
    handle = re.sub(r'[^A-Za-z0-9_]', '', str(body.get('handle') or ''))[:15]
    if not handle:
        raise ValueError('No X handle.')
    count = max(1, min(20, int(body.get('count') or 12)))
    try:
        r = HTTP.get(f'https://syndication.twitter.com/srv/timeline-profile/screen-name/{handle}', params={'showReplies': 'false'},
                     timeout=25, headers=dict(BROWSER_HEAD, Accept='text/html,application/xhtml+xml,*/*;q=0.8'))
    except Exception as e:
        return dict(ok=False, reason=f'X did not answer ({e.__class__.__name__}).')
    if r.status_code != 200:
        return dict(ok=False, reason=f'X would not show the profile ({r.status_code}).')
    m = re.search(r'<script id="__NEXT_DATA__" type="application/json">(.*?)</script>', r.text, re.S)
    if not m:
        return dict(ok=False, reason='X sent the profile page without its data (it may want a login).')
    try:
        data = json.loads(m.group(1))
    except Exception:
        return dict(ok=False, reason='X sent profile data Scout could not read.')
    tweets = []
    _x_walk(data, tweets)
    mine = [t for t in tweets if (t.get('user') or {}).get('screen_name', '').lower() == handle.lower() and not t.get('retweeted_status')]
    if not tweets:
        return dict(ok=False, reason='X showed no posts for that profile (private, empty, or it wants a login).')
    u = (mine or tweets)[0].get('user') or {}
    for t in tweets:                      # a retweet still carries the profile owner's counts on its outer user
        if (t.get('user') or {}).get('screen_name', '').lower() == handle.lower():
            u = t['user']
            break
    avatar = (u.get('profile_image_url_https') or '').replace('_normal.', '_400x400.')
    banner = u.get('profile_banner_url') or ''
    seen, posts = set(), []
    for t in sorted(mine, key=lambda t: int(t.get('id_str') or 0), reverse=True):
        if t['id_str'] in seen:
            continue
        seen.add(t['id_str'])
        photos, video = [], False
        for md in ((t.get('extended_entities') or {}).get('media') or (t.get('entities') or {}).get('media') or [])[:4]:
            src = md.get('media_url_https') or ''
            if md.get('type') in ('video', 'animated_gif'):
                video = True
            if src:
                sep = '&' if '?' in src else '?'
                photos.append(dict(src=src, data=x_data_url(f'{src}{sep}name=small') or x_data_url(src)))
        posts.append(dict(id=t['id_str'], text=_x_text(t), created=t.get('created_at') or '', likes=t.get('favorite_count'),
                          reposts=t.get('retweet_count'), replies=t.get('reply_count'), photos=photos, video=video))
        if len(posts) >= count:
            break
    return dict(ok=True, user=dict(
        name=u.get('name') or handle, handle=u.get('screen_name') or handle, bio=u.get('description') or '',
        followers=u.get('followers_count'), following=u.get('friends_count'),
        verified=bool(u.get('verified') or u.get('is_blue_verified')),
        avatar=avatar, avatarData=x_data_url(avatar) if avatar else '',
        banner=banner, bannerData=(x_data_url(f'{banner}/1500x500') or x_data_url(banner)) if banner else ''),
        posts=posts)


def do_xpost(body):
    """POST /xpost {url, token} -> one X post: name, handle, avatar, text, photos (as data: URLs), likes."""
    url = (body.get('url') or '').strip()
    m = X_STATUS.search(url)
    if not m:
        raise ValueError('That is not a link to a post on X.')
    tid = m.group(2)
    url = f'https://x.com/{m.group(1)}/status/{tid}'
    token = re.sub(r'[^a-z0-9]', '', str(body.get('token') or 'a').lower()) or 'a'
    t = None
    try:
        r = HTTP.get('https://cdn.syndication.twimg.com/tweet-result', params={'id': tid, 'token': token, 'lang': 'en'},
                     timeout=20, headers=dict(BROWSER_HEAD, Accept='application/json'))
        if r.status_code == 200 and r.text.strip():
            t = r.json()
    except Exception as e:
        print(f'[scout] x syndication: {e}')
    if not t or t.get('__typename') == 'TweetTombstone' or not t.get('user'):
        return x_oembed(url)            # X's embed page: words only (no photos or avatar)
    user = t.get('user') or {}
    text = t.get('text') or ''
    ents = t.get('entities') or {}
    for u in ents.get('urls') or []:
        if u.get('url'):
            text = text.replace(u['url'], u.get('display_url') or u.get('expanded_url') or '')
    for mm in ents.get('media') or []:
        if mm.get('url'):
            text = text.replace(mm['url'], '')
    text = re.sub(r'\s*https://t\.co/\w+\s*$', '', text).strip()
    text = text.replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>')
    photos, video, clip = [], False, None
    for md in (t.get('mediaDetails') or [])[:4]:
        src = md.get('media_url_https') or ''
        if md.get('type') in ('video', 'animated_gif'):
            video = True
            if clip is None:
                clip = x_video(tid, md)          # 0.15.2: the video itself, kept in the cache for Nightfeed to copy
                if clip:
                    continue                     # its still frame isn't needed as a photo then
        if src:
            sep = '&' if '?' in src else '?'
            photos.append(dict(src=src, data=x_data_url(f'{src}{sep}name=medium') or x_data_url(src)))
    avatar = (user.get('profile_image_url_https') or '').replace('_normal.', '_400x400.')
    q = t.get('quoted_tweet') or None
    return dict(
        name=user.get('name') or user.get('screen_name') or '',
        handle=user.get('screen_name') or m.group(1),
        avatar=avatar, avatarData=x_data_url(avatar) if avatar else '',
        verified=bool(user.get('verified') or user.get('is_blue_verified')),
        text=text, created=t.get('created_at') or '',
        likes=t.get('favorite_count'), replies=t.get('conversation_count'),
        photos=photos, photoCount=len(photos), video=video, clip=clip,
        quoted=dict(name=(q.get('user') or {}).get('name') or '', handle=(q.get('user') or {}).get('screen_name') or '', text=q.get('text') or '') if q else None,
        url=url, via='helper')


# --- the inbox: Send to Scout (the bookmark) and the Scout inbox folder ---

INBOX = {'seq': 0, 'items': [], 'boot': hashlib.sha1(str(time.time()).encode()).hexdigest()[:8]}
INBOX_LOCK = threading.Lock()
INBOX_SEEN_FILE = CACHE / 'inbox-seen.json'
INBOX_EXT = ('.jpg', '.jpeg', '.png', '.webp', '.avif', '.bmp', '.tif', '.tiff')


def inbox_dir():
    d = Path(load_config().get('inboxDir') or (Path.home() / 'Pictures' / 'Scout inbox'))
    try:
        d.mkdir(parents=True, exist_ok=True)
    except Exception:
        pass
    return d


def inbox_push(cards, how):
    with INBOX_LOCK:
        for c in cards:
            INBOX['seq'] += 1
            c.setdefault('tags', []).insert(0, how)
            INBOX['items'].append((INBOX['seq'], c))
        INBOX['items'] = INBOX['items'][-200:]


def scan_inbox():
    """New picture files in the Scout inbox folder become cards (each file once, kept in cache/inbox-seen.json)."""
    d = inbox_dir()
    try:
        seen = json.loads(INBOX_SEEN_FILE.read_text('utf-8'))
    except Exception:
        seen = {}
    fresh = []
    try:
        files = sorted((f for f in d.iterdir() if f.is_file() and f.suffix.lower() in INBOX_EXT), key=lambda f: f.stat().st_mtime)
    except Exception:
        return
    for f in files:
        st = f.stat()
        key = f'{f.name}|{int(st.st_mtime)}|{st.st_size}'
        if key in seen or time.time() - st.st_mtime < 1.5:       # still being written: next time
            continue
        seen[key] = 1
        try:
            img = ImageOps.exif_transpose(Image.open(f)).convert('RGB')
            fresh.append(cache_candidate(img, f.stem[:80], 'web', {'page': '', 'license': '', 'credit': 'Scout inbox'}))
        except Exception as e:
            print(f'[scout] inbox: could not read {f.name}: {e.__class__.__name__}')
    if fresh:
        inbox_push(fresh, 'inbox')
    try:
        INBOX_SEEN_FILE.write_text(json.dumps(dict(list(seen.items())[-3000:])), 'utf-8')
    except Exception:
        pass


def do_inbox(query=''):
    """GET /inbox?after=N&boot=B -> {boot, seq, candidates, dir}: what arrived since N (everything kept, if boot changed)."""
    from urllib.parse import parse_qs
    q = parse_qs(query or '')
    after = int((q.get('after') or ['0'])[0] or 0)
    if (q.get('boot') or [''])[0] != INBOX['boot']:
        after = 0
    scan_inbox()
    with INBOX_LOCK:
        got = [c for s, c in INBOX['items'] if s > after]
        return dict(boot=INBOX['boot'], seq=INBOX['seq'], candidates=got, dir=str(inbox_dir()))


def do_inbox_add(body):
    """POST /inbox/add {items:[{url, title}], page, title, whole?} -> {added, skipped}. Sent by the Send to Scout window."""
    page = (body.get('page') or '').strip()
    items = [(str(i.get('url') or '').strip(), str(i.get('title') or body.get('title') or '')[:80]) for i in (body.get('items') or [])]
    items = [(u, t) for u, t in items if u.startswith(('http://', 'https://'))]
    cards, skipped = grab_pictures(items, page=page, min_w=int(body.get('minWidth') or 500), wide=0.6, limit=40) if items else ([], 0)
    if body.get('whole') and page:
        try:
            more = do_page({'url': page})['candidates']
            cards += [c for c in more if all(x['id'] != c['id'] for x in cards)]
        except Exception as e:
            if not cards:
                raise
            print(f'[scout] whole page: {e}')
    inbox_push(cards, 'sent')
    return dict(added=len(cards), skipped=skipped)


def do_inbox_open(body):
    d = inbox_dir()
    if os.name == 'nt':
        os.startfile(str(d))                     # noqa: only the folder Scout made for this
    return dict(dir=str(d))


SEND_PAGE = r'''<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Send to Scene Scout</title><style>
:root{color-scheme:dark}body{margin:0;font:14px/1.4 system-ui,sans-serif;background:#0d0b10;color:#e9e2ea}
header{position:sticky;top:0;background:#16121b;border-bottom:1px solid #3a2232;padding:10px 14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
h1{font-size:15px;margin:0;flex:1;color:#f2c6d4;letter-spacing:.04em}button{font:inherit;padding:7px 12px;border-radius:6px;border:1px solid #6b2a44;background:#2a1520;color:#f5dfe7;cursor:pointer}
button.go{background:#8d1838;border-color:#b02a4f}button:disabled{opacity:.5;cursor:default}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;padding:12px}
label{position:relative;display:block;border:2px solid #2a2230;border-radius:8px;overflow:hidden;background:#000;cursor:pointer}
label.on{border-color:#c43b62}label img{display:block;width:100%;height:110px;object-fit:cover}
label input{position:absolute;top:6px;left:6px;width:18px;height:18px}label span{display:block;font-size:11px;padding:3px 6px;color:#b9aab8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#msg{padding:0 14px;color:#f2c6d4}.hint{color:#9d8f9c;font-size:12px}
</style></head><body><header><h1>Send to Scene Scout</h1>
<button id="all">Tick all</button><button id="page" title="Scout reads the page itself as well, for pictures this window could not see">+ whole page</button>
<button class="go" id="send">Send ticked</button></header><p id="msg" class="hint"></p><main id="grid"></main>
<script>
const data=(()=>{try{return JSON.parse(decodeURIComponent(location.hash.slice(1)))}catch(e){return{items:[]}}})();
const grid=document.getElementById('grid'),msg=document.getElementById('msg');let whole=false;
const items=(data.items||[]);
msg.textContent=items.length?`${items.length} picture${items.length>1?'s':''} on “${data.title||data.page||'this page'}”. Big ones are ticked. They arrive in Scout as cards.`:'No pictures were found on that page. Try + whole page.';
items.forEach((it,i)=>{const l=document.createElement('label');const on=!it.w||it.w>=800;l.className=on?'on':'';
l.innerHTML=`<input type="checkbox" ${on?'checked':''}><img referrerpolicy="no-referrer" loading="lazy" alt=""><span></span>`;
l.querySelector('img').src=it.url;l.querySelector('span').textContent=(it.w?it.w+'×'+it.h+' · ':'')+(it.title||'');
l.querySelector('input').onchange=e=>l.className=e.target.checked?'on':'';l.dataset.i=i;grid.append(l)});
document.getElementById('all').onclick=()=>grid.querySelectorAll('label').forEach(l=>{l.querySelector('input').checked=true;l.className='on'});
document.getElementById('page').onclick=e=>{whole=!whole;e.target.style.background=whole?'#8d1838':''};
document.getElementById('send').onclick=async e=>{const pick=[...grid.querySelectorAll('label')].filter(l=>l.querySelector('input').checked).map(l=>items[l.dataset.i]);
if(!pick.length&&!whole){msg.textContent='Tick a picture first, or press + whole page.';return}
e.target.disabled=true;msg.textContent='Fetching the full-size pictures…';
try{const r=await fetch('/inbox/add',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:pick,page:data.page,title:data.title,whole})});
const j=await r.json();if(!r.ok)throw new Error(j.error||r.status);
msg.textContent=`Sent ${j.added} to Scout${j.skipped?` (${j.skipped} too small or not loadable, left out)`:''}. You can close this window.`;if(j.added)setTimeout(()=>window.close(),1800)}
catch(err){msg.textContent='Could not send: '+err.message;e.target.disabled=false}};
</script></body></html>'''


# --- street photos of a real place (Mapillary, free key) ---

def place_coords(place, city):
    if place.get('lat') is not None and place.get('lon') is not None:
        return place['lat'], place['lon']
    osm = osm_lookup(place.get('name') or '', city) or {}
    if osm.get('lat') is not None:
        place['lat'], place['lon'] = osm['lat'], osm['lon']
        return osm['lat'], osm['lon']
    return None


def mapillary_near(place, city, limit=12):
    """Street-level photos within about 100 m of a named place found on the map (Mapillary, CC BY-SA). Panoramas left out."""
    key = load_config().get('mapillaryKey')
    if not key or not place:
        return []
    ll = place_coords(place, city)
    if not ll:
        return []
    lat, lon = ll
    d = 0.0009
    r = HTTP.get('https://graph.mapillary.com/images', timeout=20, params=dict(
        access_token=key, limit=80, bbox=f'{lon - d},{lat - d},{lon + d},{lat + d}',
        fields='id,thumb_1024_url,thumb_2048_url,thumb_original_url,captured_at,is_pano,width,height,creator'))
    r.raise_for_status()
    rows = [x for x in (r.json().get('data') or []) if not x.get('is_pano') and (x.get('thumb_2048_url') or x.get('thumb_original_url'))]
    rows.sort(key=lambda x: x.get('captured_at') or 0, reverse=True)
    out = []
    for x in rows[:limit]:
        when = time.strftime('%Y', time.gmtime((x.get('captured_at') or 0) / 1000)) if x.get('captured_at') else ''
        out.append(dict(source='mapillary', title=f'{place.get("name")} street photo{f" {when}" if when else ""}',
                        full=x.get('thumb_original_url') or x['thumb_2048_url'], thumb=x.get('thumb_1024_url') or x['thumb_2048_url'],
                        width=x.get('width') or 0, height=x.get('height') or 0, page=f'https://www.mapillary.com/app/?pKey={x["id"]}',
                        license='CC BY-SA 4.0', credit=((x.get('creator') or {}).get('username') or 'Mapillary')[:60]))
    return out


SETTABLE_KEYS = ('mapillaryKey',)


def do_setkey(body):
    """POST /setkey {name, value}: save one of the helper's free keys (only SETTABLE_KEYS) into config.json."""
    name = body.get('name')
    if name not in SETTABLE_KEYS:
        raise ValueError('Not a key Scout can set.')
    cfg = load_config()
    val = str(body.get('value') or '').strip()
    if val:
        cfg[name] = val
    else:
        cfg.pop(name, None)
    CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
    CONFIG_FILE.write_text(json.dumps(cfg, indent=2), 'utf-8')
    return dict(ok=True, set=bool(val))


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
        if path == '/inbox':
            return self._json(200, do_inbox(urlparse(self.path).query))
        if path == '/send':
            data = SEND_PAGE.encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if path == '/health':
            return self._json(200, do_health(fresh='fresh' in (urlparse(self.path).query or '')))
        if path.startswith('/cache/'):
            f = CACHE / Path(unquote(path[7:])).name
            if not f.exists():
                return self._json(404, {'error': 'not found'})
            data = f.read_bytes()
            self.send_response(200)
            self._cors()
            self.send_header('Content-Type', {'.jpg': 'image/jpeg', '.mp4': 'video/mp4'}.get(f.suffix, 'image/png'))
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
            fn = {'/search': do_search, '/prepare': do_prepare, '/generate': do_generate, '/import': do_import, '/aimodels': do_ai_models, '/vision': do_vision, '/quality': do_quality,
                  '/page': do_page, '/xpost': do_xpost, '/crowdpics': do_crowdpics, '/xprofile': do_xprofile, '/inbox/add': do_inbox_add, '/inbox/open': do_inbox_open, '/setkey': do_setkey}.get(path)
            if not fn:
                return self._json(404, {'error': 'unknown endpoint'})
            self._json(200, fn(body))
        except Exception as e:
            traceback.print_exc()
            self._json(400, {'error': str(e) or e.__class__.__name__})


VERSION = '0.18.0'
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
