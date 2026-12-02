#!/usr/bin/env python3
"""Generate a synthetic receipt test set for Splitly's on-device reader.

Each receipt is rendered like a thermal print (Lithuanian and UK store layouts:
quantity lines, weighed items, discounts, deposits, VAT tables, card lines),
then "photographed" at one of three difficulty levels:
  clean   - cropped to the receipt (like auto capture), slight blur
  medium  - on a table, tilted 1-3 deg, uneven light, blur, noise, JPEG
  hard    - tilted 3-6 deg, perspective, faded print, shadow band, blur, noise,
            smaller in frame, stronger JPEG
Ground truth goes in <name>.json next to <name>.jpg.

    python3 eval/receipts.py OUT_DIR --seed 1 --per-store 2
"""
import argparse, json, math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONTS = [
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf',
    '/usr/share/fonts/truetype/freefont/FreeMono.ttf',
    '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Medium.ttf',
]
FONTS = [f for f in FONTS if os.path.exists(f)]

LT_ITEMS = [  # name, unit price, kind (u = unit, w = weighed per kg)
    ('PIENAS ŽEMAITIJOS 2,5% 1L', 1.19, 'u'), ('DUONA BOČIŲ JUODA 800G', 1.45, 'u'), ('KIAUŠINIAI M 10VNT', 2.69, 'u'),
    ('SŪRIS DŽIUGAS 180G', 3.99, 'u'), ('BANANAI', 1.29, 'w'), ('OBUOLIAI LIGOL', 1.49, 'w'), ('VIŠTIENOS FILĖ', 6.99, 'w'),
    ('MAKARONAI BARILLA 500G', 1.89, 'u'), ('RYŽIAI BASMATI 1KG', 2.49, 'u'), ('SVIESTAS ROKIŠKIO 82%', 2.39, 'u'),
    ('JOGURTAS ACTIVIA', 0.89, 'u'), ('KAVA LAVAZZA 250G', 4.99, 'u'), ('ARBATA LIPTON 25VNT', 1.79, 'u'),
    ('VANDUO VYTAUTAS 1,5L', 0.99, 'u'), ('ŠOKOLADAS RŪTA 100G', 1.59, 'u'), ('TUALETINIS POPIERIUS 8VNT', 3.49, 'u'),
    ('INDŲ PLOVIKLIS FAIRY', 2.19, 'u'), ('POMIDORAI', 2.99, 'w'), ('AGURKAI', 1.99, 'w'), ('BULVĖS 2KG', 1.39, 'u'),
    ('KEFYRAS 1L', 1.09, 'u'), ('VARŠKĖ 9% 200G', 1.29, 'u'), ('DEŠRELĖS VIČIŪNŲ', 2.79, 'u'), ('ALUS ŠVYTURYS 0,5L', 1.19, 'u'),
]
UK_ITEMS = [
    ('SEMI SKIMMED MILK 4PT', 1.65, 'u'), ('HOVIS WHOLEMEAL', 1.40, 'u'), ('FREE RANGE EGGS 6PK', 2.35, 'u'),
    ('BANANAS LOOSE', 0.79, 'w'), ('CHEDDAR CHEESE 400G', 3.85, 'u'), ('PENNE PASTA 500G', 0.75, 'u'),
    ('COFFEE BEANS 227G', 6.50, 'u'), ('KITCHEN ROLL 4PK', 3.50, 'u'), ('TOMATO KETCHUP', 1.95, 'u'),
    ('ORANGE JUICE 1L', 1.80, 'u'), ('CHICKEN THIGHS 1KG', 5.50, 'u'), ('BIN BAGS 20PK', 3.10, 'u'),
    ('WASHING UP LIQUID', 1.75, 'u'), ('RED WINE 75CL', 8.00, 'u'), ('CRISPS 6PK', 1.95, 'u'), ('APPLES LOOSE', 2.10, 'w'),
]
CAFE_ITEMS = [('CEPELINAI SU MĖSA', 7.90), ('ŠALTIBARŠČIAI', 4.50), ('KAVA LATTE', 2.80), ('ARBATA', 1.90),
              ('KIBINAS', 3.20), ('BLYNAI SU UOGIENE', 4.90), ('LIMONADAS', 2.50), ('SALOTOS CEZARIO', 6.40)]


