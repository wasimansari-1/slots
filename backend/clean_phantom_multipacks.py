import glob
import json
import os

games = glob.glob("/Users/iglobaltech/Desktop/INternaitinol/games/*")
total_cleaned = 0

for g in games:
    json_files = glob.glob(f"{g}/assets/graphics/**/*.json", recursive=True)
    for jf in json_files:
        try:
            with open(jf, "r", encoding="utf-8") as f:
                data = json.load(f)
            meta = data.get("meta", {})
            mps = meta.get("related_multi_packs", [])
            if not mps:
                continue
            
            valid_mps = []
            dir_path = os.path.dirname(jf)
            for mp in mps:
                mp_path = os.path.join(dir_path, mp)
                if os.path.exists(mp_path) and os.path.getsize(mp_path) > 0:
                    valid_mps.append(mp)
                else:
                    # Check if matching image exists without double ext or vice versa
                    alt = mp_path.replace(".json", "")
                    if os.path.exists(alt + ".webp") or os.path.exists(alt + ".webp.webp") or os.path.exists(alt + ".png") or os.path.exists(alt + ".png.png"):
                        valid_mps.append(mp)
                    else:
                        print(f"Removing phantom {mp} from {os.path.basename(jf)} in {os.path.basename(g)}")
            
            if len(valid_mps) != len(mps):
                data["meta"]["related_multi_packs"] = valid_mps
                with open(jf, "w", encoding="utf-8") as f:
                    json.dump(data, f, indent=2)
                total_cleaned += (len(mps) - len(valid_mps))
        except Exception as e:
            pass

print(f"Total phantom references cleaned: {total_cleaned}")
