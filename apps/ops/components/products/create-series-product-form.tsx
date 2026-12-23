"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { VStack } from "@astryxdesign/core/VStack";
import { oilMlForBottles } from "@perfume-aura/db/oil-math";
import { FormField } from "@/components/form-field";
import {
  perfumeDetails,
  PerfumeDetailsFields,
} from "@/components/products/perfume-details-fields";
import { formNumber } from "@/lib/price-change";
import { createSeriesProductAction } from "@/lib/production";
import { suggestItemCode } from "@/lib/slug";

export type SeriesForCreate = {
  id: string;
  name: string;
  oilConcentrationPercent: number;
  sizes: { sizeMl: number; defaultRetailCents: number }[];
};

type SizeDraft = { isSelected: boolean; sku: string; retail: string; cost: string };

function draftsFor(series: SeriesForCreate | undefined): Record<number, SizeDraft> {
  return Object.fromEntries(
    (series?.sizes ?? []).map((size) => [
      size.sizeMl,
      {
        isSelected: true,
        sku: "",
        retail: String(size.defaultRetailCents / 100),
        cost: "0",
      },
    ]),
  );
}

/** A perfume in a series, with one size for each ticked box. */
export function CreateSeriesProductForm({ series }: { series: SeriesForCreate[] }) {
  const router = useRouter();
  const [seriesId, setSeriesId] = useState(series[0]?.id ?? "");
  const [name, setName] = useState("");
  const [drafts, setDrafts] = useState(() => draftsFor(series[0]));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const selected = series.find((item) => item.id === seriesId);

  function updateDraft(sizeMl: number, patch: Partial<SizeDraft>) {
    setDrafts((current) => {
      const existing = current[sizeMl];
      return existing ? { ...current, [sizeMl]: { ...existing, ...patch } } : current;
    });
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || pending) return;
    setPending(true);
    setError(null);
    setFieldErrors({});
    const form = new FormData(event.currentTarget);
    const variants = selected.sizes.flatMap(({ sizeMl }) => {
      const draft = drafts[sizeMl];
      return draft?.isSelected
        ? [
            {
              sizeMl,
              sku: draft.sku.trim() || suggestItemCode(name, sizeMl),
              retail: formNumber(draft.retail),
              cost: formNumber(draft.cost),
            },
          ]
        : [];
    });
    try {
      const result = await createSeriesProductAction({
        ...perfumeDetails(form),
        name: name.trim(),
        seriesId,
        variants,
      });
      if (!result.ok || !result.data) {
        setError(result.ok ? "This was not saved. Try again." : result.error);
        setFieldErrors(result.ok ? {} : (result.fieldErrors ?? {}));
        setPending(false);
        return;
      }
      router.push(`/products/${result.data.productId}`);
    } catch {
      setError("We could not tell if this was saved. Check Perfumes before you try again.");
      setPending(false);
    }
  }

  const fieldError = (key: string) => fieldErrors[key]?.[0];
  const variantsError = fieldError("variants");

  return (
    <Card>
      <form onSubmit={onSubmit}>
        <FormLayout>
          <FormField
            label="Name"
            name="name"
            required
            placeholder="Oud Absolute"
            value={name}
            onChange={setName}
            error={fieldError("name")}
            inputClassName="min-h-11"
          />
          <Selector
            label="Series"
            width="100%"
            value={seriesId}
            onChange={(value) => {
              setSeriesId(String(value));
              setDrafts(draftsFor(series.find((item) => item.id === value)));
            }}
            options={series.map((item) => ({
              value: item.id,
              label: `${item.name} · ${item.oilConcentrationPercent}% oil`,
            }))}
            controlClassName="min-h-11"
          />
          <Heading level={2}>Sizes and prices</Heading>
          {!selected || selected.sizes.length === 0 ? (
            <Banner
              status="warning"
              title="This series has no sizes yet"
              description="Add its sizes in Series and sizes first."
              endContent={
                <Button label="Open Series and sizes" href="/series" variant="secondary" size="sm" />
              }
            />
          ) : (
            selected.sizes.map(({ sizeMl }) => {
              const draft = drafts[sizeMl];
              return draft ? (
                <SizeDraftFields
                  key={sizeMl}
                  sizeMl={sizeMl}
                  percent={selected.oilConcentrationPercent}
                  name={name}
                  draft={draft}
                  onChange={(patch) => updateDraft(sizeMl, patch)}
                />
              ) : null;
            })
          )}
          {variantsError ? <Banner role="alert" status="error" title={variantsError} /> : null}
          <Heading level={2}>Extra details, if you want them</Heading>
          <PerfumeDetailsFields fieldError={fieldError} />
          {error ? <Banner role="alert" status="error" title={error} /> : null}
          <HStack justify="end" gap={2} wrap="wrap">
            <Button label="Cancel" href="/products" variant="secondary" className="min-h-11" />
            <Button
              type="submit"
              label="Add perfume"
              variant="primary"
              isLoading={pending}
              className="min-h-11"
            />
          </HStack>
        </FormLayout>
      </form>
    </Card>
  );
}

function SizeDraftFields({
  sizeMl,
  percent,
  name,
  draft,
  onChange,
}: {
  sizeMl: number;
  percent: number;
  name: string;
  draft: SizeDraft;
  onChange: (patch: Partial<SizeDraft>) => void;
}) {
  const oilMl = oilMlForBottles(sizeMl, 1, percent);
  return (
    <VStack gap={3}>
      <CheckboxInput
        label={`${sizeMl} ml`}
        description={`${oilMl} ml oil and ${sizeMl - oilMl} ml base in each bottle`}
        value={draft.isSelected}
        onChange={(isSelected) => onChange({ isSelected })}
      />
      {draft.isSelected ? (
        <Grid columns={{ minWidth: 180, max: 3 }} gap={4} align="start">
          <FormField
            label={`Price of ${sizeMl} ml (₹)`}
            name={`retail-${sizeMl}`}
            type="number"
            required
            min={0}
            step="0.01"
            value={draft.retail}
            onChange={(retail) => onChange({ retail })}
            inputClassName="min-h-11"
          />
          <FormField
            label={`Cost of ${sizeMl} ml (₹)`}
            name={`cost-${sizeMl}`}
            type="number"
            required
            min={0}
            step="0.01"
            value={draft.cost}
            onChange={(cost) => onChange({ cost })}
            inputClassName="min-h-11"
          />
          <FormField
            label={`Item code of ${sizeMl} ml`}
            name={`sku-${sizeMl}`}
            placeholder={suggestItemCode(name, sizeMl)}
            value={draft.sku}
            onChange={(sku) => onChange({ sku })}
            inputClassName="min-h-11"
          />
        </Grid>
      ) : null}
    </VStack>
  );
}
