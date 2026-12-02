"""Scene Scout 0.10.2: Brave whole-web results skip news/social sites, news-story titles and pictures with no size. Run: python tests/scout-brave-filter-test.py"""
import os,sys,tempfile,json
os.environ['LOCALAPPDATA']=tempfile.mkdtemp()
sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'vtm-chronicle-scout', 'helper'))
import scout_server as S
S.load_config=lambda:{'braveKey':'k'}
class R:
    def raise_for_status(s): pass
    def json(s): return {'results':[
      {'title':'BREAKING: Shooting in Walmart parking lot','url':'https://x.com/a','source':'8newsnow.com','properties':{'url':'https://cdn/a.jpg','width':1920,'height':1080}},
      {'title':'COVID-19 testing site opens at Walmart','url':'https://ktnv.com/b','source':'ktnv.com','properties':{'url':'https://cdn/b.jpg'}},
      {'title':'Walmart parking lot at night','url':'https://blog.example/c','source':'blog.example','properties':{'url':'https://blog.example/c.jpg'}},
      {'title':'Walmart Supercenter parking lot at night','url':'https://commons.example/d','source':'commons.example','properties':{'url':'https://commons.example/d.jpg','width':4000,'height':2250}},
      {'title':'Boondocking at Wal-Mart','url':'https://www.youtube.com/watch?v=1','source':'youtube.com','properties':{'url':'https://i.ytimg.com/1.jpg','width':1280,'height':720}},
    ]}
S.HTTP.get=lambda *a,**k: R()
out=S.search_brave('walmart parking lot',10)
assert [o['title'] for o in out]==['Walmart Supercenter parking lot at night'], out
print('brave filter ok')
assert not S.NEWS_TITLE.search('Night shot of Fremont Street')