def c(x):  # euros/pounds -> cents
    return int(round(x * 100))


def lt(cents):  # 1234 -> "12,34"
    s = f'{abs(cents) / 100:.2f}'.replace('.', ',')
    return ('-' if cents < 0 else '') + s


def uk(cents, pound=True):
    s = f'{abs(cents) / 100:.2f}'
    return ('-' if cents < 0 else '') + ('£' if pound else '') + s


def pick_items(rng, pool, n):
    return rng.sample(pool, min(n, len(pool)))


def lt_store(rng, store):
    """Lithuanian supermarket layouts. Returns (lines, truth)."""
    W = 40
    L, items = [], []
    head = {
        'maxima': ['MAXIMA', 'UAB „MAXIMA LT“', 'Savanorių pr. 247, Vilnius', 'PVM mok. kodas LT123456715'],
        'rimi': ['RIMI', 'UAB „Rimi Lietuva“', 'Ukmergės g. 282, Vilnius', 'PVM kodas LT112233445'],
        'lidl': ['LIDL', 'UAB „Lidl Lietuva“', 'Kalvarijų g. 125, Vilnius', 'PVM kodas LT100009901'],
        'iki': ['IKI', 'UAB „Palink“', 'Gedimino pr. 9, Vilnius', 'PVM mok. kodas LT104012219'],
        'norfa': ['NORFA', 'UAB „Norfos mažmena“', 'Laisvės pr. 60, Vilnius', 'PVM kodas LT110871811'],
    }[store]
    for h in head:
        L.append(('C', h))
    L.append(('C', '-' * W))
    total = 0
    for name, price, kind in pick_items(rng, LT_ITEMS, rng.randint(5, 11)):
        p = c(price)
        r = rng.random()
        if kind == 'w':
            kg = round(rng.uniform(0.25, 1.8), 3)
            amt = int(round(p * kg))
            L.append(('L', name))
            L.append(('LR', f'{kg:.3f}'.replace('.', ',') + f' kg x {lt(p)} EUR/kg', f'{lt(amt)} A'))
        elif r < 0.25:
            q = rng.randint(2, 4)
            amt = p * q
            L.append(('L', name))
            L.append(('LR', f'{q} x {lt(p)}', f'{lt(amt)} A'))
        elif r < 0.5 and len(name) > 22:
            amt = p
            L.append(('L', name))
            L.append(('R', f'{lt(amt)} A'))
        else:
            amt = p
            L.append(('LR', name, f'{lt(amt)} A'))
        if rng.random() < 0.18:  # discount right under the item -> net price
            d = min(amt - 10, c(rng.choice([0.10, 0.20, 0.30, 0.50])))
            word = {'maxima': 'Nuolaida su AČIŪ kortele', 'rimi': 'Mano Rimi nuolaida', 'lidl': 'Lidl Plus nuolaida'}.get(store, 'Nuolaida')
            L.append(('LR', word, f'-{lt(d)} A'))
            amt -= d
        items.append({'name': name, 'price': amt})
        total += amt
        if 'ALUS' in name or 'VANDUO' in name:  # bottle deposit is its own line
            L.append(('LR', 'Taros užstatas', '0,10 A'))
            items.append({'name': 'Taros užstatas', 'price': 10})
            total += 10
    L.append(('C', '-' * W))
    word = {'maxima': 'MOKĖTI', 'rimi': 'Iš viso EUR', 'lidl': 'Mokėti', 'iki': 'VISO MOKĖTI', 'norfa': 'SUMA'}[store]
    L.append(('LRB', word, lt(total)))
    L.append(('LR', rng.choice(['Banko kortelė', 'Mokėjimo kortelė', 'Grynieji']), lt(total)))
    if rng.random() < 0.5:
        L.append(('LR', 'Grąža', '0,00'))
    L.append(('C', '-' * W))
    net = int(round(total / 1.21)); vat = total - net
    L.append(('L', 'PVM     Be PVM     PVM     Su PVM'))
    L.append(('L', f'A 21%   {lt(net):>6}   {lt(vat):>6}   {lt(total):>7}'))
    y, m, d = 2026, rng.randint(1, 11), rng.randint(1, 28)
    L.append(('L', f'{y}-{m:02d}-{d:02d} {rng.randint(8, 21):02d}:{rng.randint(0, 59):02d}:{rng.randint(0, 59):02d}   Kvitas {rng.randint(1000, 9999)}'))
    L.append(('L', f'Kasininkas: {rng.choice(["Rasa", "Tomas", "Jūratė", "Kasa 3"])}'))
    L.append(('C', 'AČIŪ, KAD PIRKOTE!'))
    truth = {'merchant': store.capitalize() if store != 'iki' else 'IKI', 'date': f'{y}-{m:02d}-{d:02d}', 'items': items, 'extra': 0, 'total': total, 'lang': 'lt'}
    return L, truth, W


