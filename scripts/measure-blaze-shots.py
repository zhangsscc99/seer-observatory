"""A113 display-space measurements. Run with Python 3 + Pillow on the delivered captures."""
import json
from math import ceil
from pathlib import Path
from statistics import median
from sys import argv

from PIL import Image

root = Path(argv[1])


def region(name, box):
    with Image.open(root / name) as image:
        bounds = tuple(int(p * n / 100) for p, n in zip(box, image.size * 2))
        return list(image.convert('RGB').crop(bounds).getdata())


def luminance(pixel):
    r, g, b = pixel
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def warm(pixel):
    r, g, b = pixel
    return r >= 190 and r - b >= 60 and g - b >= 20


def highlights(name):
    values = sorted(map(luminance, region(name, (35, 20, 65, 80))))
    return dict(p99=round(values[ceil(len(values) * 0.99) - 1], 2),
                highPct=round(100 * sum(y >= 220 for y in values) / len(values), 2))


def measure(ms):
    front = f'front-{ms}.jpg'
    axis = (46, 43, 54, 62)
    on = region(front, axis)
    off = region(f'off-{ms}.jpg', axis)
    dark = [luminance(pixel) < 100 for pixel in on]
    # Exclude unchanged background and blue gaps. Same raw RGB delta as the
    # A106 particle check, with the opposite (volume-only) visibility toggle.
    confirmed = sum(d and a[0] > a[2] and max(abs(x - y) for x, y in zip(a, b)) >= 6
                    for a, b, d in zip(on, off, dark))
    row = dict(**highlights(f'player-{ms}.jpg'), darkPct=round(100 * sum(dark) / len(on), 2),
               confirmedPct=round(100 * confirmed / len(on), 2))
    for key, top, bottom in [('lower', 70, 82), ('middle', 43, 62), ('crown', 22, 32)]:
        pixels = region(front, (30, top, 70, bottom))
        ratios = [p[1] / p[0] for p in pixels if warm(p)]
        row[key] = dict(greenRed=round(median(ratios), 4),
                        warmWidthPct=round(40 * len(ratios) / len(pixels), 2))
    return row


def texture(distance):
    with Image.open(root / 'middle-743.jpg') as image:
        width = int(image.width * 0.65) - int(image.width * 0.35)
    pixels = region('middle-743.jpg', (35, 20, 65, 80))
    hot = [luminance(p) if warm(p) and luminance(p) >= 210 else None for p in pixels]
    pairs = []
    for step in [distance, distance * width]:
        for i in range(len(hot) - step):
            if step == distance and i % width + distance >= width:
                continue
            if hot[i] is not None and hot[i + step] is not None:
                pairs.append(abs(hot[i] - hot[i + step]))
    return round(median(pairs), 3)


results = {str(t): measure(t) for t in (612, 676, 743, 912)}
results['lossless'] = highlights('lossless-743.png')
results['brightDetail'] = {str(d): texture(d) for d in (4, 24)}
print(json.dumps(results, indent=2))
for frame in ('743', 'lossless'):
    assert results[frame]['p99'] <= 242 and 12 <= results[frame]['highPct'] <= 18

crest = [results[str(t)] for t in (612, 676, 743)]
assert sum(row['lower']['greenRed'] - row['crown']['greenRed'] >= 0.08 for row in crest) >= 2
assert all(5 <= row['confirmedPct'] <= 15 for row in crest)
assert 2.2 <= results['brightDetail']['4'] <= 3.5
