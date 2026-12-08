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
VID = dict(TWEET, mediaDetails=[{'type': 'video', 'media_url_https': 'https://pbs.twimg.com/v.jpg', 'original_info': {'width': 1280, 'height': 720},
                                 'video_info': {'aspect_ratio': [16, 9], 'duration_millis': 75000, 'variants': [
                                     {'content_type': 'application/x-mpegURL', 'url': 'https://v/pl.m3u8'},
                                     {'content_type': 'video/mp4', 'bitrate': 832000, 'url': 'https://v/low.mp4'},
                                     {'content_type': 'video/mp4', 'bitrate': 2176000, 'url': 'https://v/hd.mp4'},
                                     {'content_type': 'video/mp4', 'bitrate': 10368000, 'url': 'https://v/huge.mp4'}]}}])


class Stream(R):
    def iter_content(self, n):
        yield b'mp4data'
    def close(self):
        pass


def fake_get2(url, params=None, **kw):
    calls.append((url, params))
    if 'syndication' in url:
        return R(body=VID)
    if url.endswith('.mp4'):
        return Stream(ctype='video/mp4')
    return R(ctype='image/jpeg', content=b'\xff\xd8jpeg')


S.HTTP.get = fake_get2
(S.CACHE / 'x-3330000000.mp4').unlink(missing_ok=True)
got = S.do_xpost({'url': 'https://x.com/v/status/3330000000', 'token': 'a'})
assert got['clip'] == {'cache': '/cache/x-3330000000.mp4', 'secs': 75, 'aspect': 1.7778, 'gif': False}, got['clip']
assert any(c[0] == 'https://v/hd.mp4' for c in calls) and not any(c[0] == 'https://v/huge.mp4' for c in calls), 'picks the best mp4 up to ~2.5 Mbps'
assert got['photos'] == [] and (S.CACHE / 'x-3330000000.mp4').read_bytes() == b'mp4data'
(S.CACHE / 'x-3330000000.mp4').unlink(missing_ok=True)
# /xprofile: X's profile embed page with its __NEXT_DATA__
U = {'name': 'Vegas Eats', 'screen_name': 'Vegas_Eats', 'description': 'every 24hr bite', 'followers_count': 52000, 'friends_count': 310,
     'profile_image_url_https': 'https://pbs.twimg.com/p/a_normal.jpg', 'profile_banner_url': 'https://pbs.twimg.com/b/1', 'verified': True}
OTHER = {'name': 'Other', 'screen_name': 'other', 'followers_count': 1}
entries = [{'content': {'tweet': {'id_str': str(900 + i), 'full_text': f'post {i} https://t.co/m{i}', 'created_at': 'Sat Dec 06 20:00:00 +0000 2026',
                                  'favorite_count': i, 'retweet_count': 0, 'user': U,
                                  'extended_entities': {'media': [{'type': 'photo', 'url': f'https://t.co/m{i}', 'media_url_https': f'https://pbs.twimg.com/m{i}.jpg'}]} if i == 3 else {}}}} for i in range(15)]
entries.append({'content': {'tweet': {'id_str': '999', 'text': 'rt', 'user': U, 'retweeted_status': {'id_str': '5', 'text': 'x', 'user': OTHER}}}})
PAGE = '<html><script id="__NEXT_DATA__" type="application/json">' + json.dumps({'props': {'pageProps': {'timeline': {'entries': entries}}}}) + '</script></html>'


def fake_get3(url, params=None, **kw):
    calls.append((url, params))
    if 'timeline-profile' in url:
        r = R(ctype='text/html')
        r.text = PAGE if 'Vegas_Eats' in url else '<html>log in</html>'
        return r
    return R(ctype='image/jpeg', content=b'\xff\xd8jpeg')


S.HTTP.get = fake_get3
got = S.do_xprofile({'handle': '@Vegas_Eats', 'count': 12})
assert got['ok'] and got['user']['followers'] == 52000 and got['user']['following'] == 310 and got['user']['bio'] == 'every 24hr bite', got['user']
assert got['user']['avatarData'].startswith('data:') and got['user']['bannerData'].startswith('data:')
assert len(got['posts']) == 12 and got['posts'][0]['id'] == '914' and all(p['id'] != '999' for p in got['posts']), [p['id'] for p in got['posts']]
p3 = next(p for p in got['posts'] if p['id'] == '903')
assert p3['text'] == 'post 3' and len(p3['photos']) == 1, p3
got = S.do_xprofile({'handle': 'nobody'})
assert got['ok'] is False and 'login' in got['reason'], got
try:
    S.do_xpost({'url': 'https://example.com/nope'})
    raise SystemExit('should refuse')
except ValueError:
    pass
print('scout xpost test: 17 checks passed')
