import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useQuery } from '@tanstack/react-query';
import { analyzeStock } from '../../agents/chief';
import { getChart } from '../../agents/market';
import { computeAll } from '../../analytics/indicators';
import { positionSize } from '../../agents/risk';
import { displaySymbol, universeBySymbol } from '../../data/universe';
import type { Range } from '../../data/types';
import { Btn, Card, Change, Disclaimer, ErrorCard, Freshness, Grid, H, Input, KV, Pill, Row, Screen, Segmented, SignalBadge, SkeletonCard, T, Meter } from '../../ui/components';
import { IndicatorPanel, PriceChart, LineChart } from '../../ui/charts';
import { signalColor, useTheme } from '../../ui/theme';
import { compact, crore, inr, num, pct, ratioPct } from '../../lib/format';
import { fmtDate, fmtDateTime } from '../../lib/time';
import { useAlerts, usePredictions, useSettings, useWatch } from '../../store';
import { backend, type ResearchNote } from '../../ai/backend';

type Tab = 'overview' | 'chart' | 'technical' | 'fundamentals' | 'news' | 'ai';
const RANGES: Range[] = ['1D', '1W', '1M', '3M', '6M', '1Y', '3Y', '5Y'];

export default function StockPage() {
  const t = useTheme();
  const { symbol: raw } = useLocalSearchParams<{ symbol: string }>();
  const symbol = String(raw);
  const [tab, setTab] = useState<Tab>('overview');
  const intel = useQuery({ queryKey: ['intel', symbol], queryFn: () => analyzeStock(symbol), staleTime: 5 * 60_000 });
  const watched = useWatch(s => s.lists.some(l => l.symbols.includes(symbol)));
  const { add, remove, lists } = useWatch();
  const logPreds = usePredictions(s => s.log);
  const d = intel.data;
  const q = d?.quote;
  const isIndex = symbol.startsWith('^') || symbol.startsWith('NIFTY_');

  useEffect(() => {
    const ml = d?.ml.data;
    if (!ml) return;
    logPreds(ml.horizons.map(h => ({ symbol, horizonKey: h.key, horizonLabel: h.label, days: h.days, createdAt: ml.createdAt, priceAtPrediction: ml.price, bear: h.bear, base: h.base, bull: h.bull, pUp: h.pUp, direction: h.direction, method: h.method })));
  }, [d?.ml.data, symbol, logPreds]);

  const name = q?.name ?? universeBySymbol[symbol]?.name ?? displaySymbol(symbol);
  return (
    <>
      <Stack.Screen options={{ title: displaySymbol(symbol), headerRight: () => (
        <Pressable hitSlop={10} onPress={() => watched ? lists.forEach(l => l.symbols.includes(symbol) && remove(symbol, l.id)) : add(symbol)} accessibilityLabel="Toggle watchlist">
          <Text style={{ fontSize: 22, color: watched ? '#E8B931' : t.mute }}>{watched ? '★' : '☆'}</Text>
        </Pressable>) }} />
      <Screen onRefresh={() => intel.refetch()} refreshing={intel.isRefetching}>
        <View style={{ marginBottom: 10 }}>
          <T mute size={13}>{name}{universeBySymbol[symbol] ? ` · ${universeBySymbol[symbol].sector}` : ''}</T>
          {q ? <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 2 }}>
            <T size={30} bold="heavy">{isIndex ? num(q.price) : inr(q.price)}</T>
            <View style={{ marginLeft: 10, marginBottom: 6 }}><Change value={q.changePct} bg /></View>
          </View> : intel.isLoading ? <T mute>Loading price…</T> : null}
          {q ? <Freshness asOf={q.asOf} delayMin={q.delayMinutes} source={q.source} /> : null}
          {d?.signal.data && !isIndex ? <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}><SignalBadge type={d.signal.data.type} /><T faint size={12} style={{ marginLeft: 8 }}>{d.signal.data.type !== 'No trade' ? `${d.signal.data.confidence}% confidence · ` : ''}research signal</T></View> : null}
        </View>
        <Segmented scroll value={tab} onChange={setTab} options={[
          { label: 'Overview', value: 'overview' }, { label: 'Chart', value: 'chart' }, { label: 'Technical', value: 'technical' },
          ...(!isIndex ? [{ label: 'Fundamentals', value: 'fundamentals' as Tab }] : []), { label: 'News', value: 'news' }, { label: 'AI Intelligence', value: 'ai' }]} />

        {intel.isLoading ? <><SkeletonCard lines={4} /><SkeletonCard lines={6} /></> : intel.error ? <ErrorCard error={intel.error} onRetry={() => intel.refetch()} /> : d ? <>
          {d.errors.length ? <Card style={{ borderColor: t.warn }}>{d.errors.map(e => <T key={e} size={12.5} color={t.warn}>⚠ {e}</T>)}</Card> : null}
          {tab === 'overview' && <Overview d={d} isIndex={isIndex} onTab={setTab} />}
          {tab === 'chart' && <ChartTab symbol={symbol} levels={d.technical.data} />}
          {tab === 'technical' && <TechnicalTab d={d} />}
          {tab === 'fundamentals' && <FundamentalsTab d={d} />}
          {tab === 'news' && <NewsTab d={d} />}
          {tab === 'ai' && <AITab d={d} isIndex={isIndex} />}
        </> : null}
        <Disclaimer />
      </Screen>
    </>
  );
}

