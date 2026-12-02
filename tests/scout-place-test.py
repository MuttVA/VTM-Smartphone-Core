"""Scene Scout 0.13.0: named places ("Spectra Paradise Motel") are looked up and searched several ways, and photos of the place itself come first.
Run: python3 tests/scout-place-test.py   (no network: the AI, OpenStreetMap and the sources are stand-ins)"""
import os
import sys
import tempfile
from pathlib import Path

os.environ['LOCALAPPDATA'] = tempfile.mkdtemp()
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'vtm-chronicle-scout' / 'helper'))
import scout_server as S  # noqa: E402
from PIL import Image  # noqa: E402

V = 'Las Vegas'
# ---- which searches name a place
assert S.heuristic_place('Spectra Paradise Motel at 3 AM', V) == 'Spectra Paradise Motel'
assert S.heuristic_place('Caesars Palace at 3 AM', V) == 'Caesars Palace'
assert S.heuristic_place('The Golden Nugget Las Vegas', V) == 'The Golden Nugget'
assert S.heuristic_place('"Spectra Paradise" motel', V) == 'Spectra Paradise'
for generic in ('police station', 'Parking lot outside of Walmart', 'a seedy motel at 3 AM', 'Las Vegas at night', 'LVMPD substation'):
    assert S.heuristic_place(generic, V) == '', generic
assert S.distinct_words('Spectra Paradise Motel', V) == ['spectra', 'paradise']
print('names: ok')

# ---- the lookup: AI first, then OpenStreetMap adds the mapped name and address; kept for a month
AI = {'n': 0, 'answer': {}}
OSM = {'n': 0}


def ai(query, city, base, key):
    AI['n'] += 1
    return AI['answer']


def osm(name, city):
    OSM['n'] += 1
    return {'name': 'Spectra Paradise Motel', 'street': 'Paradise Road', 'address': '4100 Paradise Road, Las Vegas', 'kind': 'motel'} if 'spectra' in name.lower() else {}


S.ai_place, S.osm_lookup = ai, osm
AI['answer'] = {'specific': True, 'name': 'Spectra Paradise Motel', 'aka': ['Paradise Spectra Inn'], 'kind': 'motel', 'sure': False}
pl = S.find_place('spectra paradise motel at 3am', V, 'http://ai', 'k')
assert pl['name'] == 'Spectra Paradise Motel' and pl['strict'] and pl['sure'] and pl['address'] == '4100 Paradise Road, Las Vegas'
assert pl['queries'][:2] == ['Spectra Paradise Motel Las Vegas', '"Spectra Paradise Motel"'], pl['queries']
assert 'Paradise Spectra Inn Las Vegas' in pl['queries'] and '4100 Paradise Road, Las Vegas' in pl['queries'] and 'Spectra Paradise Las Vegas' in pl['queries']
S.find_place('spectra paradise motel at 3am', V, 'http://ai', 'k')
assert AI['n'] == 1, 'kept, not asked again'
# without the AI service: the capitalised words, made sure by OpenStreetMap
pl2 = S.find_place('Spectra Paradise Motel at 3 AM', V)
assert pl2['name'] == 'Spectra Paradise Motel' and pl2['by'] == 'words' and pl2['strict'] and pl2['mapped']
# the AI says it is a kind of place: nothing strict
AI['answer'] = {'specific': False}
assert S.find_place('a seedy motel', V, 'http://ai', 'k') is None
pl3 = S.find_place('an abandoned motel off Boulder Highway', V)
assert pl3['name'] == 'Boulder Highway' and not pl3['strict'], 'a motel near a road is not the road'
print('lookup: ok')

# ---- the search
asked = []


def src(name):
    def fn(q, limit, loose=False):
        asked.append((name, q, loose))
        if 'spectra' in q.lower() or 'paradise road' in q.lower() or 'paradise spectra' in q.lower():
            return [dict(source=name, title=f'Spectra Paradise Motel sign {name} {q} {i}', full=f'https://x/{name}/{q}/{i}.jpg', thumb=f'https://x/{name}/{q}/{i}t.jpg',
                         width=1024 if i else 700, height=768 if i else 900, page='') for i in range(4)] + \
                   [dict(source=name, title=f'Some other motel {name} {q}', full=f'https://x/{name}/{q}/o.jpg', thumb=f'https://x/{name}/{q}/ot.jpg', width=3000, height=1600, page='')]
        return [dict(source=name, title=f'motel at night {name} {q} {i}', full=f'https://x/{name}/{q}/m{i}.jpg', thumb=f'https://x/{name}/{q}/m{i}t.jpg', width=3000, height=1600, page='') for i in range(3)]
    return fn


S.SOURCES = {'wikimedia': src('wikimedia'), 'openverse': src('openverse'), 'brave': src('brave')}
S.fetch_image = lambda url, **k: Image.new('RGB', (480, 300), (10, 10, 30))
ev = list(S.search_events({'query': 'Spectra Paradise Motel at 3 AM', 'city': V, 'sources': ['wikimedia', 'openverse', 'brave'], 'limit': 30}))
start = ev[0]
assert start['place']['name'] == 'Spectra Paradise Motel'
assert start['queries'][0] == 'Spectra Paradise Motel Las Vegas'
brave = [q for n, q, _ in asked if n == 'brave']
assert brave == ['Spectra Paradise Motel Las Vegas', '"Spectra Paradise Motel"'], brave
assert all(loose for n, q, loose in asked), 'a named place relaxes the sources\' own size filters'
cards = [e['candidate'] for e in ev if e['type'] == 'card']
mine = [c for c in cards if 'the place' in c.get('tags', [])]
assert mine and all(c['relevance'] == 1.0 for c in mine)
assert any(c['width'] == 700 for c in mine), 'a small, not-wide photo of the place itself is kept'
others = [c for c in cards if 'the place' not in c.get('tags', [])]
assert others and all(c['relevance'] < 0.5 for c in others), 'another motel is not on topic'
assert not any('night' == q.split()[-1] and 'motel' in q and 'spectra' not in q.lower() for q in start['queries']), 'no broad "motel night" search: enough of the place itself'
print('search: ok')

# ---- a generic search is unchanged
asked.clear()
ev = list(S.search_events({'query': 'police station at 3 AM', 'city': V, 'sources': ['wikimedia', 'brave'], 'limit': 10, 'places': True}))
assert ev[0]['place'] is None and ev[0]['queries'][:3] == S.build_queries('police station at 3 AM', V)
assert sum(1 for n, *_ in asked if n == 'brave') == 1 and not any(loose for *_, loose in asked)
print('generic: ok')

# ---- the AI look is told which place it is
line = S.place_line({'name': 'Spectra Paradise Motel', 'address': '4100 Paradise Road, Las Vegas', 'kind': 'motel'})
assert 'Spectra Paradise Motel at 4100 Paradise Road' in line and 'a different motel' in line
assert S.place_line(None) == ''
print('scout places: all passed')
