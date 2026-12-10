import os
import glob
import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

def get_missing_items():
    missing = []
    games = sorted(glob.glob("games/*"))
    for g in games:
        slug = os.path.basename(g)
        for jpath in glob.glob(os.path.join(g, "assets", "graphics", "**", "*.json"), recursive=True):
            try:
                with open(jpath) as fp:
                    data = json.load(fp)
                meta = data.get("meta", {})
                img = meta.get("image")
                if img:
                    target = os.path.join(os.path.dirname(jpath), img)
                    if not os.path.exists(target):
                        # check if without or with extra ext exists
                        alt = target[:-5] if target.endswith(".webp.webp") else (target + ".webp" if target.endswith(".webp") else target)
                        if not os.path.exists(alt):
                            rel = os.path.relpath(target, g)
                            missing.append((slug, rel, target))
                for rmp in meta.get("related_multi_packs", []):
                    target = os.path.join(os.path.dirname(jpath), rmp)
                    if not os.path.exists(target):
                        rel = os.path.relpath(target, g)
                        missing.append((slug, rel, target))
            except Exception:
                pass

        spine_dir = os.path.join(g, "assets", "spine")
        if os.path.exists(spine_dir):
            for sf in os.listdir(spine_dir):
                if sf.endswith(".atlas"):
                    base = sf[:-6]
                    for ext in [".skel", ".png"]:
                        fpath = os.path.join(spine_dir, base + ext)
                        if not os.path.exists(fpath):
                            missing.append((slug, os.path.relpath(fpath, g), fpath))
    return missing

def download_one(item):
    slug, rel, target = item
    upstream_url = f"https://games.globalplay9379.com/remastered/{slug}/{rel}"
    headers = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"}
    
    # Try direct URL
    try:
        req = urllib.request.Request(upstream_url, headers=headers)
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = resp.read()
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, "wb") as f:
                f.write(data)
            # If webp.webp, also save webp
            if target.endswith(".webp.webp"):
                alt = target[:-5]
                with open(alt, "wb") as f:
                    f.write(data)
            elif target.endswith(".webp"):
                with open(target + ".webp", "wb") as f:
                    f.write(data)
            elif target.endswith(".png.png"):
                with open(target[:-4], "wb") as f:
                    f.write(data)
            elif target.endswith(".png"):
                with open(target + ".png", "wb") as f:
                    f.write(data)
            return (True, slug, rel, len(data))
    except Exception as e:
        # Try alternate URL without double ext or with single ext
        try:
            alt_url = upstream_url.replace(".webp.webp", ".webp").replace(".png.png", ".png")
            req = urllib.request.Request(alt_url, headers=headers)
            with urllib.request.urlopen(req, timeout=10) as resp:
                data = resp.read()
                os.makedirs(os.path.dirname(target), exist_ok=True)
                with open(target, "wb") as f:
                    f.write(data)
                if target.endswith(".webp.webp"):
                    with open(target[:-5], "wb") as f:
                        f.write(data)
                elif target.endswith(".webp"):
                    with open(target + ".webp", "wb") as f:
                        f.write(data)
                return (True, slug, rel, len(data))
        except Exception as e2:
            return (False, slug, rel, str(e2))

def main():
    items = get_missing_items()
    print(f"Total unique missing assets to download: {len(items)}")
    success = 0
    failed = 0
    with ThreadPoolExecutor(max_workers=20) as executor:
        futures = {executor.submit(download_one, item): item for item in items}
        for future in as_completed(futures):
            ok, slug, rel, res = future.result()
            if ok:
                success += 1
                if success % 50 == 0:
                    print(f"[{success}/{len(items)}] Downloaded {slug}/{rel} ({res} bytes)")
            else:
                failed += 1
                print(f"[FAIL] {slug}/{rel}: {res}")
    print(f"Finished! Success: {success}, Failed: {failed}")

if __name__ == "__main__":
    main()
