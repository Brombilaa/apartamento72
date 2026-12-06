"""Copia o index.html do app (versão do Claude) para este repositório,
injetando o que a versão Vercel precisa: PWA, Supabase e o adaptador de dados.
Uso: python3 scripts/sincronizar.py caminho/do/index.html"""
import sys, pathlib
src = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')
MARCA = '<!-- ap72:vercel -->'
TAGS = MARCA + '''
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icons/favicon-32.png" sizes="32x32">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Ap 72">
<script src="/vendor/supabase.js"></script>
<script src="/config.js"></script>
<script src="/supabase-db.js"></script>
<script>if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}))</script>
<!-- /ap72:vercel -->'''
if MARCA in src:
    sys.exit('index.html de origem já tem a injeção')
i = src.find('</title>')
if i < 0: sys.exit('não achei </title>')
i += len('</title>')
out = src[:i] + '\n' + TAGS + src[i:]
pathlib.Path(__file__).resolve().parent.parent.joinpath('index.html').write_text(out, encoding='utf-8')
print('index.html atualizado')
