#!/usr/bin/env python3
"""Récupère les œuvres (domaine public) depuis Wikidata / Wikimedia Commons / Wikipédia
et prépare les images + catalog.js pour l'application.

Usage : python fetch_art.py --config artists.json --www <assets/www> --cache <dir> --report <dir>
"""
import argparse, hashlib, io, json, os, re, sys, time, urllib.parse
import requests
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
UA = 'PuzzleArtFamilyApp/1.0 (personal non-commercial project; https://github.com/CellularVal/puzzle-art)'
S = requests.Session()
S.headers['User-Agent'] = UA
LONG_SIDE = 1600
THUMB = 360
STD_WIDTHS = [960, 1280, 1920, 2560, 3840]


def log(*a):
    print(*a, flush=True)


API_CACHE = None


def get(url, params=None, kind='json', tries=4):
    ck = None
    if kind == 'json' and API_CACHE:
        ck = os.path.join(API_CACHE, hashlib.sha1((url + json.dumps(params, sort_keys=True)).encode()).hexdigest() + '.json')
        if os.path.exists(ck):
            try:
                return json.load(open(ck, encoding='utf-8'))
            except Exception:
                pass
    res = _get(url, params, kind, tries)
    if ck:
        with open(ck, 'w', encoding='utf-8') as f:
            json.dump(res, f)
    return res


def _get(url, params=None, kind='json', tries=4):
    for i in range(tries):
        try:
            r = S.get(url, params=params, timeout=45)
            if r.status_code in (429, 500, 502, 503, 504):
                wait = int(r.headers.get('Retry-After', 0) or 0) or min(20, 2 ** i * 2)
                log(f'   … {r.status_code}, pause {wait}s')
                time.sleep(wait)
                continue
            if r.status_code >= 400:
                raise requests.HTTPError(f'HTTP {r.status_code} {r.text[:120]!r}')
            return r.json() if kind == 'json' else r.content
        except requests.HTTPError:
            raise
        except requests.RequestException as e:
            if i == tries - 1:
                raise
            time.sleep(min(30, 2 ** i))
    raise RuntimeError('échec ' + url)


def sparql(q):
    time.sleep(0.4)
    return get('https://query.wikidata.org/sparql', {'query': q, 'format': 'json'})['results']['bindings']


def year_of(claims, prop):
    for c in claims.get(prop, []):
        try:
            t = c['mainsnak']['datavalue']['value']['time']
            return int(t[1:5]) if t[0] == '+' else -int(t[1:5])
        except Exception:
            pass
    return None


def resolve_artist(a):
    """Trouve l'identifiant Wikidata du peintre en vérifiant l'année de naissance."""
    tol = 12 if a['approx'] else 2
    seen = []
    for lang, name in (('en', a['en']), ('fr', a['fr'])):
        res = get('https://www.wikidata.org/w/api.php', {'action': 'wbsearchentities', 'search': name, 'language': lang,
                                                       'type': 'item', 'limit': 10, 'format': 'json'})
        ids = [x['id'] for x in res.get('search', []) if x['id'] not in seen]
        seen += ids
        if not ids:
            continue
        ents = get('https://www.wikidata.org/w/api.php', {'action': 'wbgetentities', 'ids': '|'.join(ids),
                                                         'props': 'claims|sitelinks', 'format': 'json'})['entities']
        for i in ids:
            e = ents.get(i, {})
            cl = e.get('claims', {})
            humans = [c['mainsnak'].get('datavalue', {}).get('value', {}).get('id') for c in cl.get('P31', [])]
            if 'Q5' not in humans:
                continue
            by = year_of(cl, 'P569')
            if by is None and a['approx']:
                by = a['born']
            if by is not None and abs(by - a['born']) <= tol:
                sl = e.get('sitelinks', {})
                return i, by, sl.get('frwiki', {}).get('title'), sl.get('enwiki', {}).get('title')
    return None, None, None, None


