import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { backend, BackendError, type ResearchRun, type Point } from '../../ai/backend';
import { displaySymbol } from '../../data/universe';
import { Btn, Card, Disclaimer, Empty, Grid, H, KV, Pill, Row, Screen, Segmented, T } from '../../ui/components';
import { useTheme } from '../../ui/theme';
import { inr } from '../../lib/format';
import { fmtDateTime } from '../../lib/time';

type Tab = 'summary' | 'agents' | 'forecast' | 'audit' | 'evidence';
const STANCE_COLOR = (t: ReturnType<typeof useTheme>, s?: string) => s === 'positive' ? t.up : s === 'negative' ? t.down : s === 'mixed' ? t.warn : t.mute;
const LABEL_COLOR = (t: ReturnType<typeof useTheme>, l: string) => l.startsWith('Positive') ? t.up : l.startsWith('Negative') || l.includes('invalid') ? t.down : l === 'Caution' ? t.warn : t.mute;

export default function ResearchScreen() {
  const t = useTheme();
  const qc = useQueryClient();
  const { symbol: raw, runId } = useLocalSearchParams<{ symbol: string; runId?: string }>();
  const symbol = String(raw);
  const [tab, setTab] = useState<Tab>('summary');
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number>();
  const runs = useQuery({ queryKey: ['researchRuns', symbol], queryFn: () => backend.researchRuns(symbol), retry: 0 });
  const latestId = runId ?? runs.data?.[0]?.run_id;
  const run = useQuery({ queryKey: ['researchRun', latestId], queryFn: () => backend.getRun(latestId as string), enabled: !!latestId, retry: 0 });

  const start = async () => {
    setRunning(true); setErr(null); setStartedAt(Date.now());
    try { const r = await backend.runResearch(symbol); qc.setQueryData(['researchRun', r.run_id], r); await runs.refetch(); }
    catch (e: any) { setErr(e instanceof BackendError ? e.message : String(e?.message ?? e)); }
    finally { setRunning(false); }
  };
  const r = run.data;
  return (
    <>
      <Stack.Screen options={{ title: `${displaySymbol(symbol)} · Agent research` }} />
      <Screen onRefresh={() => runs.refetch()} refreshing={runs.isRefetching}>
        <Card>
          <T mute size={13}>Runs 9 independent specialist agents (Gemini), an adversarial reviewer, a deterministic auditor and signal engine, and walk-forward validated forecasts on your MarketMind server. It takes about 1–3 minutes.</T>
          <Btn title={running ? 'Agents working…' : r ? 'Run new research' : 'Run multi-agent research'} loading={running} onPress={start} style={{ marginTop: 10 }} />
          {running && startedAt ? <T faint size={11.5} style={{ marginTop: 6 }}>Started {new Date(startedAt).toLocaleTimeString('en-IN')}. Keep the app open.</T> : null}
          {err ? <T color={t.down} size={13} style={{ marginTop: 8 }}>{err}</T> : null}
          {runs.isError ? <T color={t.warn} size={12.5} style={{ marginTop: 8 }}>{(runs.error as Error).message}</T> : null}
        </Card>
        {!r && !running && !run.isLoading ? <Empty title="No research run yet" body="Run the pipeline to see each agent's conclusion, disagreements, the audit and validated forecasts." /> : null}
        {r ? <>
          <Card style={{ borderColor: LABEL_COLOR(t, r.signal.label) }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ color: LABEL_COLOR(t, r.signal.label), fontSize: 20, fontWeight: '800', flex: 1 }}>{r.signal.label}</Text>
              <Pill label={`score ${r.signal.score >= 0 ? '+' : ''}${r.signal.score.toFixed(2)}`} />
            </View>
            <T faint size={11.5}>{r.name} · {inr(r.latest_price)} as of {fmtDateTime(Date.parse(r.price_time))} (delayed) · run {fmtDateTime(Date.parse(r.generated_at))} · {r.duration_seconds}s</T>
            <Grid>
              <KV label="Research horizon" value={r.signal.research_horizon} />
              <KV label="Invalidation level" value={inr(r.signal.invalidation_level)} color={t.down} />
              {Object.entries(r.signal.target_scenarios).map(([k, v]) => <KV key={k} label={`Target (${k})`} value={inr(v)} />)}
              <KV label="Risk / reward" value={r.signal.risk_reward != null ? `1 : ${r.signal.risk_reward}` : '—'} />
              <KV label="Review by" value={r.signal.review_by} />
            </Grid>
            <T bold size={12.5} style={{ marginTop: 6 }}>How the score was computed (deterministic)</T>
            {r.signal.components.map(c => <T key={c.component} size={12} mute>• {c.component}: {c.score >= 0 ? '+' : ''}{c.score} × weight {c.weight}</T>)}
            <T faint size={11} style={{ marginTop: 6 }}>{r.signal.note}</T>
          </Card>
          <Segmented scroll value={tab} onChange={setTab} options={[{ label: 'Report', value: 'summary' }, { label: 'Agents', value: 'agents' }, { label: 'Forecast', value: 'forecast' }, { label: `Audit ${r.audit.passed ? '✓' : '⚠'}`, value: 'audit' }, { label: `Evidence (${Object.keys(r.evidence).length})`, value: 'evidence' }]} />
          {tab === 'summary' && <ReportTab r={r} />}
          {tab === 'agents' && <AgentsTab r={r} />}
          {tab === 'forecast' && <ForecastTab r={r} />}
          {tab === 'audit' && <AuditTab r={r} />}
          {tab === 'evidence' && <EvidenceTab r={r} />}
          {r.data_errors.length ? <Card style={{ borderColor: t.warn }}><H>Data limitations in this run</H>{r.data_errors.map(e => <T key={e} size={12} color={t.warn}>⚠ {e}</T>)}</Card> : null}
          <T faint size={11} style={{ textAlign: 'center' }}>Versions: {Object.entries(r.versions).map(([k, v]) => `${k}=${v}`).join(' · ')}</T>
        </> : null}
        <Disclaimer />
      </Screen>
    </>
  );
}

