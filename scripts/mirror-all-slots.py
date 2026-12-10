import os
import json
import time
import subprocess
import sys

catalog_path = "/Users/iglobaltech/Desktop/INternaitinol/backend/config/slotsCatalog.js"
script_path = "/Users/iglobaltech/Desktop/INternaitinol/scripts/deep-mirror-slot-game.py"

with open(catalog_path) as f:
    text = f.read().replace("module.exports = ", "").rstrip(";\n")
    catalog = json.loads(text)

print(f"Total catalog slots to process: {len(catalog)}")

# Slug corrections discovered from session API
corrections = {
    "pg-the-legends-of-pirates": "pg-the-legend-of-pirates"
}

for i, game in enumerate(catalog):
    slug = game.get("slug")
    slug = corrections.get(slug, slug)
    game_dir = os.path.join("/Users/iglobaltech/Desktop/INternaitinol/games", slug)
    
    # If already downloaded, skip
    if os.path.exists(os.path.join(game_dir, "index.html")) and os.path.exists(os.path.join(game_dir, "assets")):
        print(f"[{i+1}/{len(catalog)}] Game {slug} already mirrored. Skipping.")
        continue
    
    print(f"\n[{i+1}/{len(catalog)}] Launching download for: {slug} (ID: {game.get('eventId')})")
    try:
        subprocess.run([sys.executable, script_path, slug], timeout=120)
    except Exception as e:
        print(f"Error on {slug}: {e}")
    time.sleep(1)

print("\n🎉 Batch mirroring process finished!")
