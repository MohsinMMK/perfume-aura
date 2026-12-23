"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { HStack } from "@astryxdesign/core/HStack";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { useFormDialog } from "@/components/astryx/form-dialog";
import { TextAreaField } from "@/components/form-field";
import {
  OilAmountField,
  OilPerfumePicker,
  type OilFormPerfume,
} from "@/components/stock/oil-fields";
import { correctOilAction } from "@/lib/oil";
import { formatExactVolume, parseVolume, type VolumeUnit } from "@/lib/volume";

export type OilCorrectPerfume = OilFormPerfume & { leftMl: number; heldMl: number };

type Props = {
  perfumes: readonly OilCorrectPerfume[];
  /** Already chosen, from a row. */
  perfumeId?: string;
};

type Kind = "count" | "spill" | "test";

const amountLabel: Record<Kind, string> = {
  count: "How much is there now",
  spill: "How much is gone",
  test: "How much was used",
};

/** What the save will do, in words, before anyone presses the button. */
function outcome(kind: Kind, leftMl: number, amountMl: number): string {
  if (kind !== "count") {
    return amountMl > leftMl
      ? `Only ${formatExactVolume(leftMl)} is left`
      : `Leaves ${formatExactVolume(leftMl - amountMl)}`;
  }
  const change = amountMl - leftMl;
  if (change === 0) return "Same as now, nothing to change";
  return change > 0
    ? `Puts back ${formatExactVolume(change)}`
    : `Takes off ${formatExactVolume(-change)}`;
}

export function OilCorrectForm({ perfumes, perfumeId = "" }: Props) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const formId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [productId, setProductId] = useState(perfumeId);
  const [kind, setKind] = useState<Kind>("count");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<VolumeUnit>("ml");
  const idempotencyKeyRef = useRef<string | null>(null);

  const perfume = perfumes.find((row) => row.id === productId);
  const amountMl = parseVolume(amount, unit);
  const fieldError = (name: string) => fieldErrors[name]?.[0];

  function fail(message: string, fields: Record<string, string[]> = {}) {
    setError(message);
    setFieldErrors(fields);
    setPending(false);
    dialog?.setBusy(false);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const note = String(new FormData(event.currentTarget).get("note") ?? "").trim();
    if (!perfume) return fail("Pick a perfume", { productId: ["Pick a perfume"] });
    // An empty box must never be read as a count of zero.
    if (amountMl === null) {
      return fail("Check the amount", { amountMl: ["Enter a number, such as 750, with no part ml"] });
    }
    setPending(true);
    dialog?.setBusy(true);
    setError(null);
    setFieldErrors({});
    idempotencyKeyRef.current ??= crypto.randomUUID();
    const payload = {
      idempotencyKey: idempotencyKeyRef.current,
      productId: perfume.id,
      kind,
      amountMl,
      recordedMl: kind === "count" ? perfume.leftMl : undefined,
      note: note || undefined,
    };
    try {
      const result = await correctOilAction(payload);
      if (!result.ok) {
        fail(result.error, result.fieldErrors);
        // The amount may have changed since this opened; show the new one.
        router.refresh();
        return;
      }
      idempotencyKeyRef.current = null;
      showToast({
        body: `${perfume.name} now has ${formatExactVolume(result.data?.remainingMl ?? 0)}`,
      });
      setPending(false);
      dialog?.close();
      router.refresh();
    } catch {
      fail("We could not tell if this was saved. Press Save again; it will not be counted twice.");
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <FormLayout>
        {perfumeId && perfumes.length === 1 ? null : (
          <OilPerfumePicker
            perfumes={perfumes}
            value={productId}
            onChange={setProductId}
            error={fieldError("productId")}
          />
        )}
        {perfume ? (
          <Text as="p">
            Ops says <strong>{formatExactVolume(perfume.leftMl)}</strong> is left
            {perfume.heldMl > 0
              ? `, with ${formatExactVolume(perfume.heldMl)} held for website checkouts`
              : ""}
            .
          </Text>
        ) : null}
        <RadioList
          label="What happened"
          value={kind}
          onChange={(next) => {
            if (next === "count" || next === "spill" || next === "test") setKind(next);
          }}
          controlClassName="pointer-coarse:[&_label]:min-h-11"
        >
          <RadioListItem value="count" label="I counted the oil" />
          <RadioListItem value="spill" label="Spilled or wasted" />
          <RadioListItem value="test" label="Used for testing" />
        </RadioList>
        <OilAmountField
          id={`${formId}-amount`}
          label={amountLabel[kind]}
          value={amount}
          onChange={setAmount}
          unit={unit}
          onUnitChange={setUnit}
          error={fieldError("amountMl")}
        />
        {perfume && amountMl !== null ? (
          <Text as="p" weight="medium" aria-live="polite">
            {outcome(kind, perfume.leftMl, amountMl)}
          </Text>
        ) : null}
        <TextAreaField
          id={`${formId}-note`}
          label="Note"
          name="note"
          rows={2}
          error={fieldError("note")}
        />
        {error ? <Banner status="error" title={error} /> : null}
        <HStack justify="end">
          <Button
            type="submit"
            variant="primary"
            label="Save"
            isLoading={pending}
          />
        </HStack>
      </FormLayout>
    </form>
  );
}
