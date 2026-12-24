# পাহাড় রাশ (Pahar Rush)

Android/iPhone/PC-তে চলা পাহাড়ি রেস গেম। এটা একটা Progressive Web App (PWA):
APK লাগে না, একবার "Home screen-এ যোগ করো" করলেই হয়।

## Update কীভাবে আসে
- `main` branch-এ push করলে GitHub Actions নিজে থেকে গেম deploy করে।
- ফোনে গেম খুললে নতুন version নিজে থেকে download হয়। আবার install করতে হয় না।

## একবার সেটআপ (GitHub)
1. GitHub-এ নতুন public repo বানাও, নাম: `pahar-rush`
2. এই folder-এর সব file repo-তে upload/push করো (branch: `main`)
3. Repo → **Settings → Pages → Build and deployment → Source: GitHub Actions**
4. Actions tab-এ deploy শেষ হলে গেমের লিংক পাবে:
   `https://<তোমার-username>.github.io/pahar-rush/`

## Android-এ install
1. Chrome-এ লিংকটি খোলো
2. ⋮ menu → **Install app** / **Add to Home screen**
3. এখন home screen-এ আইকন থাকবে, পুরো স্ক্রিনে খেলা হবে

## Local-এ চালানো
```bash
python3 -m http.server 8080
# তারপর http://localhost:8080 খোলো
```

## Controls
- Touch: বাঁয়ে/ডানে বোতাম, **গতি** (gas), **ব্রেক**
- Keyboard: ↑ ↓ ← → বা WASD, Space = ব্রেক, P = বিরতি, R = আবার

## Files
- `index.html` – UI, HUD, মেনু
- `game.js` – গেমের পুরো logic (রাস্তা, গাড়ি, তেল, কয়েন, পাথর)
- `sw.js` – offline ও auto-update
- `vendor/three.module.min.js` – 3D engine (Three.js, MIT)
- `icons/` – logo ও app icon
- `.github/workflows/deploy.yml` – auto deploy
