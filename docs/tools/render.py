#!/usr/bin/env python3
"""Markdown or HTML -> PDF with WeasyPrint.   render.py <input> <output.pdf> [--compact]"""
import pathlib
import sys

import markdown
from weasyprint import HTML

src, dst = pathlib.Path(sys.argv[1]), sys.argv[2]
compact = "--compact" in sys.argv

CSS = """
@page { size: A4; margin: %(margin)s; }
body { font-family: 'Liberation Sans', 'DejaVu Sans', sans-serif; font-size: %(size)s; line-height: 1.32; color: #1f2933; }
h1 { font-size: 1.55em; margin: 0 0 .25em; }
h2 { font-size: 1.12em; margin: .75em 0 .25em; border-bottom: 1px solid #cbd2d9; padding-bottom: 1px; }
h3 { font-size: 1em; margin: .7em 0 .2em; }
p { margin: .3em 0; }
ol, ul { margin: .3em 0; padding-left: 1.4em; }
li { margin: .12em 0; }
table { border-collapse: collapse; width: 100%%; margin: .35em 0; }
th, td { border: 1px solid #cbd2d9; padding: 2.5px 5px; text-align: left; vertical-align: top; }
th { background: #f0f4f8; }
code { font-family: 'DejaVu Sans Mono', monospace; font-size: .88em; background: #f0f4f8; padding: 0 2px; }
pre { background: #f0f4f8; padding: 6px; font-size: .85em; }
""" % ({"margin": "11mm 13mm", "size": "8.6pt"} if compact else {"margin": "18mm", "size": "10.5pt"})

if src.suffix == ".md":
    body = markdown.markdown(src.read_text(encoding="utf-8"), extensions=["tables", "fenced_code"])
    html = f"<html><head><meta charset='utf-8'><style>{CSS}</style></head><body>{body}</body></html>"
    doc = HTML(string=html, base_url=str(src.parent)).render()
else:
    doc = HTML(filename=str(src)).render()

doc.write_pdf(dst)
print(f"{dst}: {len(doc.pages)} page(s)")
