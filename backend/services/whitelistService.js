/**
 * Master Domain Whitelist Service (JSON Database)
 * Persists whitelisted/blocked domains in backend/config/whitelist.json
 */

const fs = require("fs");
const path = require("path");

const DB_PATH = path.join(__dirname, "../config/whitelist.json");

class WhitelistService {
  constructor() {
    this.data = {
      whitelistEnabled: true,
      blockDirectNewTab: false,
      domains: [] // { domain, clientName, status: "live" | "blocked", createdAt, updatedAt }
    };
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(DB_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(DB_PATH, "utf-8"));
        this.data = {
          whitelistEnabled: parsed.whitelistEnabled !== undefined ? Boolean(parsed.whitelistEnabled) : true,
          blockDirectNewTab: parsed.blockDirectNewTab !== undefined ? Boolean(parsed.blockDirectNewTab) : false,
          domains: Array.isArray(parsed.domains) ? parsed.domains : []
        };
      } else {
        this.save();
      }
    } catch (e) {
      console.error("[WhitelistService] Load error:", e.message);
    }
  }

  save() {
    try {
      fs.writeFileSync(DB_PATH, JSON.stringify(this.data, null, 2));
    } catch (e) {
      console.error("[WhitelistService] Save error:", e.message);
    }
  }

  normalizeDomain(input) {
    if (!input) return "";
    let d = String(input).trim().toLowerCase();
    d = d.replace(/^https?:\/\//, "");
    d = d.split("/")[0];
    d = d.split(":")[0];
    d = d.replace(/^www\./, "");
    return d;
  }

  extractHostFromHeader(headerVal) {
    if (!headerVal) return "";
    try {
      const u = new URL(headerVal);
      return u.hostname.toLowerCase().replace(/^www\./, "");
    } catch (e) {
      return this.normalizeDomain(headerVal);
    }
  }

  getAll() {
    return this.data;
  }

  updateSettings({ whitelistEnabled, blockDirectNewTab }) {
    if (whitelistEnabled !== undefined) this.data.whitelistEnabled = Boolean(whitelistEnabled);
    if (blockDirectNewTab !== undefined) this.data.blockDirectNewTab = Boolean(blockDirectNewTab);
    this.save();
    return this.data;
  }

  addDomain({ domain, clientName = "" }) {
    const clean = this.normalizeDomain(domain);
    if (!clean) throw new Error("Valid domain is required");

    const existing = this.data.domains.find(d => d.domain === clean);
    if (existing) {
      existing.status = "live";
      if (clientName) existing.clientName = clientName;
      existing.updatedAt = new Date().toISOString();
      this.save();
      return existing;
    }

    const entry = {
      domain: clean,
      type: /^\d{1,3}(\.\d{1,3}){3}$/.test(clean) ? "ip" : "domain",
      clientName: clientName || clean,
      status: "live",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.data.domains.unshift(entry);
    this.save();
    return entry;
  }

  setStatus(domain, status) {
    const clean = this.normalizeDomain(domain);
    const entry = this.data.domains.find(d => d.domain === clean);
    if (!entry) return null;
    entry.status = status === "blocked" ? "blocked" : "live";
    entry.updatedAt = new Date().toISOString();
    this.save();
    return entry;
  }

  removeDomain(domain) {
    const clean = this.normalizeDomain(domain);
    const before = this.data.domains.length;
    this.data.domains = this.data.domains.filter(d => d.domain !== clean);
    if (this.data.domains.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  getLiveDomains() {
    return this.data.domains.filter(d => d.status === "live").map(d => d.domain);
  }

  isAllowed(requestHost, serverHost) {
    if (!this.data.whitelistEnabled) {
      return { allowed: true, reason: "Whitelist disabled" };
    }

    const cleanServer = this.normalizeDomain(serverHost);
    const cleanReq = this.normalizeDomain(requestHost);

    // Always allow same-origin (for /provider simulator & internal preview)
    if (cleanReq && (cleanReq === cleanServer || cleanReq === "localhost" || cleanReq === "127.0.0.1")) {
      return { allowed: true, reason: "Same-origin host" };
    }

    // Direct tab / missing Referer
    if (!cleanReq) {
      if (this.data.blockDirectNewTab) {
        return { allowed: false, reason: "Direct new-tab access blocked (Domain Not Whitelisted)" };
      }
      return { allowed: true, reason: "Direct access allowed" };
    }

    const match = this.data.domains.find(d => cleanReq === d.domain || cleanReq.endsWith("." + d.domain));
    if (!match) {
      return { allowed: false, reason: `Domain '${cleanReq}' is NOT whitelisted` };
    }
    if (match.status === "blocked") {
      return { allowed: false, reason: `Domain '${cleanReq}' is BLOCKED by Master` };
    }
    return { allowed: true, reason: "Whitelisted & Live", entry: match };
  }
}

module.exports = new WhitelistService();
