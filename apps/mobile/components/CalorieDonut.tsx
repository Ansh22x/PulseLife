import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { colors } from '@pulselife/ui-tokens';

interface CalorieDonutProps {
  consumed: number;
  target: number;
  pct: number;
  size?: number;
  strokeWidth?: number;
}

export function CalorieDonut({
  consumed,
  target,
  pct,
  size = 128,
  strokeWidth = 12,
}: CalorieDonutProps) {
  const clampedPct = Math.max(0, Math.min(100, pct));
  const radius = (size - strokeWidth) / 2;
  const center = size / 2;

  const circlePath = useMemo(() => {
    const svg = `M ${center} ${center - radius} A ${radius} ${radius} 0 1 1 ${center - 0.01} ${
      center - radius
    }`;
    return Skia.Path.MakeFromSVGString(svg) ?? Skia.Path.Make();
  }, [center, radius]);

  return (
    <View style={[styles.wrapper, { width: size, height: size }]}>
      <Canvas style={{ width: size, height: size }}>
        <Path
          path={circlePath}
          style="stroke"
          strokeWidth={strokeWidth}
          color={colors.borderLight}
          strokeCap="round"
        />
        {clampedPct > 0 && (
          <Path
            path={circlePath}
            style="stroke"
            strokeWidth={strokeWidth}
            color={colors.macro.calories}
            strokeCap="round"
            start={0}
            end={clampedPct / 100}
          />
        )}
      </Canvas>
      <View style={styles.centerLabel}>
        <Text style={styles.consumedValue}>{Math.round(consumed)}</Text>
        <Text style={styles.targetLabel}>/ {Math.round(target)} kcal</Text>
        <Text style={styles.pctLabel}>{clampedPct}%</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerLabel: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  consumedValue: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.slate.primary,
  },
  targetLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.slate.secondary,
  },
  pctLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.brand.indigo,
    marginTop: 2,
  },
});
