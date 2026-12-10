import os
import sys
import json
import time

sys.path.append("/Users/iglobaltech/Desktop/INternaitinol/scripts")
from deep_mirror_slot_game import mirror_game

catalog_path = "/Users/iglobaltech/Desktop/INternaitinol/backend/config/slotsCatalog.js"
with open(catalog_path, "r") as f:
    text = f.read().replace("module.exports = ", "").rstrip(";\n")
    catalog = json.loads(text)

print(f"=======================================================")
print(f"🚀 BATCH MIRRORING ALL {len(catalog)} SLOTS")
print(f"=======================================================")

success_count = 0
failed_count = 0

for idx, game in enumerate(catalog):
    slug = game.get("slug")
    name = game.get("name")
    print(f"\n[{idx+1}/{len(catalog)}] Processing {name} ({slug})...")
    
    # Check if already mirrored
    game_index = os.path.join("/Users/iglobaltech/Desktop/INternaitinol/games", slug, "index.html")
    if os.path.exists(game_index) and os.path.getsize(game_index) > 0:
        print(f"⏩ Already mirrored {slug}, skipping...")
        success_count += 1
        continue
    
    try:
        ok = mirror_game(slug)
        if ok:
            success_count += 1
        else:
            failed_count += 1
    except Exception as e:
        print(f"Error on {slug}: {e}")
        failed_count += 1
    
    time.sleep(0.5)

print(f"\n=======================================================")
print(f"🏁 Batch complete: {success_count} success, {failed_count} failed.")
print(f"=======================================================")