def find_works(qid, kind, exclude_nudes):
    if kind == 'painting':
        type_clause = '?item wdt:P31 wd:Q3305213 .'
    else:
        type_clause = 'FILTER NOT EXISTS { ?item wdt:P31 wd:Q860861 }'
    nude = ('FILTER NOT EXISTS { ?item wdt:P136 wd:Q40446 } FILTER NOT EXISTS { ?item wdt:P180 wd:Q40446 }'
            if exclude_nudes else '')
    q = f'''SELECT ?item ?image ?sl ?inc ?lfr ?len ?frt ?ent WHERE {{
      ?item wdt:P170 wd:{qid} ; wdt:P18 ?image .
      {type_clause}
      {nude}
      ?item wikibase:sitelinks ?sl .
      OPTIONAL {{ ?item wdt:P571 ?inc }}
      OPTIONAL {{ ?item rdfs:label ?lfr FILTER(LANG(?lfr) = "fr") }}
      OPTIONAL {{ ?item rdfs:label ?len FILTER(LANG(?len) = "en") }}
      OPTIONAL {{ ?f schema:about ?item ; schema:isPartOf <https://fr.wikipedia.org/> ; schema:name ?frt }}
      OPTIONAL {{ ?e schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?ent }}
    }} LIMIT 3000'''
    rows = sparql(q)
    works = {}
    for r in rows:
        iid = r['item']['value'].rsplit('/', 1)[1]
        w = works.setdefault(iid, {'qid': iid, 'images': [], 'sl': int(r['sl']['value']), 'years': set()})
        f = urllib.parse.unquote(r['image']['value'].rsplit('/', 1)[1]).replace('_', ' ')
        if f not in w['images']:
            w['images'].append(f)
        if 'inc' in r:
            m = re.match(r'^(-?\d{1,4})', r['inc']['value'].lstrip('+'))
            if m:
                w['years'].add(int(m.group(1)))
        for k, kk in (('lfr', 'title_fr'), ('len', 'title_en'), ('frt', 'wiki_fr'), ('ent', 'wiki_en')):
            if k in r:
                w[kk] = r[k]['value']
    return list(works.values())


def image_info(files, width=None):
    """Taille de chaque fichier Commons (et URL d'une vignette si width est donné)."""
    out = {}
    for i in range(0, len(files), 40):
        chunk = files[i:i + 40]
        params = {'action': 'query', 'titles': '|'.join('File:' + f for f in chunk), 'prop': 'imageinfo',
                  'iiprop': 'size|url|mime', 'format': 'json', 'formatversion': 2}
        if width:
            params['iiurlwidth'] = width
        time.sleep(0.3)
        d = get('https://commons.wikimedia.org/w/api.php', params)
        norm = {n['to']: n['from'] for n in d['query'].get('normalized', [])}
        for p in d['query'].get('pages', []):
            if 'imageinfo' not in p:
                continue
            title = p['title']
            orig = norm.get(title, title)
            ii = p['imageinfo'][0]
            out[orig[5:]] = ii
            out[title[5:]] = ii
    return out


def summary(lang, title):
    if not title:
        return ''
    try:
        time.sleep(0.15)
        d = get(f'https://{lang}.wikipedia.org/api/rest_v1/page/summary/' + urllib.parse.quote(title.replace(' ', '_'), safe=''))
        return d.get('extract', '') or ''
    except Exception:
        return ''


def trim(text, limit=430):
    text = re.sub(r'\s+', ' ', text or '').strip()
    if len(text) <= limit:
        return text
    cut = text[:limit]
    m = list(re.finditer(r'[.!?](?=\s)', cut))
    if m and m[-1].end() > 120:
        return cut[:m[-1].end()]
    return cut.rsplit(' ', 1)[0] + '…'


