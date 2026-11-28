import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextStyle, type ViewStyle, RefreshControl } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { changeColor, signalColor, useTheme } from './theme';
import { pct } from '../lib/format';
import { ageLabel } from '../lib/time';

export function Screen({ children, onRefresh, refreshing, scroll = true, padded = true }: { children: React.ReactNode; onRefresh?: () => void; refreshing?: boolean; scroll?: boolean; padded?: boolean }) {
  const t = useTheme();
  const pad = padded ? { paddingHorizontal: 14, paddingBottom: 32 } : null;
  if (!scroll) return <View style={[{ flex: 1, backgroundColor: t.bg }, pad]}>{children}</View>;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={[pad, { paddingTop: 8 }]} keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.accent} colors={[t.accent]} progressBackgroundColor={t.card} /> : undefined}>
      {children}
    </ScrollView>
  );
}

export function Header({ title, subtitle, right }: { title: string; subtitle?: string; right?: React.ReactNode }) {
  const t = useTheme(); const ins = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: ins.top + 10, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: t.bg, flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontSize: 24, fontWeight: '800', letterSpacing: 0.2 }}>{title}</Text>
        {subtitle ? <Text style={{ color: t.mute, fontSize: 12.5, marginTop: 2 }}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const t = useTheme();
  const s = [{ backgroundColor: t.card, borderColor: t.line, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 14, marginBottom: 12 }, style];
  return onPress ? <Pressable onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.85 }]}>{children}</Pressable> : <View style={s}>{children}</View>;
}

export function H({ children, right, style }: { children: React.ReactNode; right?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }, style]}>
      <Text style={{ color: t.text, fontSize: 15.5, fontWeight: '700' }}>{children}</Text>{right}
    </View>
  );
}

export function T({ children, mute, faint, size = 14, bold, color, style, numberOfLines }: { children: React.ReactNode; mute?: boolean; faint?: boolean; size?: number; bold?: boolean | 'heavy'; color?: string; style?: StyleProp<TextStyle>; numberOfLines?: number }) {
  const t = useTheme();
  return <Text numberOfLines={numberOfLines} style={[{ color: color ?? (faint ? t.faint : mute ? t.mute : t.text), fontSize: size, fontWeight: bold === 'heavy' ? '800' : bold ? '700' : '400', lineHeight: size * 1.38 }, style]}>{children}</Text>;
}

export function Change({ value, size = 13, bg }: { value?: number; size?: number; bg?: boolean }) {
  const t = useTheme(); const c = changeColor(t, value);
  return <Text style={{ color: c, fontSize: size, fontWeight: '700', backgroundColor: bg ? (value ?? 0) >= 0 ? t.upBg : t.downBg : undefined, paddingHorizontal: bg ? 6 : 0, paddingVertical: bg ? 2 : 0, borderRadius: 6, overflow: 'hidden' }}>{(value ?? 0) > 0 ? '▲ ' : (value ?? 0) < 0 ? '▼ ' : ''}{pct(value)}</Text>;
}

export function Pill({ label, color, bg, small }: { label: string; color?: string; bg?: string; small?: boolean }) {
  const t = useTheme();
  return <View style={{ backgroundColor: bg ?? t.card2, borderRadius: 999, paddingHorizontal: small ? 7 : 10, paddingVertical: small ? 2 : 4, alignSelf: 'flex-start' }}><Text style={{ color: color ?? t.mute, fontSize: small ? 11 : 12, fontWeight: '700' }}>{label}</Text></View>;
}

export function SignalBadge({ type, size = 'md' }: { type?: string; size?: 'sm' | 'md' | 'lg' }) {
  const t = useTheme(); const c = signalColor(t, type);
  const fs = size === 'lg' ? 26 : size === 'md' ? 13 : 11;
  return <View style={{ borderColor: c, borderWidth: 1, borderRadius: size === 'lg' ? 12 : 999, paddingHorizontal: size === 'lg' ? 14 : 8, paddingVertical: size === 'lg' ? 6 : 2, alignSelf: 'flex-start', backgroundColor: c + '22' }}><Text style={{ color: c, fontSize: fs, fontWeight: '800', letterSpacing: 0.3 }}>{(type ?? '—').toUpperCase()}</Text></View>;
}

export function Btn({ title, onPress, kind = 'primary', small, disabled, loading, style }: { title: string; onPress?: () => void; kind?: 'primary' | 'ghost' | 'danger'; small?: boolean; disabled?: boolean; loading?: boolean; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const bg = kind === 'primary' ? t.accent : 'transparent', fg = kind === 'primary' ? t.accentText : kind === 'danger' ? t.down : t.accent;
  return (
    <Pressable disabled={disabled || loading} onPress={onPress} accessibilityRole="button" accessibilityLabel={title}
      style={({ pressed }) => [{ backgroundColor: bg, borderColor: kind === 'primary' ? bg : t.line, borderWidth: 1, borderRadius: 12, paddingHorizontal: small ? 12 : 16, paddingVertical: small ? 7 : 11, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }, style]}>
      {loading ? <ActivityIndicator color={fg} size="small" style={{ marginRight: 6 }} /> : null}
      <Text style={{ color: fg, fontWeight: '700', fontSize: small ? 13 : 15 }}>{title}</Text>
    </Pressable>
  );
}

export function Input(props: React.ComponentProps<typeof TextInput> & { label?: string }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: 10 }}>
      {props.label ? <T mute size={12} style={{ marginBottom: 4 }}>{props.label}</T> : null}
      <TextInput placeholderTextColor={t.faint} {...props} style={[{ backgroundColor: t.card2, color: t.text, borderColor: t.line, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 }, props.style]} />
    </View>
  );
}

