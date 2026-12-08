"""Scout helper 0.15.4 /crowdpics: Unsplash search results (faked) become crowd profile pictures. Run: python3 tests/scout-crowdpics-test.py"""
import sys, json
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'vtm-chronicle-scout' / 'helper'))
import scout_server as S


class R:
    def __init__(self, code=200, body=None):
        self.status_code, self._body, self.ok = code, body, code < 400
    def json(self):
        return self._body


calls = []
mode = {'limit_after': 99}


def fake_get(url, params=None, headers=None, **kw):
    calls.append((url, dict(params or {}), dict(headers or {})))
    if len(calls) > mode['limit_after']:
        return R(429, {})
    q = params['query']
    return R(body={'results': [{'id': f'{q[:3]}{params["page"]}-{i}', 'urls': {'raw': f'https://images.unsplash.com/photo-{q[:3]}{i}?ixid=1'},
                                'user': {'name': 'Ana Lens'}, 'links': {'html': 'https://unsplash.com/p'}} for i in range(30)]})


S.HTTP.get = fake_get
S.load_config = lambda: {'unsplashKey': 'k'}
n = 0
def ok(cond, msg):
    global n
    assert cond, msg
    n += 1

got = S.do_crowdpics({'wants': {'dog portrait': 3, 'young man portrait': 5}, 'seen': ['dog1-0', 'dog2-0', 'dog3-0']})
ok(got['ok'] and len(got['pics']['dog portrait']) == 3 and len(got['pics']['young man portrait']) == 5, 'one list per search, as many as asked')
ok(len(calls) == 2, 'one Unsplash search per query')
ok(calls[0][2].get('Authorization') == 'Client-ID k' and calls[0][1]['per_page'] == 30, 'keyed search, 30 a page')
p = got['pics']['dog portrait'][0]
ok('crop=faces' in p['url'] and 'w=320' in p['url'] and p['url'].startswith('https://images.unsplash.com/'), 'square crop around a face, hotlinked from Unsplash')
ok(p['credit'] == 'Ana Lens', 'photographer kept')
ok(not any(x['id'].endswith('-0') and x['id'].startswith('dog') and x['id'] in ('dog1-0', 'dog2-0', 'dog3-0') for x in got['pics']['dog portrait']), 'pictures already used are skipped')
ids = [x['id'] for v in got['pics'].values() for x in v]
ok(len(ids) == len(set(ids)), 'no picture twice')

calls.clear(); mode['limit_after'] = 1
got = S.do_crowdpics({'wants': {'a': 2, 'b': 2, 'c': 2}})
ok(got['limited'] and 'a' in got['pics'] and 'c' not in got['pics'], 'stops at the hourly limit and says so')

S.load_config = lambda: {}
ok(S.do_crowdpics({'wants': {'a': 1}}) == {'ok': False, 'reason': 'no-unsplash-key'}, 'no key: says so')
print(f'scout crowdpics: {n} checks passed')
