"""Diagnostic : pourquoi les images Wikimedia ne se téléchargent pas depuis GitHub."""
import time, requests, json
UA = 'PuzzleArtFamilyApp/1.0 (personal non-commercial project; https://github.com/CellularVal/puzzle-art)'
S = requests.Session(); S.headers['User-Agent'] = UA
def p(*a): print(*a, flush=True)

def tryget(label, url, stream=False):
    t = time.time()
    try:
        r = S.get(url, timeout=60)
        h = {k: r.headers.get(k) for k in ('retry-after', 'x-cache', 'content-type', 'content-length', 'server')}
        p(f'  {label}: {r.status_code} {len(r.content)//1024} Ko {time.time()-t:.1f}s {h}')
        if r.status_code >= 400: p('    body:', r.text[:300].replace('\n', ' '))
        return r.status_code
    except Exception as e:
        p(f'  {label}: EXC {e}'); return None

q = '''SELECT ?image WHERE { VALUES ?a { wd:Q762 wd:Q296 wd:Q5582 wd:Q5598 } ?item wdt:P170 ?a ; wdt:P31 wd:Q3305213 ; wdt:P18 ?image ; wikibase:sitelinks ?sl . } ORDER BY DESC(?sl) LIMIT 12'''
rows = S.get('https://query.wikidata.org/sparql', params={'query': q, 'format': 'json'}, timeout=60).json()['results']['bindings']
import urllib.parse
files = [urllib.parse.unquote(r['image']['value'].rsplit('/', 1)[1]).replace('_', ' ') for r in rows]
d = S.get('https://commons.wikimedia.org/w/api.php', params={'action': 'query', 'titles': '|'.join('File:' + f for f in files),
    'prop': 'imageinfo', 'iiprop': 'size|url', 'iiurlwidth': 1920, 'format': 'json', 'formatversion': 2}, timeout=60).json()
infos = [pg['imageinfo'][0] for pg in d['query']['pages'] if 'imageinfo' in pg]
p('== Wikimedia, vignette 1920 px puis original, 1 s entre chaque ==')
for ii in infos[:8]:
    p(f"{ii.get('url','').rsplit('/',1)[-1][:60]} ({ii['width']}x{ii['height']}, {ii.get('size',0)//1024} Ko)")
    tryget('thumb1920', ii['thumburl']); time.sleep(1)
    tryget('original ', ii['url']); time.sleep(1)
p('== Wikimedia, vignette 960 px ==')
for ii in infos[8:12]:
    u = ii['thumburl'].replace('1920px-', '960px-'); tryget('thumb960', u); time.sleep(1)
p('== Special:FilePath ==')
tryget('filepath', 'https://commons.wikimedia.org/wiki/Special:FilePath/' + urllib.parse.quote(files[0].replace(' ', '_')) + '?width=1920')
p('== Art Institute of Chicago ==')
try:
    j = S.get('https://api.artic.edu/api/v1/artworks/search', params={'q': 'Monet', 'query[term][is_public_domain]': 'true', 'fields': 'id,title,image_id', 'limit': 3}, timeout=60).json()
    for a in j['data']:
        p(' ', a['title']); tryget('aic1686', f"https://www.artic.edu/iiif/2/{a['image_id']}/full/1686,/0/default.jpg"); time.sleep(1)
except Exception as e: p('AIC EXC', e)
p('== Metropolitan Museum ==')
try:
    o = S.get('https://collectionapi.metmuseum.org/public/collection/v1/objects/436535', timeout=60).json()
    p(' ', o.get('title')); tryget('met', o.get('primaryImage'))
except Exception as e: p('MET EXC', e)
