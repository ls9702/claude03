#!/usr/bin/env python3
"""Text → outlines for the committed UI art (tile lettering, logo, emblem): python3 -I scripts/ui-art/lettering.py <Jua.ttf> <BagelFatOne.ttf>

Writes scripts/ui-art/lettering.json {"<font>|<text>": {"upm": 1000, "w": advance, "glyphs": [{"c", "x", "w", "d"}]}} with y pointing DOWN
and the baseline at y = 0, so the art looks the same without the fonts installed. OFL fonts: outlines in pictures are fine.
"""
import json
import os
import sys

from fontTools.misc.transform import Transform
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
TEXTS = {
    # Bagel Fat One: Latin, digits and the logo. Its ㄱ over a 받침 reads like ㅋ (갈림길 → 칼림킬), so Korean labels use Jua.
    'bagel': ['인생게임', '인생', '게임', 'STOP!', 'GOAL!', 'START', '?', '!', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
    'jua': ['호야·봄이의 인생 방송국', '인생 방송국', '인생게임', '월급날', '갈림길', '한방역전섬', '출발', '합류', '고향', '산사', '제주', '인생역전', '토벌', '검정소', '찬스 광장', '쿠지'],
}


def main(jua, bagel):
    out = {}
    for name, src in (('bagel', bagel), ('jua', jua)):
        font = TTFont(src)
        glyphs, cmap, upm = font.getGlyphSet(), font.getBestCmap(), font['head'].unitsPerEm
        k = 1000 / upm
        for text in TEXTS[name]:
            x, rows = 0, []
            for ch in text:
                g = cmap.get(ord(ch))
                if ch == '·':  # Jua has no middle dot: a round one
                    rows.append({'c': ch, 'x': round(x), 'w': 240, 'd': 'M60 -330a60 60 0 1 0 120 0a60 60 0 1 0 -120 0Z'})
                    x += 240
                    continue
                if g is None:
                    print('missing', name, ch)
                    continue
                pen = SVGPathPen(glyphs, ntos=lambda v: ('%.0f' % v))
                glyphs[g].draw(TransformPen(pen, Transform(k, 0, 0, -k, 0, 0)))
                w = glyphs[g].width * k
                rows.append({'c': ch, 'x': round(x), 'w': round(w), 'd': pen.getCommands()})
                x += w
            out[f'{name}|{text}'] = {'upm': 1000, 'w': round(x), 'glyphs': rows}
    path = os.path.join(HERE, 'lettering.json')
    json.dump(out, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(len(out), 'texts', os.path.getsize(path), 'bytes')


if __name__ == '__main__':
    main(*sys.argv[1:3])
