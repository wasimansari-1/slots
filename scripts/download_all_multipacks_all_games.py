#!/usr/bin/env python3
"""
Recursively finds and downloads all referenced TexturePacker multi-packs
and images across all 142 games.
"""

import os
import json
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

def fetch_file(url, local_path):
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

def check_game_multipacks(slug):
    game_dir = os.path.join(BASE_DIR, slug)
    graphics_dir = os.path.join(game_dir, "assets/graphics")
    if not os.path.exists(graphics_dir):
        return []

    cdn_base = f"https://games.globalplay9379.com/remastered/{slug}/assets/graphics"

    missing = []
    # Collect all json files in graphics
    for root, dirs, files in os.walk(graphics_dir):
        sub_rel = os.path.relpath(root, graphics_dir)
        cdn_sub = f"{cdn_base}/{sub_rel}" if sub_rel != "." else cdn_base

        for f in files:
            if f.endswith(".json"):
                jpath = os.path.join(root, f)
                try:
                    with open(jpath, "r", encoding="utf-8", errors="ignore") as fp:
                        data = json.load(fp)
                    meta = data.get("meta", {})
                    image = meta.get("image")
                    if image:
                        img_path = os.path.join(root, image)
                        if not os.path.exists(img_path) or os.path.getsize(img_path) == 0:
                            missing.append((f"{cdn_sub}/{image}", img_path))
                    
                    related = meta.get("related_multi_packs", [])
                    for rel in related:
                        rel_json = os.path.join(root, rel)
                        if not os.path.exists(rel_json) or os.path.getsize(rel_json) == 0:
                            missing.append((f"{cdn_sub}/{rel}", rel_json))
                except Exception:
                    pass
    return missing

def main():
    games = [d for d in os.listdir(BASE_DIR) if os.path.isdir(os.path.join(BASE_DIR, d))]
    print(f"Scanning {len(games)} games for missing multi-pack parts...")

    all_missing = []
    for g in sorted(games):
        m = check_game_multipacks(g)
        if m:
            print(f"🔍 [{g}] Found {len(m)} missing pack assets.")
            all_missing.extend(m)

    print(f"\nTotal missing pack assets across all games: {len(all_missing)}")

    if not all_missing:
        print("✅ All multi-pack assets already downloaded!")
        return

    # Deduplicate
    unique_missing = list({p[1]: p for p in all_missing}.values())
    print(f"Unique missing assets to download: {len(unique_missing)}")

    downloaded = 0
    with ThreadPoolExecutor(max_workers=20) as executor:
        results = executor.map(lambda x: fetch_file(x[0], x[1]), unique_missing)
        for r in results:
            if r:
                downloaded += 1

    print(f"\n🎉 Successfully downloaded {downloaded}/{len(unique_missing)} multi-pack assets!")

if __name__ == "__main__":
    main()
