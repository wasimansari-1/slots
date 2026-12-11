/**
 * B2B Operator Registry & Security Service
 * Manages client API keys, HMAC secret keys, allowed iframe domains, and strict anti-bypass checks.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const STORE_PATH = path.join(__dirname, "../config/operators.json");

class OperatorService {
  constructor() {
    this.operators = new Map();
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(STORE_PATH)) {
        const raw = JSON.parse(fs.readFileSync(STORE_PATH, "utf-8"));
        for (const op of raw) {
          this.operators.set(op.operatorId, op);
        }
      }
    } catch (e) {
      console.error("[OperatorService] Failed to load operators.json:", e.message);
    }

    // Ensure built-in demo operator exists for /provider testing
    if (!this.operators.has("demo_operator")) {
      this.operators.set("demo_operator", {
        operatorId: "demo_operator",
        name: "Demo Test Operator",
        apiKey: "nexo_demo_key_public",
        secretKey: "nexo_demo_secret_key",
        allowedDomains: ["*"],
        strictMode: false,
        active: true,
        createdAt: new Date().toISOString()
      });
      this.save();
    }
  }

  save() {
    try {
      fs.writeFileSync(STORE_PATH, JSON.stringify(Array.from(this.operators.values()), null, 2));
    } catch (e) {
      console.error("[OperatorService] Failed to save operators.json:", e.message);
    }
  }

  createOrUpdateOperator({ operatorId, name, allowedDomains, strictMode = true }) {
    const id = String(operatorId || "").trim();
    if (!id) throw new Error("operatorId is required");

    const existing = this.operators.get(id);
    const op = {
      operatorId: id,
      name: name || existing?.name || id,
      apiKey: existing?.apiKey || "nexo_live_" + crypto.randomBytes(16).toString("hex"),
      secretKey: existing?.secretKey || "nexo_sec_" + crypto.randomBytes(24).toString("hex"),
      allowedDomains: Array.isArray(allowedDomains) && allowedDomains.length > 0
        ? allowedDomains
        : (existing?.allowedDomains || ["*"]),
      strictMode: strictMode !== undefined ? Boolean(strictMode) : (existing?.strictMode ?? true),
      active: true,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    this.operators.set(id, op);
    this.save();
    return op;
  }

  getOperator(operatorId) {
    return this.operators.get(operatorId) || null;
  }

  listOperators() {
    return Array.from(this.operators.values()).map(o => ({
      operatorId: o.operatorId,
      name: o.name,
      apiKey: o.apiKey,
      allowedDomains: o.allowedDomains,
      strictMode: o.strictMode,
      active: o.active,
      createdAt: o.createdAt
    }));
  }

  verifyApiKey(operatorId, providedKey) {
    const op = this.operators.get(operatorId);
    if (!op) {
      // If STRICT_B2B_AUTH=true, reject unknown operators
      if (process.env.STRICT_B2B_AUTH === "true") {
        return { ok: false, reason: "Unknown operatorId" };
      }
      return { ok: true, operator: null };
    }
    if (!op.active) return { ok: false, reason: "Operator disabled" };
    if (op.strictMode && op.apiKey !== providedKey) {
      return { ok: false, reason: "Invalid X-Api-Key" };
    }
    return { ok: true, operator: op };
  }
}

module.exports = new OperatorService();
