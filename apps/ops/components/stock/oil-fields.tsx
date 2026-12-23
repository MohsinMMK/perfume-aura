"use client";

import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import type { VolumeUnit } from "@/lib/volume";

export type OilFormPerfume = { id: string; name: string; seriesName: string | null };

type PerfumePickerProps = {
  perfumes: readonly OilFormPerfume[];
  value: string;
  onChange: (id: string) => void;
  error?: string;
};

/** Searchable, and grouped by series, so a long catalog stays easy to scan. */
export function OilPerfumePicker({ perfumes, value, onChange, error }: PerfumePickerProps) {
  const bySeries = new Map<string, { value: string; label: string }[]>();
  for (const { id, name, seriesName } of perfumes) {
    const series = seriesName ?? "No series";
    bySeries.set(series, [...(bySeries.get(series) ?? []), { value: id, label: name }]);
  }
  return (
    <Selector
      label="Perfume"
      options={[...bySeries].map(([title, options]) => ({
        type: "section" as const,
        title,
        options,
      }))}
      value={value}
      onChange={onChange}
      placeholder="Search for a perfume…"
      hasSearch
      isRequired
      width="100%"
      status={error ? { type: "error", message: error } : undefined}
    />
  );
}

type AmountFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  unit: VolumeUnit;
  onUnitChange: (unit: VolumeUnit) => void;
  error?: string;
};

type TypedNumberProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  isWhole?: boolean;
  error?: string;
};

/**
 * A number read on every keystroke. NumberInput waits for blur and turns a
 * number below its minimum into the minimum, which would make a mistyped
 * count of oil "0".
 */
export function TypedNumber({ id, label, value, onChange, isWhole, error }: TypedNumberProps) {
  return (
    <TextInput
      id={id}
      label={label}
      value={value}
      onChange={(next) => onChange(next)}
      inputMode={isWhole ? "numeric" : "decimal"}
      autoComplete="off"
      isRequired
      status={error ? { type: "error", message: error } : undefined}
    />
  );
}

/** An amount of oil, typed in ml or litres. */
export function OilAmountField({
  id,
  label,
  value,
  onChange,
  unit,
  onUnitChange,
  error,
}: AmountFieldProps) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_8rem] items-start gap-3">
      <TypedNumber id={id} label={label} value={value} onChange={onChange} error={error} />
      <Selector
        label="Unit"
        options={[
          { value: "ml", label: "ml" },
          { value: "l", label: "litres" },
        ]}
        value={unit}
        onChange={(next) => onUnitChange(next === "l" ? "l" : "ml")}
        width="100%"
      />
    </div>
  );
}