function Cite({ ids }: { ids: string[] }) {
  const t = useTheme();
  return ids?.length ? <Text style={{ color: t.accent, fontSize: 11 }}> [{ids.join(', ')}]</Text> : <Text style={{ color: t.warn, fontSize: 11 }}> [uncited]</Text>;
}
function Points({ title, items, color }: { title: string; items?: Point[]; color?: string }) {
  if (!items?.length) return null;
  return <><T bold size={13} color={color} style={{ marginTop: 8 }}>{title}</T>{items.map((p, i) => <T key={i} size={12.5} mute>• {p.claim}<Cite ids={p.evidence_ids} /></T>)}</>;
}

function ReportTab({ r }: { r: ResearchRun }) {
  const t = useTheme(); const f = r.final_report;
  if (!f) return <Card><T color={t.warn}>The final report agent didn't complete in this run (see Agents). The signal, forecasts and audit above are still valid.</T></Card>;
  return <Card>
    <H right={<Pill label={`Confidence: ${f.research_confidence}`} />}>{f.headline}</H>
    <T size={13.5} style={{ lineHeight: 20 }}>{f.business_overview}</T>
    <Points title="Bull case" items={f.bull_case} color={t.up} />
    <T bold size={13} style={{ marginTop: 8 }}>Base case</T><T size={12.5} mute>{f.base_case}</T>
    <Points title="Bear case" items={f.bear_case} color={t.down} />
    <Points title="Key risks" items={f.key_risks} />
    {f.agent_disagreements.length ? <><T bold size={13} color={t.warn} style={{ marginTop: 8 }}>Where agents disagree</T>{f.agent_disagreements.map(x => <T key={x} size={12.5} mute>• {x}</T>)}</> : null}
    <T bold size={13} style={{ marginTop: 8 }}>What would change the view</T>{f.what_would_change_the_view.map(x => <T key={x} size={12.5} mute>• {x}</T>)}
    {f.open_questions.length ? <><T bold size={13} style={{ marginTop: 8 }}>Open questions</T>{f.open_questions.map(x => <T key={x} size={12.5} mute>• {x}</T>)}</> : null}
  </Card>;
}

