#!/usr/bin/env python3
"""
Full 142-Game Automated Mirror Script
Mirrors all remaining slot games into /games/<slug>/ directory.
"""

import os
import re
import ssl
import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
}

BASE_DIR = "/Users/iglobaltech/Desktop/INternaitinol"
GAMES_DIR = os.path.join(BASE_DIR, "games")

def download_file(url, local_path):
    if os.path.exists(local_path) and os.path.getsize(local_path) > 0:
        return True
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, context=ctx, timeout=6) as resp:
            if resp.status == 200:
                os.makedirs(os.path.dirname(local_path), exist_ok=True)
                data = resp.read()
                with open(local_path, "wb") as f:
                    f.write(data)
                return True
    except Exception:
        pass
    return False

def mirror_single_game(game):
    gid = game.get("eventId")
    name = game.get("name")
    slug = game.get("slug")
    if not slug:
        return

    game_dir = os.path.join(GAMES_DIR, slug)
    index_path = os.path.join(game_dir, "index.html")

    # If game index.html already exists and has assets, skip
    if os.path.exists(index_path) and os.path.exists(os.path.join(game_dir, "assets")):
        assets_count = len(os.listdir(os.path.join(game_dir, "assets")))
        if assets_count > 15:
            print(f"⏩ [Already Mirrored] {name} ({slug}) - {assets_count} assets present.")
            return

    cdn_base = f"https://games.globalplay9379.com/remastered/{slug}"
    index_url = f"{cdn_base}/index.html"

    # Fetch index.html
    html_content = ""
    try:
        req = urllib.request.Request(index_url, headers=HEADERS)
        with urllib.request.urlopen(req, context=ctx, timeout=5) as r:
            html_content = r.read().decode("utf-8")
    except Exception:
        # Try alternate slug (legend vs legends)
        alt_slug = slug.replace("-legends-", "-legend-")
        if alt_slug != slug:
            try:
                cdn_base = f"https://games.globalplay9379.com/remastered/{alt_slug}"
                req = urllib.request.Request(f"{cdn_base}/index.html", headers=HEADERS)
                with urllib.request.urlopen(req, context=ctx, timeout=5) as r:
                    html_content = r.read().decode("utf-8")
                    slug = alt_slug
                    game_dir = os.path.join(GAMES_DIR, slug)
                    index_path = os.path.join(game_dir, "index.html")
            except Exception:
                print(f"⚠️ [Not Found on Upstream CDN] {name} ({slug})")
                return
        else:
            print(f"⚠️ [Not Found on Upstream CDN] {name} ({slug})")
            return

    os.makedirs(game_dir, exist_ok=True)

    # Inject standalone local RGS configuration hook
    config_script = f"""
    <script>
      (function() {{
        var baseOrigin = window.location.origin.replace("http:", "").replace("https:", "") + "/";
        var hasValidHash = false;
        try {{
          if (window.location.hash && window.location.hash.length > 5) {{
            var parsed = JSON.parse(decodeURI(window.location.hash.substring(1)));
            if (parsed && parsed.engine && parsed.baseUrl && parsed.baseUrl.length > 0) hasValidHash = true;
          }}
        }} catch(e) {{}}

        if (!hasValidHash) {{
          var defaultParams = {{
            sid: "local_player_" + Date.now().toString(36),
            engine: "rgs/engine",
            freerounds: "rgs/freerounds.js",
            history: "rgs/history.js",
            batch: "rgs/batchengine.js",
            baseUrl: baseOrigin,
            updateBalanceInterval: 30000,
            betMultipliers: [90, 180, 270, 450, 900, 1350, 2700, 4500, 9000, 18000, 27000, 45000, 67500, 90000],
            defaultCoinIndex: 4,
            denom: 0.01,
            historyClient: true,
            buyoutcomes: false,
            allowOutcomeBuy: false,
            allowBatching: true,
            allowJackpot: false,
            jackpot: false,
            gamble: true,
            gameId: {gid},
            gid: {gid},
            minimumSpinningTime: 0.25,
            rtp: ["96.06"],
            rtpdc: "",
            rtpbb: "",
            tt: {{ tt_wallet_token: "", tt_wallet_game_id: "" }}
          }};
          window.location.hash = JSON.stringify(defaultParams);
        }}
      }})();
    </script>
"""
    html_cleaned = re.sub(r'<script[^>]*cloudflareinsights[^>]*>.*?</script>', '', html_content, flags=re.DOTALL)
    injected_html = html_cleaned.replace('</head>', f'{config_script}\n  </head>')
    with open(index_path, "w", encoding="utf-8") as f:
        f.write(injected_html)

    # Find main script
    m = re.search(r'src="(\./assets/main-[^"]+\.js)"', html_content) or re.search(r'src="([^"]*assets/main-[^"]+\.js)"', html_content)
    main_js_rel = m.group(1).lstrip("./") if m else "assets/main.js"
    main_js_name = os.path.basename(main_js_rel)
    main_local = os.path.join(game_dir, "assets", main_js_name)

    download_file(f"{cdn_base}/{main_js_rel}", main_local)
    if not os.path.exists(main_local):
        return

    with open(main_local, "r", encoding="utf-8", errors="ignore") as f:
        main_text = f.read()

    chunk_matches = re.findall(r'import\(\s*["\']\./([^"\']+\.js)["\']\s*\)', main_text)
    chunk_matches += re.findall(r'from\s*["\']\./([^"\']+\.js)["\']', main_text)
    chunk_matches += re.findall(r'["\']assets/([^"\']+\.js)["\']', main_text)
    chunk_matches = list(set([os.path.basename(c) for c in chunk_matches]))

    urls = [(f"{cdn_base}/assets/{c}", os.path.join(game_dir, "assets", c)) for c in chunk_matches]

    common_assets = [
        "assets/locales/en-EN.json",
        "assets/svg/svg.json",
        "assets/sounds/sounds.json",
        "assets/sounds/music.mp3",
        "assets/sounds/sfx.mp3",
        "assets/sounds/bonus.mp3",
        "assets/config/deviceDetection.json",
        "assets/config/jurisdiction.json"
    ]
    for p in ["0", "1"]:
        for scale in ["@1x", "@2x", ""]:
            for ext in [".webp.json", ".webp.webp", ".webp", ".png.json", ".png.png", ".png"]:
                common_assets.append(f"assets/graphics/preload/preload-{p}{scale}{ext}")
                common_assets.append(f"assets/graphics/preload-mobile/preload-mobile-{p}{scale}{ext}")

    for g in ["0", "1", "2", "3"]:
        for scale in ["@1x", "@2x", ""]:
            for ext in [".webp.json", ".webp.webp", ".webp", ".png.json", ".png.png", ".png"]:
                common_assets.append(f"assets/graphics/game/game-{g}{scale}{ext}")
                common_assets.append(f"assets/graphics/jackpot/jackpot-{g}{scale}{ext}")
                common_assets.append(f"assets/graphics/particles/particles-{g}{ext}")
                common_assets.append(f"assets/graphics/bonus/bonus-{g}{scale}{ext}")
                common_assets.append(f"assets/graphics/gamble/gamble-{g}{scale}{ext}")

    spine_names = list(set(re.findall(r'spine/([A-Za-z0-9_-]+)\.skel', main_text) + re.findall(r'spine/([A-Za-z0-9_-]+)\.atlas', main_text)))
    for sp in spine_names:
        for ext in [".skel", ".atlas", ".png"]:
            common_assets.append(f"assets/spine/{sp}{ext}")

    for ca in common_assets:
        urls.append((f"{cdn_base}/{ca}", os.path.join(game_dir, ca)))

    with ThreadPoolExecutor(max_workers=10) as executor:
        list(executor.map(lambda x: download_file(x[0], x[1]), urls))

    print(f"✅ [{name}] Mirrored successfully ({len(os.listdir(os.path.join(game_dir, 'assets')))} assets).")

if __name__ == "__main__":
    catalog_path = os.path.join(BASE_DIR, "backend/config/slotsCatalog.js")
    with open(catalog_path, "r", encoding="utf-8") as f:
        text = f.read()
    # Extract JSON content from module.exports = [...]
    m = re.search(r'module\.exports\s*=\s*(\[[\s\S]*\]);?', text)
    if m:
        games = json.loads(m.group(1))
        print(f"Loaded {len(games)} games from slotsCatalog.js")
        for g in games:
            mirror_single_game(g)
