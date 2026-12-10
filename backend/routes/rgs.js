const express = require("express");
const router = express.Router();
const slotEngine = require("../engine/slotEngine");
const sessionStore = require("../services/sessionStore");
const slotsCatalog = require("../config/slotsCatalog");
const webhookService = require("../services/webhookService");

/**
 * Main RGS Engine Endpoint
 * POST /rgs/engine?sid=...&gid=...
 */
router.post(["/engine", "/engine.js"], async (req, res) => {
  let sid = req.query.sid || req.body?.sid;
  let gid = req.query.gid || req.body?.gid;

  // Fallback: extract gid from referer URL if not provided explicitly
  if (!gid && req.headers.referer) {
    const referer = req.headers.referer;
    const playMatch = referer.match(/\/(?:play|embed)\/(\d+)/);
    if (playMatch) {
      gid = playMatch[1];
    } else {
      const slugMatch = referer.match(/\/game\/([a-z0-9-]+)/);
      if (slugMatch) {
        const slug = slugMatch[1];
        const catEntry = slotsCatalog.find(c => c.slug === slug);
        if (catEntry) gid = String(catEntry.eventId);
      }
    }
  }

  // Cleanly handle double question marks if client appended ?sid= to an already-queried URL
  if (typeof gid === "string" && gid.includes("?")) {
    const parts = gid.split("?");
    gid = parts[0];
    for (let i = 1; i < parts.length; i++) {
      const qp = new URLSearchParams(parts[i]);
      if (qp.get("sid") && !sid) sid = qp.get("sid");
      if (qp.get("gid")) gid = qp.get("gid");
    }
  }

  const session = sessionStore.getOrCreateSession(sid, gid);
  const activeGid = gid || session.gid || "4";
  const gameConfig = slotEngine.getGameConfig(activeGid);

  let actions = req.body;
  if (typeof actions === "string") {
    try {
      actions = JSON.parse(actions);
    } catch (e) {
      actions = [];
    }
  }

  if (Buffer.isBuffer(actions)) {
    try {
      actions = JSON.parse(actions.toString("utf-8"));
    } catch (e) {
      actions = [];
    }
  }

  if (!Array.isArray(actions)) {
    if (actions && typeof actions === "object" && actions.action) {
      actions = [actions];
    } else {
      actions = [];
    }
  }

  // If actions is empty or missing, default to config action
  if (actions.length === 0) {
    actions = [{ action: "config", context: null }];
  }

  const events = [];
  const hasPlayAction = actions.some(a => a && ["play", "buyCard", "scratch"].includes(a.action));
  let roundBalanceBefore = session.balance;

  for (const item of actions) {
    const action = item.action;
    const context = item.context;

    switch (action) {
      case "config":
        if (session.callbackUrl && session.walletMode === "seamless") {
          await webhookService.syncBalanceFromOperator(session);
        }
        events.push({
          event: "config",
          context: gameConfig.configContext
        });
        break;

      case "ping":
        // Heartbeat ping
        break;

      case "collect":
        if (session.callbackUrl && session.walletMode === "seamless") {
          await webhookService.syncBalanceFromOperator(session);
        }
        events.push({
          event: "collect",
          context: { balance: session.balance }
        });
        break;

      case "bet": {
        let betMultiplier = 90;
        if (Array.isArray(context) && context.length >= 2) {
          betMultiplier = Number(context[1]) || 90;
        } else if (context && context.betMultiplier) {
          betMultiplier = Number(context.betMultiplier) || 90;
        }
        session.currentBetMultiplier = betMultiplier;
        const betAmount = gameConfig.isScratch ? betMultiplier : betMultiplier * 10;
        if (session.balance < betAmount) {
          return res.json({
            result: 0,
            errorCode: "INSUFFICIENT_FUNDS",
            error: "Insufficient balance",
            platform: {
              balance: session.balance,
              gameRound: { updating: false, id: session.roundId }
            }
          });
        }
        roundBalanceBefore = session.balance;
        session.balance -= betAmount;
        session.currentBet = betAmount;
        session.lastBet = betAmount;
        events.push({
          event: "bet",
          context: { total: betAmount, balance: session.balance }
        });

        if (gameConfig.isScratch && !hasPlayAction) {
          const scratchResult = slotEngine.generateScratchResult(gameConfig, betAmount);
          session.balance += scratchResult.win;
          session.lastWin = scratchResult.win;
          session.lastRoundType = "SCRATCH_RESULT";
          session.roundId = "SCRATCH_" + Date.now().toString(36);

          const txRes = await webhookService.dispatchTransaction(session, {
            event: "SCRATCH_RESULT",
            gameId: activeGid,
            roundId: session.roundId,
            bet: betAmount / 100,
            win: scratchResult.win / 100,
            netAmount: (scratchResult.win - betAmount) / 100,
            balanceBefore: roundBalanceBefore / 100,
            balanceAfter: session.balance / 100,
            cardResult: scratchResult.cardResult
          });
          if (!txRes.ok) {
            session.balance = roundBalanceBefore;
            return res.json({
              result: 0,
              errorCode: "INSUFFICIENT_FUNDS",
              error: txRes.error || "Operator rejected bet",
              platform: { balance: session.balance, gameRound: { updating: false, id: session.roundId } }
            });
          }

          webhookService.recordRound({
            roundId: session.roundId,
            operatorId: session.operatorId,
            userId: session.userId,
            token: session.token,
            gameId: activeGid,
            type: "SCRATCH",
            bet: betAmount / 100,
            win: scratchResult.win / 100,
            balanceBefore: roundBalanceBefore / 100,
            balanceAfter: session.balance / 100,
            currency: session.currency,
            details: { cardResult: scratchResult.cardResult }
          });

          events.push({ event: "gameStart", context: null });
          events.push({
            event: "result",
            context: {
              bottomSector: scratchResult.bottomSector,
              cardResult: scratchResult.cardResult,
              topSector: scratchResult.topSector,
              bonusPrizes: scratchResult.bonusPrizes
            }
          });
          events.push({ event: "gameEnd", context: { win: scratchResult.win } });
          events.push({
            event: "gameRoundOver",
            context: { win: scratchResult.win }
          });
        }
        break;
      }

      case "play":
      case "buyCard":
      case "scratch": {
        const betMultiplier = session.currentBetMultiplier || 90;
        const betAmount = session.currentBet || (betMultiplier * 10);

        if (gameConfig.isScratch) {
          const scratchResult = slotEngine.generateScratchResult(gameConfig, betAmount);
          session.balance += scratchResult.win;
          session.lastWin = scratchResult.win;
          session.lastRoundType = "SCRATCH_RESULT";
          session.roundId = "SCRATCH_" + Date.now().toString(36);

          const txRes = await webhookService.dispatchTransaction(session, {
            event: "SCRATCH_RESULT",
            gameId: activeGid,
            roundId: session.roundId,
            bet: betAmount / 100,
            win: scratchResult.win / 100,
            netAmount: (scratchResult.win - betAmount) / 100,
            balanceBefore: roundBalanceBefore / 100,
            balanceAfter: session.balance / 100,
            cardResult: scratchResult.cardResult
          });
          if (!txRes.ok) {
            session.balance = roundBalanceBefore;
            return res.json({
              result: 0,
              errorCode: "INSUFFICIENT_FUNDS",
              error: txRes.error || "Operator rejected bet",
              platform: { balance: session.balance, gameRound: { updating: false, id: session.roundId } }
            });
          }

          webhookService.recordRound({
            roundId: session.roundId,
            operatorId: session.operatorId,
            userId: session.userId,
            token: session.token,
            gameId: activeGid,
            type: "SCRATCH",
            bet: betAmount / 100,
            win: scratchResult.win / 100,
            balanceBefore: roundBalanceBefore / 100,
            balanceAfter: session.balance / 100,
            currency: session.currency,
            details: { cardResult: scratchResult.cardResult }
          });

          events.push({ event: "gameStart", context: null });
          events.push({
            event: "result",
            context: {
              bottomSector: scratchResult.bottomSector,
              cardResult: scratchResult.cardResult,
              topSector: scratchResult.topSector,
              bonusPrizes: scratchResult.bonusPrizes
            }
          });
          events.push({ event: "gameEnd", context: { win: scratchResult.win } });
          events.push({
            event: "gameRoundOver",
            context: { win: scratchResult.win }
          });
          break;
        }

        const matrix = slotEngine.getRandomMatrix(gameConfig);
        const spinResult = slotEngine.evaluateSpin(matrix, betAmount, gameConfig);
        session.balance += spinResult.totalWin;
        session.lastWin = spinResult.totalWin;
        session.lastRoundType = "SPIN_RESULT";

        session.roundId = "G" + Date.now().toString(36);
        console.log(`[SPIN] gid=${activeGid} bet=${betAmount} win=${spinResult.totalWin} bal=${session.balance}`);

        const txRes = await webhookService.dispatchTransaction(session, {
          event: "SPIN_RESULT",
          gameId: activeGid,
          roundId: session.roundId,
          bet: betAmount / 100,
          win: spinResult.totalWin / 100,
          netAmount: (spinResult.totalWin - betAmount) / 100,
          balanceBefore: roundBalanceBefore / 100,
          balanceAfter: session.balance / 100,
          winningLines: spinResult.winningLines,
          matrix: spinResult.matrix
        });
        if (!txRes.ok) {
          session.balance = roundBalanceBefore;
          return res.json({
            result: 0,
            errorCode: "INSUFFICIENT_FUNDS",
            error: txRes.error || "Operator rejected bet",
            platform: { balance: session.balance, gameRound: { updating: false, id: session.roundId } }
          });
        }

        webhookService.recordRound({
          roundId: session.roundId,
          operatorId: session.operatorId,
          userId: session.userId,
          token: session.token,
          gameId: activeGid,
          type: "SPIN",
          bet: betAmount / 100,
          win: spinResult.totalWin / 100,
          balanceBefore: roundBalanceBefore / 100,
          balanceAfter: session.balance / 100,
          currency: session.currency,
          details: { winningLines: spinResult.winningLines, matrix: spinResult.matrix }
        });

        // Exact Platin ClassicReels, WaterFall, Tumble & WinWays protocol
        events.push({ event: "gameStart", context: null });
        events.push({ event: "spinStart", context: null });

        if (gameConfig.reelType && gameConfig.reelType !== "ClassicReels") {
          events.push({ event: "playWindow", context: spinResult.matrix });
        }

        events.push({
          event: "playedSpin",
          context: spinResult.matrix
        });

        if (spinResult.winningLines && spinResult.winningLines.length > 0) {
          if (gameConfig.reelType && gameConfig.reelType !== "ClassicReels") {
            const newMatrix = slotEngine.getRandomMatrix(gameConfig);
            for (const win of spinResult.winningLines) {
              events.push({
                event: "spinWin",
                context: {
                  mode: "winways",
                  what: win.symbol,
                  occurs: win.count,
                  pay: win.win,
                  context: win.positions.map(p => ({ reel: p.col, row: p.row }))
                }
              });
            }
            for (let col = 0; col < newMatrix.length; col++) {
              for (let row = 0; row < newMatrix[col].length; row++) {
                events.push({
                  event: "symbolSetInMatrix",
                  context: { reel: col, row: row, symbol: newMatrix[col][row] }
                });
              }
            }
          } else {
            for (const win of spinResult.winningLines) {
              events.push({
                event: "spinWin",
                context: {
                  mode: "line",
                  what: win.symbol,
                  occurs: win.count,
                  pay: win.win,
                  context: {
                    paylineId: win.lineIndex,
                    direction: "left"
                  }
                }
              });
            }
          }
        }

        events.push({ event: "gameEnd", context: null });
        events.push({
          event: "gameRoundOver",
          context: { win: spinResult.totalWin }
        });
        break;
      }

      case "gamble": {
        const gambleWin = Math.random() < 0.48; // 48% chance to double
        const currentWin = session.lastWin || 0;
        const rn = Math.floor(Math.random() * 52);
        const choice = context || "red";
        const balBeforeGamble = session.balance;
        if (gambleWin && currentWin > 0) {
          session.balance += currentWin;
          session.lastWin = currentWin * 2;
        } else if (currentWin > 0) {
          session.balance = Math.max(0, session.balance - currentWin);
          session.lastWin = 0;
        }
        session.roundId = "GMB_" + Date.now().toString(36);
        session.lastRoundType = "GAMBLE_RESULT";
        if (currentWin > 0) {
          await webhookService.dispatchTransaction(session, {
            event: "GAMBLE_RESULT",
            gameId: activeGid,
            roundId: session.roundId,
            bet: currentWin / 100,
            win: session.lastWin / 100,
            netAmount: (session.balance - balBeforeGamble) / 100,
            balanceBefore: balBeforeGamble / 100,
            balanceAfter: session.balance / 100,
            choice,
            result: gambleWin ? "win" : "lose"
          });
          webhookService.recordRound({
            roundId: session.roundId,
            operatorId: session.operatorId,
            userId: session.userId,
            token: session.token,
            gameId: activeGid,
            type: "GAMBLE",
            bet: currentWin / 100,
            win: session.lastWin / 100,
            balanceBefore: balBeforeGamble / 100,
            balanceAfter: session.balance / 100,
            currency: session.currency,
            details: { choice, result: gambleWin ? "win" : "lose", rn }
          });
        }
        events.push({
          event: "gamble",
          context: {
            result: gambleWin ? "win" : "lose",
            multiplier: gambleWin ? 2 : 0,
            win: session.lastWin,
            rn,
            choice
          }
        });
        break;
      }

      default:
        console.log(`[RGS] Unhandled action for gid ${activeGid}:`, action, context);
        break;
    }
  }

  return res.json({
    result: 1,
    events: events,
    platform: {
      balance: session.balance,
      gameRound: { updating: false, id: session.roundId }
    }
  });
});

