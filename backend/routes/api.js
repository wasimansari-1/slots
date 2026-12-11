const express = require("express");
const router = express.Router();
const slotsCatalog = require("../config/slotsCatalog");
const sessionStore = require("../services/sessionStore");
const webhookService = require("../services/webhookService");
const operatorService = require("../services/operatorService");
const whitelistService = require("../services/whitelistService");

const ADMIN_KEY = process.env.ADMIN_MASTER_KEY || "nexo_admin_master_2026";

/**
 * 1. GET /api/v1/games
 * Returns complete list of all 142 games for the operator to display
 */
router.get("/games", (req, res) => {
  const host = req.get("host") || "localhost:5055";
  const protocol = req.protocol || "http";
  const baseUrl = `${protocol}://${host}`;

  const games = slotsCatalog.map((g) => ({
    gameId: g.eventId,
    name: g.name,
    slug: g.slug,
    cleanSlug: g.cleanSlug,
    reels: g.reels,
    paylines: g.paylines,
    rtp: g.rtp,
    thumbnailUrl: `${baseUrl}/cards/${g.slug}.jpg`,
    launchUrlTemplate: `${baseUrl}/embed/${g.eventId}?token={TOKEN}&balance={BALANCE}&userId={USER_ID}`,
    iframeTemplate: `<iframe src="${baseUrl}/embed/${g.eventId}?token={TOKEN}&balance={BALANCE}&userId={USER_ID}" width="100%" height="100%" frameborder="0" allow="autoplay; fullscreen" allowfullscreen></iframe>`,
  }));

  return res.json({
    status: "success",
    total: games.length,
    games: games,
  });
});

/**
 * 2. POST /api/v1/game/launch
 * Operator calls this to launch a game session for their player
 */
router.post("/game/launch", async (req, res) => {
  const {
    operatorId = "default_operator",
    apiKey = null,
    gameId = "4",
    userId,
    userName = "Player",
    balance = 1000,
    currency = "INR",
    walletMode = null,
    callbackUrl = null,
    secretKey = null,
    returnUrl = null,
    locale = "en-EN",
    hideNav = true,
    domain = null,
  } = req.body;

  // Enforce Master Whitelist if domain or callbackUrl is provided
  const checkDomain =
    domain ||
    (callbackUrl ? whitelistService.extractHostFromHeader(callbackUrl) : "");
  if (checkDomain) {
    const wlCheck = whitelistService.isAllowed(
      checkDomain,
      req.get("host") || "",
    );
    if (!wlCheck.allowed) {
      return res.status(403).json({
        status: "error",
        code: "DOMAIN_NOT_WHITELISTED",
        message: wlCheck.reason,
      });
    }
  }

  const providedKey = req.get("x-api-key") || req.get("X-Api-Key") || apiKey;
  const authCheck = operatorService.verifyApiKey(operatorId, providedKey);
  if (!authCheck.ok) {
    return res.status(401).json({
      status: "error",
      code: "UNAUTHORIZED_OPERATOR",
      message: authCheck.reason,
    });
  }

  if (!userId) {
    return res.status(400).json({
      status: "error",
      message: "userId is required to launch game session",
    });
  }

  // Find game
  const game =
    slotsCatalog.find(
      (g) =>
        String(g.eventId) === String(gameId) ||
        g.slug === gameId ||
        g.cleanSlug === gameId,
    ) || slotsCatalog[0];

  const resolvedWalletMode =
    walletMode || (callbackUrl ? "seamless" : "transfer");
  const resolvedSecret = authCheck.operator?.secretKey || secretKey;

  // Create session
  const session = sessionStore.createSession({
    operatorId,
    userId,
    userName,
    gameId: game.eventId,
    balance: Number(balance) || 1000,
    currency,
    walletMode: resolvedWalletMode,
    callbackUrl,
    secretKey: resolvedSecret,
    returnUrl,
  });

  // In seamless mode with callbackUrl, fetch authoritative initial balance from operator
  if (resolvedWalletMode === "seamless" && callbackUrl) {
    await webhookService.syncBalanceFromOperator(session);
  }

  const host = req.get("host") || "localhost:5055";
  const protocol = req.protocol || "http";
  const baseUrl = `${protocol}://${host}`;

  const navParam = hideNav ? "&hideNav=true" : "";
  const launchUrl = `${baseUrl}/embed/${game.eventId}?token=${session.token}&currency=${encodeURIComponent(currency)}&userId=${encodeURIComponent(userId)}&walletMode=${encodeURIComponent(resolvedWalletMode)}&locale=${encodeURIComponent(locale)}${navParam}`;
  const iframeCode = `<iframe src="${launchUrl}" width="100%" height="100%" frameborder="0" allow="autoplay; fullscreen" allowfullscreen style="border:none;width:100%;height:100%;min-height:600px;"></iframe>`;

  return res.json({
    status: "success",
    token: session.token,
    launchUrl: launchUrl,
    iframeCode: iframeCode,
    game: {
      id: game.eventId,
      name: game.name,
      slug: game.slug,
      reels: game.reels,
      paylines: game.paylines,
    },
    player: {
      userId: userId,
      userName: userName,
      balance: session.balance / 100,
      currency: currency,
    },
  });
});

/**
 * 3. GET /api/v1/player/balance?token=...
 * Check real-time wallet balance of an active player
 */
