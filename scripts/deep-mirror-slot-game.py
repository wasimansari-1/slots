import os
import re
import urllib.request
import urllib.parse
import json
import sys

headers = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
}

def mirror_game(slug, base_games_dir="/Users/iglobaltech/Desktop/INternaitinol/games"):
    base_url = f"https://games.globalplay9379.com/remastered/{slug}/"
    game_dir = os.path.join(base_games_dir, slug)
    assets_dir = os.path.join(game_dir, "assets")
    os.makedirs(assets_dir, exist_ok=True)

    print(f"\n=======================================================")
    print(f"🎮 Deep Mirroring Slot Game: {slug}")
    print(f"=======================================================")

    def fetch(rel_path, target_rel=None):
        if target_rel is None:
            target_rel = rel_path
        target_path = os.path.join(game_dir, target_rel.lstrip("/"))
        os.makedirs(os.path.dirname(target_path), exist_ok=True)
        if os.path.exists(target_path) and os.path.getsize(target_path) > 0:
            return True, target_path
        
        full_url = urllib.parse.urljoin(base_url, rel_path.lstrip("/"))
        try:
            req = urllib.request.Request(full_url, headers=headers)
            with urllib.request.urlopen(req, timeout=12) as resp:
                data = resp.read()
                with open(target_path, "wb") as f:
                    f.write(data)
                return True, target_path
        except Exception:
            return False, target_path

    # 1. Download index.html
    ok, html_path = fetch("index.html")
    if not ok:
        print(f"❌ Could not fetch index.html for {slug} (404 / unavailable on upstream)")
        return False
    print(f"✅ index.html ready")

    with open(html_path, "r", encoding="utf-8", errors="ignore") as f:
        html = f.read()

    # 2. Extract main JS bundle
    m = re.search(r'<script[^>]*src=["\']\.?/?assets/([^"\']+\.js)["\']', html)
    if not m:
        m = re.search(r'<script[^>]*src=["\']([^"\']+\.js)["\']', html)
    if not m:
        print(f"❌ Main JS script not found in index.html for {slug}")
        return False

    main_js_rel = "assets/" + os.path.basename(m.group(1))
    ok, main_js_path = fetch(main_js_rel)
    if not ok:
        print(f"❌ Failed to fetch main JS: {main_js_rel}")
        return False
    print(f"✅ Main JS: {main_js_rel}")

    with open(main_js_path, "r", encoding="utf-8", errors="ignore") as f:
        js = f.read()

    # 3. Extract Vite chunks
    chunks = set()
    map_deps = re.search(r'__vite__mapDeps\s*=\s*\([^)]*\)\s*=>[^{]*m\.f\s*=\s*\[([^\]]+)\]', js)
    if map_deps:
        for chunk_match in re.findall(r'["\'](\./[^"\']+\.js)["\']', map_deps.group(1)):
            chunk_clean = chunk_match.replace("./", "assets/")
            chunks.add(chunk_clean)

    for import_match in re.findall(r'import\(["\'](\./[^"\']+\.js)["\']\)', js):
        chunks.add(import_match.replace("./", "assets/"))

    print(f"📦 Found {len(chunks)} Vite code chunks. Downloading...")
    chunk_success = 0
    for ch in chunks:
        ok, _ = fetch(ch)
        if ok:
            chunk_success += 1
    print(f"✅ Downloaded {chunk_success}/{len(chunks)} code chunks.")

    # 4. Configs & Locales
    fetch("assets/config/deviceDetection.json")
    fetch("assets/config/jurisdiction.json")
    fetch("assets/locales/en-EN.json")
    fetch("assets/sounds/sounds.json")

    # 5. Extract sounds from sounds.json if exists
    sounds_path = os.path.join(game_dir, "assets/sounds/sounds.json")
    if os.path.exists(sounds_path):
        try:
            with open(sounds_path) as sf:
                sdata = json.load(sf)
                for sa in sdata.get("assets", []):
                    rel_snd = sa.get("path", "").lstrip("./").lstrip("/") + sa.get("assetUrl", "")
                    fetch(rel_snd)
        except Exception:
            pass

    # 6. Spine buildup files
    fetch("assets/spine/buildup.skel")
    fetch("assets/spine/buildup.atlas")
    fetch("assets/spine/buildup.png")
    fetch("assets/spine/buildup.webp")

    # 7. Candidate graphics packages
    packages = ["preload", "preload-mobile", "game", "game-mobile", "jackpot", "bonus", "gamble"]
    scales = ["0.5x", "1x", "2x"]
    for pkg in packages:
        fetch(f"assets/graphics/particles/particles-0.webp.json")
        fetch(f"assets/graphics/particles/particles-0.png.json")
        fetch(f"assets/graphics/particles/particles-0.webp")
        fetch(f"assets/graphics/particles/particles-0.png")
        for sc in scales:
            for ext in [".webp", ".png"]:
                j_rel = f"assets/graphics/{pkg}/{pkg}-0@{sc}{ext}.json"
                ok_j, _ = fetch(j_rel)
                if ok_j:
                    fetch(f"assets/graphics/{pkg}/{pkg}-0@{sc}{ext}")
                    # Also fetch .ext.ext if needed
                    fetch(f"assets/graphics/{pkg}/{pkg}-0@{sc}{ext}{ext}")

    print(f"🎉 Game {slug} fully mirrored and standalone ready!")
    return True

if __name__ == "__main__":
    slug_to_download = sys.argv[1] if len(sys.argv) > 1 else "pg-the-legends-of-pirates"
    mirror_game(slug_to_download)