type Intel = Awaited<ReturnType<typeof analyzeStock>>;

function Overview({ d, isIndex, onTab }: { d: Intel; isIndex: boolean; onTab: (t: Tab) => void }) {
  const t = useTheme(); const q = d.quote, f = d.fundamentals;
  const c = d.daily?.candles ?? [];
  const last = c[c.length - 1];
  const yr = c.slice(-252);
  const hi52 = q?.week52High ?? (yr.length ? Math.max(...yr.map(x => x.h)) : undefined), lo52 = q?.week52Low ?? (yr.length ? Math.min(...yr.map(x => x.l)) : undefined);
  return <>
    <Card>
      <H>Market information</H>
      <Grid>
        <KV label="Previous close" value={num(q?.prevClose)} />
        <KV label="Open" value={num(q?.open ?? last?.o)} />
        <KV label="Day high" value={num(q?.dayHigh ?? last?.h)} />
        <KV label="Day low" value={num(q?.dayLow ?? last?.l)} />
        <KV label="52-week high" value={num(hi52)} />
        <KV label="52-week low" value={num(lo52)} />
        <KV label="Volume" value={compact(q?.volume ?? last?.v)} />
        {!isIndex && <KV label="Market cap" value={crore(q?.marketCap ?? f?.marketCap)} />}
        {!isIndex && <KV label="P/E (TTM)" value={num(q?.pe ?? f?.pe)} />}
        {!isIndex && <KV label="P/B" value={num(q?.pb ?? f?.pb)} />}
        {!isIndex && <KV label="EPS (TTM)" value={num(q?.eps ?? f?.eps)} />}
        {!isIndex && <KV label="Dividend yield" value={pct(q?.dividendYield ?? f?.dividendYield, 2, false)} />}
        {!isIndex && <KV label="Sector" value={f?.sector ?? universeBySymbol[d.symbol]?.sector ?? '—'} />}
        {!isIndex && <KV label="Industry" value={f?.industry ?? '—'} />}
      </Grid>
      {hi52 && lo52 && q ? <View style={{ marginTop: 8 }}>
        <T faint size={11.5}>52-week range position</T>
        <View style={{ height: 6, backgroundColor: t.card2, borderRadius: 3, marginTop: 6 }}><View style={{ position: 'absolute', left: `${Math.max(0, Math.min(1, (q.price - lo52) / ((hi52 - lo52) || 1))) * 100}%`, width: 10, height: 10, top: -2, marginLeft: -5, borderRadius: 5, backgroundColor: t.accent }} /></View>
      </View> : null}
    </Card>
    {c.length ? <Card><H right={<Pressable onPress={() => onTab('chart')}><T color={t.accent} size={13} bold>Full chart →</T></Pressable>}>6 months</H><PriceChart candles={c.slice(-126)} mode="line" height={180} overlays={[{ values: computeAll(c).sma50.slice(-126), color: t.chart.sma50, label: '50-day avg' }]} /></Card> : null}
    {!isIndex && d.signal.data ? <Card onPress={() => onTab('ai')}>
      <H right={<SignalBadge type={d.signal.data.type} size="sm" />}>Research summary</H>
      <T size={13.5} style={{ lineHeight: 20 }}>{d.research.summary}</T>
      <T color={t.accent} size={13} bold style={{ marginTop: 8 }}>See full AI intelligence →</T>
    </Card> : null}
    {f?.summary ? <Card><H>About the company</H><T mute size={13} numberOfLines={8}>{f.summary}</T>{f.website ? <Pressable onPress={() => WebBrowser.openBrowserAsync(f.website as string)}><T color={t.accent} size={12.5} style={{ marginTop: 6 }}>{f.website}</T></Pressable> : null}</Card> : null}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Btn small kind="ghost" title="Compare" onPress={() => router.push({ pathname: '/compare', params: { symbols: d.symbol } })} />
      <Btn small kind="ghost" title="Backtest a strategy" onPress={() => router.push({ pathname: '/backtest', params: { symbol: d.symbol } })} />
      <Btn small kind="ghost" title="Price alert" onPress={() => router.push({ pathname: '/alerts', params: { symbol: d.symbol } })} />
      {!isIndex ? <Btn small kind="ghost" title="Record a trade" onPress={() => router.push({ pathname: '/txn', params: { symbol: d.symbol } })} /> : null}
    </View>
  </>;
}