function AgentsTab({ r }: { r: ResearchRun }) {
  const t = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  return <>
    <Card>
      <H>Agent consensus</H>
      {r.agents.map(a => { const f = r.agent_findings[a.key]; return (
        <Pressable key={a.key} onPress={() => setOpen(open === a.key ? null : a.key)}>
          <Row>
            <View style={{ flex: 1 }}><T bold size={13.5}>{a.name}</T><T faint size={11}>{a.status} · {a.seconds}s{a.error ? ` · ${a.error}` : ''}</T></View>
            {f ? <Pill small label={`${f.stance} · ${f.confidence}`} color={STANCE_COLOR(t, f.stance)} /> : <Pill small label={a.status} color={a.status === 'ok' ? t.up : t.down} />}
          </Row>
          {open === a.key && f ? <View style={{ paddingBottom: 8 }}>
            <T size={12.5} style={{ marginBottom: 4 }}>{f.summary}</T>
            <Points title="Key points" items={f.key_points} />
            <Points title="Risks" items={f.risks} color={t.down} />
            {f.uncertainties?.length ? <><T bold size={12.5} style={{ marginTop: 6 }}>Uncertainties</T>{f.uncertainties.map(u => <T key={u} size={12} mute>• {u}</T>)}</> : null}
          </View> : null}
        </Pressable>); })}
      <T faint size={11} style={{ marginTop: 6 }}>Tap an agent to see its reasoning and citations. Each agent is a separate model call that only sees its authorised evidence.</T>
    </Card>
    {r.adversarial_review ? <Card style={{ borderColor: t.warn }}>
      <H>Adversarial review</H>
      <T size={12.5} mute style={{ marginBottom: 6 }}>{r.adversarial_review.overall}</T>
      {r.adversarial_review.objections.map((o, i) => <View key={i} style={{ marginBottom: 6 }}>
        <T size={12.5}><Text style={{ color: o.severity === 'critical' ? t.down : o.severity === 'material' ? t.warn : t.mute, fontWeight: '700' }}>{o.severity.toUpperCase()}</Text> → {o.target_agent}: {o.objection}<Cite ids={o.evidence_ids} /></T>
      </View>)}
      {r.adversarial_review.missing_evidence.length ? <><T bold size={12.5}>Missing evidence</T>{r.adversarial_review.missing_evidence.map(x => <T key={x} size={12} mute>• {x}</T>)}</> : null}
    </Card> : null}
  </>;
}

