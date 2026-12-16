const express = require("express");
const compression = require("compression");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const rgsRoutes = require("./routes/rgs");
const apiRoutes = require("./routes/api");
const slotsCatalog = require("./config/slotsCatalog");
const sessionStore = require("./services/sessionStore");
const operatorService = require("./services/operatorService");
const whitelistService = require("./services/whitelistService");

const app = express();
const PORT = process.env.PORT || 5055;
app.set("trust proxy", true);

// Enable Gzip/Deflate compression for fast JS/JSON/Spine asset loading
app.use(compression({ threshold: 1024 }));

// Enable CORS & Cross-Origin iFrame Embedding (B2B Provider)
app.use(cors());
app.use((req, res, next) => {
  res.removeHeader("X-Frame-Options");
  res.setHeader("Content-Security-Policy", "frame-ancestors *");
  next();
});
app.use(express.json({ type: ["application/json", "text/plain", "*/*"] }));
app.use(express.text({ type: "*/*" }));
app.use(express.urlencoded({ extended: true }));

// Log requests & smart Cache-Control (cache static game assets, never cache API/HTML)
app.use((req, res, next) => {
  const isStaticAsset =
    req.url.startsWith("/cards/") ||
    (req.url.startsWith("/game/") && req.url.includes("/assets/"));
  if (!isStaticAsset && !req.url.startsWith("/cards")) {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  }
  if (isStaticAsset) {
    res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    res.setHeader("CDN-Cache-Control", "public, max-age=604800");
    res.setHeader("Cloudflare-CDN-Cache-Control", "public, max-age=604800");
  } else {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
  }
  next();
});

// Favicon handler
app.get("/favicon.ico", (req, res) => res.status(204).end());

// Cloudflare RUM Beacon stub (prevents console 404 noise)
app.all("/cdn-cgi/*", (req, res) => res.status(204).end());

// 1. Mount RGS Remote Game Server Router
app.use("/rgs", rgsRoutes);

// 1b. Mount B2B iGaming API v1 Router
app.use("/api/v1", apiRoutes);

// 1c. B2B Provider Portal & Documentation Dashboard
app.get("/provider", (req, res) =>
  res.sendFile(path.join(__dirname, "../public/provider.html")),
);
app.get("/api-docs", (req, res) =>
  res.sendFile(path.join(__dirname, "../public/docs.html")),
);
app.get("/docs", (req, res) =>
  res.sendFile(path.join(__dirname, "../public/docs.html")),
);
app.get("/docs.md", (req, res) => {
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.sendFile(path.join(__dirname, "../B2B_INTEGRATION_DOCS.md"));
});

// 1d. Master Whitelist Guard Route & API (ID: Igwasim / Pass: Asdf1234)
const MASTER_ID = process.env.MASTER_ID || "Igwasim";
const MASTER_PASS = process.env.MASTER_PASS || "Asdf1234";
const MASTER_COOKIE_SECRET =
  process.env.MASTER_COOKIE_SECRET || crypto.randomBytes(32).toString("hex");

function getMasterToken() {
  return crypto
    .createHmac("sha256", MASTER_COOKIE_SECRET)
    .update(MASTER_ID)
    .digest("hex");
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  cookieHeader.split(";").forEach((pair) => {
    const idx = pair.indexOf("=");
    if (idx > -1)
      out[pair.slice(0, idx).trim()] = decodeURIComponent(
        pair.slice(idx + 1).trim(),
      );
  });
  return out;
}

function requireMasterAuth(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  if (
    cookies.nexo_master_auth &&
    cookies.nexo_master_auth === getMasterToken()
  ) {
    return next();
  }
  return res
    .status(401)
    .json({ status: "error", message: "Master authentication required" });
}

app.get("/master", (req, res) =>
  res.sendFile(path.join(__dirname, "../public/master.html")),
);

app.post("/api/master/login", (req, res) => {
  const { id, password } = req.body || {};
  if (id === MASTER_ID && password === MASTER_PASS) {
    res.setHeader(
      "Set-Cookie",
      `nexo_master_auth=${getMasterToken()}; Path=/; HttpOnly; SameSite=Lax`,
    );
    return res.json({ status: "success" });
  }
  return res
    .status(401)
    .json({ status: "error", message: "Invalid credentials" });
});

app.post("/api/master/logout", (req, res) => {
  res.setHeader("Set-Cookie", "nexo_master_auth=; Path=/; HttpOnly; Max-Age=0");
  return res.json({ status: "success" });
});

app.get("/api/master/whitelist", requireMasterAuth, (req, res) => {
  return res.json(whitelistService.getAll());
});

app.post("/api/master/settings", requireMasterAuth, (req, res) => {
  return res.json(whitelistService.updateSettings(req.body || {}));
});

app.post("/api/master/whitelist/add", requireMasterAuth, (req, res) => {
  try {
    const entry = whitelistService.addDomain(req.body || {});
    return res.json({ status: "success", entry });
  } catch (e) {
    return res.status(400).json({ status: "error", message: e.message });
  }
});

app.post("/api/master/whitelist/status", requireMasterAuth, (req, res) => {
  const { domain, status } = req.body || {};
  const entry = whitelistService.setStatus(domain, status);
  if (!entry)
    return res
      .status(404)
      .json({ status: "error", message: "Domain not found" });
  return res.json({ status: "success", entry });
});

app.post("/api/master/whitelist/remove", requireMasterAuth, (req, res) => {
  const ok = whitelistService.removeDomain(req.body?.domain);
  return res.json({ status: ok ? "success" : "not_found" });
});

app.get("/api/master/operators", requireMasterAuth, (req, res) => {
  return res.json({
    status: "success",
    operators: operatorService.listOperators(),
  });
});

