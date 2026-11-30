"""Scene Scout helper 0.6.1 start-up: a second copy of the same version leaves the first alone; a newer one stops an older one
and takes its port; a port something else holds falls back to the next port the panel also looks at.
Run: python3 tests/scout-helper-startup-test.py"""
import os, sys, tempfile, threading, time, socket, io, contextlib
from pathlib import Path
os.environ['LOCALAPPDATA'] = tempfile.mkdtemp()
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'vtm-chronicle-scout' / 'helper'))
import scout_server as S
S.higgsfield_bin = lambda: None

def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

def run_main(port):
    S.PORT = port
    out = io.StringIO()
    def go():
        with contextlib.redirect_stdout(out):
            S.main()
    t = threading.Thread(target=go, daemon=True)
    t.start()
    return t, out

# 1. the first helper starts
p = free_port()
t1, out1 = run_main(p)
for _ in range(50):
    if S.ask_running(p, 0.3): break
    time.sleep(0.1)
assert S.ask_running(p)['version'] == S.VERSION
first = S.SERVER['srv']

# 2. the same version again: says so and leaves
buf = io.StringIO()
with contextlib.redirect_stdout(buf):
    S.PORT = p; S.main()
assert 'already running' in buf.getvalue(), buf.getvalue()
assert S.SERVER['srv'] is first

# 3. the running one pretends to be older: a new start stops it and takes the port
S.VERSION = '0.6.2'          # the "new" one; the running server answers with VERSION too, so fake its answer
real_ask = S.ask_running
calls = {'n': 0}
def ask(port, timeout=1.5):
    r = real_ask(port, timeout)
    if r and calls['n'] == 0:
        calls['n'] += 1
        r['version'] = '0.6.0'
    return r
S.ask_running = ask
t3, out3 = run_main(p)
for _ in range(80):
    if S.SERVER.get('srv') is not first and real_ask(p, 0.3): break
    time.sleep(0.1)
assert S.SERVER['srv'] is not first, 'the old one was replaced'
assert real_ask(p)['version'] == '0.6.2'
S.ask_running = real_ask

# 4. a port held by something else: falls back
blocker = socket.socket(); blocker.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 0); blocker.bind(('127.0.0.1', 0)); blocker.listen(1)
held = blocker.getsockname()[1]
S.FALLBACK_PORTS = [free_port()]
buf = io.StringIO()
t4 = threading.Thread(target=lambda: (S.__dict__.update(PORT=held), S.main()), daemon=True)
with contextlib.redirect_stdout(buf):
    t4.start()
    for _ in range(50):
        if real_ask(S.FALLBACK_PORTS[0], 0.3): break
        time.sleep(0.1)
assert real_ask(S.FALLBACK_PORTS[0]), 'moved to the fallback port'
print('scout helper startup: ok')
os._exit(0)