def uk_store(rng, store):
    W = 38
    L, items = [], []
    head = {'tesco': ['TESCO', 'Express Hackney', '0345 677 9384', 'VAT NO: GB 220 4302 31'],
            'sainsburys': ["Sainsbury's", 'Local - Camden', 'www.sainsburys.co.uk', 'VAT NO: 660 4548 36']}[store]
    for h in head:
        L.append(('C', h))
    L.append(('C', ''))
    total = 0
    for name, price, kind in pick_items(rng, UK_ITEMS, rng.randint(5, 11)):
        p = c(price)
        if kind == 'w':
            kg = round(rng.uniform(0.3, 1.5), 3)
            amt = int(round(p * kg))
            L.append(('L', name))
            L.append(('LR', f'{kg:.3f} kg @ {uk(p)}/kg', uk(amt)))
        elif rng.random() < 0.22:
            q = rng.randint(2, 3)
            amt = p * q
            L.append(('L', name))
            L.append(('LR', f'{q} @ {uk(p)}', uk(amt)))
        else:
            amt = p
            L.append(('LR', name, uk(amt)))
        if rng.random() < 0.2:
            d = min(amt - 10, c(rng.choice([0.25, 0.50, 1.00])))
            L.append(('LR', 'Clubcard Price' if store == 'tesco' else 'Nectar Price Saving', f'-{uk(d)}'))
            amt -= d
        items.append({'name': name, 'price': amt})
        total += amt
    L.append(('C', ''))
    L.append(('LRB', 'TOTAL' if store == 'tesco' else 'BALANCE DUE', uk(total)))
    L.append(('LR', rng.choice(['VISA DEBIT', 'MASTERCARD', 'CONTACTLESS']), uk(total)))
    L.append(('LR', 'CHANGE DUE', uk(0)))
    L.append(('C', ''))
    y, m, d = 2026, rng.randint(1, 11), rng.randint(1, 28)
    L.append(('L', f'{d:02d}/{m:02d}/{str(y)[2:]} {rng.randint(8, 21):02d}:{rng.randint(0, 59):02d}  STORE 2431 TILL 2'))
    L.append(('C', 'THANK YOU FOR SHOPPING'))
    truth = {'merchant': 'Tesco' if store == 'tesco' else "Sainsbury's", 'date': f'{y}-{m:02d}-{d:02d}', 'items': items, 'extra': 0, 'total': total, 'lang': 'en'}
    return L, truth, W