app.post("/api/master/operators", requireMasterAuth, (req, res) => {
  try {
    const {
      operatorId,
      name,
      allowedTargets,
      strictMode = true,
    } = req.body || {};
    const rawList = Array.isArray(allowedTargets)
      ? allowedTargets
      : String(allowedTargets || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);

    const expanded = [];
    for (const item of rawList) {
      if (item === "*") {
        expanded.push("*");
        continue;
      }
      const clean = whitelistService.normalizeDomain(item);
      if (!clean) continue;
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean) || clean === "localhost") {
        expanded.push(
          `https://${clean}`,
          `https://${clean}:*`,
          `http://${clean}`,
          `http://${clean}:*`,
        );
      } else {
        expanded.push(
          `https://${clean}`,
          `https://*.${clean}`,
          `http://${clean}`,
          `http://*.${clean}`,
        );
      }
    }

    const op = operatorService.createOrUpdateOperator({
      operatorId,
      name,
      allowedDomains: expanded.length ? expanded : ["*"],
      strictMode,
    });
    return res.json({ status: "success", operator: op });
  } catch (e) {
    return res.status(400).json({ status: "error", message: e.message });
  }
});

// 2. Serve static thumbnails / cards (7-day browser cache)
app.use(
  "/cards",
  express.static(path.join(__dirname, "../public/cards"), {
    maxAge: "7d",
    immutable: true,
  }),
);

// In-memory asset path & negative miss caches for instant game launches
const assetPathCache = new Map();
const missingAssetCache = new Set();

// Safe Asset Fallback Constants (Guarantees Pixi never crashes on missing assets)
const TRANSPARENT_WEBP = Buffer.from(
  "UklGRkAAAABXRUJQVlA4WAoAAAAQAAAAAAAAAAAAQUxQSAIAAAAAAFZQOCAYAAAAMAEAnQEqAQABAAFAJiWkAANwAP79NvgA",
  "base64",
);
const TRANSPARENT_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const SILENT_MP3 = Buffer.from(
  "//uQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWGluZwAAAA8AAAACAAACcQCA",
  "base64",
);
function createDummyTPJson(relPath) {
  const baseName = path.basename(relPath || "atlas").replace(/\.json$/, "");
  const imgName =
    relPath && relPath.includes(".webp")
      ? `${baseName}.webp`
      : `${baseName}.png`;
  return JSON.stringify({
    frames: {},
    meta: {
      app: "TexturePacker",
      version: "1.0",
      image: imgName,
      format: "RGBA8888",
      size: { w: 1, h: 1 },
      scale: 1,
    },
  });
}

function resolveLocalAsset(slug, relPath) {
  const basePath = path.join(__dirname, "../games", slug, "assets");
  const localPath = path.join(basePath, relPath);

  // 1. Direct exact file
  if (fs.existsSync(localPath) && fs.statSync(localPath).isFile()) {
    return localPath;
  }

  // 2. Double extensions (.webp vs .webp.webp, .png vs .png.png)
  if (relPath.endsWith(".webp") && fs.existsSync(localPath + ".webp")) {
    return localPath + ".webp";
  }
  if (
    relPath.endsWith(".webp.webp") &&
    fs.existsSync(localPath.replace(/\.webp\.webp$/, ".webp"))
  ) {
    return localPath.replace(/\.webp\.webp$/, ".webp");
  }
  if (relPath.endsWith(".png") && fs.existsSync(localPath + ".png")) {
    return localPath + ".png";
  }
  if (
    relPath.endsWith(".png.png") &&
    fs.existsSync(localPath.replace(/\.png\.png$/, ".png"))
  ) {
    return localPath.replace(/\.png\.png$/, ".png");
  }

  // 3. Resolution substitution: @0.25x <-> @0.5x <-> @1x <-> @2x
  const resMatch = relPath.match(/@([0-9.]+)x/);
  if (resMatch) {
    const curRes = resMatch[0]; // e.g. "@0.25x"
    const candidateResolutions = ["@0.5x", "@1x", "@2x", "@0.25x"].filter(
      (r) => r !== curRes,
    );
    for (const altRes of candidateResolutions) {
      const altRelPath = relPath.replace(curRes, altRes);
      const altLocalPath = path.join(basePath, altRelPath);
      if (fs.existsSync(altLocalPath) && fs.statSync(altLocalPath).isFile()) {
        return altLocalPath;
      }
      if (
        altRelPath.endsWith(".webp") &&
        fs.existsSync(altLocalPath + ".webp")
      ) {
        return altLocalPath + ".webp";
      }
      if (
        altRelPath.endsWith(".webp.webp") &&
        fs.existsSync(altLocalPath.replace(/\.webp\.webp$/, ".webp"))
      ) {
        return altLocalPath.replace(/\.webp\.webp$/, ".webp");
      }
      if (altRelPath.endsWith(".png") && fs.existsSync(altLocalPath + ".png")) {
        return altLocalPath + ".png";
      }
    }
  }

  // 4. Cross-game shared JS chunks O(1) lookup
  if (relPath.endsWith(".js")) {
    const fileName = path.basename(relPath);
    const hit = sharedJsIndex.get(fileName);
    if (hit) return hit;
  }

  return null;
}

// 3. Smart On-Demand Game Assets Handler (Memory Cache -> Disk -> Fast 1.5s CDN -> Safe Dummy)

