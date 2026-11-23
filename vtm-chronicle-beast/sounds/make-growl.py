# Synthesizes sounds/growl.ogg from scratch (no samples, no licence). Needs numpy.
# python3 make-growl.py && ffmpeg -y -i growl.wav -c:a libvorbis -q:a 5 growl.ogg
import numpy as np, wave, sys
sr=44100; dur=1.9; n=int(sr*dur); t=np.arange(n)/sr
rng=np.random.default_rng(7)
# f0 contour: rises into the growl, sags at the end
f0=np.interp(t,[0,0.35,0.9,1.5,1.9],[48,72,66,56,44])
f0*=1+0.06*np.interp(t,np.linspace(0,dur,40),rng.standard_normal(40))
# glottal pulse train with jitter (vocal-fry rasp)
src=np.zeros(n); ph=0.0; i=0
while i<n:
    per=sr/f0[i]*(1+0.12*rng.standard_normal())
    per=max(per,sr/140)
    L=min(int(per),n-i)
    k=np.arange(L)
    amp=1+0.35*rng.standard_normal()
    src[i:i+L]+=amp*np.exp(-k/(per*0.18))*np.sin(2*np.pi*k/per*1.0)
    i+=int(per)
def biquad_bp(x,fc,q):
    w=2*np.pi*fc/sr; a=np.sin(w)/(2*q)
    b0,b1,b2=a,0,-a; a0,a1,a2=1+a,-2*np.cos(w),1-a
    b0/=a0;b1/=a0;b2/=a0;a1/=a0;a2/=a0
    y=np.zeros_like(x); x1=x2=y1=y2=0.0
    for j in range(len(x)):
        v=b0*x[j]+b1*x1+b2*x2-a1*y1-a2*y2
        x2,x1=x1,x[j]; y2,y1=y1,v; y[j]=v
    return y
def lp(x,fc):
    a=np.exp(-2*np.pi*fc/sr); y=np.zeros_like(x); p=0.0
    for j in range(len(x)): p=(1-a)*x[j]+a*p; y[j]=p
    return y
voice=biquad_bp(src,260,1.6)*1.0+biquad_bp(src,620,3)*0.6+biquad_bp(src,1150,5)*0.25+lp(src,180)*0.8
breath=lp(biquad_bp(rng.standard_normal(n),420,0.9),1600)*0.35
# roughness: irregular amplitude flutter ~20-30 Hz
flut=1+0.45*np.sin(2*np.pi*np.cumsum(23+6*np.interp(t,np.linspace(0,dur,30),rng.standard_normal(30)))/sr)
env=np.interp(t,[0,0.25,0.5,1.2,1.65,1.9],[0,0.75,1,0.9,0.35,0])**1.3
y=(voice+breath)*flut*env
y=np.tanh(2.2*y/np.max(np.abs(y)))  # grit
y=lp(y,2400)
# short room tail
d=int(0.045*sr); y2=y.copy(); y2[d:]+=0.25*y[:-d]; y2[2*d:]+=0.12*y[:-2*d]
y=y2/np.max(np.abs(y2))*0.89
fade=int(0.02*sr); y[-fade:]*=np.linspace(1,0,fade)
pcm=(y*32767).astype('<i2')
with wave.open('growl.wav','wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(pcm.tobytes())
