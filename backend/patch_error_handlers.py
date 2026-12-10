import glob
import re

# 1. Patch main-*.js catch blocks
js_files = glob.glob("/Users/iglobaltech/Desktop/INternaitinol/games/*/assets/main-*.js")
patch_code = """} catch (err) {
        console.error("CRITICAL INIT ERROR:", err);
        const i = document.getElementById("error-scene");
        i && (i.style.display = "block");
        const ld = document.getElementById("loading");
        if (ld) {
          ld.style.background = "#1a0505";
          ld.innerHTML = '<div style="color:#ff5555;padding:24px;font-family:sans-serif;"><h2 style="margin-bottom:12px;">⚠️ Game Init Error</h2><p style="font-size:16px;font-weight:bold;">' + (err && err.message ? err.message : err) + '</p><pre style="font-size:12px;background:#000;padding:12px;border-radius:6px;overflow:auto;margin-top:10px;white-space:pre-wrap;">' + (err && err.stack ? err.stack : "") + '</pre></div>';
        }
      }"""

pattern = re.compile(r"\}\s*catch\s*\{\s*const\s+i\s*=\s*document\.getElementById\([\"']error-scene[\"']\);\s*i\s*&&\s*\(i\.style\.display\s*=\s*[\"']block[\"']\);?\s*\}")

patched_js = 0
for f in js_files:
    with open(f, "r", encoding="utf-8", errors="ignore") as fp:
        c = fp.read()
    if pattern.search(c):
        new_c = pattern.sub(patch_code, c)
        with open(f, "w", encoding="utf-8") as fp:
            fp.write(new_c)
        patched_js += 1

print(f"Patched {patched_js} main-*.js files")

# 2. Add global error handler to all index.html files
html_files = glob.glob("/Users/iglobaltech/Desktop/INternaitinol/games/*/index.html")
error_script = """<script>
      window.addEventListener("error", function(e) {
        console.error("GLOBAL ERROR:", e.error || e.message);
        var ld = document.getElementById("loading");
        if (ld) {
          ld.style.background = "#1a0505";
          ld.innerHTML = "<div style='color:#ff5555;padding:24px;font-family:sans-serif;max-width:800px;text-align:left;'><h2 style='margin-bottom:12px;'>⚠️ Game Runtime Error</h2><p style='font-size:16px;font-weight:bold;'>" + (e.error ? e.error.message : e.message) + "</p><pre style='font-size:12px;background:#000;padding:12px;border-radius:6px;overflow:auto;margin-top:10px;white-space:pre-wrap;'>" + (e.error && e.error.stack ? e.error.stack : (e.filename + ":" + e.lineno)) + "</pre></div>";
        }
      });
      window.addEventListener("unhandledrejection", function(e) {
        console.error("UNHANDLED REJECTION:", e.reason);
        var ld = document.getElementById("loading");
        if (ld) {
          ld.style.background = "#1a0505";
          ld.innerHTML = "<div style='color:#ff5555;padding:24px;font-family:sans-serif;max-width:800px;text-align:left;'><h2 style='margin-bottom:12px;'>⚠️ Game Promise Rejection</h2><p style='font-size:16px;font-weight:bold;'>" + (e.reason ? (e.reason.message || e.reason) : "Unknown rejection") + "</p><pre style='font-size:12px;background:#000;padding:12px;border-radius:6px;overflow:auto;margin-top:10px;white-space:pre-wrap;'>" + (e.reason && e.reason.stack ? e.reason.stack : "") + "</pre></div>";
        }
      });
    </script>"""

patched_html = 0
for f in html_files:
    with open(f, "r", encoding="utf-8", errors="ignore") as fp:
        c = fp.read()
    if "GLOBAL ERROR:" not in c:
        if "<title>Platin Gaming</title>" in c:
            new_c = c.replace("<title>Platin Gaming</title>", "<title>Platin Gaming</title>\n    " + error_script)
            with open(f, "w", encoding="utf-8") as fp:
                fp.write(new_c)
            patched_html += 1
print(f"Patched {patched_html} index.html files")

