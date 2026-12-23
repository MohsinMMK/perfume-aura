"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { useToast } from "@astryxdesign/core/Toast";
import { FormDialog, useFormDialog } from "@/components/astryx/form-dialog";
import { FormField } from "@/components/form-field";
import { formNumber } from "@/lib/price-change";
import { createSeriesAction, updateSeriesAction, type SeriesRow } from "@/lib/production";
import { slugify } from "@/lib/slug";

/** Adds a series, or edits one when `series` is given. */
export function SeriesDialog({ series }: { series?: SeriesRow }) {
  return (
    <FormDialog
      label={series ? "Edit" : "New series"}
      accessibleLabel={series ? `Edit ${series.name}` : undefined}
      title={series ? "Edit series" : "New series"}
      subtitle={series?.name}
      variant={series ? "secondary" : "primary"}
      width={480}
    >
      <SeriesForm series={series} />
    </FormDialog>
  );
}

function SeriesForm({ series }: { series?: SeriesRow }) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const formId = useId();
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<"active" | "archived">(series?.status ?? "active");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  function setSaving(saving: boolean) {
    setPending(saving);
    dialog?.setBusy(saving);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const fields = {
      name,
      oilConcentrationPercent: formNumber(form.get("oilConcentrationPercent")),
      oilReorderLevelMl: formNumber(form.get("oilReorderLevelMl")),
    };
    try {
      const result = series
        ? await updateSeriesAction({ ...fields, seriesId: series.id, status })
        : await createSeriesAction({ ...fields, slug: slugify(name) });
      if (!result.ok) {
        const errors = result.fieldErrors ?? {};
        setError(result.error);
        // The web address comes from the name, so its problem belongs there.
        setFieldErrors({ ...errors, name: errors.name ?? errors.slug ?? [] });
        setSaving(false);
        return;
      }
      showToast({ body: series ? "Saved" : "Series added" });
      setSaving(false);
      dialog?.close();
      router.refresh();
    } catch {
      setError("We could not tell if this was saved. Reload to check.");
      setSaving(false);
    }
  }

  const fieldError = (name: string) => fieldErrors[name]?.[0];

  return (
    <form onSubmit={onSubmit}>
      <FormLayout>
        <FormField
          label="Name"
          name="name"
          id={`${formId}-name`}
          required
          placeholder="Signature"
          defaultValue={series?.name ?? ""}
          error={fieldError("name")}
          inputClassName="min-h-11"
        />
        <FormField
          label="Oil in each bottle (%)"
          name="oilConcentrationPercent"
          id={`${formId}-oilConcentrationPercent`}
          type="number"
          min={1}
          step={1}
          required
          hint="The rest is base. At 30%, a 100 ml bottle takes 30 ml oil and 70 ml base."
          defaultValue={series?.oilConcentrationPercent ?? 50}
          error={fieldError("oilConcentrationPercent")}
          inputClassName="min-h-11"
        />
        <FormField
          label="Reorder oil at (ml)"
          name="oilReorderLevelMl"
          id={`${formId}-oilReorderLevelMl`}
          type="number"
          min={0}
          step={1}
          required
          hint="A perfume joins What to buy when its free oil falls to this."
          defaultValue={series?.oilReorderLevelMl ?? 200}
          error={fieldError("oilReorderLevelMl")}
          inputClassName="min-h-11"
        />
        {series ? (
          <Selector
            label="Status"
            width="100%"
            value={status}
            onChange={(value) => setStatus(value === "archived" ? "archived" : "active")}
            options={[
              { value: "active", label: "Active" },
              { value: "archived", label: "Archived" },
            ]}
            controlClassName="min-h-11"
          />
        ) : null}
        {error ? <Banner role="alert" status="error" title={error} /> : null}
        <HStack justify="end">
          <Button
            type="submit"
            label={series ? "Save changes" : "Add series"}
            variant="primary"
            isLoading={pending}
            className="min-h-11"
          />
        </HStack>
      </FormLayout>
    </form>
  );
}
