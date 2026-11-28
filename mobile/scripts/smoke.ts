import { analyzeStock } from '../src/agents/chief';
import { marketSnapshot } from '../src/agents/market';
(async () => {
  const t0 = Date.now();
  const m = await marketSnapshot();
  console.log('market', m.indices.map(i => `${i.name} ${i.price.toFixed(1)} ${i.changePct.toFixed(2)}%`).join(' | '));
  console.log('breadth', m.breadth, 'sentiment', m.sentimentLabel, m.sentimentScore.toFixed(2), 'top', m.gainers[0]?.symbol, 'sectors', m.sectors.length);
  for (const s of ['RELIANCE.NS', 'TCS.NS']) {
    const t = Date.now();
    const r = await analyzeStock(s);
    console.log(`\n${s} in ${Date.now() - t}ms errors=`, r.errors);
    console.log(' tech', r.technical.ok, r.technical.data?.trend, r.technical.data?.score.toFixed(2), 'S', r.technical.data?.supports.map(x => x.level.toFixed(0)), 'R', r.technical.data?.resistances.map(x => x.level.toFixed(0)));
    console.log(' ml', r.ml.ok, r.ml.error ?? '', r.ml.ms + 'ms');
    r.ml.data?.horizons.forEach(h => console.log('   ', h.label.padEnd(13), h.direction.padEnd(8), (h.pUp*100).toFixed(0)+'%', 'range', h.bear.toFixed(0), h.base.toFixed(0), h.bull.toFixed(0), 'conf', h.confidence, h.method, h.modelAccuracy != null ? `acc ${(h.modelAccuracy*100).toFixed(0)} vs base ${(h.baselineAccuracy!*100).toFixed(0)}` : ''));
    console.log(' risk', r.risk.data?.level, 'vol', r.risk.data?.annualVol.toFixed(2), 'beta', r.risk.data?.beta?.toFixed(2));
    const g = r.signal.data!; console.log(' SIGNAL', g.type, 'conf', g.confidence, 'comp', g.composite.toFixed(2), 'entry', g.entryLow?.toFixed(0), g.entryHigh?.toFixed(0), 'tgt', g.targetLow?.toFixed(0), g.targetHigh?.toFixed(0), 'stop', g.stop?.toFixed(0), 'rr', g.riskReward?.toFixed(2));
    console.log(' summary:', r.research.summary);
  }
  console.log('total', Date.now() - t0, 'ms');
})().catch(e => { console.error('FAIL', e); process.exit(1); });
