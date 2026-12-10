import os
import glob
import re

def main():
    missing_spine = []
    by_game = {}
    found_spines = {}
    games = sorted(glob.glob("games/*"))

    for g in games:
        slug = os.path.basename(g)
        main_files = glob.glob(os.path.join(g, "assets", "main-*.js"))
        if not main_files:
            continue
        try:
            with open(main_files[0], "r", encoding="utf-8") as f:
                txt = f.read()
        except Exception:
            continue

        spines = set()

        # 1. Mapped array of names: ["a", "b", ...].map(
        for m in re.finditer(r'\[\s*(["\'a-zA-Z0-9_-]+(?:\s*,\s*["\'a-zA-Z0-9_-]+)*)\s*\]\.map', txt):
            arr = m.group(1)
            ctx = txt[m.start():m.start() + 300]
            if "spine" in ctx:
                for name in re.findall(r'["\']([a-zA-Z0-9_-]+)["\']', arr):
                    spines.add(name)

        # 2. Individual packages: {type: "spine-...", ..., name: "xyz"}
        for m in re.finditer(r'\{[^{}]*type\s*:\s*["\']spine-(?:skel|atlas|data)["\'][^{}]*name\s*:\s*["\']([^"\']+)["\']', txt):
            spines.add(m.group(1))
        for m in re.finditer(r'name\s*:\s*["\']([^"\']+)["\'][^{}]*type\s*:\s*["\']spine-(?:skel|atlas|data)["\']', txt):
            spines.add(m.group(1))

        # 3. If buildup in text and spine in text
        if "buildup" in txt and "spine" in txt:
            spines.add("buildup")

        if spines:
            found_spines[slug] = spines

        spine_dir = os.path.join(g, "assets", "spine")
        for s in spines:
            if not s or len(s) > 30:
                continue
            for ext in [".atlas", ".skel", ".png"]:
                p = os.path.join(spine_dir, s + ext)
                if not os.path.exists(p):
                    missing_spine.append((slug, s + ext, f"assets/spine/{s}{ext}"))
                    by_game.setdefault(slug, []).append(s + ext)

    print(f"Total games with spine assets: {len(found_spines)}")
    print(f"Total missing spine files across all games: {len(missing_spine)}")
    for g, files in by_game.items():
        print(f"  {g} ({len(files)}): {files}")

if __name__ == "__main__":
    main()