function ForecastTab({ r }: { r: ResearchRun }) {
  const t = useTheme(); const f = r.forecast;
  if (!f) return <Card><T mute>No forecast in this run.</T></Card>;
  return <Card>
    <H>Quantitative forecasts</H>
    <T faint size={11.5} style={{ marginBottom: 6 }}>{f.engine_version} · data as of {fmtDateTime(Date.parse(f.data_as_of))}. These come from numerical models, not the AI. Ranges are the 10th–90th percentile of the h-session return. Direction probability is shown only where the model beat simple baselines out of sample.</T>
    {f.horizons.map(h => (
      <View key={h.horizon_sessions} style={{ borderTopWidth: 1, borderTopColor: t.line, paddingVertical: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T bold>{h.horizon_sessions} session{h.horizon_sessions > 1 ? 's' : ''}</T>
          <Pill small label={h.status.replace('_', ' ')} color={h.status === 'validated' ? t.up : h.status === 'unsupported' ? t.down : t.warn} />
        </View>
        {h.status === 'unsupported' ? <T mute size={12}>{h.reason}</T> : <>
          <View style={{ flexDirection: 'row', marginTop: 4 }}>
            <View style={{ flex: 1 }}><T faint size={11}>Bear (q10)</T><T size={13} color={t.down}>{inr(h.price_q10)}</T></View>
            <View style={{ flex: 1 }}><T faint size={11}>Median</T><T size={13}>{inr(h.price_median)}</T></View>
            <View style={{ flex: 1 }}><T faint size={11}>Bull (q90)</T><T size={13} color={t.up}>{inr(h.price_q90)}</T></View>
            <View style={{ width: 70, alignItems: 'flex-end' }}><T faint size={11}>P(up)</T><T size={13}>{h.directional_probability_up != null ? `${Math.round(h.directional_probability_up * 100)}%` : '—'}</T></View>
          </View>
          <T faint size={11}>Model {h.selected_model} · {h.validation_points} out-of-sample tests · trained {h.training_period?.join(' → ')}</T>
          {h.distribution_metrics ? <T faint size={11}>80% band coverage: {Object.entries(h.distribution_metrics).map(([k, m]) => `${k} ${(m.coverage_80 * 100).toFixed(0)}%`).join(' · ')}</T> : null}
          {h.direction_metrics ? <T faint size={11}>Direction: accuracy {(h.direction_metrics.accuracy * 100).toFixed(1)}% vs baseline {(h.direction_metrics.baseline_accuracy * 100).toFixed(1)}% · F1 {h.direction_metrics.f1} · Brier {h.direction_metrics.brier} (baseline {h.direction_metrics.brier_baseline})</T> : null}
          {h.limitations?.map(l => <T key={l} size={11} color={t.warn}>{l}</T>)}
        </>}
      </View>
    ))}
  </Card>;
}

function AuditTab({ r }: { r: ResearchRun }) {
  const t = useTheme(); const a = r.audit;
  return <Card style={{ borderColor: a.passed ? t.up : t.warn }}>
    <H right={<Pill label={a.passed ? 'Passed' : 'Issues found'} color={a.passed ? t.up : t.warn} />}>Research audit (deterministic)</H>
    <Grid>
      <KV label="Citations checked" value={String(a.citations_checked)} />
      <KV label="Invalid citations" value={String(a.invalid_citations)} color={a.invalid_citations ? t.down : undefined} />
      <KV label="Uncited claims" value={String(a.uncited_claims)} color={a.uncited_claims ? t.warn : undefined} />
      <KV label="Critical objections" value={String(a.critical_objections)} />
      <KV label="Stale data" value={a.stale_data ? 'Yes' : 'No'} />
      <KV label="Missing categories" value={a.missing_categories.join(', ') || 'none'} />
    </Grid>
    {a.issues.map((i, k) => <T key={k} size={12} mute>• [{i.type}] {i.agent}: {i.detail}</T>)}
  </Card>;
}

function EvidenceTab({ r }: { r: ResearchRun }) {
  const t = useTheme();
  const items = Object.values(r.evidence);
  return <Card>
    <H>Evidence ({items.length})</H>
    {items.map(e => (
      <Pressable key={e.id} onPress={() => e.url && WebBrowser.openBrowserAsync(e.url)} disabled={!e.url}>
        <View style={{ borderTopWidth: 1, borderTopColor: t.line, paddingVertical: 6 }}>
          <T size={12.5}><Text style={{ color: t.accent, fontWeight: '700' }}>{e.id}</Text> {e.label}</T>
          <T size={11.5} mute numberOfLines={3}>{typeof e.value === 'string' ? e.value : JSON.stringify(e.value)}</T>
          <T faint size={10.5}>{e.source} · {e.data_class}{e.as_of ? ` · ${e.as_of.slice(0, 16).replace('T', ' ')}` : ''}{e.url ? ' · tap to open' : ''}</T>
        </View>
      </Pressable>
    ))}
  </Card>;
}
