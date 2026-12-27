"""The entry card: one picture with the QR code and number, for guests to save on their phone."""
import io
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).parent
WIDTH, HEIGHT, EDGE = 1080, 1830, 70
INK, GREY = "#0b0d0d", "#5a6668"

# ---------- Arabic ----------
# The picture library draws letters one by one, so they are joined up here, using the joined shapes in Unicode
FORMS, LAM_ALEF = {}, {}
for _n in [*range(0xFE70, 0xFEFD), *range(0xFB50, 0xFBFF)]:
    _tag, *_base = unicodedata.decomposition(chr(_n)).split() or [""]
    if _tag in ("<isolated>", "<initial>", "<medial>", "<final>"):
        _base = "".join(chr(int(b, 16)) for b in _base)
        if len(_base) == 1:
            FORMS.setdefault(_base, {}).setdefault(_tag, chr(_n))
        elif len(_base) == 2 and _base[0] == "ل" and _base[1] in "اأإآ":
            LAM_ALEF.setdefault(_base, {})[_tag] = chr(_n)
ARABIC = re.compile("[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufefc]")


def joined(word):
    """One Arabic word, joined up and in drawing order (left to right)."""
    word = "".join(c for c in word if not unicodedata.combining(c))
    parts, i = [], 0
    while i < len(word):
        size = 2 if word[i:i + 2] in LAM_ALEF else 1
        parts.append(word[i:i + size])
        i += size
    shapes = [LAM_ALEF.get(p) or FORMS.get(p, {}) for p in parts]
    out = []
    for i, (part, shape) in enumerate(zip(parts, shapes)):
        before = i > 0 and "<initial>" in shapes[i - 1] and "<final>" in shape
        after = i + 1 < len(parts) and "<initial>" in shape and "<final>" in shapes[i + 1]
        tag = {(0, 0): "<isolated>", (0, 1): "<initial>", (1, 0): "<final>", (1, 1): "<medial>"}[before, after]
        out.append(shape.get(tag, part))
    return "".join(reversed(out))


def pieces(text):
    """Split into (text, is Arabic) in drawing order."""
    words = [(w, bool(ARABIC.search(w))) for w in text.split()]
    if not any(arabic for _, arabic in words):
        # Only basic Latin letters are in the font: "Şahin" becomes "Sahin"
        plain = "".join(c if ord(c) < 256 else unicodedata.normalize("NFKD", c).encode("ascii", "ignore").decode() for c in text)
        return [(" ".join(plain.split()), False)]
    runs = []
    for word, arabic in words:
        if runs and not arabic and not runs[-1][1]:
            runs[-1] = (runs[-1][0] + " " + word, False)
        else:
            runs.append((joined(word) if arabic else word, arabic))
    return runs[::-1]


# ---------- drawing ----------
@lru_cache(maxsize=None)
def _font(name, size):
    return ImageFont.truetype(str(HERE / "card_files" / f"{name}.ttf"), size, layout_engine=ImageFont.Layout.BASIC)


@lru_cache(maxsize=None)
def _picture(name, width):
    image = Image.open(HERE / "email_images" / name).convert("RGBA")
    return image.resize((width, round(image.height * width / image.width)), Image.LANCZOS)


def write(draw, x, y, text, size, bold=False, fill=INK, align="center", room=WIDTH - 2 * EDGE):
    """Write one line with its baseline at y, made smaller when it doesn't fit."""
    parts, weight = pieces(text), "bold" if bold else "regular"
    while True:
        fonts = [_font(("arabic-" if arabic else "latin-") + weight, size) for _, arabic in parts]
        gap = size * .28
        widths = [f.getlength(t) for f, (t, _) in zip(fonts, parts)]
        total = sum(widths) + gap * (len(parts) - 1)
        if total <= room or size <= 20:
            break
        size -= 2
    x -= {"center": total / 2, "left": 0, "right": total}[align]
    for font, width, (t, _) in zip(fonts, widths, parts):
        draw.text((x, y), t, font=font, fill=fill, anchor="ls")
        x += width + gap


def card_png(reg, event, when, qr):
    image = Image.new("RGB", (WIDTH, HEIGHT), "white")
    draw, mid = ImageDraw.Draw(image), WIDTH // 2
    shapes, logo = _picture("shapes.png", WIDTH), _picture("logo.png", 340)
    image.paste(shapes, (0, 0), shapes)
    image.paste(logo, (mid - logo.width // 2, 385), logo)
    write(draw, mid, 565, reg.full_name, 52, bold=True)

    code = Image.open(io.BytesIO(qr)).convert("RGB").resize((560, 560), Image.NEAREST)
    image.paste(code, (mid - 280, 590))
    write(draw, mid, 1165, "أبرز هذا الرمز عند المدخل", 38, bold=True)
    write(draw, mid, 1215, "Show this code at the entrance", 34, bold=True)
    split = mid + 64  # the English half is longer, so this centres the pair
    write(draw, split - 24, 1295, "Registration number", 30, fill=GREY, align="right")
    write(draw, split + 24, 1295, "رقم التسجيل", 32, fill=GREY, align="left")
    write(draw, mid, 1422, reg.reg_id, 130, bold=True)

    zone, on_zone = reg.zone, INK if reg.zone.dark_text else "white"
    draw.rectangle([0, 1470, WIDTH, 1585], fill=zone.color)
    write(draw, EDGE, 1543, zone.name_en, 46, bold=True, fill=on_zone, align="left", room=mid - EDGE - 20)
    write(draw, WIDTH - EDGE, 1543, zone.name_ar, 46, bold=True, fill=on_zone, align="right", room=mid - EDGE - 20)

    english = (f"{when['day_en']} {when['year']}", f"From {when['time_en']}", event.venue_en)
    arabic = (f"{when['day_ar']} {when['year']}", f"من الساعة {when['time_ar']}", event.venue_ar)
    for i, (en, ar) in enumerate(zip(english, arabic)):
        y = 1660 + i * 54
        write(draw, EDGE, y, en, 34, bold=i == 0, align="left", room=mid - EDGE - 20)
        write(draw, WIDTH - EDGE, y, ar, 34, bold=i == 0, align="right", room=mid - EDGE - 20)
    out = io.BytesIO()
    image.quantize(128, dither=Image.Dither.NONE).save(out, "PNG")
    return out.getvalue()
