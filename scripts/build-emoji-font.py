#!/usr/bin/env python3
"""Subset the Fluent Emoji colour font (MIT, COLRv1) to the emoji this project uses.

    python3 -I scripts/build-emoji-font.py <FluentEmojiColor.ttf> <used.json> <out dir>

* source font: https://github.com/tetunori/fluent-emoji-webfont (MIT; artwork (c) Microsoft, Fluent UI Emoji, MIT)
* used.json: {"ui": [...], "game": [...]} — written by `node scripts/build-ui-assets.mjs --emoji-list`
* out: fluent-emoji-<chunk>.woff2 (ui = emoji in public/, game = only in server data / logs, extra1-4 = every other emoji of the font,
  loaded only when somebody types one) + emoji-font.css (the @font-face rules, behind `@supports font-tech(color-COLRv1)`:
  Safari keeps Apple's emoji)

Every chunk is a complete font for its own emoji: the pieces of a ZWJ / VS16 sequence always live in the same chunk, so
`unicode-range` can never split a sequence. Digits, '#', '*', space and the text symbols of KEEP_TEXT stay out of the
ranges, so the font can be FIRST in every stack without hijacking ordinary text.
Needs fonttools + brotli (dev machine only; the result is committed).
"""
import json
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

# symbols that also work as plain text marks in the UI font — never drawn as colour emoji
KEEP_TEXT = {0x23, 0x2A, *range(0x30, 0x3A), 0xA9, 0xAE, 0x2122, 0x2139, 0x2194, 0x25AA, 0x25AB, 0x25B6,
             0x25C0, 0x25FB, 0x25FC, 0x2640, 0x2642, 0x2660, 0x2663, 0x2665, 0x2666, 0x203C, 0x2049}
JOINERS = {0x200D, 0xFE0F, 0x20E3}
# emoji the source font lacks → the glyph drawn instead (Fluent has no couples; 단짝 is two hearts here anyway)
ALIAS = {0x1F491: 0x1F49E, 0x1F48F: 0x1F49E}


def ranges(cps):
    out, run = [], []
    for c in sorted(cps):
        if run and c == run[-1] + 1:
            run.append(c)
        else:
            if run:
                out.append(run)
            run = [c]
    if run:
        out.append(run)
    return ','.join(f'U+{r[0]:X}' if len(r) == 1 else f'U+{r[0]:X}-{r[-1]:X}' for r in out)


def main(src, used, out):
    groups = json.load(open(used, encoding='utf-8'))
    have = set(TTFont(src, lazy=True).getBestCmap()) | set(ALIAS)
    listed = {ord(ch) for emojis in groups.values() for e in emojis for ch in e}
    rest = [chr(c) for c in sorted(have - listed - KEEP_TEXT - JOINERS) if c > 0x2000 and not 0x1F3FB <= c <= 0x1F3FF and not 0x1F1E6 <= c <= 0x1F1FF]
    for i in range(4):
        groups[f'extra{i + 1}'] = rest[i * len(rest) // 4:(i + 1) * len(rest) // 4]
    index, items, owner = {}, [], {}
    for name, emojis in groups.items():
        for e in emojis:
            cps = [ord(ch) for ch in e]
            base = [c for c in cps if c not in JOINERS]
            if any(c in KEEP_TEXT for c in cps):
                continue
            if not base or any(c not in have for c in base):
                print('not in the font:', e, [hex(c) for c in cps])
                continue
            items.append((name, e, base))
    # sequences first (they claim their parts), and repeat until every part of a sequence shares one chunk
    for name, e, base in sorted(items, key=lambda i: len(i[2]) < 2):
        for c in base:
            owner.setdefault(c, name)
    changed = True
    while changed:
        changed = False
        for name, e, base in items:
            for c in base[1:]:
                if owner[c] != owner[base[0]]:
                    old, new = owner[c], owner[base[0]]
                    owner[c] = new
                    changed = True
    seen = {e for _, e, _ in items}
    chunk_text = {}
    for name, e, base in items:
        chunk_text.setdefault(owner[base[0]], []).append(e)
    for name, emojis in chunk_text.items():
        cps = {ord(ch) for e in emojis for ch in e} | JOINERS
        font = TTFont(src)
        for tag in ('CBDT', 'CBLC', 'SVG '):
            if tag in font:
                del font[tag]
        opt = subset.Options()
        opt.layout_features = ['*']
        opt.notdef_outline = False
        opt.hinting = False
        opt.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
        opt.flavor = 'woff2'
        for t in font['cmap'].tables:
            if t.isUnicode() and t.format != 14:
                for a, to in ALIAS.items():
                    if to in t.cmap and a in cps and (a < 0x10000 or t.format == 12):
                        t.cmap[a] = t.cmap[to]
        s = subset.Subsetter(opt)
        # digits etc. must not be pulled in; ZWJ partners outside the wanted list are dropped by restricting unicodes
        s.populate(unicodes=sorted(cps & (have | JOINERS)))
        s.subset(font)
        font.flavor = 'woff2'
        file = f'fluent-emoji-{name}.woff2'
        path = os.path.join(out, file)
        font.save(path)
        index[name] = {'file': file, 'bytes': os.path.getsize(path), 'count': len(emojis), 'glyphs': font['maxp'].numGlyphs,
                       # VS16 / ZWJ / keycap only in the two chunks every page needs: in an extra chunk one ❤️ would download them all
                       'range': ranges(cps - KEEP_TEXT - (JOINERS if name.startswith('extra') else set())), 'emoji': ''.join(emojis)}
        print(name, len(emojis), 'emoji', font['maxp'].numGlyphs, 'glyphs', index[name]['bytes'], 'bytes')
    css = ['/* generated by scripts/build-emoji-font.py — do not edit */', '@supports font-tech(color-COLRv1) {']
    for v in index.values():
        css.append(f"  @font-face {{ font-family: 'Fluent Emoji'; font-display: swap; src: url(/assets/fonts/{v['file']}) format('woff2'); unicode-range: {v['range']}; }}")
    css.append('}')
    open(os.path.join(out, 'emoji-font.css'), 'w', encoding='utf-8').write('\n'.join(css) + '\n')
    print('total', len(seen), sum(v['bytes'] for v in index.values()))


if __name__ == '__main__':
    main(*sys.argv[1:4])
