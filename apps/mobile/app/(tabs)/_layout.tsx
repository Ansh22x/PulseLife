import { Tabs } from 'expo-router';
import { colors } from '@pulselife/ui-tokens';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: true,
        tabBarActiveTintColor: colors.brand.indigo,
        tabBarInactiveTintColor: colors.slate.muted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Today',
        }}
      />
    </Tabs>
  );
}