def cafe(rng):
    W = 36
    name = rng.choice(['KAVINĖ MĖTA', 'BISTRO RŪTA', 'KAVINĖ PUPA'])
    L = [('C', name), ('C', 'MB „Skonis“, Pilies g. 12'), ('C', 'Vilnius'), ('C', '-' * W)]
    items, sub = [], 0
    for n, pr in pick_items(rng, CAFE_ITEMS, rng.randint(3, 6)):
        q = rng.choice([1, 1, 1, 2])
        amt = c(pr) * q
        L.append(('LR', f'{q} {n}' if q > 1 else n, lt(amt)))
        items.append({'name': n, 'price': amt})
        sub += amt
    L.append(('C', '-' * W))
    L.append(('LR', 'Tarpinė suma', lt(sub)))
    svc = int(round(sub * 0.10))
    L.append(('LR', 'Aptarnavimo mokestis 10%', lt(svc)))
    total = sub + svc
    L.append(('LRB', 'IŠ VISO', lt(total)))
    L.append(('LR', 'Kortelė', lt(total)))
    y, m, d = 2026, rng.randint(1, 11), rng.randint(1, 28)
    L.append(('L', f'{y}.{m:02d}.{d:02d} {rng.randint(11, 22):02d}:{rng.randint(0, 59):02d}'))
    L.append(('C', 'Ačiū ir iki!'))
    truth = {'merchant': name.title(), 'date': f'{y}-{m:02d}-{d:02d}', 'items': items, 'extra': svc, 'total': total, 'lang': 'lt'}
    return L, truth, W


def render(lines, width_chars, rng, faded=False):
    font_path = rng.choice(FONTS)
    size = 40
    font = ImageFont.truetype(font_path, size)
    bold = font
    cw = font.getlength('M')
    pad = int(cw * 1.5)
    W = int(cw * width_chars) + 2 * pad
    lh = int(size * rng.uniform(1.22, 1.38))
    H = pad * 2 + lh * len(lines)
    img = Image.new('L', (W, H), 250)
    dr = ImageDraw.Draw(img)
    ink = rng.randint(70, 120) if faded else rng.randint(10, 35)
    y = pad
    for kind, *parts in lines:
        if kind == 'C':
            t = parts[0]; x = (W - font.getlength(t)) / 2; dr.text((x, y), t, fill=ink, font=font)
        elif kind == 'L':
            dr.text((pad, y), parts[0], fill=ink, font=font)
        elif kind == 'R':
            t = parts[0]; dr.text((W - pad - font.getlength(t), y), t, fill=ink, font=font)
        else:  # LR / LRB
            a, b = parts
            dr.text((pad, y), a, fill=ink, font=bold)
            dr.text((W - pad - font.getlength(b), y), b, fill=ink, font=bold)
            if kind == 'LRB':
                dr.text((pad + 1, y), a, fill=ink, font=bold); dr.text((W - pad - font.getlength(b) + 1, y), b, fill=ink, font=bold)
        y += lh
    # thermal look: uneven ink + slight paper grain
    a = np.asarray(img).astype(np.float32)
    grain = np.random.default_rng(rng.randint(0, 1 << 30)).normal(0, 3, a.shape)
    a = np.clip(a + grain, 0, 255)
    if faded:  # streaky fading along the paper
        cols = np.linspace(0, 1, a.shape[1])[None, :]
        fade = 0.35 * (0.5 + 0.5 * np.sin(cols * math.pi * rng.uniform(1, 3) + rng.uniform(0, 6)))
        a = a + (250 - a) * fade
    return Image.fromarray(a.astype(np.uint8)).convert('RGB')


