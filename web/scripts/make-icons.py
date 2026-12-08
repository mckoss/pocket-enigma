#!/usr/bin/env python3
"""Regenerate the PWA icons in public/ from the Android app's artwork.

    python3 scripts/make-icons.py      (needs Pillow)

The icons are committed, so this only needs running if the artwork changes.
"""

from pathlib import Path

from PIL import Image, ImageDraw

WEB = Path(__file__).resolve().parent.parent
RES = WEB.parent / "res" / "drawable"
PUBLIC = WEB / "public"

machine = Image.open(RES / "enigma.jpg").convert("RGB")
lid = Image.open(RES / "lid.jpg").convert("RGB")

# A square of the machine's top: rotor windows, lamp board and keyboard.
SIDE = machine.width
square = machine.crop((0, 46, SIDE, 46 + SIDE))


def rounded(image: Image.Image, radius_fraction: float) -> Image.Image:
    mask = Image.new("L", image.size, 0)
    radius = round(image.width * radius_fraction)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, image.width - 1, image.height - 1), radius, fill=255)
    out = image.convert("RGBA")
    out.putalpha(mask)
    return out


def plain(size: int) -> Image.Image:
    return square.resize((size, size), Image.LANCZOS)


def maskable(size: int) -> Image.Image:
    """The machine inside the central safe zone, on the wood of its lid."""
    wood = lid.crop((0, 0, lid.width, lid.width)).resize((size, size), Image.LANCZOS)
    inner = round(size * 0.74)
    wood.paste(plain(inner), ((size - inner) // 2, (size - inner) // 2))
    return wood


rounded(plain(192), 0.12).save(PUBLIC / "icon-192.png")
rounded(plain(512), 0.12).save(PUBLIC / "icon-512.png")
maskable(512).save(PUBLIC / "icon-maskable-512.png")
maskable(180).save(PUBLIC / "apple-touch-icon.png")
rounded(plain(64), 0.12).save(PUBLIC / "favicon.png")
