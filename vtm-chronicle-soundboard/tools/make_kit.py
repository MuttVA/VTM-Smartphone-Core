import subprocess, json, sys, os
KIT, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
# name: (freesound id, opts)  opts: start, max, loop L, X, target LUFS
J = {
 'sirens-1': (184623, dict(max=15)), 'sirens-2': (165166, dict(max=18)),
 'casino-1': (259719, dict(start=10, loop=45)), 'jackpot-1': (361346, {}),
 'bar-1': (394290, dict(start=5, loop=40)), 'city-1': (567387, dict(start=10, loop=45)),
 'rain-1': (507902, dict(start=5, loop=40)), 'desert-1': (156414, dict(start=10, loop=45)),
 'neon-1': (118340, dict(start=2, loop=15, x=2)), 'heli-1': (241190, dict(max=25)),
 'horn-1': (182474, {}), 'screech-1': (76804, dict(max=8)), 'dog-1': (440865, dict(max=10)),
 'whispers-1': (316797, dict(max=12)), 'whispers-2': (234044, {}),
 'drip-1': (177958, dict(start=5, loop=40)), 'creak-1': (168650, dict(max=6)), 'creak-2': (219499, {}),
 'crows-1': (75162, {}), 'crows-2': (56234, {}), 'bell-1': (73678, {}),
 'steps-1': (366111, {}), 'steps-2': (244310, dict(start=2, max=8)),
 'drone-1': (155142, dict(start=10, loop=50)), 'fire-1': (181563, dict(start=2, loop=25, x=2)),
 'glass-1': (141563, {}), 'glass-2': (448004, {}), 'bodyfall-1': (417994, {}), 'bodyfall-2': (504626, {}),
 'slam-1': (455540, dict(max=3)), 'slam-2': (266915, {}), 'gun-1': (166191, {}), 'gun-2': (427592, {}),
 'scream-1': (319258, dict(max=6)), 'scream-2': (485802, {}), 'crash-1': (237375, {}), 'crash-2': (131385, dict(start=6, max=12)),
 'punch-1': (104183, {}), 'punch-2': (390462, {}),
 'hit-1': (222517, {}), 'riser-1': (491276, dict(max=17)), 'realise-1': (218495, {}), 'horror-1': (513332, dict(max=10)),
 'buzz-1': (77392, dict(max=4)), 'whoosh-1': (60013, {}), 'thunder-1': (446753, dict(max=12)),
}
def run(args): return subprocess.run(args, capture_output=True, text=True)
def measure(path):
    r = run(['ffmpeg','-hide_banner','-i',path,'-af','loudnorm=print_format=json','-f','null','-'])
    t = r.stderr; j = json.loads(t[t.rindex('{'):t.rindex('}')+1]); return float(j['input_i']), float(j['input_tp'])
report = []
ONLY=set(sys.argv[3:])
for name,(fid,o) in J.items():
    if ONLY and name not in ONLY: continue
    src = f'{KIT}/fs-{fid}.mp3'; tmp = f'/tmp/sb-{name}.wav'
    if o.get('loop'):
        a, L, X = o.get('start',0), o['loop'], o.get('x',3)
        inputs = ['-ss',str(a),'-t',str(L),'-i',src,'-ss',str(a+L),'-t',str(X),'-i',src]
        fc = (f'[0]afade=t=in:d={X}:curve=qsin[a];'
              f'[1]afade=t=out:d={X}:curve=qsin[b];'
              f'[a][b]amix=inputs=2:duration=first:normalize=0,aformat=channel_layouts=stereo')
        target = -26
    else:
        inputs = ['-i', src]
        f = [f'atrim=start={o.get("start",0)}', 'asetpts=PTS-STARTPTS', 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02']
        if o.get('max'): f += [f'atrim=end={o["max"]}', f'afade=t=out:st={o["max"]-1.5}:d=1.5']
        f += ['areverse','silenceremove=start_periods=1:start_threshold=-60dB:start_silence=0.15','afade=t=in:d=0.05','areverse','aformat=channel_layouts=stereo']
        fc = '[0]' + ','.join(f)
        target = -16 if name.split('-')[0] in ('hit','riser','realise','horror','thunder') else -18
    r = run(['ffmpeg','-y','-hide_banner',*inputs,'-filter_complex',fc,'-ar','44100',tmp])
    if r.returncode: print('FAIL', name, r.stderr[-400:]); continue
    i, tp = measure(tmp)
    gain = target - i
    gain = min(gain, 20)  # a limiter below keeps the peaks under -1 dBFS
    r = run(['ffmpeg','-y','-hide_banner','-i',tmp,'-af',f'volume={gain:.2f}dB,alimiter=limit=0.89:attack=2:release=60:level=false','-c:a','libvorbis','-q:a','4',f'{OUT}/{name}.ogg'])
    if r.returncode: print('FAIL enc', name, r.stderr[-300:]); continue
    d = run(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f'{OUT}/{name}.ogg']).stdout.strip()
    report.append(f'{name}: {d}s  in {i:.1f} LUFS  gain {gain:+.1f}')
print('\n'.join(report))