/**
 * Batch Engine Endpoint (Fast Play)
 * ALL /rgs/batchengine.js?sid=...
 */
router.all("/batchengine.js", async (req, res) => {
  let sid = req.query.sid || req.body?.sid;
  let gid = req.query.gid || req.body?.gid;

  if (typeof gid === "string" && gid.includes("?")) {
    const parts = gid.split("?");
    gid = parts[0];
    for (let i = 1; i < parts.length; i++) {
      const qp = new URLSearchParams(parts[i]);
      if (qp.get("sid") && !sid) sid = qp.get("sid");
      if (qp.get("gid")) gid = qp.get("gid");
    }
  }

  const session = sessionStore.getOrCreateSession(sid, gid);
  const activeGid = gid || session.gid || "4";
  const gameConfig = slotEngine.getGameConfig(activeGid);

  let num = Number(req.query.num || req.body?.num || 1);
  if (isNaN(num) || num <= 0) num = 1;

  let betMultiplier = session.currentBetMultiplier || 90;
  if (Array.isArray(req.body)) {
    const betAction = req.body.find(a => a && a.action === "bet");
    if (betAction && Array.isArray(betAction.context) && betAction.context.length >= 2) {
      betMultiplier = Number(betAction.context[1]) || betMultiplier;
      session.currentBetMultiplier = betMultiplier;
    }
  }

  const betAmount = betMultiplier * 10;
  let totalWin = 0;
  let gamesPlayed = 0;
  const balBeforeBatch = session.balance;

  for (let i = 0; i < num; i++) {
    if (session.balance >= betAmount) {
      session.balance -= betAmount;
      gamesPlayed++;
      const matrix = slotEngine.getRandomMatrix(gameConfig);
      const spinResult = slotEngine.evaluateSpin(matrix, betAmount, gameConfig);
      session.balance += spinResult.totalWin;
      totalWin += spinResult.totalWin;
    } else {
      break;
    }
  }

  session.roundId = "B" + Date.now().toString(36);
  session.lastBet = betAmount * gamesPlayed;
  session.lastWin = totalWin;
  session.lastRoundType = "BATCH_SPIN_RESULT";
  console.log(`[BATCH] gid=${activeGid} games=${gamesPlayed} bet=${betAmount * gamesPlayed} win=${totalWin} bal=${session.balance}`);

  if (gamesPlayed > 0) {
    await webhookService.dispatchTransaction(session, {
      event: "BATCH_SPIN_RESULT",
      gameId: activeGid,
      roundId: session.roundId,
      games: gamesPlayed,
      bet: (betAmount * gamesPlayed) / 100,
      win: totalWin / 100,
      netAmount: (totalWin - betAmount * gamesPlayed) / 100,
      balanceBefore: balBeforeBatch / 100,
      balanceAfter: session.balance / 100
    });
    webhookService.recordRound({
      roundId: session.roundId,
      operatorId: session.operatorId,
      userId: session.userId,
      token: session.token,
      gameId: activeGid,
      type: "BATCH",
      bet: (betAmount * gamesPlayed) / 100,
      win: totalWin / 100,
      balanceBefore: balBeforeBatch / 100,
      balanceAfter: session.balance / 100,
      currency: session.currency,
      details: { gamesPlayed }
    });
  }

  // NOTE: Do NOT return 'events' on batch response unless a bonus feature is triggered,
  // because Platin client BaseSlotScene checks 'e === void 0' to advance batch and call finishFastPlay().
  return res.json({
    result: 1,
    platform: {
      gameRound: { updating: false, id: session.roundId },
      balance: session.balance,
      batch: {
        games: gamesPlayed,
        bet: betAmount * gamesPlayed,
        win: totalWin
      }
    }
  });
});

/**
 * Free Rounds Endpoint
 * GET /rgs/freerounds.js?sid=...
 */
router.get("/freerounds.js", (req, res) => {
  const sid = req.query.sid;
  const session = sessionStore.getOrCreateSession(sid, req.query.gid);
  return res.json({
    freeRounds: [],
    platform: { balance: session.balance }
  });
});

module.exports = router;
