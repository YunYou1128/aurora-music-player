import math
import os
from PIL import Image, ImageDraw

S = 512
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets')
os.makedirs(OUT, exist_ok=True)

img = Image.new('RGBA', (S, S), (0, 0, 0, 0))

# 紫→青渐变
grad = Image.new('RGB', (S, S))
px = grad.load()
for y in range(S):
    for x in range(0, S, 2):
        t = (x + y) / (2.0 * S)
        r = int(124 + (33 - 124) * t)
        g = int(92 + (212 - 92) * t)
        b = int(255 + (253 - 255) * t)
        px[x, y] = (r, g, b)
        if x + 1 < S:
            px[x + 1, y] = (r, g, b)

mask = Image.new('L', (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.23), fill=255)
img.paste(grad, (0, 0), mask)

d = ImageDraw.Draw(img)
pts = []
for i in range(0, 121):
    t = i / 120.0
    x = 58 + (S - 116) * t
    env = 74 * math.sin(math.pi * t)
    y = S / 2 + env * math.sin(t * math.pi * 6)
    pts.append((x, y))

width = int(S * 0.05)
d.line(pts, fill=(255, 255, 255, 255), width=width, joint='curve')
r = width // 2
for p in (pts[0], pts[-1]):
    d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=(255, 255, 255, 255))

img.save(os.path.join(OUT, 'aurora.png'))
img.save(
    os.path.join(OUT, 'aurora.ico'),
    format='ICO',
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print('icon generated:', os.path.join(OUT, 'aurora.ico'))
