# NexoRNG B2B Slots API Provider — Complete Client Integration & Security Guide

**Production Base URL:** `https://slots.igambliglobal.us`  
**Provider Portal & Live Tester:** `https://slots.igambliglobal.us/provider`  
**Total Games:** 142+ HTML5 Slots & Scratchcards (Mobile + Desktop Responsive)

---

## 1. Architecture Overview (Client Site ↔ Your API Server)

1. **Client Onboarding (Aap Client Ko Kya Doge):**
   - `operatorId` (e.g., `YOUR_CLIENT_ID`)
   - `apiKey` (e.g., `nexo_live_...` — server-to-server API authentication ke liye)
   - `secretKey` (e.g., `nexo_sec_...` — webhook HMAC-SHA256 signature verify karne ke liye)
   - `allowedDomains` (e.g., `["https://YOUR_CLIENT_DOMAIN.com"]` — taaki koi aur domain iframe chori karke embed na kar sake)
2. **Game Launch Flow:**
   - Jab user client ki website par kisi game par click karta hai, client ka **Backend** aapki API `POST /api/v1/game/launch` call karta hai (`X-Api-Key` header ke saath).
   - Aapka server ek **secure one-time session `token`** aur `launchUrl` return karta hai.
   - Client ka **Frontend** us `launchUrl` ko `<iframe src="...">` me load karta hai.
3. **Wallet & Balance Flow (Seamless Wallet):**
   - Game load hote hi aapka server client ke `callbackUrl` par `GET_BALANCE` bhejta hai → client ka server user ka real balance return karta hai (`{"balance": 2500}`).
   - Har Spin / Scratch / Gamble / Fast Play par aapka server client ke `callbackUrl` par `SPIN_RESULT` / `SCRATCH_RESULT` / `GAMBLE_RESULT` / `BATCH_SPIN_RESULT` bhejta hai (`X-Nexo-Signature` HMAC header ke saath).
   - Client ka server user ke DB me bet deduct aur win credit karke updated `{"balance": ...}` return karta hai.
   - Agar client `{ "status": "error", "insufficientFunds": true }` return kare, to spin immediately cancel aur balance rollback ho jata hai.

---

## 2. Step-by-Step Admin Setup (Client Account Create Karna)

VPS par `.env` ya PM2 me `ADMIN_MASTER_KEY` aur `STRICT_B2B_AUTH=true` set karein:
```bash
ADMIN_MASTER_KEY="your_super_strong_admin_key" STRICT_B2B_AUTH=true PORT=5055 pm2 start server.js --name "slots-b2b-engine" --update-env
```

Naya client register karne ke liye:
```bash
curl -X POST "https://slots.igambliglobal.us/api/v1/admin/operators" \
  -H "Content-Type: application/json" \
  -H "X-Admin-Key: your_super_strong_admin_key" \
  -d '{
    "operatorId": "YOUR_CLIENT_ID",
    "name": "Your Client Casino",
    "allowedDomains": ["https://YOUR_CLIENT_DOMAIN.com"],
    "strictMode": true
  }'
```
Response me aapko client ke liye `apiKey` aur `secretKey` mil jayenge — yahi dono keys client ko deni hain.

---

## 3. Client Integration Steps

### Step A: Games List Fetch Karna
```http
GET https://slots.igambliglobal.us/api/v1/games
```
Returns all 142+ games (`gameId`, `name`, `slug`, `reels`, `paylines`, `rtp`, `thumbnailUrl`).

### Step B: Game Launch URL Generate Karna (Client Backend → Your Server)
> **Security Rule:** Ye API call **sirf client ke backend** se honi chahiye, browser frontend se nahi, taaki `apiKey` expose na ho.

```javascript
// Node.js / Express Example (Client Backend)
const response = await fetch("https://slots.igambliglobal.us/api/v1/game/launch", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Api-Key": process.env.NEXO_API_KEY
  },
  body: JSON.stringify({
    operatorId: "YOUR_CLIENT_ID",
    gameId: "4",
    userId: "usr_9981",
    userName: "Rahul",
    currency: "INR",
    walletMode: "seamless",
    callbackUrl: "https://YOUR_CLIENT_DOMAIN.com/api/slots/callback",
    returnUrl: "https://YOUR_CLIENT_DOMAIN.com/casino"
  })
});
const data = await response.json();
// Return data.launchUrl to frontend
```

