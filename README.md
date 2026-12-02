# Splitly

Shared expenses for flatmates: snap a receipt, split it fairly and settle up in one tap.

An installable phone web app (PWA). Flatmates open the link, tap **Add to Home Screen**, and it runs full screen with its own icon. Data syncs live between everyone in the flat through Firebase, works offline, and catches up when back online. Receipts are read on the phone itself (Tesseract OCR), so no photos are uploaded and no AI key is needed.

## Features
- Lietuvių and English (picks the phone's language; switch under **Flat → Language**), euros or pounds per flat
- Start a flat, invite flatmates with a link, pick "which one are you" when joining
- Scan a receipt with the live camera (auto capture) → items and prices read on the phone in Lithuanian or English (no server, no API key, works offline) → check and fix → split
- Split by item, equally, exact amounts, percentages or shares (integer pence, deterministic rounding)
- Live balances, "simplify debts", settle up with the payee's Monzo/PayPal/bank details, friendly nudge via the share sheet
- Edit any expense; undo a payment marked by mistake; undo a delete
- Flatmates who move out drop out of new splits and bills (their balance stays until settled); remove names added by mistake
- Export every expense, payment and balance as a CSV spreadsheet
- iPhone: a personal link gets you back in from the home-screen app, which keeps its own storage
- Activity feed with reactions, 30-day insights, monthly bills that post themselves

## Receipt reader

Receipts are read on the phone with Tesseract (`src/ocr.js`), in two passes:

1. **Quick pass:** grey + contrast, then OCR. Most receipts are done here.
2. **Closer look**, only when the items don't add up to the printed total: crop to the paper, white out the table, even out shadows and faded print, enlarge small text, straighten big tilts (`src/image-prep.js`).

The parser (`src/receipt-parse.js`) rebuilds each printed row from word positions, then handles names and prices on separate lines, quantity and weight lines (`2 x 1,39`, `0,575 kg x 2,99 EUR/kg`, `2 @ £1.40`, including OCR slips such as `K9` for `kg`), discounts (netted into the item above), deposits, service charges, subtotals, totals, payment lines and VAT tables, plus common misreads (`O`/`0`, `l`/`1`, `G`/`6`). The receipt's own total is the checksum used to pick the better pass (`src/receipt-pick.js`).

### Measuring it

`eval/` holds a synthetic test set and scorer: Maxima, Rimi, Lidl, IKI and Norfa (Lithuanian), Tesco and Sainsbury's (UK) and a café receipt, rendered like thermal prints and "photographed" at three difficulty levels (clean crop; tilted on a table with uneven light; strongly tilted, perspective, faded, shadowed, blurred, small).

```
npm run eval:receipts                              # generate eval/out/dev (24) and eval/out/test (48)
node eval/ocr-run.mjs test legacy                  # run the OCR step in headless Chromium, cache the output
node eval/ocr-run.mjs test shipped2
node eval/score.mjs test x --combine legacy,shipped2         # the shipped two-pass reader
node eval/score.mjs test legacy --parser baseline            # the reader before this upgrade
```

Held-out test set (48 receipts), before → after:

| | Before | After |
|---|---|---|
| Items found | 47% | 94% |
| Wrong or extra items | 45% | 3% |
| Total right | 90% | 98% |
| Receipts read perfectly | 0% | 75% (clean photos 100%) |

These are synthetic receipts; real crumpled or very faded receipts will do worse, so Splitly always shows the items for checking before saving.

## Set up Firebase (once, about 5 minutes)
1. Go to https://console.firebase.google.com → **Create a project** (Google Analytics not needed).
2. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable.**
3. **Build → Firestore Database → Create database** → pick a location near you (e.g. `europe-west2` London) → start in **production mode**.
4. In Firestore, open the **Rules** tab, replace everything with the contents of `firestore.rules`, and **Publish**.
5. **Project settings (gear) → Your apps → Web (`</>`)** → register an app called Splitly (no hosting needed) → copy the `firebaseConfig` values into `src/config.js`.
6. Under **Authentication → Settings → Authorized domains**, add the domain the app is hosted on (e.g. `yourname.github.io`).

The config values are not secret; access is controlled by the rules. A flat's ID is a long random code that only appears in its invite link, and flats can't be listed or searched.

## Build and run
```
npm install
node build.mjs          # outputs dist/
cd dist && python3 -m http.server 5050
```
With no Firebase config, the app runs in demo mode (data stays on that device).

Local testing against the Firebase emulator: set `projectId` to `demo-splitly` in `src/config.js`, then `npx firebase emulators:start --only firestore,auth --project demo-splitly`.

## Deploy
`node build.mjs --publish` builds the app and copies it to the repo root, which GitHub Pages serves from `main` (the root `index.html`, `app.js`, `chunks/`, `ocr/` etc. are build output; edit `src/` instead). `dist/` is the same static site for any other host (Firebase Hosting, Netlify, Cloudflare Pages).
