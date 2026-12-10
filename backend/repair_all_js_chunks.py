import glob
import os
import re
import shutil
import urllib.request
import concurrent.futures

GAMES_DIR = "/Users/iglobaltech/Desktop/INternaitinol/games"
all_games = [os.path.join(GAMES_DIR, d) for d in os.listdir(GAMES_DIR) if os.path.isdir(os.path.join(GAMES_DIR, d))]

# Build a global index of all JS files across all games by lowercase basename & exact basename
global_js_pool = {}
for g in all_games:
    for f in glob.glob(f"{g}/assets/*.js"):
        bn = os.path.basename(f)
        if bn not in global_js_pool:
            global_js_pool[bn] = f
        if bn.lower() not in global_js_pool:
            global_js_pool[bn.lower()] = f

print(f"Total indexed JS pool files: {len(global_js_pool)}")

copied_count = 0
downloaded_count = 0
missing_report = []

for g in all_games:
    slug = os.path.basename(g)
    assets_dir = os.path.join(g, "assets")
    js_files = glob.glob(f"{assets_dir}/*.js")
    
    needed_imports = set()
    for jf in js_files:
        try:
            with open(jf, "r", encoding="utf-8", errors="ignore") as fp:
                c = fp.read()
            # find all imports like from "./xxx.js" or import("./xxx.js")
            imps = re.findall(r'[\'"]\.\/([a-zA-Z0-9_\-\.]+\.js)[\'"]', c)
            needed_imports.update(imps)
        except Exception:
            pass

    for imp in needed_imports:
        target_path = os.path.join(assets_dir, imp)
        if os.path.exists(target_path):
            continue
        
        # 1. Check exact match in global pool
        if imp in global_js_pool and os.path.exists(global_js_pool[imp]):
            shutil.copy2(global_js_pool[imp], target_path)
            copied_count += 1
            continue
            
        # 2. Check case-insensitive match (macOS case issues or minifier changes)
        if imp.lower() in global_js_pool and os.path.exists(global_js_pool[imp.lower()]):
            shutil.copy2(global_js_pool[imp.lower()], target_path)
            copied_count += 1
            continue

        # 3. Try upstream CDN
        url = f"https://games.globalplay9379.com/remastered/{slug}/assets/{imp}"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"})
            with urllib.request.urlopen(req, timeout=5) as resp:
                data = resp.read()
                with open(target_path, "wb") as out:
                    out.write(data)
                downloaded_count += 1
                global_js_pool[imp] = target_path
                global_js_pool[imp.lower()] = target_path
                print(f"Downloaded missing {imp} for {slug}")
        except Exception as e:
            missing_report.append((slug, imp))

print(f"Repair complete! Copied from local pool: {copied_count}, Downloaded from upstream: {downloaded_count}, Still missing: {len(missing_report)}")
if missing_report:
    print(f"Sample missing ({len(missing_report)}): {missing_report[:15]}")
