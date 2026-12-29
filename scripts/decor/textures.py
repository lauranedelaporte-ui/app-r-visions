"""Matières originales de Life OS (léopard, satin), calculées : aucune image reprise d'ailleurs.
Usage : python3 scripts/decor/textures.py <dossier de sortie>"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

out = sys.argv[1]
rng = np.random.default_rng(7)


def noise(n, s):
    a = gaussian_filter(rng.standard_normal((n, n)), s, mode='wrap')
    return a / a.std()


def leopard(n=720, cells=9):
    y, x = np.mgrid[0:n, 0:n].astype(float)
    x += noise(n, 9) * 5
    y += noise(n, 9) * 5
    step = n / cells
    seeds = []
    for i in range(cells):
        for j in range(cells):
            seeds.append(((i + .5 * (j % 2) + rng.uniform(-.2, .3)) * step, (j + rng.uniform(-.22, .22)) * step, rng.uniform(.36, .52) * step, rng.uniform(0, 6.28), rng.uniform(.75, 1.3)))
    ink = np.zeros((n, n))
    core = np.zeros((n, n))
    wob = noise(n, 5) * .07
    for sx, sy, r, gap, asp in seeds:
        dx = (x - sx + n / 2) % n - n / 2
        dy = (y - sy + n / 2) % n - n / 2
        d = np.hypot(dx * asp, dy / asp) / r + wob
        a = np.arctan2(dy, dx)
        thick = .30 + .17 * np.cos(a - gap) + .1 * np.cos(3 * a + gap * 2)
        ring = np.clip((thick - np.abs(d - .74)) * 9 - 1.1, 0, 1)
        ink = np.maximum(ink, ring)
        core = np.maximum(core, np.clip((.72 - d) * 6, 0, 1))
    fur = gaussian_filter(rng.standard_normal((n, n)), (5, .8), mode='wrap')
    fur = np.clip(fur / fur.std(), -2.5, 2.5)[..., None]
    shade = noise(n, 60)[..., None]
    c = lambda h: np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)
    base = c('d3a878') + fur * 11 + shade * 9
    base = base * (1 - core[..., None] * .75) + (c('a26a3c') + fur * 9) * core[..., None] * .75
    img = base * (1 - ink[..., None]) + (c('1f0d0b') + fur * 6) * ink[..., None]
    Image.fromarray(np.clip(img, 0, 255).astype('uint8')).save(f'{out}/leopard.png')


def satin(w=1400, h=700):
    y, x = np.mgrid[0:h, 0:w].astype(float) / h
    u = x * .55 + y * 1.25 + .16 * np.sin(x * 2.3 + 1) + .08 * np.sin(y * 5 + x * 3)
    z = np.sin(u * 9) + .55 * np.sin(u * 17 + 1.4 + np.sin(x * 2)) + .22 * np.sin(u * 33 + x * 2)
    gy, gx = np.gradient(z)
    lum = gx * 60 + gy * 90
    lum = lum / lum.std()
    t = np.clip(.40 + lum * .2, 0, 1)
    stops = np.array([0, .3, .55, .8, 1])
    cols = np.array([[28, 4, 11], [70, 11, 26], [112, 22, 42], [166, 52, 72], [226, 134, 144]], float)
    img = np.stack([np.interp(t, stops, cols[:, k]) for k in range(3)], -1)
    img += gaussian_filter(rng.standard_normal((h, w)), .6)[..., None] * 3
    Image.fromarray(np.clip(img, 0, 255).astype('uint8')).save(f'{out}/satin.png')


leopard()
satin()