def download(ii, cache_dir, key):
    """Télécharge l'image (vignette Commons de taille standard), la redimensionne, met en cache."""
    big = os.path.join(cache_dir, key + '.jpg')
    th = os.path.join(cache_dir, key + '_t.jpg')
    if os.path.exists(big) and os.path.exists(th):
        with Image.open(big) as im:
            return big, th, im.size
    w, h = ii['width'], ii['height']
    need = LONG_SIDE if w >= h else LONG_SIDE * w / h
    width = next((s for s in STD_WIDTHS if s >= need), STD_WIDTHS[-1])
    url = ii['url']
    if width < w:
        info = image_info([ii['_file']], width).get(ii['_file'])
        if info and info.get('thumburl'):
            url = info['thumburl']
    time.sleep(0.3)
    try:
        data = get(url, kind='bytes', tries=3)
    except Exception as e:
        # vignette refusée (ex. original trop grand pour être réduit) : on tente l'original s'il est raisonnable
        if url != ii['url'] and ii.get('size', 0) < 150 * 1024 * 1024:
            log('   vignette refusée, essai de l\'original :', e)
            data = get(ii['url'], kind='bytes', tries=3)
        else:
            raise
    im = Image.open(io.BytesIO(data))
    im.load()
    if im.mode in ('RGBA', 'LA', 'P'):
        bg = Image.new('RGB', im.size, (255, 255, 255))
        im = im.convert('RGBA')
        bg.paste(im, mask=im.split()[-1])
        im = bg
    else:
        im = im.convert('RGB')
    im.thumbnail((LONG_SIDE, LONG_SIDE), Image.LANCZOS)
    im.save(big, 'JPEG', quality=84, optimize=False, progressive=True)
    t = im.copy()
    t.thumbnail((THUMB, THUMB), Image.LANCZOS)
    t.save(th, 'JPEG', quality=80)
    return big, th, im.size


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--config', required=True)
    ap.add_argument('--www', required=True)
    ap.add_argument('--cache', required=True)
    ap.add_argument('--report', required=True)
    ap.add_argument('--only', type=int, default=0, help='limiter au N premiers peintres (test)')
    ap.add_argument('--no-download', action='store_true', help="n'utiliser que les images déjà en cache")
    args = ap.parse_args()
    cfg = json.load(open(args.config, encoding='utf-8'))
    os.makedirs(args.cache, exist_ok=True)
    global API_CACHE
    API_CACHE = os.path.join(args.cache, 'api')
    os.makedirs(API_CACHE, exist_ok=True)
    os.makedirs(args.report, exist_ok=True)
    art_dir = os.path.join(args.www, 'art')
    os.makedirs(art_dir, exist_ok=True)

    catalog, report = [], []
    artists = cfg['artists'][:args.only] if args.only else cfg['artists']
    for n, a in enumerate(artists, 1):
        log(f'[{n}/{len(artists)}] {a["fr"]}  ({time.strftime("%H:%M:%S")})')
        rep = {'rank': a['rank'], 'name': a['fr'], 'qid': None, 'with_image': 0, 'count_2k': 0, 'selected': 0, 'note': ''}
        report.append(rep)
        try:
            qid, born, wfr, wen = resolve_artist(a)
            if not qid:
                rep['note'] = 'peintre introuvable sur Wikidata'
                log('   introuvable')
                continue
            rep['qid'] = qid
            works = find_works(qid, a['kind'], cfg.get('exclude_nudes', True))
            rep['with_image'] = len(works)
            files = [f for w in works for f in w['images'][:1]]
            info = image_info(files) if files else {}
            good = []
            seen_files = set()
            for w in works:
                f = w['images'][0]
                ii = info.get(f)
                if not ii or f in seen_files:
                    continue
                if max(ii['width'], ii['height']) < cfg.get('min_long_side', 2000):
                    continue
                if ii.get('mime') not in ('image/jpeg', 'image/png', 'image/tiff', 'image/webp'):
                    continue
                seen_files.add(f)
                ii = dict(ii)
                ii['_file'] = f
                w['ii'] = ii
                good.append(w)
            rep['count_2k'] = len(good)
            good.sort(key=lambda w: -w['sl'])
            chosen = []
            for w in good:
                if len(chosen) >= cfg.get('max_works', 10):
                    break
                ratio = w['ii']['width'] / w['ii']['height']
                if ratio > 3.2 or ratio < 1 / 3.2:
                    continue  # formats trop étirés (rouleaux, triptyques très larges) peu jouables
                key = hashlib.sha1(w['ii']['_file'].encode()).hexdigest()[:16]
                if args.no_download and not os.path.exists(os.path.join(args.cache, key + '_t.jpg')):
                    continue
                try:
                    big, th, size = download(w['ii'], args.cache, key)
                except Exception as e:
                    log('   image ignorée :', w['ii']['_file'], e)
                    continue
                w['key'], w['size'] = key, size
                chosen.append(w)
            rep['selected'] = len(chosen)
            if not chosen:
                rep['note'] = rep['note'] or 'aucune œuvre en 2K disponible'
                continue
            aid = f'a{a["rank"]:03d}'
            os.makedirs(os.path.join(art_dir, aid), exist_ok=True)
            bio_fr = trim(summary('fr', wfr), 380)
            bio_en = trim(summary('en', wen), 380)
            entry = {'id': aid, 'name': {'fr': a['fr'], 'en': a['en']}, 'years': a['years'], 'nationality': a['nat'],
                     'movement': a['mov'], 'bio': {'fr': bio_fr, 'en': bio_en or bio_fr}, 'works': []}
            for i, w in enumerate(chosen, 1):
                wid = f'{aid}_{w["qid"]}'
                src = os.path.join(args.cache, w['key'])
                dst = os.path.join(art_dir, aid, f'w{i:02d}')
                for suf in ('.jpg', '_t.jpg'):
                    with open(src + suf, 'rb') as fi, open(dst + suf, 'wb') as fo:
                        fo.write(fi.read())
                tfr = w.get('title_fr') or w.get('title_en') or os.path.splitext(w['ii']['_file'])[0]
                ten = w.get('title_en') or tfr
                yr = str(min(w['years'])) if w['years'] else ''
                txt_fr = trim(summary('fr', w.get('wiki_fr')))
                txt_en = trim(summary('en', w.get('wiki_en')))
                if not txt_fr:
                    txt_fr = f'« {tfr} » est une œuvre de {a["fr"]}' + (f', réalisée vers {yr}.' if yr else '.')
                if not txt_en:
                    txt_en = f'"{ten}" is a work by {a["en"]}' + (f', made around {yr}.' if yr else '.')
                entry['works'].append({'id': wid, 'title': {'fr': tfr, 'en': ten}, 'year': yr,
                                       'text': {'fr': txt_fr, 'en': txt_en},
                                       'img': f'art/{aid}/w{i:02d}.jpg', 'thumb': f'art/{aid}/w{i:02d}_t.jpg',
                                       'w': w['size'][0], 'h': w['size'][1],
                                       'source': 'https://commons.wikimedia.org/wiki/File:' + urllib.parse.quote(w['ii']['_file'].replace(' ', '_'))})
            catalog.append(entry)
            log(f'   {rep["qid"]} : {rep["with_image"]} œuvres, {rep["count_2k"]} en 2K, {rep["selected"]} retenues')
        except Exception as e:
            rep['note'] = f'erreur : {e}'
            log('   ERREUR', e)

    with open(os.path.join(args.www, 'catalog.js'), 'w', encoding='utf-8') as f:
        f.write('window.CATALOG = ' + json.dumps({'artists': catalog}, ensure_ascii=False) + ';\n')
    with open(os.path.join(args.report, 'report.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    with open(os.path.join(args.report, 'catalog.json'), 'w', encoding='utf-8') as f:
        json.dump({'artists': catalog}, f, ensure_ascii=False, indent=1)
    total = sum(len(a['works']) for a in catalog)
    log(f'Terminé : {len(catalog)} peintres, {total} œuvres')
    if total == 0:
        sys.exit(1)


if __name__ == '__main__':
    main()
