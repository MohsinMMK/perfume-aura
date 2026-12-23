"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { useToast } from "@astryxdesign/core/Toast";
import { useFormDialog } from "@/components/astryx/form-dialog";
import { assignProductSeriesAction } from "@/lib/production";

const NONE = "none";

export type SeriesOption = { id: string; name: string };

/** Moves a perfume into a series, or out of every series. */
export function ProductSeriesForm({
  productId,
  seriesId,
  options,
}: {
  productId: string;
  seriesId: string | null;
  options: SeriesOption[];
}) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const [value, setValue] = useState(seriesId ?? NONE);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function setSaving(saving: boolean) {
    setPending(saving);
    dialog?.setBusy(saving);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (value === (seriesId ?? NONE)) {
      dialog?.close();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await assignProductSeriesAction({
        productId,
        seriesId: value === NONE ? "" : value,
      });
      if (!result.ok) {
        setError(result.error);
        setSaving(false);
        return;
      }
      showToast({ body: value === NONE ? "Taken out of its series" : "Series saved" });
      setSaving(false);
      dialog?.close();
      router.refresh();
    } catch {
      setError("We could not tell if this was saved. Reload to check.");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <FormLayout>
        <Selector
          label="Series"
          description="Sets the oil share, the bottle and box it uses, and its collection on the website."
          width="100%"
          value={value}
          onChange={(next) => setValue(String(next))}
          options={[
            { value: NONE, label: "No series" },
            ...options.map((option) => ({ value: option.id, label: option.name })),
          ]}
          controlClassName="min-h-11"
        />
        {error ? <Banner role="alert" status="error" title={error} /> : null}
        <HStack justify="end">
          <Button
            type="submit"
            label="Save series"
            variant="primary"
            isLoading={pending}
            className="min-h-11"
          />
        </HStack>
      </FormLayout>
    </form>
  );
}
