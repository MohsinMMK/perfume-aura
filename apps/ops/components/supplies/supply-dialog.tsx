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
import { supplyKindLabel, typedSupplyQuantity } from "@/components/supplies/supply-options";
import { formNumber } from "@/lib/price-change";
import {
  createSupplyAction,
  updateSupplyAction,
  type SupplyKind,
  type SupplyRow,
} from "@/lib/production";

/** Adds a kind of packaging, or edits one when `supply` is given. */
export function SupplyDialog({ supply }: { supply?: SupplyRow }) {
  return (
    <FormDialog
      label={supply ? "Edit" : "New item"}
      accessibleLabel={supply ? `Edit ${supply.name}` : undefined}
      title={supply ? "Edit item" : "New item"}
      subtitle={supply ? supply.name : "A new kind of bottle, box or base. Add its count after."}
      variant={supply ? "ghost" : "primary"}
      size={supply ? "sm" : undefined}
      width={480}
    >
      <SupplyForm supply={supply} />
    </FormDialog>
  );
}

function SupplyForm({ supply }: { supply?: SupplyRow }) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const formId = useId();
  const [pending, setPending] = useState(false);
  const [kind, setKind] = useState<SupplyKind>(supply?.kind ?? "bottle");
  const [status, setStatus] = useState<"active" | "archived">(supply?.status ?? "active");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const isBase = kind === "base";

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
    const sizeText = String(form.get("sizeMl") ?? "").trim();
    const fields = {
      name: String(form.get("name") ?? "").trim(),
      sizeMl: isBase || sizeText === "" ? undefined : Number(sizeText),
      reorderLevel: typedSupplyQuantity(kind, formNumber(form.get("reorderLevel"))),
    };
    try {
      const result = supply
        ? await updateSupplyAction({
            ...fields,
            supplyId: supply.id,
            expectedVersion: supply.version,
            status,
          })
        : await createSupplyAction({ ...fields, kind });
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        setSaving(false);
        return;
      }
      showToast({ body: "Saved" });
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
        {supply ? null : (
          <Selector
            label="Type"
            width="100%"
            value={kind}
            onChange={(value) => {
              if (value === "bottle" || value === "box" || value === "base") setKind(value);
            }}
            options={(["bottle", "box", "base"] as const).map((value) => ({
              value,
              label: supplyKindLabel[value],
            }))}
            controlClassName="min-h-11"
          />
        )}
        <FormField
          label="Name"
          name="name"
          id={`${formId}-name`}
          required
          placeholder={isBase ? "Base mixture" : "Round glass 50 ml"}
          defaultValue={supply?.name ?? ""}
          error={fieldError("name")}
          inputClassName="min-h-11"
        />
        {isBase ? null : (
          <FormField
            label="For size (ml)"
            name="sizeMl"
            id={`${formId}-sizeMl`}
            type="number"
            min={1}
            step={1}
            required={kind === "bottle"}
            hint="It can only be used for perfume of this size."
            defaultValue={supply?.sizeMl ?? ""}
            error={fieldError("sizeMl")}
            inputClassName="min-h-11"
          />
        )}
        <FormField
          // Litres and pieces are not the same number.
          key={isBase ? "litres" : "pieces"}
          label={isBase ? "Reorder at (litres)" : "Reorder at"}
          name="reorderLevel"
          id={`${formId}-reorderLevel`}
          type="number"
          min={0}
          step={isBase ? 0.5 : 1}
          required
          hint="It joins What to buy when the free amount falls to this."
          defaultValue={
            supply ? (isBase ? supply.reorderLevel / 1000 : supply.reorderLevel) : 0
          }
          error={fieldError("reorderLevel")}
          inputClassName="min-h-11"
        />
        {supply ? (
          <Selector
            label="Status"
            width="100%"
            value={status}
            onChange={(value) => setStatus(value === "archived" ? "archived" : "active")}
            options={[
              { value: "active", label: "In use" },
              { value: "archived", label: "Archived" },
            ]}
            controlClassName="min-h-11"
          />
        ) : null}
        {error ? <Banner role="alert" status="error" title={error} /> : null}
        <HStack justify="end">
          <Button
            type="submit"
            label={supply ? "Save changes" : "Save item"}
            variant="primary"
            isLoading={pending}
            className="min-h-11"
          />
        </HStack>
      </FormLayout>
    </form>
  );
}
