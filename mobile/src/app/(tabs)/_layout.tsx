import React from 'react';
import { Tabs } from 'expo-router';
import Svg, { Path, Circle, Rect } from 'react-native-svg';
import { useTheme } from '../../ui/theme';

const icons: Record<string, (c: string) => React.ReactNode> = {
  index: c => <Path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" stroke={c} strokeWidth={1.8} fill="none" strokeLinejoin="round" />,
  markets: c => <Path d="M3 17l5-6 4 4 8-9M14 6h6v6" stroke={c} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />,
  insights: c => <><Path d="M12 3l2.2 5.3L20 9l-4.4 3.8L17 19l-5-3-5 3 1.4-6.2L4 9l5.8-.7z" stroke={c} strokeWidth={1.7} fill="none" strokeLinejoin="round" /></>,
  portfolio: c => <><Rect x={3} y={7} width={18} height={13} rx={2} stroke={c} strokeWidth={1.8} fill="none" /><Path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke={c} strokeWidth={1.8} fill="none" /></>,
  advisor: c => <><Path d="M4 5h16v11H9l-5 4z" stroke={c} strokeWidth={1.8} fill="none" strokeLinejoin="round" /><Circle cx={9} cy={10.5} r={1} fill={c} /><Circle cx={12} cy={10.5} r={1} fill={c} /><Circle cx={15} cy={10.5} r={1} fill={c} /></>,
};

export default function TabsLayout() {
  const t = useTheme();
  return (
    <Tabs screenOptions={({ route }) => ({
      headerShown: false,
      tabBarActiveTintColor: t.accent, tabBarInactiveTintColor: t.faint,
      tabBarStyle: { backgroundColor: t.card, borderTopColor: t.line },
      tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      tabBarIcon: ({ color }) => <Svg width={24} height={24} viewBox="0 0 24 24">{icons[route.name]?.(String(color))}</Svg>,
    })}>
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="markets" options={{ title: 'Markets' }} />
      <Tabs.Screen name="insights" options={{ title: 'AI Insights' }} />
      <Tabs.Screen name="portfolio" options={{ title: 'Portfolio' }} />
      <Tabs.Screen name="advisor" options={{ title: 'AI Advisor' }} />
    </Tabs>
  );
}