router.get("/player/balance", (req, res) => {
  const token = req.query.token;
  if (!token) {
    return res
      .status(400)
      .json({ status: "error", message: "token is required" });
  }

  const session = sessionStore.getSession(token);
  if (!session) {
    return res
      .status(404)
      .json({ status: "error", message: "Session not found or expired" });
  }

  return res.json({
    status: "success",
    token: session.token,
    userId: session.userId,
    balance: session.balance / 100,
    currency: session.currency,
  });
});

/**
 * 4. POST /api/v1/player/balance
 * Deposit or withdraw / set balance (Protected: requires valid Operator X-Api-Key or X-Admin-Key)
 */
router.post("/player/balance", (req, res) => {
  const { token, amount, action = "set" } = req.body;
  if (!token || amount === undefined) {
    return res
      .status(400)
      .json({ status: "error", message: "token and amount are required" });
  }

  const session = sessionStore.getSession(token);
  if (!session) {
    return res
      .status(404)
      .json({ status: "error", message: "Session not found" });
  }

  const providedAdmin = req.get("x-admin-key") || req.get("X-Admin-Key");
  const providedApi = req.get("x-api-key") || req.get("X-Api-Key");
  const op = operatorService.getOperator(session.operatorId);
  const isAuthorized =
    (providedAdmin && providedAdmin === ADMIN_KEY) ||
    (op && providedApi === op.apiKey);
  if (!isAuthorized) {
    return res.status(401).json({
      status: "error",
      code: "UNAUTHORIZED",
      message: "Valid X-Api-Key or X-Admin-Key required to modify balance",
    });
  }

  const amt = Number(amount);
  if (action === "deposit") {
    session.balance += Math.round(amt * 100);
  } else if (action === "withdraw") {
    session.balance = Math.max(0, session.balance - Math.round(amt * 100));
  } else {
    session.balance = Math.round(amt * 100);
  }

  return res.json({
    status: "success",
    token: session.token,
    userId: session.userId,
    newBalance: session.balance / 100,
    currency: session.currency,
  });
});

/**
 * 5. GET /api/v1/player/status?token=...
 * Real-time status (balance + latest roundId/bet/win) for B2B postMessage bridge & polling
 */
router.get("/player/status", (req, res) => {
  const token = req.query.token;
  if (!token) {
    return res
      .status(400)
      .json({ status: "error", message: "token is required" });
  }
  const session = sessionStore.getSession(token);
  if (!session) {
    return res
      .status(404)
      .json({ status: "error", message: "Session not found" });
  }
  return res.json({
    status: "success",
    token: session.token,
    operatorId: session.operatorId,
    userId: session.userId,
    walletMode: session.walletMode,
    balance: session.balance / 100,
    currency: session.currency,
    roundId: session.roundId,
    lastBet: (session.lastBet || 0) / 100,
    lastWin: (session.lastWin || 0) / 100,
    lastRoundType: session.lastRoundType,
  });
});

/**
 * 6. GET /api/v1/rounds & GET /api/v1/round/:roundId
 * Round declaration & audit history for operators
 */
router.get("/rounds", (req, res) => {
  const { operatorId, userId, token, limit } = req.query;
  const rounds = webhookService.getRounds({
    operatorId,
    userId,
    token,
    limit: limit ? Number(limit) : 50,
  });
  return res.json({ status: "success", total: rounds.length, rounds });
});

router.get("/round/:roundId", (req, res) => {
  const round = webhookService.getRound(req.params.roundId);
  if (!round) {
    return res
      .status(404)
      .json({ status: "error", message: "Round not found" });
  }
  return res.json({ status: "success", round });
});

/**
 * 7. GET /api/v1/webhooks/logs
 * Inspect outgoing webhook callback logs
 */
router.get("/webhooks/logs", (req, res) => {
  return res.json({
    status: "success",
    logs: webhookService.getCallbackLogs(30),
  });
});

/**
 * 8. POST /api/v1/demo/client-callback
 * Built-in Demo Client Wallet Server for testing Seamless Wallet callbacks locally
 */
router.post("/demo/client-callback", (req, res) => {
  return res.json(webhookService.handleDemoCallback(req.body));
});

/**
 * 9. Admin Operator Management (Create client API keys, secretKeys & allowedDomains)
 * Protected by X-Admin-Key header
 */
router.get("/admin/operators", (req, res) => {
  const providedAdmin = req.get("x-admin-key") || req.get("X-Admin-Key");
  if (providedAdmin !== ADMIN_KEY) {
    return res
      .status(401)
      .json({ status: "error", message: "Invalid X-Admin-Key" });
  }
  return res.json({
    status: "success",
    operators: operatorService.listOperators(),
  });
});

router.post("/admin/operators", (req, res) => {
  const providedAdmin = req.get("x-admin-key") || req.get("X-Admin-Key");
  if (providedAdmin !== ADMIN_KEY) {
    return res
      .status(401)
      .json({ status: "error", message: "Invalid X-Admin-Key" });
  }
  try {
    const op = operatorService.createOrUpdateOperator(req.body || {});
    return res.json({ status: "success", operator: op });
  } catch (e) {
    return res.status(400).json({ status: "error", message: e.message });
  }
});

module.exports = router;
