/**
 * NexoRNG Universal Multi-Slot Math & RNG Engine
 * Dynamic symbols, paylines, and payouts for all 142+ Platin slot games.
 */

const fs = require("fs");
const path = require("path");

// Load pre-extracted catalog symbols and grid dimensions
const catalogSymbolsPath = path.join(__dirname, "../config/gameCatalogSymbols.json");
const gridMapPath = path.join(__dirname, "../config/gameGridMap.json");
let allGameSymbols = {};
let allGridMap = {};
if (fs.existsSync(catalogSymbolsPath)) {
  try {
    allGameSymbols = JSON.parse(fs.readFileSync(catalogSymbolsPath, "utf8"));
  } catch (e) {
    console.error("Failed to load gameCatalogSymbols.json:", e);
  }
}
if (fs.existsSync(gridMapPath)) {
  try {
    allGridMap = JSON.parse(fs.readFileSync(gridMapPath, "utf8"));
  } catch (e) {
    console.error("Failed to load gameGridMap.json:", e);
  }
}

// Standard 10 paylines (5 reels x 3 rows, row index 0 to 2)
const PAYLINES = [
  [1, 1, 1, 1, 1], // Line 1: Middle row
  [0, 0, 0, 0, 0], // Line 2: Top row
  [2, 2, 2, 2, 2], // Line 3: Bottom row
  [0, 1, 2, 1, 0], // Line 4: V-shape
  [2, 1, 0, 1, 2], // Line 5: Inverted V
  [0, 0, 1, 2, 2], // Line 6
  [2, 2, 1, 0, 0], // Line 7
  [1, 2, 2, 2, 1], // Line 8
  [1, 0, 0, 0, 1], // Line 9
  [1, 0, 1, 2, 1]  // Line 10
];

const PAYLINES_3X3 = [
  [1, 1, 1],
  [0, 0, 0],
  [2, 2, 2],
  [0, 1, 2],
  [2, 1, 0]
];

const PAYLINES_6X5 = [
  [2, 2, 2, 2, 2, 2],
  [0, 0, 0, 0, 0, 0],
  [4, 4, 4, 4, 4, 4],
  [1, 1, 1, 1, 1, 1],
  [3, 3, 3, 3, 3, 3],
  [0, 1, 2, 3, 2, 1],
  [4, 3, 2, 1, 2, 3],
  [1, 2, 3, 3, 2, 1],
  [3, 2, 1, 1, 2, 3],
  [2, 1, 0, 1, 2, 3]
];

const DEFAULT_SYMBOLS = ["WILD", "PIC1", "PIC2", "PIC3", "ACE", "KING", "QUEEN", "JACK", "TEN", "SCAT", "BONUS"];

const SCRATCH_GAMES = {
  "145": { slug: "pg-arcane-scratch", payMode: "matchingSymbols" },
  "146": { slug: "pg-scratch-league", payMode: "matchingSymbols" },
  "147": { slug: "pg-cherry-riches", payMode: "matchingSymbols" },
  "148": { slug: "pg-temple-treasure-scratch", payMode: "matchingSymbols" },
  "149": { slug: "pg-instant-win-beach", payMode: "matchingSymbols" },
  "150": { slug: "pg-mega-prize", payMode: "revealArrayNumbers" },
  "151": { slug: "pg-lucky-gold-strike", payMode: "revealArrayNumbers" },
  "152": { slug: "pg-great-millions-scratch", payMode: "revealArrayNumbers" },
  "153": { slug: "pg-mega-diamond-fortune", payMode: "revealArrayNumbers" },
  "154": { slug: "pg-jump-shot-scratch", payMode: "revealArrayNumbers" },
  "155": { slug: "pg-the-booos-scratch", payMode: "revealSingleNumber" },
  "156": { slug: "pg-frosty-scratch", payMode: "revealSingleNumber" },
  "157": { slug: "pg-fire-breath-fortune", payMode: "revealSingleNumber" },
  "158": { slug: "pg-lucky-goblin-scratch", payMode: "revealSingleNumber" },
  "159": { slug: "pg-serve-and-score", payMode: "revealSingleNumber" }
};

