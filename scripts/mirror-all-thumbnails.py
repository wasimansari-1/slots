import os
import urllib.request
import json

catalog_path = "/Users/iglobaltech/Desktop/INternaitinol/backend/config/slotsCatalog.js"
cards_dir = "/Users/iglobaltech/Desktop/INternaitinol/public/cards"
os.makedirs(cards_dir, exist_ok=True)

with open(catalog_path, "r") as f:
    text = f.read()
    # strip 'module.exports = ' and ';'
    json_text = text.replace("module.exports = ", "").rstrip(";\n")
    catalog = json.loads(json_text)

print(f"Starting mirroring thumbnails for {len(catalog)} slot games...")
headers = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"
}

success = 0
for game in catalog:
    url = game.get("thumbnailUrl")
    slug = game.get("slug")
    if not url:
        continue
    
    ext = os.path.splitext(url)[1] or ".gif"
    local_name = f"{slug}{ext}"
    target_path = os.path.join(cards_dir, local_name)
    
    if os.path.exists(target_path) and os.path.getsize(target_path) > 0:
        success += 1
        continue
    
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = resp.read()
            with open(target_path, "wb") as out:
                out.write(data)
            print(f"Downloaded card ({len(data)} B): {local_name}")
            success += 1
    except Exception as e:
        print(f"Failed {slug}: {e}")

print(f"\nThumbnails mirroring complete: {success}/{len(catalog)} cards saved to {cards_dir}")