function ChartTab({ symbol, levels }: { symbol: string; levels?: Intel['technical']['data'] }) {
  const t = useTheme();
  const [range, setRange] = useState<Range>('6M');
  const [mode, setMode] = useState<'candle' | 'line'>('candle');
  const [ind, setInd] = useState<'sma' | 'ema' | 'bb' | 'vwap' | 'none'>('sma');
  const [cmp, setCmp] = useState(false);
  const ch = useQuery({ queryKey: ['chart', symbol, range], queryFn: () => getChart(symbol, range) });
  const nifty = useQuery({ queryKey: ['chart', '^NSEI', range], queryFn: () => getChart('^NSEI', range), enabled: cmp });
  const cs = ch.data?.candles ?? [];
  const I = useMemo(() => computeAll(cs), [cs]);
  const overlays = ind === 'sma' ? [{ values: I.sma20, color: t.chart.sma20, label: 'SMA 20' }, { values: I.sma50, color: t.chart.sma50, label: 'SMA 50' }, { values: I.sma200, color: t.chart.sma200, label: 'SMA 200' }]
    : ind === 'ema' ? [{ values: I.ema9, color: t.chart.sma20, label: 'EMA 9' }, { values: I.ema21, color: t.chart.sma50, label: 'EMA 21' }, { values: I.ema50, color: t.chart.sma200, label: 'EMA 50' }]
    : ind === 'bb' ? [{ values: I.bb.upper, color: t.chart.sma200, label: 'Upper band', dashed: true }, { values: I.bb.mid, color: t.chart.sma50, label: 'Middle' }, { values: I.bb.lower, color: t.chart.sma200, label: 'Lower band', dashed: true }]
    : ind === 'vwap' ? [{ values: I.vwap, color: t.chart.vwap, label: range === '1D' || range === '1W' ? 'Session VWAP' : 'Cumulative VWAP' }] : [];
  const lv = levels ? [...levels.supports.slice(0, 2).map(s => ({ y: s.level, color: t.up, label: `S ${num(s.level, 0)}` })), ...levels.resistances.slice(0, 2).map(s => ({ y: s.level, color: t.down, label: `R ${num(s.level, 0)}` }))] : [];
  return <>
    <Segmented scroll value={range} onChange={setRange} options={RANGES.map(r => ({ label: r, value: r }))} />
    <Card>
      {ch.isLoading ? <T mute>Loading chart…</T> : ch.error ? <ErrorCard error={ch.error} onRetry={() => ch.refetch()} /> :
        <PriceChart candles={cs} overlays={overlays} mode={mode} levels={range === '1D' || range === '1W' ? [] : lv} intraday={range === '1D' || range === '1W'} />}
      <Segmented value={mode} onChange={setMode} options={[{ label: 'Candles', value: 'candle' }, { label: 'Line', value: 'line' }]} />
      <Segmented scroll value={ind} onChange={setInd} options={[{ label: 'SMA', value: 'sma' }, { label: 'EMA', value: 'ema' }, { label: 'Bollinger', value: 'bb' }, { label: 'VWAP', value: 'vwap' }, { label: 'None', value: 'none' }]} />
      {cs.length > 30 ? <>
        <IndicatorPanel label="RSI (14)" series={[I.rsi]} bands={[30, 70]} color={[t.accent]} />
        <IndicatorPanel label="MACD (12, 26, 9)" series={[I.macd.line, I.macd.signal]} histogram={I.macd.hist} color={[t.chart.sma20, t.chart.sma50]} />
      </> : null}
    </Card>
    <Card>
      <H right={<Btn small kind="ghost" title={cmp ? 'Hide' : 'Show'} onPress={() => setCmp(!cmp)} />}>Compare with NIFTY 50</H>
      {cmp && nifty.data && cs.length ? (() => {
        const n0 = nifty.data.candles[0]?.c, s0 = cs[0].c;
        return <LineChart format={v => `${v.toFixed(0)}`} series={[
          { label: displaySymbol(symbol), color: t.accent, values: cs.map(c => ({ t: c.t, v: (c.c / s0) * 100 })) },
          { label: 'NIFTY 50', color: t.mute, values: nifty.data.candles.map(c => ({ t: c.t, v: (c.c / n0) * 100 })) }]} />;
      })() : <T mute size={13}>Rebased to 100 at the start of the range.</T>}
    </Card>
  </>;
}

