# Splitly

Shared expenses for flatmates: snap a receipt, split it fairly and settle up in one tap.

An installable phone web app (PWA). Flatmates open the link, tap **Add to Home Screen**, and it runs full screen with its own icon. Data syncs live between everyone in the flat through Firebase, works offline, and catches up when back online. Receipts are read on the phone itself (Tesseract OCR), so no photos are uploaded and no AI key is needed.

## Features
- Lietuvių and English (picks the phone's language; switch under **Flat → Language**), euros or pounds per flat
- Start a flat, invite flatmates with a link, pick "which one are you" when joining
- Scan a receipt with the live camera (auto capture) → items and prices read on-device in Lithuanian or English → check and fix → split
- Split by item, equally, exact amounts, percentages or shares (integer pence, deterministic rounding)
- Live balances, "simplify debts", settle up with the payee's Monzo/PayPal/bank details, friendly nudge via the share sheet
- Edit any expense; undo a payment marked by mistake; undo a delete
- Flatmates who move out drop out of new splits and bills (their balance stays until settled); remove names added by mistake
- Export every expense, payment and balance as a CSV spreadsheet
- iPhone: a personal link gets you back in from the home-screen app, which keeps its own storage
- Activity feed with reactions, 30-day insights, monthly bills that post themselves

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