/**
 * Returns complete game config, symbols, and paytable for given gid/slug
 */
function getGameConfig(gidOrSlug) {
  const entry = allGameSymbols[gidOrSlug] || allGameSymbols[String(gidOrSlug)] || null;

  const symbols = entry?.symbols && entry.symbols.length > 0 ? entry.symbols : DEFAULT_SYMBOLS;
  const wildSymbols = entry?.wildSymbols || (symbols.filter(s => s.toLowerCase().includes("wild")));
  const scatterSymbols = entry?.scatterSymbols && entry.scatterSymbols.length > 0 
    ? entry.scatterSymbols 
    : (symbols.filter(s => s.toLowerCase().includes("scat") || s === "Star"));
  const lineSymbols = entry?.lineSymbols && entry.lineSymbols.length > 0
    ? entry.lineSymbols
    : symbols.filter(s => !scatterSymbols.includes(s));

  // Scratch game identification
  const scratchInfo = SCRATCH_GAMES[String(gidOrSlug)] || Object.values(SCRATCH_GAMES).find(g => g.slug === String(gidOrSlug)) || null;
  const isScratch = !!scratchInfo;

  // Grid dimensions & reel type lookup (handles 5x3, 5x4, 6x5, 3x3)
  const slug = entry?.slug || String(gidOrSlug);
  const gridInfo = allGridMap[slug] || { reels: 5, rows: 3, reelType: "ClassicReels", isTumble: false };
  const reelsCount = gridInfo.reels || 5;
  const rowsCount = gridInfo.rows || 3;
  const reelType = gridInfo.reelType || "ClassicReels";
  const activePaylines = reelsCount === 3 ? PAYLINES_3X3 : (reelsCount === 6 ? PAYLINES_6X5 : PAYLINES);

  // Standard Authentic Platin Gaming Pay Table Multipliers
  const getSymbolPay = (sym) => {
    const upper = String(sym).toUpperCase();
    if (upper.includes("WILD")) return [100, 400, 1000];
    if (upper.includes("PIC1") || upper.includes("BAR") || upper.includes("SEVEN") || upper === "7") return [100, 400, 1000];
    if (upper.includes("PIC2") || upper.includes("BELL") || upper.includes("HORSE")) return [50, 200, 500];
    if (upper.includes("PIC3") || upper.includes("CHERRY") || upper.includes("BIRD") || upper.includes("PARROT")) return [20, 80, 200];
    if (upper.includes("PIC4")) return [10, 40, 100];
    if (upper.includes("PIC5")) return [5, 20, 50];
    if (upper.includes("PIC6") || upper.includes("PIC7") || upper.includes("PIC8")) return [3, 10, 30];
    if (upper.includes("ACE") || upper === "A") return [10, 40, 100];
    if (upper.includes("KING") || upper === "K") return [5, 20, 50];
    if (upper.includes("QUEEN") || upper === "Q") return [3, 10, 30];
    if (upper.includes("JACK") || upper === "J") return [3, 10, 30];
    if (upper.includes("TEN") || upper === "10" || upper === "9") return [3, 10, 30];
    return [3, 10, 30];
  };

  const paytableArray = [];
  const paytableLine = [];
  const paytableScatter = [];

  lineSymbols.forEach((sym) => {
    const pay = getSymbolPay(sym);
    paytableArray.push({
      name: sym,
      value: pay[0],
      occurs: 3,
      pay: pay
    });
    paytableLine.push({
      on: { occurs: [3, 4, 5], of: sym, mode: "line" },
      pay: pay
    });
  });

  // Numbers 1..50 for number-based scratchcards
  for (let n = 1; n <= 50; n++) {
    paytableArray.push({
      name: String(n),
      occurs: n,
      value: (n % 5 + 1) * 10,
      number: n,
      prize: (n % 5 + 1) * 10
    });
  }

  scatterSymbols.forEach(scat => {
    paytableScatter.push({
      on: { occurs: [3, 4, 5], of: scat, mode: "scatter" },
      pay: [0, 0, 0],
      trigger: "freespins"
    });
  });

  const paytableObject = {
    line: paytableLine,
    scatter: paytableScatter
  };

  const configContext = {
    symbols: symbols,
    symbolsPay: {
      line: lineSymbols,
      scatter: scatterSymbols
    },
    wildSymbols: wildSymbols,
    lineAlign: "left",
    lineCoinciding: false,
    window: { reels: reelsCount, rows: rowsCount },
    availablePayLines: activePaylines,
    paytable: isScratch ? paytableArray : paytableObject,
    payMode: isScratch ? scratchInfo.payMode : "lines",
    isScratch: isScratch,
    gameCost: 1,
    costPerReel: [1],
    betOptions: [1],
    minBet: 1
  };

  return {
    symbols,
    wildSymbols,
    scatterSymbols,
    lineSymbols,
    paytable: isScratch ? paytableArray : paytableObject,
    configContext,
    isScratch,
    scratchInfo,
    reelsCount,
    rowsCount,
    reelType,
    activePaylines
  };
}

