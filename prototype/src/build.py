"""Bundle src/ into one self-contained file: python build.py"""
import base64, pathlib, sys
here = pathlib.Path(__file__).parent
read = lambda n: (here / n).read_text(encoding="utf-8")
ranges = {"arabic": "U+0600-06FF,U+0750-077F,U+08A0-08FF,U+200C-200F,U+FB50-FDFF,U+FE70-FEFF",
          "inter-latin": "U+0000-02FF,U+2000-200B,U+2010-206F,U+20AC,U+2190-2193,U+2212"}
faces = [("arabic-400", 400, "arabic"), ("arabic-600", 600, "arabic"), ("arabic-700", 700, "arabic"), *(("inter-latin", w, "inter-latin") for w in (400, 600, 700))]
fonts = "".join(
    f"@font-face{{font-family:Brand;font-weight:{w};font-display:swap;unicode-range:{ranges[r]};"
    f"src:url(data:font/woff2;base64,{base64.b64encode((here/f'{n}.woff2').read_bytes()).decode()}) format('woff2')}}\n"
    for n, w, r in faces)
html = read("template.html")
for key, val in {"/*FONTS*/": fonts, "/*CSS*/": read("style.css"), "%LOGO%": read("logo-path.txt").strip(),
                 "/*QR*/": read("qrcode.js").replace("</script", "<\\/script"), "/*JS*/": read("app.js")}.items():
    html = html.replace(key, val)
(here.parent / "Lamatna-prototype.html").write_text(html, encoding="utf-8")
if "--share" in sys.argv:  # the client's link serves this copy
    (here.parent / "share" / "index.html").write_text(html, encoding="utf-8")
print("built", len(html) // 1024, "KB")