function TechnicalTab({ d }: { d: Intel }) {
  const t = useTheme(); const x = d.technical.data;
  if (!x) return <ErrorCard error={d.technical.error ?? 'Technical analysis unavailable'} />;
  return <>
    <Card>
      <H right={<Pill label={`${x.trend} · ${x.trendStrength}`} color={x.trend === 'Uptrend' ? t.up : x.trend === 'Downtrend' ? t.down : t.warn} />}>Trend & momentum</H>
      <Meter value={x.score} labels={['Bearish', 'Neutral', 'Bullish']} />
      <T mute size={12.5} style={{ marginTop: 8 }}>Momentum: {x.momentum}{x.breakout ? ` · ${x.breakout}` : ''}{x.breakdown ? ` · ${x.breakdown}` : ''}</T>
    </Card>
    <Card>
      <H>Indicators</H>
      <Grid>
        <KV label="RSI (14)" value={num(x.rsi, 1)} color={(x.rsi ?? 50) > 70 ? t.down : (x.rsi ?? 50) < 30 ? t.up : undefined} />
        <KV label="MACD / signal" value={`${num(x.macd)} / ${num(x.macdSignal)}`} />
        <KV label="ADX (14)" value={num(x.adx, 1)} />
        <KV label="ATR (14)" value={`${num(x.atr)} (${num(x.atrPct, 1)}%)`} />
        <KV label="SMA 20" value={num(x.sma20)} />
        <KV label="SMA 50" value={num(x.sma50)} />
        <KV label="SMA 200" value={num(x.sma200)} />
        <KV label="EMA 21" value={num(x.ema21)} />
        <KV label="Bollinger upper" value={num(x.bbUpper)} />
        <KV label="Bollinger lower" value={num(x.bbLower)} />
        <KV label="Volume vs 20-day" value={x.volRatio ? `${x.volRatio.toFixed(2)}×` : '—'} />
        <KV label="Volume profile POC (6M)" value={num(x.poc)} />
      </Grid>
    </Card>
    <Card>
      <H>Support & resistance</H>
      {x.resistances.slice().reverse().map(r => <Row key={'r' + r.level}><T style={{ flex: 1 }} color={t.down} bold>Resistance</T><T>{num(r.level)}</T><T faint size={12}>  {r.touches} touches</T></Row>)}
      <Row><T style={{ flex: 1 }} bold>Price</T><T bold>{num(x.price)}</T></Row>
      {x.supports.map(s => <Row key={'s' + s.level}><T style={{ flex: 1 }} color={t.up} bold>Support</T><T>{num(s.level)}</T><T faint size={12}>  {s.touches} touches</T></Row>)}
      {!x.supports.length && !x.resistances.length ? <T mute size={13}>No clustered swing levels found in the last year.</T> : null}
    </Card>
    <Card><H>Evidence</H>{x.evidence.map(e => <EvidenceRow key={e.label} e={e} />)}</Card>
  </>;
}

function EvidenceRow({ e }: { e: { label: string; detail: string; score: number } }) {
  const t = useTheme();
  return <Row><View style={{ flex: 1, paddingRight: 8 }}><T bold size={13.5}>{e.label}</T><T mute size={12.5}>{e.detail}</T></View><Pill small label={e.score > 0 ? `+${e.score}` : String(e.score)} color={e.score > 0 ? t.up : e.score < 0 ? t.down : t.warn} bg={e.score > 0 ? t.upBg : e.score < 0 ? t.downBg : t.warnBg} /></Row>;
}

