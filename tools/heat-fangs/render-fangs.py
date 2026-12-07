import numpy as np
from PIL import Image, ImageFilter
import sys

# Renders vtm-chronicle-heat/images/fang-lit.png and fang-unlit.png from scratch (no source art).
#   python tools/heat-fangs/render-fangs.py [outDir]
OUT = sys.argv[1] if len(sys.argv) > 1 else 'vtm-chronicle-heat/images'

W, H = 96, 192        # output px (2x for HiDPI; shown at ~20-30 px wide)
SS = 4                 # supersampling
w, h = W*SS, H*SS
yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
t = yy / (h*0.94)                       # 0 at root, 1 at tip
t = np.clip(t, 0, 1.2)
cx = w*0.5 + (t**2.0) * w*0.16 - w*0.06  # gentle hook toward the right
tc = np.clip(t,0,1)
half = w*0.38 * (1 - tc)**1.1 * (0.70 + 1.9*tc*(1-tc)**1.4)  # broad root, belly, needle tip
half = np.maximum(half, 0.0001)
# round the root top a little (crown cut slightly curved)
u = (xx - cx) / half
top = 0.035*h*(1 - np.clip(u**2,0,1))   # top edge bows down at the sides
inside = (np.abs(u) <= 1) & (yy >= h*0.012 + (0.035*h - top)) & (t <= 1)
hgt = np.sqrt(np.clip(1 - u**2, 0, 1))
# normals: x from u, y tilt (surface faces slightly down toward tip), z from hgt
nx = u * 0.9
ny = -0.35 + 0.5*t
nz = hgt + 0.15
n = np.sqrt(nx**2 + ny**2 + nz**2)
nx, ny, nz = nx/n, ny/n, nz/n
L = np.array([-0.55, -0.55, 0.63]); L = L/np.linalg.norm(L)
diff = np.clip(nx*L[0] + ny*L[1] + nz*L[2], 0, 1)
# Blinn specular
Hv = L + np.array([0, 0, 1.0]); Hv = Hv/np.linalg.norm(Hv)
spec = np.clip(nx*Hv[0] + ny*Hv[1] + nz*Hv[2], 0, 1) ** 40
rng = np.random.default_rng(7)
noise = np.array(Image.fromarray((rng.random((h//8, w//8))*255).astype(np.uint8)).resize((w, h), Image.BICUBIC)) / 255.0
streak = np.array(Image.fromarray((rng.random((h//40, w//6))*255).astype(np.uint8)).resize((w, h), Image.BICUBIC)) / 255.0

def render(mode):
    ivory_root = np.array([214, 196, 160])
    ivory_mid = np.array([240, 232, 212])
    tip_col = np.array([226, 230, 232])      # translucent bluish enamel at the point
    k = np.clip(t, 0, 1)[..., None]
    base = ivory_root*(1-k) + ivory_mid*k
    tipmix = np.clip((k - 0.72) / 0.28, 0, 1)
    base = base*(1-tipmix) + tip_col*tipmix
    base = base * (0.96 + 0.04*noise[..., None]) * (0.97 + 0.03*streak[..., None])
    shade = 0.28 + 0.78*diff[..., None]
    col = base * shade
    # rim darkening at the silhouette (gives volume)
    col *= (0.55 + 0.45*hgt[..., None]**0.6)
    # root shadow, as if coming out of the gum
    col *= (0.45 + 0.55*np.clip(k/0.18, 0, 1))
    alpha = inside.astype(np.float64)
    f = np.clip(k[...,0]/0.10, 0, 1); alpha = alpha * (f*f*(3-2*f))
    if mode == 'lit':
        # blood: a glossy coat from the tip up, uneven edge, plus a drip off the point
        edge = 0.50 + 0.06*np.sin(u*4.2 + 1.3) + 0.10*np.exp(-((u-0.35)/0.12)**2) - 0.12*np.exp(-((u+0.25)/0.10)**2)
        bl = np.clip((k[...,0] - edge) / 0.025, 0, 1)
        bl = bl*bl*(3-2*bl)
        blood = bl * inside
        bcol = np.array([150, 8, 22]) * (0.35 + 0.9*diff[..., None]) * (0.6 + 0.4*hgt[..., None])
        col = col*(1-blood[...,None]*0.92) + bcol*blood[...,None]*0.92
        spec_b = spec*blood
        col += 255*(spec*0.55)[...,None]*(1-blood[...,None]) + 255*(spec_b*0.9)[...,None]
        # the drip: a teardrop hanging under the tip
        tipx = w*0.5 + w*0.16 - w*0.06
        dy = yy - h*0.965; dx = xx - tipx
        drop = ((dx/(w*0.035))**2 + (dy/(h*0.028))**2 <= 1) | ((np.abs(dx) <= w*0.012*(1-np.clip((yy-h*0.92)/(h*0.05),0,1))) & (yy >= h*0.9) & (yy <= h*0.965))
        dshade = 0.55 + 0.45*np.clip(1 - ((dx+w*0.012)/(w*0.035))**2 - ((dy+h*0.01)/(h*0.028))**2, 0, 1)
        dcol = np.array([170, 10, 26])[None,None,:] * dshade[...,None]
        hl = (((dx + w*0.012)/(w*0.010))**2 + ((dy + h*0.010)/(h*0.008))**2 <= 1)
        dcol = np.where(hl[...,None], np.array([255,190,200]), dcol)
        col = np.where(drop[...,None] & (alpha[...,None] == 0), dcol, col)
        col = np.where(drop[...,None] & (alpha[...,None] > 0), dcol, col)
        alpha = np.maximum(alpha, drop.astype(np.float64))
    else:
        # unlit: old bone, dim and desaturated
        g = col.mean(axis=2, keepdims=True)
        col = (col*0.35 + g*0.65) * 0.42
        col += 255*(spec*0.18)[...,None]
    col = np.clip(col, 0, 255)
    img = np.dstack([col, alpha*255]).astype(np.uint8)
    im = Image.fromarray(img, 'RGBA').resize((W, H), Image.LANCZOS)
    return im

for m in ('lit', 'unlit'):
    render(m).save(f'{OUT}/fang-{m}.png', optimize=True)
