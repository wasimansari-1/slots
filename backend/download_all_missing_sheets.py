import os
import glob
import json
import urllib.request
import shutil
import concurrent.futures

GAMES_DIR = "/Users/iglobaltech/Desktop/INternaitinol/games"
BASE_CDN = "https://games.globalplay9379.com/remastered"
HEADERS = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"}

def download_file(url, out_path):
    if os.path.exists(out_path) and os.path.getsize(out_path) > 0:
        return True
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=6) as resp:
            if resp.status == 200:
                data = resp.read()
                os.makedirs(os.path.dirname(out_path), exist_ok=True)
                with open(out_path, "wb") as f:
                    f.write(data)
                return True
    except Exception:
        pass
    return False

def process_game(game_dir):
    slug = os.path.basename(game_dir)
    assets_dir = os.path.join(game_dir, "assets")
    graphics_dir = os.path.join(assets_dir, "graphics")
    if not os.path.exists(graphics_dir):
        return 0

    downloaded = 0
    # 1. Check all existing JSON files for related_multi_packs
    json_files = glob.glob(os.path.join(graphics_dir, "**/*.json"), recursive=True)
    for jf in json_files:
        try:
            with open(jf, "r", encoding="utf-8", errors="ignore") as f:
                data = json.load(f)
            meta = data.get("meta", {})
            multipacks = meta.get("related_multi_packs", [])
            for mp in multipacks:
                mp_path = os.path.join(os.path.dirname(jf), mp)
                if not os.path.exists(mp_path):
                    rel = os.path.relpath(mp_path, assets_dir)
                    url = f"{BASE_CDN}/{slug}/assets/{rel}"
                    if download_file(url, mp_path):
                        downloaded += 1
                # Also check matching webp/png image for the multipack
                for ext in [".webp", ".webp.webp", ".png", ".png.png"]:
                    base_mp = mp.replace(".json", "")
                    img_name = base_mp + ext
                    img_path = os.path.join(os.path.dirname(jf), img_name)
                    if not os.path.exists(img_path):
                        rel = os.path.relpath(img_path, assets_dir)
                        url = f"{BASE_CDN}/{slug}/assets/{rel}"
                        if download_file(url, img_path):
                            downloaded += 1
        except Exception:
            pass

    # 2. Check for missing 0.25x sheets of existing 0.5x / 1x sheets
    preload_dir = os.path.join(graphics_dir, "preload")
    if os.path.exists(preload_dir):
        p0_025_json = os.path.join(preload_dir, "preload-0@0.25x.webp.json")
        p0_025_img = os.path.join(preload_dir, "preload-0@0.25x.webp.webp")
        if not os.path.exists(p0_025_json):
            download_file(f"{BASE_CDN}/{slug}/assets/graphics/preload/preload-0@0.25x.webp.json", p0_025_json)
        if not os.path.exists(p0_025_img):
            download_file(f"{BASE_CDN}/{slug}/assets/graphics/preload/preload-0@0.25x.webp.webp", p0_025_img)

    return downloaded

def main():
    game_dirs = [os.path.join(GAMES_DIR, d) for d in os.listdir(GAMES_DIR) if os.path.isdir(os.path.join(GAMES_DIR, d))]
    print(f"Checking {len(game_dirs)} games for missing sheets & multi-packs...")
    total_dl = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as executor:
        results = executor.map(process_game, game_dirs)
        for r in results:
            total_dl += r
    print(f"Finished! Downloaded {total_dl} missing asset sheets across all games.")

if __name__ == "__main__":
    main()

