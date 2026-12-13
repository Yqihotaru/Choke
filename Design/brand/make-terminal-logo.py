"""把品牌横版标识（深底版）转成终端用的半块字符画，写到 scripts/dev-logo.mjs。

用法：
    python make-terminal-logo.py [列数]            默认 76 列
    python make-terminal-logo.py 76 --preview x.png 同时导出一张放大的预览图

原理：PyMuPDF 把 SVG 渲染成带透明度的位图 -> 超采样缩到「列数 x 2 倍行数」的像素格 ->
每个字符格用 ▀ / ▄ / █ 表示上下两个像素，前景色 / 背景色用 24 位真彩色。
颜色只取品牌色（青 / 粉 / 深底版的浅墨色），不做半透明混合，所以在任何终端背景上边缘都是干净的。
"""

import json
import pathlib
import re
import sys

import fitz  # PyMuPDF
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
SRC = HERE / "choke-lockup-horizontal-light.svg"
OUT = HERE.parent.parent / "scripts" / "dev-logo.mjs"

SUPERSAMPLE = 4
ALPHA_CUTOFF = 0.5


def palette_from_svg(text: str) -> list[tuple[int, int, int]]:
    colors = []
    for hex_color in re.findall(r'fill="#([0-9A-Fa-f]{6})"', text):
        rgb = tuple(int(hex_color[i : i + 2], 16) for i in (0, 2, 4))
        if rgb not in colors:
            colors.append(rgb)
    return colors


def nearest(color, palette):
    return min(palette, key=lambda p: sum((a - b) ** 2 for a, b in zip(color, p)))


def render(cols: int):
    doc = fitz.open(str(SRC))
    page = doc[0]
    zoom = cols * SUPERSAMPLE / page.rect.width
    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=True)
    image = Image.frombytes("RGBA", (pix.width, pix.height), pix.samples)
    return image


def to_grid(image: Image.Image, palette):
    """超采样图 -> 像素格：每格要么 None（透明），要么一个品牌色"""
    cols = image.width // SUPERSAMPLE
    rows = -(-image.height // SUPERSAMPLE)
    if rows % 2:
        rows += 1  # 两个像素行合成一个字符行，补成偶数
    pixels = image.load()
    grid = []
    for gy in range(rows):
        row = []
        for gx in range(cols):
            alphas, solid = [], []
            for dy in range(SUPERSAMPLE):
                for dx in range(SUPERSAMPLE):
                    x, y = gx * SUPERSAMPLE + dx, gy * SUPERSAMPLE + dy
                    if x < image.width and y < image.height:
                        r, g, b, a = pixels[x, y]
                        alphas.append(a)
                        if a >= 200:
                            solid.append((r, g, b))
            if not alphas or sum(alphas) / len(alphas) / 255 < ALPHA_CUTOFF or not solid:
                row.append(None)
                continue
            mean = tuple(sum(c[i] for c in solid) // len(solid) for i in range(3))
            row.append(nearest(mean, palette))
        grid.append(row)
    return grid


def encode(grid):
    lines = []
    for y in range(0, len(grid), 2):
        out, fg, bg = [], None, None

        def set_color(new_fg, new_bg):
            nonlocal fg, bg
            if new_fg != fg:
                out.append("\x1b[39m" if new_fg is None else "\x1b[38;2;%d;%d;%dm" % new_fg)
                fg = new_fg
            if new_bg != bg:
                out.append("\x1b[49m" if new_bg is None else "\x1b[48;2;%d;%d;%dm" % new_bg)
                bg = new_bg

        for x in range(len(grid[y])):
            top, bottom = grid[y][x], grid[y + 1][x]
            if top is None and bottom is None:
                set_color(None, None)
                out.append(" ")
            elif bottom is None:
                set_color(top, None)
                out.append("\u2580")
            elif top is None:
                set_color(bottom, None)
                out.append("\u2584")
            elif top == bottom:
                set_color(top, None)
                out.append("\u2588")
            else:
                set_color(top, bottom)
                out.append("\u2580")
        out.append("\x1b[0m")
        lines.append("".join(out))
    return lines


def preview(grid, palette, path: str, scale: int = 10):
    height, width = len(grid), len(grid[0])
    img = Image.new("RGB", (width * scale, height * scale), (16, 16, 18))
    for y, row in enumerate(grid):
        for x, color in enumerate(row):
            if color:
                img.paste(color, (x * scale, y * scale, (x + 1) * scale, (y + 1) * scale))
    img.save(path)


def main():
    args = [a for a in sys.argv[1:]]
    preview_path = None
    if "--preview" in args:
        index = args.index("--preview")
        preview_path = args[index + 1]
        del args[index : index + 2]
    cols = int(args[0]) if args else 76

    palette = palette_from_svg(SRC.read_text(encoding="utf-8"))
    grid = to_grid(render(cols), palette)
    rows = encode(grid)

    header = (
        "// 由 Design/brand/make-terminal-logo.py 生成，不要手改。\n"
        "// 品牌横版标识（深底版）的 24 位真彩色半块字符画。\n"
    )
    body = "export const LOGO_WIDTH = %d\nexport const LOGO_ROWS = %s\n" % (
        cols,
        json.dumps(rows, indent=2),
    )
    OUT.write_text(header + body, encoding="utf-8")
    print("palette:", ["#%02X%02X%02X" % c for c in palette])
    print("grid: %d cols x %d px rows -> %d text rows" % (cols, len(grid), len(rows)))
    print("wrote", OUT)
    if preview_path:
        preview(grid, palette, preview_path)
        print("preview", preview_path)


main()
