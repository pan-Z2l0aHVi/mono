"""Build the Interweave digit-only WOFF2 subset with normalized vertical metrics.

Usage (from this directory):
    uv run --with fonttools==4.69.1 --with brotli==1.2.1 python -I build.py \
        /path/to/GeistMono-wght.ttf ../../../public/fonts/interweave-digits.woff2
"""
import sys
from fontTools import subset
from fontTools.ttLib import TTFont

src, dst = sys.argv[1], sys.argv[2]
unicodes = [
    0x0023, 0x0025, 0x002B, 0x002C, 0x002D, 0x002E, 0x002F, *range(0x0030, 0x003A),
    0x003A, 0x003D, 0x00B0, 0x00B1, 0x00D7, 0x2013, 0x2212,
]
font = TTFont(src)
font.recalcTimestamp = False
options = subset.Options()
# Drop all layout features/tables so contextual ligatures such as `calt`
# (`//`, `--`, `...`, `::`, `++`) never shape numeric punctuation in prose/URLs.
options.layout_features = []
options.drop_tables += ['GSUB', 'GPOS', 'GDEF', 'meta']
options.name_IDs = ['*']
subsetter = subset.Subsetter(options=options)
subsetter.populate(unicodes=unicodes)
subsetter.subset(font)

# Tighten vertical metrics to the subset's actual glyph bounds (yMin=-162, yMax=750)
# so fallback digit runs never expand line boxes relative to the UI font, without
# relying on CSS metric overrides (unsupported in Safari 16.4).
font['hhea'].ascent = 900
font['hhea'].descent = -200
font['hhea'].lineGap = 0
font['OS/2'].sTypoAscender = 900
font['OS/2'].sTypoDescender = -200
font['OS/2'].sTypoLineGap = 0
font['OS/2'].usWinAscent = 900
font['OS/2'].usWinDescent = 200

font.flavor = 'woff2'
font.save(dst)
print('wrote', dst)
