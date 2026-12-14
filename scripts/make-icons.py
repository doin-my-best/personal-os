"""Draws the Home Screen icons: the day line and its dot, in each colorway from src/features/looks/icons.ts.

Run from the repo root: python3 scripts/make-icons.py  (needs cairocffi). Writes public/icons/<id>-<size>.png.
"""
import re, cairocffi as cairo

src = open('src/features/looks/icons.ts').read()
ICONS = []
for m in re.finditer(r"\{ id: '(\w+)', name: '[^']+', bg: '(#\w+)'(?:, bg2: '(#\w+)')?, fg: '(#\w+)' \}", src):
    ICONS.append((m.group(1), m.group(2), m.group(3), m.group(4)))

def rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))

def draw(path, size, bg, bg2, fg, pad):
    # The mark lives in a 512 box; `pad` sets how much of the icon it fills (smaller for maskable).
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size)
    c = cairo.Context(s)
    if bg2:
        g = cairo.LinearGradient(0, 0, size, size)
        g.add_color_stop_rgb(0, *rgb(bg))
        g.add_color_stop_rgb(1, *rgb(bg2))
        c.set_source(g)
    else:
        c.set_source_rgb(*rgb(bg))
    c.paint()
    view = 512 - 2 * pad
    k = size / view
    c.scale(k, k)
    c.translate(-pad, -pad)
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    c.set_line_width(30)
    c.set_source_rgba(*rgb(fg), 0.4)
    c.move_to(120, 256); c.line_to(392, 256); c.stroke()
    c.set_source_rgb(*rgb(fg))
    c.move_to(120, 256); c.line_to(300, 256); c.stroke()
    # The dot sits in a ring of the background, so the line looks like it passes behind it.
    c.set_operator(cairo.OPERATOR_SOURCE)
    if bg2:
        # The same sweep as the background, in the mark's own coordinates, so the ring disappears into it.
        g2 = cairo.LinearGradient(pad, pad, 512 - pad, 512 - pad)
        g2.add_color_stop_rgb(0, *rgb(bg))
        g2.add_color_stop_rgb(1, *rgb(bg2))
        c.set_source(g2)
    else:
        c.set_source_rgb(*rgb(bg))
    c.arc(300, 256, 54, 0, 6.2832); c.fill()
    c.set_operator(cairo.OPERATOR_OVER)
    c.set_source_rgb(*rgb(fg))
    c.arc(300, 256, 36, 0, 6.2832); c.fill()
    s.write_to_png(path)

for id, bg, bg2, fg in ICONS:
    draw(f'public/icons/{id}-180.png', 180, bg, bg2, fg, 68)
    draw(f'public/icons/{id}-192.png', 192, bg, bg2, fg, 68)
    draw(f'public/icons/{id}-512.png', 512, bg, bg2, fg, 68)
    draw(f'public/icons/{id}-512-maskable.png', 512, bg, bg2, fg, 0)
print(len(ICONS), 'icons')
