import React, { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { market } from '../data';
import { getQuotes } from '../agents/market';
import { displaySymbol } from '../data/universe';
import { Btn, Card, H, Input, Row, Screen, Segmented, T } from '../ui/components';
import { useTheme } from '../ui/theme';
import { inr } from '../lib/format';
import { usePortfolio } from '../store';

export default function AddTxn() {
  const t = useTheme();
  const p = useLocalSearchParams<{ symbol?: string }>();
  const [symbol, setSymbol] = useState(p.symbol ?? '');
  const [query, setQuery] = useState('');
  const [side, setSide] = useState<'BUY' | 'SELL' | 'DIV'>('BUY');
  const [qty, setQty] = useState(''); const [price, setPrice] = useState(''); const [fees, setFees] = useState('0');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const { addTxn, addDividend } = usePortfolio();
  const search = useQuery({ queryKey: ['search', query], queryFn: () => market().search(query), enabled: query.length >= 2 && !symbol });
  const quote = useQuery({ queryKey: ['q1', symbol], queryFn: () => getQuotes([symbol]), enabled: !!symbol });
  useEffect(() => { if (quote.data?.[0] && !price && side !== 'DIV') setPrice(quote.data[0].price.toFixed(2)); }, [quote.data]);
  const ts = Date.parse(date + 'T10:00:00+05:30');
  const valid = !!symbol && isFinite(ts) && ts <= Date.now() + 86400_000 && (side === 'DIV' ? Number(price) > 0 : Number(qty) > 0 && Number(price) > 0) && Number(fees) >= 0;
  const save = () => {
    if (!valid) return;
    if (side === 'DIV') addDividend({ symbol, amount: Number(price), date: ts });
    else addTxn({ symbol, side, qty: Math.floor(Number(qty)), price: Number(price), fees: Number(fees) || 0, date: ts });
    router.back();
  };
  return (
    <Screen>
      <Card>
        <H>Stock</H>
        {symbol ? <Row><T bold style={{ flex: 1 }}>{displaySymbol(symbol)} {quote.data?.[0] ? <T mute size={12}>· LTP {inr(quote.data[0].price)} (delayed)</T> : null}</T><Btn small kind="ghost" title="Change" onPress={() => { setSymbol(''); setPrice(''); }} /></Row> : <>
          <Input placeholder="Search company or symbol" value={query} onChangeText={setQuery} autoCapitalize="characters" />
          {(search.data ?? []).filter(s => s.exchange !== 'INDEX').map(s => <Row key={s.symbol} onPress={() => setSymbol(s.symbol)}><T style={{ flex: 1 }}>{displaySymbol(s.symbol)} <T faint size={11}>{s.exchange}</T></T><T mute size={12} numberOfLines={1}>{s.name}</T></Row>)}
        </>}
      </Card>
      <Segmented value={side} onChange={setSide} options={[{ label: 'Buy', value: 'BUY' }, { label: 'Sell', value: 'SELL' }, { label: 'Dividend', value: 'DIV' }]} />
      <Card>
        {side !== 'DIV' ? <Input label="Quantity (shares)" keyboardType="number-pad" value={qty} onChangeText={setQty} /> : null}
        <Input label={side === 'DIV' ? 'Dividend amount received (₹)' : 'Price per share (₹)'} keyboardType="decimal-pad" value={price} onChangeText={setPrice} />
        {side !== 'DIV' ? <Input label="Brokerage + taxes + charges (₹)" keyboardType="decimal-pad" value={fees} onChangeText={setFees} /> : null}
        <Input label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
        {side !== 'DIV' && Number(qty) > 0 && Number(price) > 0 ? <T mute size={13}>Total: {inr(Number(qty) * Number(price) + (side === 'BUY' ? 1 : -1) * (Number(fees) || 0))}</T> : null}
      </Card>
      <Btn title="Save" disabled={!valid} onPress={save} />
      <T faint size={11.5} style={{ textAlign: 'center', marginTop: 10 }}>This only records the trade on your phone for tracking. MarketMind never places orders and never asks for broker passwords, PINs or OTPs.</T>
    </Screen>
  );
}
