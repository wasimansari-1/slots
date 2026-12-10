#!/usr/bin/env python3
"""
Comprehensive Slot Game Downloader & Offline Packager
Downloads complete game client (index.html, JS chunks, textures, sounds, spine)
for Platin games from globalplay CDN into local /games/<slug>/ directory.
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

BASE_GAMES_DIR = "/Users/iglobaltech/Desktop/INternaitinol/games"

def download_file(url, local_path):
    if os.path.exists(local_path) and os.path.getsize(local_path) > 0:
        return True
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, context=ctx, timeout=10) as resp:
            if resp.status == 200:
                os.makedirs(os.path.dirname(local_path), exist_ok=True)
                data = resp.read()
                with open(local_path, "wb") as f:
                    f.write(data)
                return True
    except Exception:
        pass
    return False

def mirror_game(game_id, game_name, game_slug):
    game_dir = os.path.join(BASE_GAMES_DIR, game_slug)
    os.makedirs(game_dir, exist_ok=True)
    cdn_base = f"https://games.globalplay9379.com/remastered/{game_slug}"

    print(f"\n🚀 [Starting] {game_name} ({game_slug})...")

    # 1. Fetch index.html
    index_url = f"{cdn_base}/index.html"
    index_path = os.path.join(game_dir, "index.html")
    
    html_content = ""
    try:
        req = urllib.request.Request(index_url, headers=HEADERS)
        with urllib.request.urlopen(req, context=ctx, timeout=8) as r:
            html_content = r.read().decode("utf-8")
    except Exception as e:
        print(f"❌ Failed to fetch index.html for {game_slug}: {e}")
        return False

    # Extract main script
    m = re.search(r'src="(\./assets/main-[^"]+\.js)"', html_content)
    if not m:
        m = re.search(r'src="([^"]*assets/main-[^"]+\.js)"', html_content)
    
    main_js_rel = m.group(1).lstrip("./") if m else "assets/main.js"
    main_js_name = os.path.basename(main_js_rel)

    # 2. Inject standalone local RGS configuration hook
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
            gameId: {game_id},
            gid: {game_id},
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
    # Remove cloudflare insights
    html_cleaned = re.sub(r'<script[^>]*cloudflareinsights[^>]*>.*?</script>', '', html_content, flags=re.DOTALL)
    
    # Inject config before main js
    injected_html = html_cleaned.replace('</head>', f'{config_script}\n  </head>')
    with open(index_path, "w", encoding="utf-8") as f:
        f.write(injected_html)

    # 3. Download main.js
    main_url = f"{cdn_base}/{main_js_rel}"
    main_local = os.path.join(game_dir, "assets", main_js_name)
    download_file(main_url, main_local)

    if not os.path.exists(main_local):
        print(f"❌ Failed to download {main_js_name}")
        return False

    with open(main_local, "r", encoding="utf-8", errors="ignore") as f:
        main_text = f.read()

    # 4. Extract all Vite chunk imports
    chunk_matches = re.findall(r'import\(\s*["\']\./([^"\']+\.js)["\']\s*\)', main_text)
    chunk_matches += re.findall(r'from\s*["\']\./([^"\']+\.js)["\']', main_text)
    chunk_matches += re.findall(r'["\']assets/([^"\']+\.js)["\']', main_text)
    chunk_matches = list(set([os.path.basename(c) for c in chunk_matches]))

    urls_to_download = []
    for chunk in chunk_matches:
        urls_to_download.append((
            f"{cdn_base}/assets/{chunk}",
            os.path.join(game_dir, "assets", chunk)
        ))

    # 5. Extract spritesheet, audio, spine, and config assets
    # Common asset patterns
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

    # Preload textures
    for p in ["0", "1"]:
        for scale in ["@1x", "@2x", ""]:
            for ext in [".webp.json", ".webp.webp", ".webp", ".png.json", ".png.png", ".png"]:
                common_assets.append(f"assets/graphics/preload/preload-{p}{scale}{ext}")
                common_assets.append(f"assets/graphics/preload-mobile/preload-mobile-{p}{scale}{ext}")

    # Game symbol textures
    for g in ["0", "1", "2", "3"]:
        for scale in ["@1x", "@2x", ""]:
            for ext in [".webp.json", ".webp.webp", ".webp", ".png.json", ".png.png", ".png"]:
                common_assets.append(f"assets/graphics/game/game-{g}{scale}{ext}")
                common_assets.append(f"assets/graphics/jackpot/jackpot-{g}{scale}{ext}")
                common_assets.append(f"assets/graphics/particles/particles-{g}{ext}")
                common_assets.append(f"assets/graphics/bonus/bonus-{g}{scale}{ext}")
                common_assets.append(f"assets/graphics/gamble/gamble-{g}{scale}{ext}")

    # Spine animations from main_text
    spine_names = re.findall(r'spine/([A-Za-z0-9_-]+)\.skel', main_text)
    spine_names += re.findall(r'spine/([A-Za-z0-9_-]+)\.atlas', main_text)
    spine_names = list(set(spine_names))
    for sp in spine_names:
        for ext in [".skel", ".atlas", ".png"]:
            common_assets.append(f"assets/spine/{sp}{ext}")

    for ca in common_assets:
        urls_to_download.append((
            f"{cdn_base}/{ca}",
            os.path.join(game_dir, ca)
        ))

    # Parallel download with ThreadPoolExecutor
    downloaded_count = 0
    with ThreadPoolExecutor(max_workers=12) as executor:
        futures = [executor.submit(download_file, u, p) for u, p in urls_to_download]
        for f in futures:
            if f.result():
                downloaded_count += 1

    print(f"✅ [{game_name}] Complete! {downloaded_count} assets saved to games/{game_slug}")
    return True

if __name__ == "__main__":
    # Top 12 games from user screen
    target_games = [
        (4, "Arabian Legacy", "pg-arabian-legacy"),
        (5, "The Legends Of Pirates", "pg-the-legend-of-pirates"),
        (6, "Dragon Hunter", "pg-dragon-hunter"),
        (7, "Secret Treasure Of Pharaoh", "pg-secret-treasure-of-pharaoh"),
        (12, "Gladiator", "pg-gladiator"),
        (13, "Pearl Heart", "pg-pearl-heart"),
        (14, "Voodoo Jungle", "pg-voodoo-jungle"),
        (16, "Warriors Journey", "pg-warriors-journey"),
        (18, "Glitch City", "pg-glitch-city"),
        (20, "Root Seekers", "pg-root-seekers"),
        (21, "Call Of The Sea", "pg-call-of-the-sea"),
        (22, "Epoch Of Sands", "pg-epoch-of-sands")
    ]

    for gid, name, slug in target_games:
        mirror_game(gid, name, slug)