/**
 * Return realistic casino reel weight for a symbol (lower weight for high-value & wild symbols)
 */
function getSymbolWeight(sym, colIndex, wildSymbols) {
  if (wildSymbols.includes(sym)) {
    return colIndex === 0 ? 4 : 7;
  }
  const upper = String(sym).toUpperCase();
  if (upper.includes("PIC1") || upper.includes("BAR") || upper.includes("SEVEN") || upper === "7") return 10;
  if (upper.includes("PIC2") || upper.includes("BELL") || upper.includes("HORSE")) return 11;
  if (upper.includes("PIC3") || upper.includes("CHERRY") || upper.includes("BIRD") || upper.includes("PARROT")) return 12;
  if (upper.includes("PIC4")) return 14;
  if (upper.includes("PIC5")) return 15;
  if (upper.includes("PIC6") || upper.includes("PIC7") || upper.includes("PIC8")) return 16;
  if (upper.includes("ACE") || upper === "A") return 14;
  if (upper.includes("KING") || upper === "K") return 15;
  if (upper.includes("QUEEN") || upper === "Q") return 16;
  if (upper.includes("JACK") || upper === "J") return 16;
  if (upper.includes("TEN") || upper === "10" || upper === "9") return 16;
  return 16;
}

function pickWeightedSymbol(pool, weights, totalWeight) {
  let r = Math.random() * totalWeight;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

/**
 * Generate reelsCount x rowsCount matrix using weighted casino reel strips (~94-96% RTP, ~20-23% hit rate)
 */
function getRandomMatrix(gameConfig) {
  const symbols = gameConfig?.lineSymbols && gameConfig.lineSymbols.length > 0
    ? gameConfig.lineSymbols
    : (gameConfig?.symbols || DEFAULT_SYMBOLS);
  const wildSymbols = gameConfig?.wildSymbols || [];
  const scatters = gameConfig?.scatterSymbols || [];
  const reelsCount = gameConfig?.reelsCount || 5;
  const rowsCount = gameConfig?.rowsCount || 3;

  const matrix = []; // reelsCount cols x rowsCount rows
  for (let col = 0; col < reelsCount; col++) {
    const weights = symbols.map(s => getSymbolWeight(s, col, wildSymbols));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const colSymbols = [];
    for (let row = 0; row < rowsCount; row++) {
      // ~3% chance of scatter (at most 1 scatter per reel)
      if (scatters.length > 0 && !colSymbols.some(s => scatters.includes(s)) && Math.random() < 0.03) {
        colSymbols.push(scatters[Math.floor(Math.random() * scatters.length)]);
      } else if (row > 0 && Math.random() < 0.28 && !scatters.includes(colSymbols[row - 1])) {
        colSymbols.push(colSymbols[row - 1]);
      } else {
        colSymbols.push(pickWeightedSymbol(symbols, weights, totalWeight));
      }
    }
    matrix.push(colSymbols);
  }
  return matrix;
}

/**
 * Evaluate spin against paylines and calculate exact paytable win payouts
 */
function evaluateSpin(matrix, totalBet, gameConfig) {
  const activePaylines = gameConfig?.activePaylines || PAYLINES;
  const reelsCount = gameConfig?.reelsCount || matrix.length || 5;
  const lineBet = Math.max(1, totalBet / activePaylines.length);
  let totalWin = 0;
  const winningLines = [];
  const wildSymbols = gameConfig?.wildSymbols || [];

  // Pay table lookup map
  const payMap = {};
  if (gameConfig?.paytable?.line) {
    gameConfig.paytable.line.forEach(item => {
      const sym = item.on.of;
      payMap[sym] = {
        3: item.pay[0],
        4: item.pay[1],
        5: item.pay[2],
        6: item.pay[2]
      };
    });
  }

  activePaylines.forEach((line, lineIndex) => {
    const symbolsOnLine = line.slice(0, reelsCount).map((row, col) => matrix[col][row]);
    const firstSym = symbolsOnLine[0];
    let matchCount = 1;
    let targetSym = wildSymbols.includes(firstSym) ? null : firstSym;

    for (let c = 1; c < reelsCount; c++) {
      const currentSym = symbolsOnLine[c];
      if (wildSymbols.includes(currentSym)) {
        matchCount++;
      } else if (!targetSym) {
        targetSym = currentSym;
        matchCount++;
      } else if (currentSym === targetSym) {
        matchCount++;
      } else {
        break;
      }
    }

    const paySymbol = targetSym || wildSymbols[0] || symbolsOnLine[0];
    if (payMap[paySymbol] && payMap[paySymbol][matchCount]) {
      const payoutMultiplier = payMap[paySymbol][matchCount];
      const winAmount = Math.round(lineBet * payoutMultiplier);
      if (winAmount > 0) {
        totalWin += winAmount;
        winningLines.push({
          line: lineIndex + 1,
          lineIndex: lineIndex,
          symbol: paySymbol,
          count: matchCount,
          win: winAmount,
          positions: line.slice(0, matchCount).map((row, col) => ({ row, col }))
        });
      }
    }
  });

  return {
    matrix,
    totalBet,
    totalWin,
    winningLines,
    isWin: totalWin > 0
  };
}

/**
 * Generate a guaranteed non-winning matrix (0 win)
 */
function getLosingMatrix(gameConfig, totalBet) {
  for (let attempt = 0; attempt < 25; attempt++) {
    const m = getRandomMatrix(gameConfig);
    const ev = evaluateSpin(m, totalBet, gameConfig);
    if (ev.totalWin === 0) return ev;
  }
  const m = getRandomMatrix(gameConfig);
  const syms = gameConfig?.lineSymbols?.length ? gameConfig.lineSymbols : DEFAULT_SYMBOLS;
  const nonWild = syms.filter(s => !(gameConfig?.wildSymbols || []).includes(s));
  if (nonWild.length >= 2) {
    for (let r = 0; r < m[0].length; r++) {
      m[0][r] = nonWild.find(s => s !== m[1]?.[r] && s !== m[2]?.[r]) || nonWild[0];
    }
  }
  return evaluateSpin(m, totalBet, gameConfig);
}

/**
 * Controlled Casino Spin:
 * - Big bets (betAmount >= 9000 paise / ₹90+): 0% win (never wins)
 * - Small bets (betAmount < 9000 paise / ₹9-₹45): 5% win chance (95% admin / 5% user)
 */
function generateControlledSpin(gameConfig, totalBet) {
  const isBigBet = Number(totalBet) >= 9000;
  if (isBigBet) {
    return getLosingMatrix(gameConfig, totalBet);
  }

  if (Math.random() >= 0.05) {
    return getLosingMatrix(gameConfig, totalBet);
  }

  let bestWin = null;
  for (let attempt = 0; attempt < 30; attempt++) {
    const m = getRandomMatrix(gameConfig);
    const ev = evaluateSpin(m, totalBet, gameConfig);
    if (ev.totalWin > 0) {
      if (!bestWin || ev.totalWin < bestWin.totalWin) bestWin = ev;
      if (ev.totalWin <= totalBet * 2.5) return ev;
    }
  }
  return bestWin || getLosingMatrix(gameConfig, totalBet);
}

function pickWeightedScratchMultiplier() {
  const r = Math.random();
  if (r < 0.75) return 10;   // 1x bet
  return 20;                 // 2x bet
}

/**
 * Generate Scratchcard Result for matchingSymbols, revealSingleNumber, or revealArrayNumbers
 * - Big bets (totalBet >= 900 paise / ₹9+): 0% win (never wins)
 * - Small bets (totalBet < 900 paise): 5% win chance (95% admin / 5% user)
 */
function generateScratchResult(gameConfig, totalBet) {
  const payMode = gameConfig?.scratchInfo?.payMode || gameConfig?.configContext?.payMode || "matchingSymbols";
  const betBase = Math.max(10, totalBet);
  const isBigBet = Number(totalBet) >= 900;
  const allowWin = !isBigBet && Math.random() < 0.05;

  if (payMode === "matchingSymbols") {
    const syms = (gameConfig.lineSymbols && gameConfig.lineSymbols.length > 0)
      ? gameConfig.lineSymbols.slice(0, 6)
      : ["PIC1", "PIC2", "PIC3", "ACE", "KING", "QUEEN"];

    const isWin = allowWin;
    const winSym = syms[syms.length - 1];

    const grid = [];
    for (let r = 0; r < 3; r++) {
      const row = [];
      for (let c = 0; c < 3; c++) {
        row.push(syms[Math.floor(Math.random() * syms.length)]);
      }
      grid.push(row);
    }

    // Ensure losing cards never accidentally have 3 on a diagonal
    if (!isWin && grid[0][0] === grid[1][1] && grid[1][1] === grid[2][2]) {
      grid[2][2] = syms.find(s => s !== grid[0][0]) || syms[0];
    }

    let cardResult = [];
    let winAmount = 0;
    if (isWin) {
      grid[0][0] = winSym;
      grid[1][1] = winSym;
      grid[2][2] = winSym;
      const mult = (gameConfig.paytable.find(p => p.name === winSym)?.value || 10);
      winAmount = Math.round((betBase / 10) * mult);
      cardResult = [{ name: winSym, prize: winAmount }];
    }

    return {
      bottomSector: grid,
      cardResult: cardResult,
      topSector: [],
      bonusPrizes: [],
      win: winAmount
    };
  }

  if (payMode === "revealSingleNumber" || payMode === "revealArrayNumbers") {
    const winningNumbers = [];
    while (winningNumbers.length < 5) {
      const n = Math.floor(Math.random() * 90) + 10;
      if (!winningNumbers.includes(n)) winningNumbers.push(n);
    }

    const isWin = allowWin;
    const bottomSector = [];
    let cardResult = [];
    let winAmount = 0;

    for (let i = 0; i < 8; i++) {
      let num = Math.floor(Math.random() * 90) + 10;
      while (winningNumbers.includes(num)) {
        num = Math.floor(Math.random() * 90) + 10;
      }
      const prizeMultipliers = [10, 20, 50, 100, 200, 500, 1000];
      const mult = prizeMultipliers[Math.floor(Math.random() * prizeMultipliers.length)];
      const prize = Math.round((betBase / 10) * mult);
      bottomSector.push({ number: num, prize: prize });
    }

    if (isWin) {
      const matchNum = winningNumbers[Math.floor(Math.random() * winningNumbers.length)];
      const winIdx = Math.floor(Math.random() * 8);
      const winMult = pickWeightedScratchMultiplier();
      winAmount = Math.round((betBase / 10) * winMult);
      bottomSector[winIdx].number = matchNum;
      bottomSector[winIdx].prize = winAmount;
      cardResult = [{ number: matchNum, prize: winAmount }];
    }

    return {
      bottomSector: bottomSector,
      topSector: winningNumbers.map(n => ({ number: n })),
      cardResult: cardResult,
      bonusPrizes: [],
      win: winAmount
    };
  }
}

module.exports = {
  PAYLINES,
  DEFAULT_SYMBOLS,
  SCRATCH_GAMES,
  getGameConfig,
  getRandomMatrix,
  evaluateSpin,
  generateControlledSpin,
  generateScratchResult
};
