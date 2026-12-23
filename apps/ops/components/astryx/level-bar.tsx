"use client";

import { ProgressBar } from "@astryxdesign/core/ProgressBar";

type LevelBarProps = {
  /** Read out by screen readers, such as "Oud oil left". */
  label: string;
  value: number;
  max: number;
  /** The words beside the bar, already formatted, such as "1.4 L of 3 L". */
  valueLabel: string;
  /** At or below this the bar turns to a warning. */
  lowAt?: number;
};

/** How full a shelf is. Takes plain values, so server pages can render it. */
export function LevelBar({ label, value, max, valueLabel, lowAt }: LevelBarProps) {
  const isLow = lowAt !== undefined && value <= lowAt;
  return (
    <ProgressBar
      label={label}
      isLabelHidden
      value={value}
      max={Math.max(max, 1)}
      hasValueLabel
      formatValueLabel={() => valueLabel}
      variant={value <= 0 ? "error" : isLow ? "warning" : "accent"}
    />
  );
}