function FundamentalsTab({ d }: { d: Intel }) {
  const t = useTheme(); const f = d.fundamentals, a = d.fundamental.data;
  if (!f) return <Card><T bold>Fundamentals unavailable</T><T mute size={13} style={{ marginTop: 6 }}>The free data source didn't return financial statements for this stock just now (it rate-limits often). Pull down to retry in a minute. A licensed provider (see Settings → Data source) would make this reliable.</T></Card>;
  const q = [...(f.quarterly ?? [])].reverse(), an = [...(f.annual ?? [])].reverse();
  return <>
    {a ? <Card><H right={<Pill label={`${a.strength} · ${a.valuation}`} color={a.strength === 'Strong' ? t.up : a.strength === 'Weak' ? t.down : t.warn} />}>Fundamental assessment</H>
      <T mute size={12.5}>{a.valuationNote}{a.growthTrend ? ` · ${a.growthTrend}` : ''}</T>
      {a.deterioration.map(x => <T key={x} size={12.5} color={t.down}>⚠ {x}</T>)}
      {a.evidence.map(e => <EvidenceRow key={e.label} e={e} />)}
    </Card> : null}
    <Card>
      <H>Key ratios</H>
      <Grid>
        <KV label="Revenue growth (YoY)" value={ratioPct(f.revenueGrowth)} color={(f.revenueGrowth ?? 0) >= 0 ? t.up : t.down} />
        <KV label="Earnings growth (YoY)" value={ratioPct(f.earningsGrowth)} color={(f.earningsGrowth ?? 0) >= 0 ? t.up : t.down} />
        <KV label="Operating margin" value={ratioPct(f.operatingMargin)} />
        <KV label="Net profit margin" value={ratioPct(f.profitMargin)} />
        <KV label="ROE" value={ratioPct(f.roe)} />
        <KV label="ROA" value={ratioPct(f.roa)} />
        <KV label="Debt / equity" value={f.debtToEquity != null ? `${(f.debtToEquity / 100).toFixed(2)}×` : '—'} />
        <KV label="Current ratio" value={num(f.currentRatio)} />
        <KV label="Free cash flow" value={crore(f.freeCashflow)} />
        <KV label="Operating cash flow" value={crore(f.operatingCashflow)} />
        <KV label="Total cash" value={crore(f.totalCash)} />
        <KV label="Total debt" value={crore(f.totalDebt)} />
        <KV label="Forward P/E" value={num(f.forwardPe)} />
        <KV label="Beta" value={num(f.beta)} />
      </Grid>
      <T faint size={11}>ROCE is not provided by the current data source.</T>
    </Card>
    {q.length ? <Card><H>Quarterly results</H>
      <LineChart height={140} format={v => crore(v)} series={[{ label: 'Revenue', color: t.accent, values: q.map((x, i) => ({ t: Date.parse(x.date) || i, v: x.revenue ?? 0 })) }, { label: 'Net profit', color: t.up, values: q.map((x, i) => ({ t: Date.parse(x.date) || i, v: x.netIncome ?? 0 })) }]} />
      {q.slice().reverse().map(x => <Row key={x.date}><T style={{ flex: 1 }} size={13}>{x.date}</T><T size={13}>{crore(x.revenue)}</T><T size={13} color={(x.netIncome ?? 0) >= 0 ? t.up : t.down}>   {crore(x.netIncome)}</T></Row>)}
    </Card> : null}
    {an.length ? <Card><H>Annual results</H>{an.slice().reverse().map(x => <Row key={x.date}><T style={{ flex: 1 }} size={13}>FY ending {x.date}</T><T size={13}>{crore(x.revenue)}</T><T size={13} color={(x.netIncome ?? 0) >= 0 ? t.up : t.down}>   {crore(x.netIncome)}</T></Row>)}</Card> : null}
    <Card><H>Shareholding</H>
      <Grid><KV label="Insiders / promoters" value={ratioPct(f.insidersPct)} /><KV label="Institutions (FII + DII)" value={ratioPct(f.institutionsPct)} /></Grid>
      <T faint size={11.5}>The free source doesn't split FII and DII or give quarterly changes. NSE/BSE shareholding filings have that detail.</T>
    </Card>
    {f.targetMean ? <Card><H>Analyst consensus (third-party)</H><Grid><KV label="Mean target" value={inr(f.targetMean)} /><KV label="Recommendation" value={f.recommendation ?? '—'} /><KV label="Analysts" value={String(f.analystCount ?? '—')} /></Grid></Card> : null}
    <T faint size={11} style={{ textAlign: 'center' }}>Source: {f.source}, fetched {fmtDateTime(f.fetchedAt)}</T>
  </>;
}

