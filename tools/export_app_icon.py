#!/usr/bin/env python3
"""Export the app icon master (art/app-icon/master.png) to app/icons: icon.png, icon.icns and icon.ico.

    python3 tools/export_app_icon.py        # needs Pillow
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
MASTER = ROOT / 'art/app-icon/master.png'
OUT = ROOT / 'app/icons'


def main():
    image = Image.open(MASTER).convert('RGBA')
    master = image.resize((1024, 1024), Image.Resampling.LANCZOS)
    master.save(OUT / 'icon.png')
    master.save(OUT / 'icon.icns', format='ICNS')
    image.save(OUT / 'icon.ico', format='ICO',
               sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    for name in ('icon.png', 'icon.icns', 'icon.ico'):
        with Image.open(OUT / name) as check:
            check.load()
            print(name, check.format, check.size)


if __name__ == '__main__':
    main()
