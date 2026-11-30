"""Scene Scout helper: sources run at once, results stream as scored, a finished search is cached.
Run: python3 tests/scout-helper-search-test.py   (no network: sources and downloads are stand-ins)"""
import os, sys, tempfile, time, json, io, threading
from pathlib import Path

tmp = tempfile.mkdtemp()
os.environ['LOCALAPPDATA'] = tmp
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'vtm-chronicle-scout' / 'helper'))
import scout_server as S
from PIL import Image

calls = []
def slow(name, delay):
    def fn(q, limit):
        calls.append((name, q, time.time()))
        time.sleep(delay)
        return [dict(source=name, title=f'{q} police station {name} {i}', full=f'https://x/{name}/{q}/{i}.jpg',
                     thumb=f'https://x/{name}/{q}/{i}_t.jpg', width=3000, height=1600, page='') for i in range(3)]
    return fn

S.SOURCES = {'wikimedia': slow('wikimedia', 0.5), 'openverse': slow('openverse', 0.5), 'brave': slow('brave', 0.5)}
S.fetch_image = lambda url, **k: Image.new('RGB', (480, 256), (10, 10, 30))

body = dict(query='police station at 3 AM', city='Las Vegas', sources=['wikimedia', 'openverse', 'brave'], limit=10)
t0 = time.time()
events = list(S.search_events(body))
took = time.time() - t0
assert took < 1.4, f'sources should run at the same time (took {took:.2f}s)'
# brave only once (paid per query); others once per query
qs = S.build_queries(body['query'], body['city'])
assert sum(1 for c in calls if c[0] == 'brave') == 1
assert sum(1 for c in calls if c[0] == 'wikimedia') == len(qs)
assert events[0]['type'] == 'start' and events[0]['cached'] is False and events[0]['total'] > 0
cards = [e for e in events if e['type'] == 'card']
assert len(cards) == events[0]['total'], 'every scored picture is sent'
assert events[-1]['type'] == 'done'
assert all('on topic' in e['candidate']['tags'] for e in cards)

# Asked again: from the cache, no source called
calls.clear()
t0 = time.time()
again = list(S.search_events(body))
assert not calls and time.time() - t0 < 0.2
assert again[0]['cached'] is True and len([e for e in again if e['type'] == 'card']) == len(cards)
# fresh skips the cache
list(S.search_events({**body, 'fresh': True}))
assert calls, 'fresh searches the sources again'

# The non-stream call still answers with a sorted, trimmed list
out = S.do_search({**body, 'limit': 4})
assert len(out['candidates']) == 4 and out['queries']

# A failing source is reported, the rest still answer
def boom(q, limit): raise ConnectionError('down')
S.SOURCES['openverse'] = boom
ev = list(S.search_events({**body, 'fresh': True}))
assert any('openverse' in e for e in ev[0]['errors']) and len([e for e in ev if e['type'] == 'card']) > 0
print('scout helper search: ok')

# Over HTTP: one JSON event per line
import urllib.request
S.SOURCES['openverse'] = slow('openverse', 0.1)
srv = S.ThreadingHTTPServer(('127.0.0.1', 0), S.Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
req = urllib.request.Request(f'http://127.0.0.1:{srv.server_address[1]}/search', method='POST',
                             data=json.dumps({**body, 'stream': True, 'fresh': True}).encode(), headers={'Content-Type': 'application/json'})
with urllib.request.urlopen(req, timeout=10) as r:
    assert r.headers['Content-Type'] == 'application/x-ndjson'
    lines = [json.loads(l) for l in r.read().decode().splitlines() if l.strip()]
assert lines[0]['type'] == 'start' and lines[-1]['type'] == 'done' and any(l['type'] == 'card' for l in lines)
srv.shutdown()
print('scout helper stream over http: ok')

# 0.7.0: the Avoid list sinks matching photos and is told to the image models
assert S.avoid_list('people, daytime\nSnow; people') == ['people', 'daytime', 'Snow']
assert S.avoided_in({'title': 'Tourists and people on Fremont'}, ['people']) == 'people'
assert S.avoided_in({'title': 'Empty street'}, ['people']) == ''
S.SOURCES = {'wikimedia': lambda q, limit: [dict(source='wikimedia', title=f'police station {i} {"with people" if i % 2 else ""}', full=f'https://y/{i}.jpg', thumb=f'https://y/{i}_t.jpg', width=3000, height=1600, page='') for i in range(6)]}
out = S.do_search({'query': 'police station', 'city': 'Las Vegas', 'sources': ['wikimedia'], 'limit': 10, 'avoid': 'people'})
flags = [bool(c.get('avoided')) for c in out['candidates']]
assert flags == sorted(flags), 'avoided ones last'
assert any(flags) and 'shows people?' in out['candidates'][-1]['notes']
assert S.avoid_sentence(['people', 'snow']) == ' Do not include: people, snow.'
print('scout helper avoid: ok')