### Step C: Client Website Par iFrame Embed Karna (Frontend)
```html
<iframe
  id="slotFrame"
  src="LAUNCH_URL_FROM_STEP_B"
  width="100%"
  height="100%"
  frameborder="0"
  allow="autoplay; fullscreen"
  allowfullscreen
  style="border:none;width:100%;height:100vh;">
</iframe>

<script>
  // Real-time balance & round updates from game iframe
  window.addEventListener("message", function (event) {
    if (!event.data || !event.data.type) return;
    if (event.data.type === "NEXO_GAME_READY") {
      console.log("Game loaded:", event.data.payload);
    } else if (event.data.type === "NEXO_BALANCE_UPDATE") {
      // Update client header wallet UI in real time
      document.getElementById("headerWallet").innerText = "₹" + event.data.payload.balance;
    } else if (event.data.type === "NEXO_ROUND_RESULT") {
      console.log("Round finished:", event.data.payload);
    }
  });
</script>
```

---

## 4. Seamless Wallet Callback Endpoint (Client Backend)

Client apne server par ek `POST /api/slots/callback` route banayega.  
**Sabse pehle `X-Nexo-Signature` HMAC-SHA256 verify karna zaroori hai** taaki koi hacker fake spin callback na bhej sake!

```javascript
const crypto = require("crypto");

app.post("/api/slots/callback", express.json(), async (req, res) => {
  // 1. Verify HMAC-SHA256 Signature
  const signature = req.headers["x-nexo-signature"];
  const expected = crypto
    .createHmac("sha256", process.env.NEXO_SECRET_KEY)
    .update(JSON.stringify(req.body))
    .digest("hex");

  if (signature !== expected) {
    return res.status(401).json({ status: "error", message: "Invalid signature" });
  }

  const { event, userId, roundId, bet = 0, win = 0 } = req.body;
  const user = await db.users.findOne({ id: userId });
  if (!user) return res.status(404).json({ status: "error", message: "User not found" });

  // 2. Initial Balance Check
  if (event === "GET_BALANCE") {
    return res.json({ status: "success", balance: Number(user.balance) });
  }

  // 3. Idempotency Check (Prevent duplicate round processing)
  const alreadyProcessed = await db.slotRounds.findOne({ roundId });
  if (alreadyProcessed) {
    return res.json({ status: "success", balance: Number(user.balance) });
  }

  // 4. Bet & Win Settlement
  if (user.balance < Number(bet)) {
    return res.json({
      status: "error",
      insufficientFunds: true,
      message: "Insufficient balance",
      balance: Number(user.balance)
    });
  }

  const newBalance = Number((user.balance - Number(bet) + Number(win)).toFixed(2));
  await db.users.updateOne({ id: userId }, { $set: { balance: newBalance } });
  await db.slotRounds.insertOne({ roundId, userId, event, bet, win, balanceAfter: newBalance, createdAt: new Date() });

  return res.json({ status: "success", balance: newBalance });
});
```

---

## 5. Round Declaration & Audit Verification

Client kisi bhi round ka official result verify karne ke liye:
- Single round: `GET https://slots.igambliglobal.us/api/v1/round/:roundId`
- Operator history: `GET https://slots.igambliglobal.us/api/v1/rounds?operatorId=YOUR_CLIENT_ID&limit=50`

---

## 6. Anti-Bypass Security Rules (Enabled in Production)

1. **`STRICT_B2B_AUTH=true`:** Bina valid server-generated `token` ke `/embed/:id` open nahi hoga (URL me `?balance=999999` pass karke koi fake balance nahi le sakta).
2. **`POST /api/v1/player/balance` Locked:** Valid `X-Api-Key` ya `X-Admin-Key` ke bina koi bhi user/hacker balance modify nahi kar sakta.
3. **No `SET_BALANCE` via `postMessage`:** Browser console se `window.postMessage` bhej kar balance change nahi ho sakta.
4. **Domain Whitelisting (`Content-Security-Policy: frame-ancestors`):** Sirf client ke registered `allowedDomains` par hi iframe load hoga; kisi aur website par embed karne par browser block kar dega.
5. **HMAC-SHA256 Signed Webhooks (`X-Nexo-Signature`):** Client ka callback server har transaction ki authenticity verify kar sakta hai.
