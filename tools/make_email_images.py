"""Draw the email's logo and shapes as PNGs (email apps don't show SVG). Run again only if the brand changes."""
import re
from pathlib import Path

from PIL import Image, ImageChops, ImageColor, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "registration" / "email_images"
RED, S = (166, 52, 57), 4  # S: draw large, then shrink, for smooth edges


def curve(a, b, c, d, steps=24):
    for i in range(1, steps + 1):
        t = i / steps
        u = 1 - t
        yield tuple(u**3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t**3 * d[k] for k in (0, 1))


def outlines(path):
    points, all_points, start = [], [], (0, 0)
    for cmd, args in re.findall(r"([MLCZhv])([^MLCZhv]*)", path):
        n = [float(x) for x in re.findall(r"-?\d+\.?\d*", args)]
        if cmd == "M":
            points = [(n[0], n[1])]
            all_points.append(points)
        elif cmd == "L":
            points.append((n[0], n[1]))
        elif cmd == "C":
            points.extend(curve(points[-1], n[0:2], n[2:4], n[4:6]))
        elif cmd == "h":
            points.append((points[-1][0] + n[0], points[-1][1]))
        elif cmd == "v":
            points.append((points[-1][0], points[-1][1] + n[0]))
    return [p for p in all_points if len(p) > 2]


def logo(width=400):
    k = width * S / 776
    mask = Image.new("L", (width * S, round(218 * k)))
    for shape in outlines((ROOT / "registration/static/lamatna/logo-path.txt").read_text()):
        layer = Image.new("L", mask.size)
        ImageDraw.Draw(layer).polygon([(x * k, y * k) for x, y in shape], fill=255)
        mask = ImageChops.difference(mask, layer)  # inner outlines become holes
    image = Image.new("RGB", mask.size, "white")
    image.paste(RED, mask=mask)
    image.resize((width, mask.height // S), Image.LANCZOS).quantize(64).save(OUT / "logo.png", optimize=True)


def shapes(width=1200):
    k = width * S // 2 / 1317
    image = Image.new("RGB", (width * S // 2, round(422 * k)), "white")

    def add(color, opacity, points=None, circle=None, half=False):
        mask = Image.new("L", image.size)
        draw, fill = ImageDraw.Draw(mask), round(255 * opacity)
        if circle:
            x, y, r = (v * k for v in circle)
            box = [x - r, y - r, x + r, y + r]
            draw.pieslice(box, 90, 270, fill=fill) if half else draw.ellipse(box, fill=fill)
        else:
            draw.polygon([(x * k, y * k) for x, y in points], fill=fill)
        image.paste(ImageColor.getrgb(color), mask=mask)

    # Order, colours and transparency as in the brand file, page 6
    add("#465C5D", .7, [(714, 339), (796, 339), (796, 421), (714, 421)])
    add("#465C5D", .7, [(1053, 159), (1315, 421), (1053, 421)])
    add("#000000", 1, [(0, 211), (211, 211), (211, 422), (0, 422)])
    add("#097D76", 1, [(211, 211), (211, 422), (0, 422)])
    add("#0DB2A9", .7, [(211, 211), (422, 211), (211, 422)])
    add("#59CAC4", .7, [(0, 0), (211, 0), (422, 211), (211, 211)])
    add("#93B7BC", .75, circle=(495, 211, 211), half=True)
    add("#AC4044", .7, [(754, 0), (878, 0), (754, 124)])
    add("#26BAB2", .7, circle=(1053, 211, 211))
    add("#000000", 1, circle=(815, 300, 44))
    add("#AC4044", .7, [(631, 0), (842, 211), (631, 422), (420, 211)])
    add("#000000", 1, [(1053, 94), (1317, 94), (1317, 159), (1053, 159)])
    image.resize((width, image.height * 2 // S), Image.LANCZOS).quantize(64).save(OUT / "shapes.png", optimize=True)


OUT.mkdir(exist_ok=True)
logo()
shapes()