function NewsTab({ d }: { d: Intel }) {
  const t = useTheme(); const n = d.news.data;
  if (!n?.items.length) return <Card><T mute>No company news found in the last 30 days.</T></Card>;
  return <Card>
    <H right={<T faint size={12}>{n.positive}▲ {n.negative}▼</T>}>Company news</H>
    {n.catalysts.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>{n.catalysts.map(c => <Pill key={c} small label={c} />)}</View> : null}
    {n.items.map(x => (
      <Row key={x.id} onPress={() => WebBrowser.openBrowserAsync(x.link)}>
        <View style={{ flex: 1 }}>
          <T size={13.5}><Text style={{ color: x.tone > 0 ? t.up : x.tone < 0 ? t.down : t.faint }}>● </Text>{x.title}</T>
          <T faint size={11.5}>{x.publisher} · {fmtDateTime(x.time)}{x.catalyst ? ` · ${x.catalyst}` : ''}{x.unverified ? ' · ⚠ unverified wording' : ''}</T>
        </View>
      </Row>
    ))}
    <T faint size={11} style={{ marginTop: 8 }}>Tone is keyword-based and approximate. Tap a headline to read the original source.</T>
  </Card>;
}

function AITab({ d, isIndex }: { d: Intel; isIndex: boolean }) {
  const t = useTheme();
  const s = d.signal.data, ml = d.ml.data, r = d.research, risk = d.risk.data;
  const { capital, riskPerTrade, backendLinked } = useSettings();
  const [cap, setCap] = useState(String(capital));
  const [deep, setDeep] = useState<{ loading: boolean; note?: ResearchNote; model?: string; at?: string; err?: string }>({ loading: false });
  const entry = s?.entryLow && s?.entryHigh ? (s.entryLow + s.entryHigh) / 2 : s?.price;
  const ps = s?.stop && entry && (s.type === 'Potential Buy' || s.type === 'Hold') ? positionSize(Number(cap) || 0, riskPerTrade, entry, s.stop) : null;
  const runDeep = async () => {
    setDeep({ loading: true });
    try { const out = await backend.researchNote(d.symbol); setDeep({ loading: false, note: out.note, model: out.model, at: out.generated_at }); }
    catch (e: any) { setDeep({ loading: false, err: e?.message ?? String(e) }); }
  };
  return <>
    <Card onPress={() => router.push({ pathname: '/predict/[symbol]', params: { symbol: d.symbol } })} style={{ borderColor: t.accent }}>
      <T bold color={t.accent}>Price predictions from different perspectives →</T>
      <T mute size={12.5}>Statistical, trend, mean-reversion, momentum, market-beta and technical views, each with its tested track record.</T>
    </Card>
    {!isIndex ? <Card onPress={() => router.push({ pathname: '/research/[symbol]', params: { symbol: d.symbol } })} style={{ borderColor: t.accent }}>
      <T bold color={t.accent}>Multi-agent research (server) →</T>
      <T mute size={12.5}>9 independent Gemini agents, adversarial review, citation audit and walk-forward validated forecasts.</T>
    </Card> : null}
    {!isIndex && s ? <Card style={{ borderColor: signalColor(t, s.type) }}>
      <H right={<T faint size={11}>Updated {fmtDateTime(s.createdAt)}</T>}>Buy/Sell signal intelligence</H>
      <SignalBadge type={s.type} size="lg" />
      {s.type === 'No trade' ? <T mute size={13} style={{ marginTop: 8 }}>{s.reasoning[0]}</T> : <>
        <Grid>
          <KV label="Current price" value={inr(s.price)} />
          <KV label="Confidence" value={`${s.confidence}%`} />
          {s.entryLow ? <KV label={s.type === 'Potential Buy' || s.type === 'Hold' ? 'Entry zone' : 'Exit zone'} value={`${inr(s.entryLow, 0)}–${inr(s.entryHigh, 0)}`} /> : null}
          {s.targetLow ? <KV label="Target range" value={`${inr(Math.min(s.targetLow, s.targetHigh ?? s.targetLow), 0)}–${inr(Math.max(s.targetLow, s.targetHigh ?? s.targetLow), 0)}`} /> : null}
          {s.stop ? <KV label={s.type === 'Potential Buy' || s.type === 'Hold' ? 'Stop-loss / invalidation' : 'Invalidation (signal wrong above)'} value={inr(s.stop, 0)} color={t.down} /> : null}
          <KV label="Risk / reward" value={s.riskReward ? `1 : ${s.riskReward.toFixed(1)}` : '—'} />
          <KV label="Holding period" value={s.holding} />
          <KV label="Signal expires" value={fmtDate(s.expiresAt)} />
        </Grid>
      </>}
      <T bold size={13} style={{ marginTop: 10 }} color={t.up}>Supporting evidence</T>
      {s.supporting.length ? s.supporting.map(e => <T key={e.label} size={12.5} mute>• {e.label}: {e.detail}</T>) : <T size={12.5} mute>None</T>}
      <T bold size={13} style={{ marginTop: 8 }} color={t.down}>Reasons against</T>
      {s.against.length ? s.against.map(e => <T key={e.label} size={12.5} mute>• {e.label}: {e.detail}</T>) : <T size={12.5} mute>None found</T>}
      <T bold size={13} style={{ marginTop: 8 }}>How the agents voted</T>
      {s.reasoning.map(x => <T key={x} size={12} faint>• {x}</T>)}
      <T faint size={11} style={{ marginTop: 8 }}>AI-generated research signal from {s.groupsAvailable} analysis groups, {s.groupsAgreeing} agreeing. Not a guaranteed outcome or personalised recommendation. Data as of {fmtDate(s.dataAsOf)}.</T>
    </Card> : null}

    {ps && ps.qty > 0 ? <Card>
      <H>Position-sizing scenario (Risk agent)</H>
      <Input label="Capital (₹)" keyboardType="numeric" value={cap} onChangeText={setCap} />
      <T size={13}>Risking {(riskPerTrade * 100).toFixed(1)}% of capital between entry {inr(entry, 0)} and stop {inr(s?.stop, 0)}:</T>
      <Grid><KV label="Quantity" value={String(ps.qty)} /><KV label="Position value" value={inr(ps.amount, 0)} /><KV label="Max loss at stop" value={inr(ps.maxLoss, 0)} color={t.down} /><KV label="Share of capital" value={`${(ps.pctOfCapital * 100).toFixed(1)}%`} /></Grid>
      <T faint size={11}>An illustration of risk control, capped at 20% of capital per position. Not a recommendation to trade.</T>
    </Card> : null}

    {risk ? <Card>
      <H right={<Pill label={`${risk.level} risk`} color={risk.level === 'Low' ? t.up : risk.level === 'Moderate' ? t.warn : t.down} />}>Risk profile</H>
      <Grid>
        <KV label="Volatility (annualised)" value={`${(risk.annualVol * 100).toFixed(1)}%`} />
        <KV label="Max drawdown (1Y)" value={`${(risk.maxDrawdown1y * 100).toFixed(1)}%`} color={t.down} />
        <KV label="1-day VaR (95%)" value={`${(risk.var95_1d * 100).toFixed(2)}%`} />
        <KV label="Beta vs NIFTY" value={num(risk.beta)} />
        <KV label="Worst day (1Y)" value={`${(risk.worstDay * 100).toFixed(2)}%`} />
        <KV label="Best day (1Y)" value={`${(risk.bestDay * 100).toFixed(2)}%`} />
      </Grid>
    </Card> : null}

    {ml ? <Card>
      <H right={<T faint size={11}>{fmtDateTime(ml.createdAt)}</T>}>AI price prediction</H>
      <T faint size={11.5} style={{ marginBottom: 6 }}>Probabilistic estimates from price history, not actual prices. Ranges show the 10th–90th percentile of historical outcomes, adjusted for current volatility ({ml.volRegime.toFixed(2)}× normal). Based on data up to {fmtDate(ml.dataAsOf)}.</T>
      {ml.horizons.map(h => (
        <View key={h.key} style={{ borderTopWidth: 1, borderTopColor: t.line, paddingVertical: 9 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T bold size={13.5}>{h.label}</T>
            <T bold size={13} color={h.direction === 'Up' ? t.up : h.direction === 'Down' ? t.down : t.warn}>{h.direction} · {(h.pUp * 100).toFixed(0)}% chance higher</T>
          </View>
          <View style={{ flexDirection: 'row', marginTop: 4 }}>
            <View style={{ flex: 1 }}><T faint size={11}>Bear (10%)</T><T size={13} color={t.down}>{inr(h.bear, 0)}</T></View>
            <View style={{ flex: 1 }}><T faint size={11}>Base (median)</T><T size={13}>{inr(h.base, 0)}</T></View>
            <View style={{ flex: 1 }}><T faint size={11}>Bull (90%)</T><T size={13} color={t.up}>{inr(h.bull, 0)}</T></View>
            <View style={{ width: 62, alignItems: 'flex-end' }}><T faint size={11}>Confidence</T><T size={13}>{h.confidence}%</T></View>
          </View>
          <T faint size={11}>{h.method}{h.modelAccuracy != null ? ` · out-of-sample accuracy ${(h.modelAccuracy * 100).toFixed(0)}% vs baseline ${(h.baselineAccuracy! * 100).toFixed(0)}%` : ''} · {h.samples} samples</T>
          {h.drivers.length ? <T faint size={11}>Drivers: {h.drivers.join('; ')}</T> : null}
          {h.notes.map(nn => <T key={nn} size={11} color={t.warn}>{nn}</T>)}
        </View>
      ))}
      <Btn small kind="ghost" title="Prediction history vs outcomes" style={{ marginTop: 8, alignSelf: 'flex-start' }} onPress={() => router.push('/predictions')} />
    </Card> : d.ml.error ? <Card><T mute size={13}>Prediction unavailable: {d.ml.error}</T></Card> : null}

    {!isIndex ? <Card>
      <H right={<Pill label={`Outlook: ${r.outlook}`} />}>Research report</H>
      <T size={13.5} style={{ lineHeight: 20, marginBottom: 8 }}>{r.summary}</T>
      <T bold size={13} color={t.up}>Bullish factors</T>{(r.bullish.length ? r.bullish : ['None identified']).map(x => <T key={x} size={12.5} mute>• {x}</T>)}
      <T bold size={13} color={t.down} style={{ marginTop: 6 }}>Bearish factors</T>{(r.bearish.length ? r.bearish : ['None identified']).map(x => <T key={x} size={12.5} mute>• {x}</T>)}
      <T bold size={13} style={{ marginTop: 6 }}>Key risks</T>{(r.risks.length ? r.risks : ['None identified']).map(x => <T key={x} size={12.5} mute>• {x}</T>)}
      <T bold size={13} style={{ marginTop: 6 }}>Upcoming catalysts</T>{(r.catalysts.length ? r.catalysts : ['None identified in available data']).map(x => <T key={x} size={12.5} mute>• {x}</T>)}
    </Card> : null}

    <Card>
      <H>AI research note (Gemini)</H>
      {!backendLinked ? <><T mute size={13}>Link this phone to your MarketMind server in Settings to generate a tool-grounded research note.</T><Btn small kind="ghost" title="Open Settings" style={{ marginTop: 8, alignSelf: 'flex-start' }} onPress={() => router.push('/settings')} /></>
        : deep.note ? <NoteView note={deep.note} model={deep.model} at={deep.at} />
        : deep.err ? <><T color={t.down} size={13}>{deep.err}</T><Btn small kind="ghost" title="Retry" onPress={runDeep} style={{ marginTop: 8, alignSelf: 'flex-start' }} /></>
        : <Btn title="Generate research note" loading={deep.loading} onPress={runDeep} />}
      {deep.loading ? <T faint size={11.5} style={{ marginTop: 6 }}>Gemini is gathering data through MarketMind's tools, then producing a schema-validated note. This can take up to a minute.</T> : null}
    </Card>
  </>;
}

function NoteView({ note, model, at }: { note: ResearchNote; model?: string; at?: string }) {
  const t = useTheme();
  const list = (title: string, items: string[], color?: string) => items.length ? <><T bold size={13} color={color} style={{ marginTop: 8 }}>{title}</T>{items.map(x => <T key={x} size={12.5} mute>• {x}</T>)}</> : null;
  return <View>
    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}><Pill label={`Outlook: ${note.outlook}`} /><Pill label={`Confidence: ${note.confidence}`} /></View>
    <T size={13.5} style={{ lineHeight: 20 }}>{note.summary}</T>
    {list('Bullish factors', note.bullish_factors, t.up)}
    {list('Bearish factors', note.bearish_factors, t.down)}
    {list('Key risks', note.key_risks)}
    {list('Catalysts to watch', note.catalysts_to_watch)}
    {list('What would invalidate this view', note.invalidation_conditions)}
    {list('Open questions', note.open_questions)}
    {list('Sources', note.citations)}
    <T faint size={11} style={{ marginTop: 8 }}>AI interpretation by {model} of data as of {note.as_of}; generated {at ? new Date(at).toLocaleString('en-IN') : ''}. Validated against a fixed schema. Not investment advice.</T>
  </View>;
}
