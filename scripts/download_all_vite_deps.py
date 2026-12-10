#!/usr/bin/env python3
"""
Comprehensive Fixer: Downloads all __vite__mapDeps and dynamic Vite JS chunks
for every single game in /games/ so NO game is stuck on LOADING.
"""

import os
import re
import ssl
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
}

BASE_DIR = "/Users/iglobaltech/Desktop/INternaitinol/games"

def download_chunk(item):
    url, local_path = item
    if os.path.exists(local_path) and os.path.getsize(local_path) > 0:
        return False
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, context=ctx, timeout=8) as r:
            if r.status == 200:
                os.makedirs(os.path.dirname(local_path), exist_ok=True)
                with open(local_path, "wb") as f:
                    f.write(r.read())
                return True
    except Exception:
        pass
    return False

def process_all_games():
    game_folders = [d for d in os.listdir(BASE_DIR) if os.path.isdir(os.path.join(BASE_DIR, d))]
    print(f"Total game folders to scan: {len(game_folders)}")

    all_downloads = []

    for slug in sorted(game_folders):
        assets_dir = os.path.join(BASE_DIR, slug, "assets")
        if not os.path.exists(assets_dir):
            continue

        main_files = [f for f in os.listdir(assets_dir) if f.startswith("main-") and f.endswith(".js")]
        if not main_files:
            continue

        main_path = os.path.join(assets_dir, main_files[0])
        try:
            with open(main_path, "r", encoding="utf-8", errors="ignore") as f:
                content = f.read()
        except Exception:
            continue

        # Extract all JS dependencies from __vite__mapDeps and dynamic imports
        deps = set()
        for m in re.finditer(r'"\./([^"]+\.js)"', content):
            deps.add(m.group(1))
        for m in re.finditer(r'import\(\s*["\']\./([^"\']+\.js)["\']\s*\)', content):
            deps.add(m.group(1))

        cdn_base = f"https://games.globalplay9379.com/remastered/{slug}/assets"

        missing_for_game = 0
        for dep in deps:
            dep_name = os.path.basename(dep)
            local_file = os.path.join(assets_dir, dep_name)
            if not os.path.exists(local_file) or os.path.getsize(local_file) == 0:
                url = f"{cdn_base}/{dep_name}"
                all_downloads.append((url, local_file))
                missing_for_game += 1

        if missing_for_game > 0:
            print(f"🔍 [{slug}] Found {missing_for_game} missing Vite chunks.")

    print(f"\nTotal missing chunks to download across all games: {len(all_downloads)}")

    if not all_downloads:
        print("✅ All chunks are already downloaded!")
        return

    downloaded = 0
    with ThreadPoolExecutor(max_workers=20) as executor:
        results = executor.map(download_chunk, all_downloads)
        for r in results:
            if r:
                downloaded += 1

    print(f"\n🎉 Successfully downloaded {downloaded}/{len(all_downloads)} missing chunks!")

if __name__ == "__main__":
    process_all_games()
