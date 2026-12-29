"""Visuels de couverture originaux de Life OS (soie claire, soie bordeaux), calculés : aucune image reprise d'ailleurs.
Usage : python3 scripts/covers.py (il faut numpy, scipy et Pillow)"""
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

rng = np.random.default_rng(3)


def silk(name, cols, stops, gain, w=1500, h=560):
    y, x = np.mgrid[0:h, 0:w].astype(float) / h
    u = x * .42 + y * .95 + .2 * np.sin(x * 1.7 + .6) + .07 * np.sin(y * 4 + x * 2.2)
    z = np.sin(u * 6) + .4 * np.sin(u * 13 + 1.1 + np.sin(x * 1.6)) + .1 * np.sin(u * 27 + x)
    gy, gx = np.gradient(gaussian_filter(z, 3))
    lum = gx * 60 + gy * 90
    t = np.clip(.5 + lum / lum.std() * gain, 0, 1)
    c = np.array(cols, float)
    img = np.stack([np.interp(t, stops, c[:, k]) for k in range(3)], -1)
    img += gaussian_filter(rng.standard_normal((h, w)), .6)[..., None] * 1.5
    Image.fromarray(np.clip(img, 0, 255).astype('uint8')).save(f'src/assets/covers/{name}.webp', quality=80, method=6)


silk('soie', [[205, 160, 160], [226, 190, 186], [240, 215, 208], [250, 235, 229], [255, 249, 245]], [0, .3, .55, .8, 1], .19)
silk('soir', [[38, 9, 18], [78, 18, 36], [116, 32, 54], [160, 66, 84], [214, 142, 148]], [0, .3, .58, .85, 1], .19)
