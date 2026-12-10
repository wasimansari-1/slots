import os, re, urllib.request, ssl

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

game_slug = "pg-hot-bar-7"
game_dir = f"/Users/iglobaltech/Desktop/INternaitinol/games/{game_slug}"
assets_dir = os.path.join(game_dir, "assets")

main_files = [f for f in os.listdir(assets_dir) if f.startswith("main-") and f.endswith(".js")]
print("Main files:", main_files)
with open(os.path.join(assets_dir, main_files[0])) as fp:
    text = fp.read()

deps = re.findall(r'"\./([^"]+\.js)"', text)
print(f"Found {len(deps)} dependencies in __vite__mapDeps:")

cdn_base = f"https://games.globalplay9379.com/remastered/{game_slug}/assets"

downloaded = 0
for dep in deps:
    dest = os.path.join(assets_dir, dep)
    if not os.path.exists(dest):
        url = f"{cdn_base}/{dep}"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, context=ctx, timeout=5) as r:
                if r.status == 200:
                    with open(dest, "wb") as out:
                        out.write(r.read())
                    print(f"📥 Downloaded missing chunk: {dep} ({os.path.getsize(dest)} bytes)")
                    downloaded += 1
        except Exception as e:
            print(f"❌ Failed to download {dep}: {e}")
    else:
        print(f"✅ Already exists: {dep}")

print(f"\nTotal new chunks downloaded for {game_slug}: {downloaded}")