def table(rng, W, H):
    g = np.random.default_rng(rng.randint(0, 1 << 30))
    base = np.array(rng.choice([(70, 50, 35), (45, 45, 50), (95, 75, 60), (30, 32, 36)]), np.float32)
    x = np.linspace(0, 1, W)[None, :, None]
    wood = 10 * np.sin(x * rng.uniform(20, 60) + g.normal(0, 0.3, (H, 1, 1)))
    a = base[None, None, :] + wood + g.normal(0, 6, (H, W, 1))
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def light(img, rng, strength):
    a = np.asarray(img).astype(np.float32)
    H, W = a.shape[:2]
    ang = rng.uniform(0, 2 * math.pi)
    xx, yy = np.meshgrid(np.linspace(-1, 1, W), np.linspace(-1, 1, H))
    grad = 1 - strength * (0.5 + 0.5 * (xx * math.cos(ang) + yy * math.sin(ang)) / 1.42)
    a = a * grad[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def shadow_band(img, rng):
    a = np.asarray(img).astype(np.float32)
    H, W = a.shape[:2]
    x0 = rng.uniform(0.2, 0.8) * W
    xx = np.arange(W)[None, :]
    band = 1 - 0.35 / (1 + np.exp(-(xx - x0) / (W * 0.03)))
    a = a * band[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def perspective(img, rng, amount, bg):
    W, H = img.size
    d = amount
    src = [(rng.uniform(0, d) * W, rng.uniform(0, d) * H), (W - rng.uniform(0, d) * W, rng.uniform(0, d) * H),
           (W - rng.uniform(0, d) * W, H - rng.uniform(0, d) * H), (rng.uniform(0, d) * W, H - rng.uniform(0, d) * H)]
    dst = [(0, 0), (W, 0), (W, H), (0, H)]
    A = []
    for (x, y), (u, v) in zip(dst, src):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); A.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    b = [p for xy in src for p in xy]
    coeffs = np.linalg.solve(np.array(A, float), np.array(b, float))
    return img.transform((W, H), Image.PERSPECTIVE, tuple(coeffs), Image.BICUBIC, fillcolor=bg)


def photo(receipt, rng, level):
    if level == 'clean':
        im = receipt.filter(ImageFilter.GaussianBlur(0.6))
        im = im.resize((int(im.width * 0.75), int(im.height * 0.75)), Image.LANCZOS)
        return im, 90
    rot = rng.uniform(1, 3) if level == 'medium' else rng.uniform(3, 6)
    rot *= rng.choice([-1, 1])
    margin = int(receipt.width * (0.18 if level == 'medium' else 0.35))
    bgW, bgH = receipt.width + 2 * margin, receipt.height + 2 * margin
    bg = table(rng, bgW, bgH)
    r = receipt.rotate(rot, resample=Image.BICUBIC, expand=True, fillcolor=(0, 0, 0))
    mask = Image.new('L', receipt.size, 255).rotate(rot, resample=Image.BICUBIC, expand=True, fillcolor=0)
    bg.paste(r, ((bgW - r.width) // 2, (bgH - r.height) // 2), mask)
    im = bg
    if level == 'hard':
        im = perspective(im, rng, 0.07, (40, 40, 40))
        im = shadow_band(im, rng)
    im = light(im, rng, 0.35 if level == 'medium' else 0.5)
    im = im.filter(ImageFilter.GaussianBlur(rng.uniform(0.8, 1.2) if level == 'medium' else rng.uniform(1.2, 1.7)))
    a = np.asarray(im).astype(np.float32)
    a += np.random.default_rng(rng.randint(0, 1 << 30)).normal(0, 6 if level == 'medium' else 10, a.shape)
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    scale = rng.uniform(0.65, 0.8) if level == 'medium' else rng.uniform(0.5, 0.62)
    im = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS)
    return im, (75 if level == 'medium' else 60)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out'); ap.add_argument('--seed', type=int, default=1); ap.add_argument('--per-store', type=int, default=2)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    rng = random.Random(a.seed)
    stores = ['maxima', 'rimi', 'lidl', 'iki', 'norfa', 'tesco', 'sainsburys', 'cafe']
    n = 0
    for k in range(a.per_store):
        for s in stores:
            for level in ['clean', 'medium', 'hard']:
                srng = random.Random(rng.randint(0, 1 << 30))
                if s == 'cafe':
                    lines, truth, W = cafe(srng)
                elif s in ('tesco', 'sainsburys'):
                    lines, truth, W = uk_store(srng, s)
                else:
                    lines, truth, W = lt_store(srng, s)
                faded = level == 'hard' and srng.random() < 0.6
                img = render(lines, W, srng, faded=faded)
                ph, q = photo(img, srng, level)
                name = f'{s}-{level}-{a.seed}-{k}'
                ph.save(os.path.join(a.out, name + '.jpg'), quality=q)
                truth.update({'store': s, 'level': level, 'faded': faded})
                json.dump(truth, open(os.path.join(a.out, name + '.json'), 'w'), ensure_ascii=False, indent=1)
                n += 1
    print(n, 'receipts in', a.out)


if __name__ == '__main__':
    main()
