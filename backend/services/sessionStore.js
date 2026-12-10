/**
 * B2B Operator Session & Wallet Store
 * Manages player tokens, balances, webhooks, and round states
 */

const crypto = require("crypto");

class SessionStore {
  constructor() {
    this.sessions = new Map();
  }

  createSession(options = {}) {
    const token = options.token || "sess_" + crypto.randomBytes(16).toString("hex");
    const balanceInPaise = options.balance !== undefined 
      ? Math.round(Number(options.balance) * 100) 
      : 100000; // default 1,000 INR

    const session = {
      sid: token,
      token: token,
      operatorId: options.operatorId || "direct",
      userId: options.userId || "guest_" + Date.now().toString(36),
      userName: options.userName || "Player",
      gid: String(options.gameId || options.gid || "4"),
      balance: balanceInPaise,
      currency: options.currency || "INR",
      walletMode: options.walletMode || (options.callbackUrl ? "seamless" : "transfer"),
      callbackUrl: options.callbackUrl || null,
      secretKey: options.secretKey || null,
      returnUrl: options.returnUrl || null,
      roundId: "R" + Date.now().toString(36),
      lastBet: 0,
      lastWin: 0,
      lastRoundType: null,
      createdAt: Date.now(),
      lastActive: Date.now()
    };

    this.sessions.set(token, session);
    return session;
  }

  getOrCreateSession(sid, gid, options = {}) {
    if (!sid) sid = "default-session";
    if (!this.sessions.has(sid)) {
      const balance = options.balance !== undefined ? options.balance : 1000;
      return this.createSession({
        token: sid,
        gameId: gid,
        balance: balance,
        ...options
      });
    }

    const session = this.sessions.get(sid);
    if (gid) session.gid = String(gid);
    if (options.callbackUrl) session.callbackUrl = options.callbackUrl;
    if (options.walletMode) session.walletMode = options.walletMode;
    if (options.secretKey) session.secretKey = options.secretKey;
    if (options.returnUrl) session.returnUrl = options.returnUrl;
    session.lastActive = Date.now();
    return session;
  }

  getSession(sid) {
    return this.sessions.get(sid) || null;
  }

  updateBalance(sid, amountInRupees) {
    const session = this.getSession(sid);
    if (!session) return null;
    session.balance = Math.round(Number(amountInRupees) * 100);
    return session.balance / 100;
  }
}

module.exports = new SessionStore();
