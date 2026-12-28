#!/usr/bin/env python3
"""يبني نسخة مجمّعة (ملف واحد) من التطبيق للعنوان https://sakina-eg.github.io/

الاستخدام: python3 bundle.py /tmp/single
بعدها ارفع index.html و sw.js على ريبو sakina-eg/sakina.github.io من صفحة الرفع.
كل ما تغيّر sw.js لازم ترفعه مع الـindex، وكل ما تعمل تحديث كبّر رقم CACHE.
"""
import base64, json, os, sys

SRC = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/single'
os.makedirs(OUT, exist_ok=True)

html = open(os.path.join(SRC, 'index.html'), encoding='utf-8').read()
css = open(os.path.join(SRC, 'styles.css'), encoding='utf-8').read()
js = '\n'.join(open(os.path.join(SRC, f), encoding='utf-8').read()
               for f in ['data.js', 'names.js', 'quran.js', 'app.js'])

def b64(path):
    return base64.b64encode(open(path, 'rb').read()).decode()

icon192 = b64(os.path.join(SRC, 'icons/icon-192.png'))
icon512 = b64(os.path.join(SRC, 'icons/icon-512.png'))

manifest = {
    "name": "سكينة — مواقيت وأذكار", "short_name": "سكينة", "lang": "ar", "dir": "rtl",
    "start_url": "./", "scope": "./", "display": "standalone", "orientation": "portrait",
    "background_color": "#080f1b", "theme_color": "#080f1b",
    "icons": [
        {"src": "data:image/png;base64," + icon192, "sizes": "192x192", "type": "image/png"},
        {"src": "data:image/png;base64," + icon512, "sizes": "512x512", "type": "image/png"},
    ],
}
manifest_uri = "data:application/manifest+json;base64," + base64.b64encode(
    json.dumps(manifest, ensure_ascii=False).encode()).decode()

out = html
out = out.replace('<link rel="manifest" href="./manifest.webmanifest">', f'<link rel="manifest" href="{manifest_uri}">')
out = out.replace('<link rel="icon" href="./icons/icon-192.png">', f'<link rel="icon" href="data:image/png;base64,{icon192}">')
out = out.replace('<link rel="apple-touch-icon" href="./icons/icon-192.png">', f'<link rel="apple-touch-icon" href="data:image/png;base64,{icon192}">')
out = out.replace('<link rel="stylesheet" href="./styles.css">', '<style>\n' + css + '\n</style>')
out = out.replace('<script src="./data.js"></script>\n<script src="./names.js"></script>\n<script src="./app.js"></script>',
                  '<script>\n' + js + '\n</script>')

open(os.path.join(OUT, 'index.html'), 'w', encoding='utf-8').write(out)
print('wrote', os.path.join(OUT, 'index.html'), len(out), 'bytes')
print('also upload sw.js from', os.path.join(SRC, 'sw.js'), '(bump CACHE inside it for each update)')
