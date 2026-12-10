import os
import glob
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

def get_missing_spine():
    missing = []
    games = sorted(glob.glob("games/*"))
    for g in games:
        slug = os.path.basename(g)
        main_files = glob.glob(os.path.join(g, "assets", "main-*.js"))
        if not main_files:
            continue
        try:
            with open(main_files[0], "r", encoding="utf-8") as fp:
                text = fp.read()
        except Exception:
            continue
        
        # Look for packages arrays in assets
        spine_names = set()
        for m in re.finditer(r'\{[^{}]*type\s*:\s*["\']spine-(?:skel|atlas|data)["\'][^{}]*name\s*:\s*["\']([^"\']+)["\']', text):
            spine_names.add(m.group(1))
        
        for m in re.finditer(r'name\s*:\s*["\']([^"\']+)["\'][^{}]*type\s*:\s*["\']spine-(?:skel|atlas|data)["\']', text):
            spine_names.add(m.group(1))

        # Look for mapped arrays like ["bounty1", "bounty2", ...]
        for m in re.finditer(r'\[\s*(?:["\'][a-zA-Z0-9_-]+["\']\s*,\s*)+["\'][a-zA-Z0-9_-]+["\']\s*\]\.map', text):
            arr_str = m.group(0).split('].map')[0] + ']'
            for s in re.findall(r'["\']([a-zA-Z0-9_-]+)["\']', arr_str):
                spine_names.add(s)

        # Standard spine packages
        spine_names.add("buildup")

        spine_dir = os.path.join(g, "assets", "spine")
        for name in spine_names:
            if not name or len(name) > 30:
                continue
            for ext in [".atlas", ".skel", ".png"]:
                target = os.path.join(spine_dir, name + ext)
                if not os.path.exists(target):
                    rel = f"assets/spine/{name}{ext}"
                    missing.append((slug, rel, target))
    return missing

def download_one(item):
    slug, rel, target = item
    upstream_url = f"https://games.globalplay9379.com/remastered/{slug}/{rel}"
    headers = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"}
    try:
        req = urllib.request.Request(upstream_url, headers=headers)
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = resp.read()
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, "wb") as f:
                f.write(data)
            return (True, slug, rel, len(data))
    except Exception as e:
        return (False, slug, rel, str(e))

def main():
    items = get_missing_spine()
    print(f"Total potential missing spine assets: {len(items)}")
    success = 0
    failed = 0
    with ThreadPoolExecutor(max_workers=20) as executor:
        futures = {executor.submit(download_one, item): item for item in items}
        for future in as_completed(futures):
            ok, slug, rel, res = future.result()
            if ok:
                success += 1
                print(f"[OK] {slug}/{rel} ({res} bytes)")
            else:
                failed += 1
    print(f"Finished spine download! Success: {success}, Failed (not in upstream): {failed}")

if __name__ == "__main__":
    main()