// Pre-index shared JS chunks once at startup so we never scan 143 directories per request
const sharedJsIndex = new Map();
try {
  const gamesRoot = path.join(__dirname, "../games");
  for (const gf of fs.readdirSync(gamesRoot)) {
    const assetsDir = path.join(gamesRoot, gf, "assets");
    if (!fs.existsSync(assetsDir)) continue;
    for (const f of fs.readdirSync(assetsDir)) {
      if (f.endsWith(".js") && !sharedJsIndex.has(f)) {
        sharedJsIndex.set(f, path.join(assetsDir, f));
      }
    }
  }
} catch (e) {}
app.use("/game/:slug/assets", async (req, res, next) => {
  const slug = req.params.slug;
  const relPath = req.path;
  const cacheKey = `${slug}:${relPath}`;

  // A0. Instant in-memory path cache hit
  const cachedPath = assetPathCache.get(cacheKey);
  if (cachedPath) {
    return res.sendFile(cachedPath);
  }

  // A. Check local file (with double-ext & resolution fallback)
  const resolvedLocal = resolveLocalAsset(slug, relPath);
  if (resolvedLocal) {
    if (assetPathCache.size < 30000)
      assetPathCache.set(cacheKey, resolvedLocal);
    return res.sendFile(resolvedLocal);
  }

  // B. Not found on disk -> Auto-fetch from upstream CDN (1.5s timeout, skip if already known missing)
  if (!missingAssetCache.has(cacheKey)) {
    const upstreamUrl = `https://games.globalplay9379.com/remastered/${slug}/assets${relPath}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      let upstreamRes = await fetch(upstreamUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      // If 404 and it's a webp or png, try with double extension (.webp.webp or .png.png)
      if (
        !upstreamRes.ok &&
        (relPath.endsWith(".webp") || relPath.endsWith(".png"))
      ) {
        const ext = path.extname(relPath);
        const c2 = new AbortController();
        const t2 = setTimeout(() => c2.abort(), 1500);
        const doubleRes = await fetch(upstreamUrl + ext, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
          },
          signal: c2.signal,
        });
        clearTimeout(t2);
        if (doubleRes.ok) {
          upstreamRes = doubleRes;
        }
      }

      if (upstreamRes.ok) {
        const buffer = Buffer.from(await upstreamRes.arrayBuffer());
        const localPath = path.join(
          __dirname,
          "../games",
          slug,
          "assets",
          relPath,
        );
        fs.mkdirSync(path.dirname(localPath), { recursive: true });
        fs.writeFileSync(localPath, buffer);
        if (relPath.endsWith(".webp")) {
          fs.writeFileSync(localPath + ".webp", buffer);
        } else if (relPath.endsWith(".webp.webp")) {
          fs.writeFileSync(localPath.replace(/\.webp\.webp$/, ".webp"), buffer);
        }
        if (assetPathCache.size < 30000)
          assetPathCache.set(cacheKey, localPath);
        console.log(
          `📥 [Auto-Cached] ${slug}/assets${relPath} (${buffer.length} bytes)`,
        );

        const contentType =
          upstreamRes.headers.get("content-type") || "application/octet-stream";
        res.setHeader("Content-Type", contentType);
        return res.send(buffer);
      }
      if (missingAssetCache.size < 10000) missingAssetCache.add(cacheKey);
    } catch (err) {
      if (missingAssetCache.size < 10000) missingAssetCache.add(cacheKey);
    }
  }

  // C. Guaranteed Safe Fallback - NEVER return HTML 404 to an asset request!
  if (relPath.endsWith(".json")) {
    res.setHeader("Content-Type", "application/json");
    return res.status(200).send(createDummyTPJson(relPath));
  }
  if (relPath.endsWith(".webp")) {
    res.setHeader("Content-Type", "image/webp");
    return res.status(200).send(TRANSPARENT_WEBP);
  }
  if (relPath.endsWith(".png")) {
    res.setHeader("Content-Type", "image/png");
    return res.status(200).send(TRANSPARENT_PNG);
  }
  if (relPath.endsWith(".mp3")) {
    res.setHeader("Content-Type", "audio/mpeg");
    return res.status(200).send(SILENT_MP3);
  }
  if (relPath.endsWith(".atlas")) {
    const fallbackAtlas = path.join(
      __dirname,
      "../games/pg-gladiator/assets/spine/buildup.atlas",
    );
    if (fs.existsSync(fallbackAtlas)) {
      res.setHeader("Content-Type", "text/plain");
      return res.status(200).sendFile(fallbackAtlas);
    }
  }
  if (relPath.endsWith(".skel")) {
    const fallbackSkel = path.join(
      __dirname,
      "../games/pg-gladiator/assets/spine/buildup.skel",
    );
    if (fs.existsSync(fallbackSkel)) {
      res.setHeader("Content-Type", "application/octet-stream");
      return res.status(200).sendFile(fallbackSkel);
    }
  }

  next();
});

// 4. Smart Root Assets Handler (/assets/fonts, /assets/locales, etc.)
app.use("/assets", async (req, res, next) => {
  const relPath = req.path;
  const localPath = path.join(
    __dirname,
    "../games/pg-arabian-legacy/assets",
    relPath,
  );
  if (fs.existsSync(localPath) && fs.statSync(localPath).isFile()) {
    return res.sendFile(localPath);
  }

  const upstreamUrl = `https://games.globalplay9379.com/assets${relPath}`;
  try {
    const upstreamRes = await fetch(upstreamUrl, {
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (upstreamRes.ok) {
      const buffer = Buffer.from(await upstreamRes.arrayBuffer());
      fs.mkdirSync(path.dirname(localPath), { recursive: true });
      fs.writeFileSync(localPath, buffer);
      console.log(
        `📥 [Auto-Cached Root Asset] /assets${relPath} (${buffer.length} bytes)`,
      );
      const contentType =
        upstreamRes.headers.get("content-type") || "application/octet-stream";
      res.setHeader("Content-Type", contentType);
      return res.send(buffer);
    }
  } catch (e) {}

  if (relPath.endsWith(".json")) {
    res.setHeader("Content-Type", "application/json");
    return res.status(200).send(createDummyTPJson(relPath));
  }
  next();
});

// 5. Serve /game/:slug/index.html with parallel modulepreload + config/locale preloads (cached in memory)
const gameIndexCache = new Map();
const CORE_PRELOAD_PREFIXES = [
  "main-",
  "BaseSlotScene-",
  "Machine-",
  "PreloadingScene-",
  "howler-",
  "ErrorScene-",
  "GameModal-",
  "ClassicReels-",
];

function getPreloadedGameHtml(slug) {
  if (gameIndexCache.has(slug)) return gameIndexCache.get(slug);
  const indexPath = path.join(__dirname, "../games", slug, "index.html");
  if (!fs.existsSync(indexPath)) return null;

  let html = fs.readFileSync(indexPath, "utf-8");
  const links = [];
  try {
    const assetsDir = path.join(__dirname, "../games", slug, "assets");
    const files = fs.readdirSync(assetsDir);
    for (const f of files) {
      if (f.endsWith(".js")) {
        links.push(`<link rel="modulepreload" href="./assets/${f}">`);
      }
    }
    if (fs.existsSync(path.join(assetsDir, "config/jurisdiction.json"))) {
      links.push(`<link rel="preload" as="fetch" crossorigin href="./assets/config/jurisdiction.json">`);
    }
    if (fs.existsSync(path.join(assetsDir, "config/deviceDetection.json"))) {
      links.push(`<link rel="preload" as="fetch" crossorigin href="./assets/config/deviceDetection.json">`);
    }
    if (fs.existsSync(path.join(assetsDir, "locales/en-EN.json"))) {
      links.push(`<link rel="preload" as="fetch" crossorigin href="./assets/locales/en-EN.json">`);
    }
    if (fs.existsSync(path.join(assetsDir, "sounds/sounds.json"))) {
      links.push(`<link rel="preload" as="fetch" crossorigin href="./assets/sounds/sounds.json">`);
    }
    for (const sub of ["graphics/preload", "graphics/game"]) {
      const subDir = path.join(assetsDir, sub);
      if (fs.existsSync(subDir)) {
        for (const f of fs.readdirSync(subDir)) {
          if (f.endsWith("@1x.webp.json")) {
            links.push(`<link rel="preload" as="fetch" crossorigin href="./assets/${sub}/${f}">`);
          }
        }
      }
    }
  } catch (e) {}

  if (links.length > 0) {
    html = html.replace("<head>", "<head>\n    " + links.join("\n    "));
  }
  gameIndexCache.set(slug, html);
  return html;
}

app.get("/game/:slug/index.html", (req, res, next) => {
  const html = getPreloadedGameHtml(req.params.slug);
  if (!html) return next();
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.setHeader("CDN-Cache-Control", "public, max-age=86400");
  res.setHeader("Cloudflare-CDN-Cache-Control", "public, max-age=86400");
  return res.send(html);
});

// 5b. Serve remaining static game files with edge caching
app.use(
  "/game",
  express.static(path.join(__dirname, "../games"), {
    maxAge: "1d",
    setHeaders: (res) => {
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.setHeader("CDN-Cache-Control", "public, max-age=86400");
      res.setHeader("Cloudflare-CDN-Cache-Control", "public, max-age=86400");
    },
  }),
);

// 6. Universal Game Launch Route (/play/:identifier) with Clean URL & Demo Header
app.get("/play/:id", (req, res) => {
  const param = req.params.id;
  const game =
    slotsCatalog.find(
      (g) => g.eventId === param || g.slug === param || g.cleanSlug === param,
    ) || slotsCatalog[0];

  const sid = req.query.sid || "local_player_" + Date.now().toString(36);
  const locale = req.query.locale || "en-EN";
  sessionStore.getOrCreateSession(sid, game.eventId, {
    balance: 1000,
    currency: "INR",
  });
  const host = req.get("host") || `localhost:${PORT}`;
  const baseUrl = `//${host}/`;

  const hashParams = {
    sid: sid,
    engine: "rgs/engine",
    freerounds: "rgs/freerounds.js",
    history: "rgs/history.js",
    batch: "rgs/batchengine.js",
    baseUrl: baseUrl,
    updateBalanceInterval: 30000,
    betMultipliers: [
      90, 180, 270, 450, 900, 1350, 2700, 4500, 9000, 18000, 27000, 45000,
      67500, 90000,
    ],
    defaultCoinIndex: 0,
    initialBetMultiplierIndex: 0,
    denom: 0.01,
    historyClient: true,
    buyoutcomes: false,
    allowOutcomeBuy: false,
    allowBatching: true,
    allowJackpot: false,
    jackpot: false,
    gamble: true,
    gameId: Number(game.eventId) || 4,
    gid: Number(game.eventId) || 4,
    minimumSpinningTime: 0.25,
    rtp: ["96.06"],
    rtpdc: "",
    rtpbb: "",
    tt: { tt_wallet_token: "", tt_wallet_game_id: "" },
  };

  const queryParams = {
    moneyFormat: "#,##0.#0 INR",
    mode: "real",
    allowFullscreen: "true",
    locale: locale,
    languageURL: `/game/${game.slug}/assets/locales/`,
    jurisdictionID: "0",
  };

  const queryString = Object.keys(queryParams)
    .map(
      (key) =>
        encodeURIComponent(key) + "=" + encodeURIComponent(queryParams[key]),
    )
    .join("&");

  const targetSlug = game.slug;
  const specificPath = path.join(
    __dirname,
    `../games/${targetSlug}/index.html`,
  );
  const activeSlug = fs.existsSync(specificPath)
    ? targetSlug
    : "pg-the-legend-of-pirates";

  const frameSrc = `/game/${activeSlug}/index.html?in_portal=1&${queryString}#${encodeURI(JSON.stringify(hashParams))}`;

  return res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${game.name} | NexoRNG Standalone Slot</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: 100%; height: 100%; overflow: hidden; background: #000; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .game-nav { position: fixed; top: 0; left: 0; right: 0; height: 44px; background: rgba(10, 15, 26, 0.95); backdrop-filter: blur(10px); z-index: 99999; display: flex; justify-content: space-between; align-items: center; padding: 0 16px; border-bottom: 1px solid rgba(255, 255, 255, 0.08); }
    .nav-left { display: flex; align-items: center; gap: 12px; }
    .back-btn { background: #1e293b; color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.3); padding: 6px 14px; border-radius: 8px; text-decoration: none; font-size: 13px; font-weight: 700; display: flex; align-items: center; gap: 6px; transition: all 0.2s; }
    .back-btn:hover { background: #f59e0b; color: #000; }
    .provider-btn { background: #10b981; color: #fff; border: none; padding: 6px 12px; border-radius: 8px; text-decoration: none; font-size: 12px; font-weight: 700; transition: all 0.2s; }
    .provider-btn:hover { background: #059669; }
    .game-title { color: #fff; font-size: 14px; font-weight: 700; }
    .nav-right { display: flex; align-items: center; gap: 14px; font-size: 13px; }
    .balance-badge { background: #131d31; border: 1px solid #1e293b; padding: 5px 12px; border-radius: 20px; color: #94a3b8; font-weight: 600; }
    .balance-badge b { color: #10b981; }
    .fs-btn { background: transparent; border: none; color: #94a3b8; font-size: 16px; cursor: pointer; padding: 4px; }
    .fs-btn:hover { color: #fff; }
    .iframe-wrapper { position: absolute; top: 44px; left: 0; right: 0; bottom: 0; width: 100%; height: calc(100% - 44px); }
    iframe { width: 100%; height: 100%; border: none; display: block; }
  </style>
</head>
<body>
  <div class="game-nav">
    <div class="nav-left">
      <a href="/" class="back-btn">◀ Lobby</a>
      <a href="/provider" target="_blank" class="provider-btn">⚡ B2B iFrame & API</a>
      <span class="game-title">🎰 ${game.name}</span>
    </div>
    <div class="nav-right">
      <div class="balance-badge">Wallet: <b id="balanceVal">₹1,000.00</b></div>
      <button class="fs-btn" onclick="toggleFS()" title="Toggle Fullscreen">⛶</button>
    </div>
  </div>
  <div class="iframe-wrapper">
    <iframe src="${frameSrc}" allow="autoplay; fullscreen" allowfullscreen="true"></iframe>
  </div>
  <script>
    function toggleFS() {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(()=>{});
      } else {
        document.exitFullscreen().catch(()=>{});
      }
    }
    const __sid = ${JSON.stringify(sid)};
    // Start balance polling only after iframe finishes initial load so assets never starve
    window.addEventListener('load', () => {
      setTimeout(() => {
        setInterval(async () => {
          try {
            const res = await fetch('/api/v1/player/balance?token=' + encodeURIComponent(__sid));
            if (!res.ok) return;
            const data = await res.json();
            if (data && typeof data.balance === 'number') {
              const el = document.getElementById('balanceVal');
              if (el) el.textContent = '₹' + data.balance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            }
          } catch (e) {}
        }, 3000);
      }, 2000);
    });
  </script>
</body>
</html>`);
});

// 6b. Clean B2B Embed Route for External Operators (100% Full-bleed iFrame, Zero Headers, postMessage Bridge)
app.get("/embed/:id", (req, res) => {
  const param = req.params.id;
  const game =
    slotsCatalog.find(
      (g) => g.eventId === param || g.slug === param || g.cleanSlug === param,
    ) || slotsCatalog[0];

  // Master Domain Whitelist Enforcement
  const reqHost = whitelistService.extractHostFromHeader(
    req.headers.origin || req.headers.referer || req.query.domain || "",
  );
  const wlCheck = whitelistService.isAllowed(reqHost, req.get("host") || "");
  if (!wlCheck.allowed) {
    res.setHeader("Content-Security-Policy", "frame-ancestors 'self'");
    return res
      .status(403)
      .send(
        `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Not Whitelisted</title><style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#070b14;color:#f8fafc;font-family:sans-serif;text-align:center;padding:24px}.box{background:#111a2e;border:1px solid #ef4444;border-radius:16px;padding:32px;max-width:440px}h2{color:#f87171;margin:0 0 10px}p{color:#94a3b8;font-size:14px;margin:0}</style></head><body><div class="box"><h2>⛔ Domain Not Whitelisted</h2><p>${wlCheck.reason}</p></div></body></html>`,
      );
  }

  const sid =
    req.query.token || req.query.sid || "sess_" + Date.now().toString(36);
  const existingSession = sessionStore.getSession(sid);

  if (process.env.STRICT_B2B_AUTH === "true" && !existingSession) {
    return res
      .status(401)
      .send(
        "<h3>401 Unauthorized: Valid server-generated launch token required.</h3>",
      );
  }

  const userId = req.query.userId || "player_" + Date.now().toString(36);
  const balance =
    req.query.balance !== undefined ? Number(req.query.balance) : 1000;
  const currency = req.query.currency || "INR";
  const callbackUrl = req.query.callbackUrl || null;
  const operatorId = req.query.operatorId || "direct";
  const walletMode =
    req.query.walletMode || (callbackUrl ? "seamless" : "transfer");
  const secretKey = req.query.secretKey || null;
  const returnUrl = req.query.returnUrl || null;
  const locale = req.query.locale || "en-EN";

  // Create or retrieve session in sessionStore (existing server-launched session ignores URL balance tampering)
  const session = sessionStore.getOrCreateSession(sid, game.eventId, {
    userId,
    balance,
    currency,
    callbackUrl,
    operatorId,
    walletMode,
    secretKey,
    returnUrl,
  });

  // Restrict iframe embedding to operator's allowedDomains or live Master Whitelist domains
  const op = operatorService.getOperator(session.operatorId);
  if (
    op &&
    Array.isArray(op.allowedDomains) &&
    op.allowedDomains.length > 0 &&
    !op.allowedDomains.includes("*")
  ) {
    res.setHeader(
      "Content-Security-Policy",
      `frame-ancestors 'self' ${op.allowedDomains.join(" ")}`,
    );
  } else if (whitelistService.getAll().whitelistEnabled) {
    const live = whitelistService.getLiveDomains();
    const frameSrcList = live.flatMap((d) => {
      const isIpOrLocal =
        /^\d{1,3}(\.\d{1,3}){3}$/.test(d) || d === "localhost";
      if (isIpOrLocal) {
        return [
          `https://${d}`,
          `https://${d}:*`,
          `http://${d}`,
          `http://${d}:*`,
        ];
      }
      return [`https://${d}`, `https://*.${d}`, `http://${d}`, `http://*.${d}`];
    });
    res.setHeader(
      "Content-Security-Policy",
      `frame-ancestors 'self' ${frameSrcList.join(" ")}`.trim(),
    );
  }

  const host = req.get("host") || `localhost:${PORT}`;
  const baseUrl = `//${host}/`;

  const hashParams = {
    sid: session.token,
    engine: "rgs/engine",
    freerounds: "rgs/freerounds.js",
    history: "rgs/history.js",
    batch: "rgs/batchengine.js",
    baseUrl: baseUrl,
    updateBalanceInterval: 30000,
    betMultipliers: [
      90, 180, 270, 450, 900, 1350, 2700, 4500, 9000, 18000, 27000, 45000,
      67500, 90000,
    ],
    defaultCoinIndex: 0,
    initialBetMultiplierIndex: 0,
    denom: 0.01,
    historyClient: true,
    buyoutcomes: false,
    allowOutcomeBuy: false,
    allowBatching: true,
    allowJackpot: false,
    jackpot: false,
    gamble: true,
    gameId: Number(game.eventId) || 4,
    gid: Number(game.eventId) || 4,
    minimumSpinningTime: 0.25,
    rtp: ["96.06"],
    rtpdc: "",
    rtpbb: "",
    tt: { tt_wallet_token: "", tt_wallet_game_id: "" },
  };

  const queryParams = {
    moneyFormat: `#,##0.#0 ${currency}`,
    mode: "real",
    allowFullscreen: "true",
    locale: locale,
    languageURL: `/game/${game.slug}/assets/locales/`,
    jurisdictionID: "0",
  };

  const queryString = Object.keys(queryParams)
    .map(
      (key) =>
        encodeURIComponent(key) + "=" + encodeURIComponent(queryParams[key]),
    )
    .join("&");

  const targetSlug = game.slug;
  const specificPath = path.join(
    __dirname,
    `../games/${targetSlug}/index.html`,
  );
  const activeSlug = fs.existsSync(specificPath)
    ? targetSlug
    : "pg-the-legend-of-pirates";

  const frameSrc = `/game/${activeSlug}/index.html?in_embed=1&${queryString}#${encodeURI(JSON.stringify(hashParams))}`;

  return res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
  <title>${game.name}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: 100vw; height: 100vh; overflow: hidden; background: #000; }
    iframe { width: 100vw; height: 100vh; border: none; display: block; }
  </style>
</head>
<body>
  <iframe id="nexoGameFrame" src="${frameSrc}" allow="autoplay; fullscreen" allowfullscreen="true"></iframe>
  <script>
    // B2B postMessage Bridge: Real-time events & wallet sync with Parent Operator Website
    const __nexoToken = ${JSON.stringify(session.token)};
    const __nexoUserId = ${JSON.stringify(session.userId)};
    const __nexoGameId = ${JSON.stringify(String(game.eventId))};
    const __nexoGameName = ${JSON.stringify(game.name)};
    let __lastBalance = ${JSON.stringify(session.balance / 100)};
    let __lastRoundId = ${JSON.stringify(session.roundId)};

    function emitToParent(type, payload) {
      try {
        window.parent.postMessage({ type: type, payload: payload }, "*");
      } catch (e) {}
    }

    window.addEventListener("load", function() {
      emitToParent("NEXO_GAME_READY", {
        gameId: __nexoGameId,
        gameName: __nexoGameName,
        token: __nexoToken,
        userId: __nexoUserId,
        balance: __lastBalance,
        currency: ${JSON.stringify(session.currency)}
      });

      // Start status polling after initial game load so assets never starve
      setTimeout(function() {
        setInterval(async function() {
          try {
            const res = await fetch("/api/v1/player/status?token=" + encodeURIComponent(__nexoToken));
            if (!res.ok) return;
            const data = await res.json();
            if (data.status !== "success") return;

            if (data.roundId !== __lastRoundId) {
              __lastRoundId = data.roundId;
              emitToParent("NEXO_ROUND_RESULT", {
                gameId: __nexoGameId,
                token: data.token,
                userId: data.userId,
                roundId: data.roundId,
                type: data.lastRoundType,
                bet: data.lastBet,
                win: data.lastWin,
                balance: data.balance,
                currency: data.currency
              });
            }

            if (data.balance !== __lastBalance) {
              __lastBalance = data.balance;
              emitToParent("NEXO_BALANCE_UPDATE", {
                token: data.token,
                userId: data.userId,
                balance: data.balance,
                currency: data.currency,
                roundId: data.roundId
              });
            }
          } catch (e) {}
        }, 2500);
      }, 2000);
    });

    window.addEventListener("message", function(e) {
      if (!e.data || !e.data.type) return;
      if (e.data.type === "GET_BALANCE" || e.data.type === "REFRESH_BALANCE") {
        fetch("/api/v1/player/status?token=" + encodeURIComponent(__nexoToken))
          .then(r => r.json())
          .then(data => {
            emitToParent("BALANCE_RESULT", data);
            emitToParent("NEXO_BALANCE_UPDATE", data);
          }).catch(() => {});
      }
    });
  </script>
</body>
</html>`);
});

// 7. Slots Catalog API
app.get("/api/slots", (req, res) => {
  res.json({
    total: slotsCatalog.length,
    games: slotsCatalog,
  });
});

// 8. Full Modern 142+ Slots Lobby UI
app.get("/", (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>NexoRNG Master | 142+ Standalone Slot Engine</title>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; font-family: 'Outfit', sans-serif; }
    body { background: #070b14; color: #fff; min-height: 100vh; display: flex; flex-direction: column; overflow-x: hidden; }
    header { background: rgba(15, 23, 42, 0.85); backdrop-filter: blur(12px); position: sticky; top: 0; z-index: 100; padding: 14px 28px; display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.08); }
    .brand { display: flex; align-items: center; gap: 12px; font-size: 20px; font-weight: 800; letter-spacing: 0.5px; }
    .brand-icon { width: 38px; height: 38px; background: linear-gradient(135deg, #f59e0b, #ef4444); border-radius: 10px; display: flex; align-items: center; justify-content: center; font-size: 20px; box-shadow: 0 4px 15px rgba(245, 158, 11, 0.4); }
    .header-right { display: flex; align-items: center; gap: 16px; }
    .balance-pill { background: #131d31; border: 1px solid #1e293b; padding: 8px 16px; border-radius: 20px; display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px; }
    .balance-pill span { color: #10b981; font-weight: 800; }
    .status-badge { background: rgba(16, 185, 129, 0.15); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.3); padding: 6px 14px; border-radius: 20px; font-size: 12px; font-weight: 700; letter-spacing: 0.5px; }
    .hero { background: linear-gradient(180deg, rgba(30, 41, 59, 0.6) 0%, rgba(7, 11, 20, 0) 100%); padding: 35px 28px 20px; max-width: 1400px; margin: 0 auto; width: 100%; }
    .hero-title { font-size: 32px; font-weight: 800; margin-bottom: 8px; background: linear-gradient(90deg, #fff, #94a3b8); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
    .hero-subtitle { color: #94a3b8; font-size: 15px; margin-bottom: 25px; }
    .controls { display: flex; flex-wrap: wrap; gap: 16px; justify-content: space-between; align-items: center; margin-bottom: 25px; }
    .search-box { position: relative; flex: 1; max-width: 400px; min-width: 260px; }
    .search-box input { width: 100%; background: #131d31; border: 1px solid #1e293b; color: #fff; padding: 12px 18px 12px 42px; border-radius: 12px; font-size: 14px; outline: none; transition: all 0.2s; }
    .search-box input:focus { border-color: #f59e0b; box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.2); }
    .search-icon { position: absolute; left: 14px; top: 50%; transform: translateY(-50%); color: #64748b; font-size: 16px; }
    .filter-chips { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px; }
    .chip { background: #131d31; border: 1px solid #1e293b; color: #94a3b8; padding: 8px 16px; border-radius: 10px; font-size: 13px; font-weight: 600; cursor: pointer; transition: all 0.2s; white-space: nowrap; }
    .chip.active, .chip:hover { background: #f59e0b; color: #000; border-color: #f59e0b; font-weight: 700; }
    .container { max-width: 1400px; margin: 0 auto; padding: 0 28px 50px; width: 100%; flex: 1; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 18px; }
    @media (min-width: 768px) { .grid { grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 22px; } }
    .card { background: #111a2e; border-radius: 14px; overflow: hidden; border: 1px solid rgba(255,255,255,0.06); text-decoration: none; color: inherit; display: flex; flex-direction: column; transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1); position: relative; }
    .card:hover { transform: translateY(-6px) scale(1.02); border-color: #f59e0b; box-shadow: 0 16px 32px rgba(0, 0, 0, 0.6), 0 0 20px rgba(245, 158, 11, 0.25); z-index: 2; }
    .card-thumb { width: 100%; aspect-ratio: 1; background: #1e293b; position: relative; overflow: hidden; }
    .card-thumb img { width: 100%; height: 100%; object-fit: cover; transition: transform 0.4s ease; }
    .card:hover .card-thumb img { transform: scale(1.08); }
    .play-overlay { position: absolute; inset: 0; background: rgba(0,0,0,0.65); backdrop-filter: blur(2px); display: flex; align-items: center; justify-content: center; opacity: 0; transition: opacity 0.25s ease; }
    .card:hover .play-overlay { opacity: 1; }
    .play-circle { width: 52px; height: 52px; background: linear-gradient(135deg, #f59e0b, #d97706); border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 15px rgba(245, 158, 11, 0.5); transform: scale(0.85); transition: transform 0.25s ease; color: #000; font-size: 22px; }
    .card:hover .play-circle { transform: scale(1); }
    .card-info { padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; background: #0d1526; }
    .card-title { font-size: 14px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .card-meta { display: flex; justify-content: space-between; font-size: 11px; color: #64748b; font-weight: 600; }
    .badge-provider { position: absolute; top: 10px; right: 10px; background: rgba(0,0,0,0.75); backdrop-filter: blur(4px); padding: 3px 8px; border-radius: 6px; font-size: 10px; font-weight: 700; color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.4); }
    footer { border-top: 1px solid rgba(255,255,255,0.06); padding: 20px 28px; text-align: center; color: #64748b; font-size: 13px; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="brand-icon">🎰</div>
      <div>
        <span>NexoRNG Master</span>
        <div style="font-size: 11px; color: #94a3b8; font-weight: 500;">Standalone Slot Engine</div>
      </div>
    </div>
    <div class="header-right">
      <a href="/docs" target="_blank" style="background: #1e293b; color: #f59e0b; border: 1px solid rgba(245,158,11,0.35); padding: 7px 14px; border-radius: 20px; text-decoration: none; font-size: 13px; font-weight: 700; display: flex; align-items: center; gap: 6px;">📘 API Docs</a>
      <a href="/provider" target="_blank" style="background: linear-gradient(135deg, #10b981, #059669); color: #fff; padding: 7px 16px; border-radius: 20px; text-decoration: none; font-size: 13px; font-weight: 700; display: flex; align-items: center; gap: 6px; box-shadow: 0 2px 10px rgba(16,185,129,0.3); transition: transform 0.2s;">⚡ B2B iFrame & API Portal</a>
      <div class="balance-pill">Wallet: <span id="balanceDisplay">₹1,000.00</span></div>
      <div class="status-badge">● LOCAL RGS ACTIVE</div>
    </div>
  </header>

  <div class="hero">
    <h1 class="hero-title">142+ Full Standalone Slots</h1>
    <p class="hero-subtitle">100% Zero-Upstream Dependency • Local Pixi.js & Spine WebGL Engine • Autonomous RNG Payouts</p>

    <div class="controls">
      <div class="search-box">
        <span class="search-icon">🔍</span>
        <input type="text" id="searchInput" placeholder="Search 142+ games (e.g. Pirates, Gladiator, Dragon)..." oninput="filterGames()">
      </div>
      <div class="filter-chips">
        <button class="chip active" onclick="setFilter('all', this)">All (142)</button>
        <button class="chip" onclick="setFilter('PLATIN', this)">Platin Games</button>
        <button class="chip" onclick="setFilter('7rings', this)">7Rings</button>
        <button class="chip" onclick="setFilter('iconix', this)">Iconix</button>
      </div>
    </div>
  </div>

  <div class="container">
    <div class="grid" id="gamesGrid">
      ${slotsCatalog
        .map((g) => {
          const ext = g.thumbnailUrl.endsWith(".gif") ? ".gif" : ".jpg";
          const localImg = `/cards/${g.slug}${ext}`;
          return `
        <a href="/play/${g.eventId}" class="card" data-slug="${g.slug}" data-name="${g.name.toLowerCase()}" data-group="${g.group.toLowerCase()}">
          <div class="card-thumb">
            <span class="badge-provider">${g.group ? g.group.toUpperCase() : "SLOTS"}</span>
            <img src="${localImg}" alt="${g.name}" loading="lazy" onerror="this.src='${g.thumbnailUrl}'">
            <div class="play-overlay">
              <div class="play-circle">▶</div>
            </div>
          </div>
          <div class="card-info">
            <div class="card-title">${g.name}</div>
            <div class="card-meta">
              <span>${g.reels} Reels</span>
              <span style="color:#10b981;">RTP: 96.06%</span>
            </div>
          </div>
        </a>
        `;
        })
        .join("")}
    </div>
  </div>

  <footer>
    NexoRNG Master Slot Engine • 142 Standalone WebGL Games • Local VPS Ready
  </footer>

  <script>
    let currentFilter = 'all';

    function filterGames() {
      const query = document.getElementById('searchInput').value.toLowerCase().trim();
      const cards = document.querySelectorAll('.card');

      cards.forEach(c => {
        const name = c.getAttribute('data-name');
        const group = c.getAttribute('data-group');
        const matchesQuery = !query || name.includes(query);
        const matchesFilter = currentFilter === 'all' || group.includes(currentFilter.toLowerCase());

        if (matchesQuery && matchesFilter) {
          c.style.display = 'flex';
        } else {
          c.style.display = 'none';
        }
      });
    }

    function setFilter(cat, btn) {
      currentFilter = cat;
      document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      filterGames();
    }

    // Hover/Touch smart prefetch so clicking any table opens it immediately
    const prefetched = new Set();
    function prefetchGame(slug) {
      if (!slug || prefetched.has(slug)) return;
      prefetched.add(slug);
      fetch('/game/' + slug + '/index.html', { priority: 'low' }).catch(() => {});
    }
    document.querySelectorAll('.card').forEach(card => {
      const slug = card.getAttribute('data-slug');
      card.addEventListener('mouseenter', () => prefetchGame(slug), { passive: true });
      card.addEventListener('touchstart', () => prefetchGame(slug), { passive: true });
    });
  </script>
</body>
</html>
  `);
});

app.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(
    `🚀 NexoRNG 142+ Slots Engine running on http://localhost:${PORT}`,
  );
  console.log(`🎰 Standalone Lobby: http://localhost:${PORT}/`);
  console.log(`🛡️ Universal RGS Engine: http://localhost:${PORT}/rgs/engine`);
  console.log(`=======================================================`);
});
