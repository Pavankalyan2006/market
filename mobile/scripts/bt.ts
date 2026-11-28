import { getDaily } from '../src/agents/market';
import { runBacktest, DEFAULT_PARAMS, STRATEGIES } from '../src/backtest/engine';
(async () => {
  const d = await getDaily('INFY.NS');
  for (const s of STRATEGIES) {
    const t = Date.now();
    const r = runBacktest(d.candles, { ...DEFAULT_PARAMS, strategy: s.id, stopPct: 8 });
    console.log(s.id.padEnd(11), `${Date.now()-t}ms trades ${r.trades.length} ret ${r.totalReturn.toFixed(1)}% cagr ${r.cagr.toFixed(1)} win ${r.winRate.toFixed(0)} mdd ${r.maxDD.toFixed(1)} sharpe ${r.sharpe.toFixed(2)} pf ${r.profitFactor.toFixed(2)} bh ${r.buyHoldReturn.toFixed(1)} costs ${r.totalCosts.toFixed(0)} yrs ${r.years.toFixed(1)}`);
  }
})();