export function Segmented<T extends string>({ options, value, onChange, scroll }: { options: { label: string; value: T }[]; value: T; onChange: (v: T) => void; scroll?: boolean }) {
  const t = useTheme();
  const items = options.map(o => (
    <Pressable key={o.value} onPress={() => onChange(o.value)} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: value === o.value ? t.accentBg : 'transparent', borderWidth: 1, borderColor: value === o.value ? t.accent : t.line, marginRight: 6, flexGrow: scroll ? 0 : 1, alignItems: 'center' }}>
      <Text style={{ color: value === o.value ? t.accent : t.mute, fontWeight: '700', fontSize: 12.5 }}>{o.label}</Text>
    </Pressable>
  ));
  return scroll ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>{items}</ScrollView> : <View style={{ flexDirection: 'row', marginBottom: 10 }}>{items}</View>;
}

export function KV({ label, value, color, half = true }: { label: string; value: React.ReactNode; color?: string; half?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ width: half ? '50%' : '100%', paddingVertical: 6, paddingRight: 8 }}>
      <Text style={{ color: t.mute, fontSize: 11.5 }}>{label}</Text>
      {typeof value === 'string' || typeof value === 'number' ? <Text style={{ color: color ?? t.text, fontSize: 15, fontWeight: '700', marginTop: 1 }}>{value}</Text> : value}
    </View>
  );
}
export const Grid = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{children}</View>;

export function Row({ children, style, onPress }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const t = useTheme();
  const s = [{ flexDirection: 'row' as const, alignItems: 'center' as const, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line }, style];
  return onPress ? <Pressable onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.7 }]}>{children}</Pressable> : <View style={s}>{children}</View>;
}

export function Skeleton({ h = 16, w = '100%', style }: { h?: number; w?: number | `${number}%`; style?: StyleProp<ViewStyle> }) {
  const t = useTheme(); const a = useRef(new Animated.Value(0.4)).current;
  useEffect(() => { const l = Animated.loop(Animated.sequence([Animated.timing(a, { toValue: 1, duration: 700, useNativeDriver: true }), Animated.timing(a, { toValue: 0.4, duration: 700, useNativeDriver: true })])); l.start(); return () => l.stop(); }, [a]);
  return <Animated.View style={[{ height: h, width: w, borderRadius: 8, backgroundColor: t.card2, opacity: a, marginBottom: 8 }, style]} />;
}
export const SkeletonCard = ({ lines = 3 }: { lines?: number }) => <Card>{Array.from({ length: lines }, (_, i) => <Skeleton key={i} w={i === 0 ? '45%' : '100%'} />)}</Card>;

export function ErrorCard({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useTheme();
  return (
    <Card style={{ borderColor: t.down }}>
      <T bold color={t.down}>Couldn't load this</T>
      <T mute size={13} style={{ marginVertical: 6 }}>{String((error as any)?.message ?? error)}</T>
      {onRetry ? <Btn title="Try again" kind="ghost" small onPress={onRetry} style={{ alignSelf: 'flex-start' }} /> : null}
    </Card>
  );
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return <Card style={{ alignItems: 'center', paddingVertical: 26 }}><T bold size={15}>{title}</T>{body ? <T mute size={13} style={{ textAlign: 'center', marginTop: 6, marginBottom: action ? 12 : 0 }}>{body}</T> : null}{action}</Card>;
}

/** Shows when data was last updated and that it is delayed (never claims "live"). */
export function Freshness({ asOf, delayMin = 15, source }: { asOf?: number; delayMin?: number; source?: string }) {
  const t = useTheme();
  if (!asOf) return null;
  const stale = Date.now() - asOf > 3 * 86400_000;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: stale ? t.warn : t.up, marginRight: 6 }} />
      <Text style={{ color: t.faint, fontSize: 11 }}>Price as of {new Date(asOf).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} ({ageLabel(asOf)}) · delayed ~{delayMin} min{source ? ` · ${source}` : ''}</Text>
    </View>
  );
}

export function Meter({ value, labels = ['Bearish', 'Neutral', 'Bullish'] }: { value: number; labels?: [string, string, string] | string[] }) {
  const t = useTheme(); const x = Math.max(0, Math.min(1, (value + 1) / 2));
  return (
    <View style={{ marginTop: 8 }}>
      <View style={{ height: 8, borderRadius: 4, flexDirection: 'row', overflow: 'hidden' }}>
        <View style={{ flex: 1, backgroundColor: t.down }} /><View style={{ flex: 1, backgroundColor: t.warn }} /><View style={{ flex: 1, backgroundColor: t.up }} />
      </View>
      <View style={{ position: 'absolute', left: `${x * 100}%`, top: -4, width: 4, height: 16, marginLeft: -2, borderRadius: 2, backgroundColor: t.text }} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>{labels.map(l => <Text key={l} style={{ color: t.faint, fontSize: 10.5 }}>{l}</Text>)}</View>
    </View>
  );
}

export function Disclaimer({ compact }: { compact?: boolean }) {
  const t = useTheme();
  return <Text style={{ color: t.faint, fontSize: 11, textAlign: 'center', paddingHorizontal: 8, paddingVertical: compact ? 4 : 12, lineHeight: 15 }}>Research & education tool for personal use — not investment advice. Signals and predictions are probabilistic and can be wrong. Prices are delayed. Consult a SEBI-registered adviser before investing.</Text>;
}

export const ChangeColorText = ({ value, children, size = 14 }: { value?: number; children: React.ReactNode; size?: number }) => { const t = useTheme(); return <Text style={{ color: changeColor(t, value), fontSize: size, fontWeight: '700' }}>{children}</Text>; };
