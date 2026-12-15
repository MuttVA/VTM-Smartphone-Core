import json,sys,re,copy
sys.path.insert(0,'/tmp/s3')
from memory_text import *; from profile_ops import OPS; from spc_ops import SPC_OPS, SHEET_OPS; from digest_text import STAND,S3_PARA
J={};A={}
for l in open('/tmp/journal.tsv'):
  k,v=l.split('\t',1); J[k]=json.loads(v)
for l in open('/tmp/actors.tsv'):
  k,v=l.split('\t',1)
  if k.startswith('!actors!'): d=json.loads(v); A[d['name']]=d
BUYIN2=BUYIN.replace("Sienna and Billie got out separately and reached the Bellagio first.","Sienna and Billie got out separately and were already at the Bellagio when the others were brought up.")
errors=[]
def md(pid):
  return J['!journal.pages!AjOloMU0DGNCjYSV.'+pid]['text']['markdown']
mem=[]
def memset(pid,name,text): mem.append({'id':pid,'name':name,'markdown':text})
memset('pnSeRU5egzVMUdPb','WHERE THINGS STAND NOW',WHERE)
c=md('2lpkVGUkXyjnax78'); assert COTERIE_OLD_1 in c
c=c.replace(COTERIE_OLD_1,COTERIE_NEW_1)
c=re.sub(r'\*\*CURRENT STORY:\*\*.*?(?=\n\n\*\*ST RULE)',COTERIE_NEW_STORY.replace('\\','\\\\'),c,flags=re.S); assert 'Dead Drop' in c
memset('2lpkVGUkXyjnax78','PLAYER COTERIE',c)
memset('h9QCaq07lxm6PTrx','The Buy-In - Structure and Conclusion',BUYIN2)
memset('wn5l3uaQ2OVQg4WB','Location: The Bellagio - Vincent\'s Penthouse Salon',md('wn5l3uaQ2OVQg4WB')+SALON_ADD)
memset('NJUNcKwKyOO9d0KV','THE BUY-IN — Authorization and Structure',md('NJUNcKwKyOO9d0KV')+AUTH_ADD)
# digest
dg=J['!journal.pages!1l9MxuuSdlVyPE8L.pH1g4dm2cU1MW9ft']['text']['markdown']
i=dg.index('## Session 01 - The House Is Hungry to Session 02 - The Buy-In')
rest=dg[i:].replace('## Session 01 - The House Is Hungry to Session 02 - The Buy-In',"## Session 01 - The House Is Hungry to Session 03 - The Buy-In (the Prince's salon)")
digest=STAND+'\n\n'+rest.rstrip()+'\n\n'+S3_PARA
# resolve
def sel(lst,s):
  k,v=list(s.items())[0]
  m=[x for x in lst if x.get(k)==v]
  if len(m)!=1: raise KeyError(f'select {s}: {len(m)} matches')
  return lst.index(m[0])
def walk(obj,path):
  for p in path[:-1]:
    obj=obj[sel(obj,p) if isinstance(p,dict) else p]
  last=path[-1]
  if isinstance(last,dict): last=sel(obj,last)
  return obj,last
prof_out={}
for name,ops in OPS.items():
  p=copy.deepcopy(A[name]['flags']['vtm-chronicle-forge']['profile'])
  for op in ops:
    kind,path=op[0],op[1]
    try:
      if kind=='add': walk(p,path+[0])[0].append(op[2]) if False else None; tgt=p
      if kind=='add':
        o=p
        for q in path: o=o[sel(o,q) if isinstance(q,dict) else q]
        o.append(op[2])
      else:
        o,k=walk(p,path); old=o[k]
        if kind=='rep':
          if op[2] not in old: errors.append(f'{name} {path}: find not found: {op[2][:60]}'); continue
          o[k]=old.replace(op[2],op[3])
        elif kind=='set':
          if isinstance(old,str) and isinstance(op[2],str) and len(old)<300: print(f'   [set {name} {path}] old: {old[:200]}')
          o[k]=op[2]
    except Exception as e: errors.append(f'{name} {path}: {e}')
  prof_out[name]=ops
print('ERRORS:',errors)
data={'version':'s3-2026-12-15','historyJournal':'1l9MxuuSdlVyPE8L','memoryJournal':'AjOloMU0DGNCjYSV',
 'historyPage':{'name':"Session 03 - The Buy-In (the Prince's salon)",'markdown':open('/tmp/s3/session3.md').read()},
 'digestPage':'pH1g4dm2cU1MW9ft','digest':digest,
 'memory':mem,
 'profiles':{n:{'id':A[n]['_id'],'ops':[list(o) for o in OPS[n]]} for n in OPS},
 'spc':{n:{'id':A[n]['_id'],'ops':[list(o) for o in SPC_OPS[n]]} for n in SPC_OPS},
 'sheet':{n:{'id':A[n]['_id'],'set':SHEET_OPS[n]} for n in SHEET_OPS}}
json.dump(data,open('/tmp/s3/session3-update.json','w'),ensure_ascii=False,indent=1)
print('written', len(json.dumps(data)))
