"""Scout helper 0.15.1 /xpost: X's embed data (faked) becomes Nightfeed's post shape. Run: python3 tests/scout-xpost-test.py"""
import sys, json
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'vtm-chronicle-scout' / 'helper'))
import scout_server as S


class R:
    def __init__(self, code=200, body=None, ctype='application/json', content=b''):
        self.status_code, self._body, self.headers, self.content = code, body, {'Content-Type': ctype}, content
        self.text = json.dumps(body) if body is not None else ''
    def json(self):
        return self._body
    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(self.status_code)


calls = []
TWEET = {'__typename': 'Tweet', 'text': 'taco line &amp; club line https://t.co/aaa https://t.co/pic', 'created_at': '2026-12-07T09:00:00.000Z',
         'favorite_count': 12400, 'conversation_count': 30,
         'entities': {'urls': [{'url': 'https://t.co/aaa', 'display_url': 'tacos.example/x'}], 'media': [{'url': 'https://t.co/pic'}]},
         'user': {'name': 'Vegas Eats', 'screen_name': 'Vegas_Eats', 'profile_image_url_https': 'https://pbs.twimg.com/p/a_normal.jpg', 'is_blue_verified': True},
         'mediaDetails': [{'type': 'photo', 'media_url_https': 'https://pbs.twimg.com/media/m.jpg'}]}


def fake_get(url, params=None, **kw):
    calls.append((url, params))
    if 'syndication' in url:
        return R(body=TWEET if params['id'] == '1110000000' else {'__typename': 'TweetTombstone'})
    if 'oembed' in url:
        return R(body={'html': '<blockquote><p>sunrise hits different <a href="x">pic.twitter.com/abc</a></p>&mdash; Dee (@dee) <a href="y">December 7, 2026</a></blockquote>', 'author_name': 'Dee', 'author_url': 'https://twitter.com/dee'})
    return R(ctype='image/jpeg', content=b'\xff\xd8jpeg')


S.HTTP.get = fake_get
got = S.do_xpost({'url': 'https://twitter.com/Vegas_Eats/status/1110000000?s=20', 'token': '4abc'})
assert got['name'] == 'Vegas Eats' and got['handle'] == 'Vegas_Eats' and got['verified'], got
assert got['text'] == 'taco line & club line tacos.example/x', got['text']
assert got['likes'] == 12400 and got['photoCount'] == 1 and got['photos'][0]['data'].startswith('data:image/jpeg;base64,'), got
assert got['avatar'].endswith('_400x400.jpg') and got['avatarData'].startswith('data:image/jpeg'), got
assert calls[0][1]['token'] == '4abc' and got['url'] == 'https://x.com/Vegas_Eats/status/1110000000'
got = S.do_xpost({'url': 'https://x.com/dee/status/2220000000', 'token': 'x'})
assert got['via'] == 'oembed' and got['text'] == 'sunrise hits different' and got['photoCount'] == 1 and got['handle'] == 'dee' and got['created'] == 'December 7, 2026', got
try:
    S.do_xpost({'url': 'https://example.com/nope'})
    raise SystemExit('should refuse')
except ValueError:
    pass
print('scout xpost test: 9 checks passed')
