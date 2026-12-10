/**
 * B2B Webhook, Seamless Wallet & Round Declaration Audit Service
 * Handles real-time operator callbacks, HMAC signing, balance sync, and round history.
 */

const crypto = require("crypto");

class WebhookService {
  constructor() {
    this.rounds = new Map(); // roundId -> round declaration record
    this.recentRoundIds = []; // capped list of latest 500 roundIds
    this.callbackLogs = []; // latest 100 webhook logs for /provider debugging
    this.demoWallets = new Map(); // userId -> balance in rupees
  }

  handleDemoCallback(payload) {
    const { event, userId = "demo_player", bet = 0, win = 0, roundId = null } = payload || {};
    if (!this.demoWallets.has(userId)) {
      this.demoWallets.set(userId, 2500);
    }
    let bal = this.demoWallets.get(userId);
    if (event === "GET_BALANCE") {
      return { status: "success", userId, balance: Number(bal.toFixed(2)) };
    }
    if (bal < Number(bet)) {
      return {
        status: "error",
        insufficientFunds: true,
        message: "Insufficient funds on client wallet",
        balance: Number(bal.toFixed(2))
      };
    }
    bal = Math.max(0, bal - Number(bet) + Number(win));
    this.demoWallets.set(userId, bal);
    return {
      status: "success",
      userId,
      balance: Number(bal.toFixed(2)),
      processedRound: roundId
    };
  }

  signPayload(payload, secretKey) {
    if (!secretKey) return "unsigned";
    return crypto
      .createHmac("sha256", String(secretKey))
      .update(JSON.stringify(payload))
      .digest("hex");
  }

  recordRound(record) {
    const entry = {
      roundId: record.roundId,
      operatorId: record.operatorId || "direct",
      userId: record.userId,
      token: record.token,
      gameId: String(record.gameId),
      type: record.type || "SPIN",
      bet: Number(record.bet || 0),
      win: Number(record.win || 0),
      netAmount: Number(((record.win || 0) - (record.bet || 0)).toFixed(2)),
      balanceBefore: Number(record.balanceBefore || 0),
      balanceAfter: Number(record.balanceAfter || 0),
      currency: record.currency || "INR",
      details: record.details || {},
      timestamp: new Date().toISOString()
    };

    this.rounds.set(entry.roundId, entry);
    this.recentRoundIds.unshift(entry.roundId);
    if (this.recentRoundIds.length > 500) {
      const oldest = this.recentRoundIds.pop();
      this.rounds.delete(oldest);
    }
    return entry;
  }

  getRound(roundId) {
    return this.rounds.get(roundId) || null;
  }

  getRounds({ operatorId, userId, token, limit = 50 } = {}) {
    const list = [];
    for (const rid of this.recentRoundIds) {
      const r = this.rounds.get(rid);
      if (!r) continue;
      if (operatorId && r.operatorId !== operatorId) continue;
      if (userId && r.userId !== userId) continue;
      if (token && r.token !== token) continue;
      list.push(r);
      if (list.length >= limit) break;
    }
    return list;
  }

  logCallback(entry) {
    this.callbackLogs.unshift({
      ...entry,
      timestamp: new Date().toISOString()
    });
    if (this.callbackLogs.length > 100) {
      this.callbackLogs.length = 100;
    }
  }

  getCallbackLogs(limit = 30) {
    return this.callbackLogs.slice(0, limit);
  }

  /**
   * Fetch authoritative player balance from operator's callbackUrl (Seamless Wallet)
   */
  async syncBalanceFromOperator(session) {
    if (!session || !session.callbackUrl) return null;

    const payload = {
      event: "GET_BALANCE",
      operatorId: session.operatorId,
      userId: session.userId,
      token: session.token,
      gameId: session.gid,
      currency: session.currency || "INR",
      timestamp: new Date().toISOString()
    };

    const signature = this.signPayload(payload, session.secretKey);
    if (String(session.callbackUrl).endsWith("/api/v1/demo/client-callback")) {
      const data = this.handleDemoCallback(payload);
      session.balance = Math.max(0, Math.round(data.balance * 100));
      this.logCallback({ event: "GET_BALANCE", url: session.callbackUrl, status: 200, ok: true, balance: data.balance });
      return session.balance;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);

    try {
      const res = await fetch(session.callbackUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Nexo-Signature": signature
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      clearTimeout(timer);

      if (!res.ok) return null;
      const data = await res.json();
      if (data && typeof data.balance === "number" && !isNaN(data.balance)) {
        session.balance = Math.max(0, Math.round(data.balance * 100));
        this.logCallback({
          event: "GET_BALANCE",
          url: session.callbackUrl,
          status: res.status,
          ok: true,
          balance: data.balance
        });
        return session.balance;
      }
    } catch (err) {
      clearTimeout(timer);
      this.logCallback({
        event: "GET_BALANCE",
        url: session.callbackUrl,
        ok: false,
        error: err.message
      });
    }
    return null;
  }

  /**
   * Dispatch spin/scratch/gamble/batch transaction to operator callbackUrl.
   * In seamless mode, awaits response and respects { status: 'error' } or { balance }.
   */
  async dispatchTransaction(session, txPayload) {
    if (!session || !session.callbackUrl) return { ok: true };

    const payload = {
      ...txPayload,
      operatorId: session.operatorId,
      userId: session.userId,
      token: session.token,
      currency: session.currency || "INR",
      timestamp: new Date().toISOString()
    };

    const signature = this.signPayload(payload, session.secretKey);
    const isSeamless = session.walletMode === "seamless";

    if (String(session.callbackUrl).endsWith("/api/v1/demo/client-callback")) {
      const data = this.handleDemoCallback(payload);
      const ok = data.status !== "error" && !data.insufficientFunds;
      this.logCallback({
        event: payload.event,
        url: session.callbackUrl,
        status: 200,
        ok,
        roundId: payload.roundId,
        bet: payload.bet,
        win: payload.win,
        responseBalance: data.balance
      });
      if (!ok) {
        return { ok: false, error: data.message, insufficientFunds: Boolean(data.insufficientFunds) };
      }
      session.balance = Math.max(0, Math.round(data.balance * 100));
      return { ok: true, data };
    }

    const doFetch = async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      try {
        const res = await fetch(session.callbackUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Nexo-Signature": signature
          },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        clearTimeout(timer);
        const data = await res.json().catch(() => ({}));

        this.logCallback({
          event: payload.event,
          url: session.callbackUrl,
          status: res.status,
          ok: res.ok && data.status !== "error",
          roundId: payload.roundId,
          bet: payload.bet,
          win: payload.win,
          responseBalance: data.balance
        });

        if (!res.ok || data.status === "error" || data.insufficientFunds === true || data.allow === false) {
          return {
            ok: false,
            error: data.message || "Operator rejected transaction",
            insufficientFunds: Boolean(data.insufficientFunds)
          };
        }

        if (typeof data.balance === "number" && !isNaN(data.balance)) {
          session.balance = Math.max(0, Math.round(data.balance * 100));
        }
        return { ok: true, data };
      } catch (err) {
        clearTimeout(timer);
        this.logCallback({
          event: payload.event,
          url: session.callbackUrl,
          ok: false,
          roundId: payload.roundId,
          error: err.message
        });
        return { ok: !isSeamless, error: err.message };
      }
    };

    if (isSeamless) {
      return await doFetch();
    } else {
      doFetch().catch(() => {});
      return { ok: true };
    }
  }
}

module.exports = new WebhookService();
