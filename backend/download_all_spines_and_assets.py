import glob
import re
import os
import urllib.request
import concurrent.futures

GAMES_DIR = "/Users/iglobaltech/Desktop/INternaitinol/games"
BASE_CDN = "https://games.globalplay9379.com/remastered"
HEADERS = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"}

def download_file(url, out_path):
    if os.path.exists(out_path) and os.path.getsize(out_path) > 0:
        return True
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=8) as resp:
            if resp.status == 200:
                data = resp.read()
                os.makedirs(os.path.dirname(out_path), exist_ok=True)
                with open(out_path, "wb") as f:
                    f.write(data)
                return True
    except Exception:
        pass
    return False

def audit_and_download_game(g):
    slug = os.path.basename(g)
    main_files = glob.glob(f"{g}/assets/main-*.js")
    if not main_files:
        return 0
    with open(main_files[0], "r", encoding="utf-8", errors="ignore") as f:
        c = f.read()

    downloaded = 0

    # 1. Check spine assets
    # Extract strings like type:"spine-skel" or type:"spine-atlas"
    spine_matches = re.findall(r'name:[\'"]([a-zA-Z0-9_\-]+)[\'"],packages:\[\{[^\}]*spine', c)
    spine_matches += re.findall(r'packages:\[\{[^\}]*spine[^\}]*name:[\'"]([a-zA-Z0-9_\-]+)[\'"]', c)
    spine_matches += re.findall(r'name:[\'"]([a-zA-Z0-9_\-]+)[\'"][\s\S]{1,50}spine-(?:skel|atlas)', c)
    
    # Also find all references to spine/ in the main js file
    spine_paths = re.findall(r'spine\/([a-zA-Z0-9_\-]+)\.(atlas|skel|png|webp)', c)
    
    spines = set()
    for m in spine_matches:
        if m not in ["preload-pack", "game-pack", "gamble-pack", "spine-pack", "spine-pack-addon"]:
            spines.add(m)
    for name, ext in spine_paths:
        spines.add(name)

    spine_dir = f"{g}/assets/spine"
    # Also check other games' spine directory if existing
    for s in spines:
        for ext in [".atlas", ".skel", ".png", ".webp"]:
            local_file = f"{spine_dir}/{s}{ext}"
            if not os.path.exists(local_file):
                # Try downloading from upstream
                url = f"{BASE_CDN}/{slug}/assets/spine/{s}{ext}"
                if download_file(url, local_file):
                    downloaded += 1
                else:
                    # If slug has 'legends', try singular 'legend'
                    if "legends" in slug:
                        alt_slug = slug.replace("legends", "legend")
                        if download_file(f"{BASE_CDN}/{alt_slug}/assets/spine/{s}{ext}", local_file):
                            downloaded += 1

    # 2. Check audio assets: sounds (music.mp3, sfx.mp3, etc.)
    audio_dir = f"{g}/assets/audio"
    audios = re.findall(r'[\'"]([a-zA-Z0-9_\-]+)\.(mp3|ogg|wav)[\'"]', c)
    for name, ext in audios:
        local_file = f"{audio_dir}/{name}.{ext}"
        if not os.path.exists(local_file):
            url = f"{BASE_CDN}/{slug}/assets/audio/{name}.{ext}"
            if download_file(url, local_file):
                downloaded += 1

    return downloaded

def main():
    games = [os.path.join(GAMES_DIR, d) for d in os.listdir(GAMES_DIR) if os.path.isdir(os.path.join(GAMES_DIR, d))]
    print(f"Checking spine and audio assets across {len(games)} games...")
    total_dl = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
        results = executor.map(audit_and_download_game, games)
        for r in results:
            total_dl += r
    print(f"Completed! Downloaded {total_dl} spine & audio assets.")

if __name__ == "__main__":
    main()
