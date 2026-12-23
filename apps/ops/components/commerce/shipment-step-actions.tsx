"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { VStack } from "@astryxdesign/core/VStack";
import { FormField, TextAreaField } from "@/components/form-field";
import type { ActionResult } from "@/lib/action-result";
import { updateShipmentAction } from "@/lib/commerce";
import {
  DELIVERY_FAILURE_REASON_MAX_LENGTH,
  nextShipmentSteps,
  OWN_RIDER_COURIER,
  SHIPMENT_STEP_LABELS,
  type ShipmentStepStatus,
} from "@/lib/commerce-fulfilment";
import { keepHint } from "@/lib/keep-hint";
import { statusWord } from "@/lib/status-words";
import type { ShipmentFormValue } from "./shipment-update-form";

type StepField = "courier" | "trackingNumber" | "trackingUrl" | "deliveryFailureReason";

const STEP_DESCRIPTIONS: Readonly<Record<ShipmentStepStatus, string>> = {
  packed: "The parcel is packed and waiting for a courier.",
  booked: "A courier is booked, or our own rider will take it.",
  shipped: "The courier or rider has the parcel.",
  out_for_delivery: "The parcel is out for delivery today.",
  delivery_failed: "The parcel could not be delivered. It can go out again.",
  delivered: "The customer has the parcel. They can ask for a return for 7 days.",
  rto: "The parcel is on its way back to the shop.",
};

/** Which fields each step asks for; the rest keep their saved values. */
const STEP_FIELDS: Readonly<Record<ShipmentStepStatus, readonly StepField[]>> = {
  packed: [],
  booked: ["courier", "trackingNumber", "trackingUrl"],
  shipped: ["courier", "trackingNumber", "trackingUrl"],
  out_for_delivery: [],
  delivery_failed: ["deliveryFailureReason"],
  delivered: [],
  rto: [],
};

function stepFieldErrors(result: ActionResult): Partial<Record<StepField | "status", string>> {
  if (result.ok) return {};
  const errors: Partial<Record<StepField | "status", string>> = {};
  for (const field of ["status", "courier", "trackingNumber", "trackingUrl", "deliveryFailureReason"] as const) {
    const message = result.fieldErrors?.[field]?.[0];
    if (message) errors[field] = message;
  }
  return errors;
}

/**
 * One button per legal next shipment step. Each opens a dialog that asks only
 * for that step's details and posts the same audited shipment save as the
 * form, with the status preset and the rendered `updated_at`, so a stale page
 * is refused.
 */
export function ShipmentStepActions({
  shipment,
  steps = nextShipmentSteps(shipment.shipmentStatus),
  isMainAction = false,
}: Readonly<{
  shipment: ShipmentFormValue;
  /** Which legal steps to offer; all of them by default. */
  steps?: readonly ShipmentStepStatus[];
  /** The page's one main button; every other place shows quieter ones. */
  isMainAction?: boolean;
}>) {
  const router = useRouter();
  const showToast = useToast();
  const formId = useId();
  const [step, setStep] = useState<ShipmentStepStatus | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<StepField | "status", string>>>({});

  function onOpenChange(nextOpen: boolean) {
    if (pending) return;
    if (!nextOpen) {
      setStep(null);
      setError(null);
      setFieldErrors({});
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!step) return;
    setPending(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await updateShipmentAction(new FormData(event.currentTarget));
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(stepFieldErrors(result));
        return;
      }
      showToast({ body: `${shipment.orderNumber}: ${statusWord("shipment", step).label.toLowerCase()}` });
      setStep(null);
      router.refresh();
    } catch {
      setError("The page lost contact before the result came back. Reload the page to see what was saved.");
    } finally {
      setPending(false);
    }
  }

  if (steps.length === 0) return null;
  const fields = step ? STEP_FIELDS[step] : [];

  return (
    <>
      <HStack gap={2} wrap="wrap">
        {steps.map((next) => (
          <Button
            key={next}
            type="button"
            label={SHIPMENT_STEP_LABELS[next]}
            aria-label={`${SHIPMENT_STEP_LABELS[next]}, order ${shipment.orderNumber}`}
            variant={isMainAction ? "primary" : "secondary"}
            className="min-h-11"
            onClick={() => setStep(next)}
          />
        ))}
      </HStack>
      <Dialog
        isOpen={step !== null}
        onOpenChange={onOpenChange}
        purpose="form"
        width={520}
        maxHeight="calc(100dvh - 2rem)"
      >
        <Layout
          header={
            <DialogHeader
              title={step ? `${SHIPMENT_STEP_LABELS[step]} · ${shipment.orderNumber}` : ""}
              subtitle={step ? STEP_DESCRIPTIONS[step] : undefined}
              onOpenChange={onOpenChange}
            />
          }
          content={
            <LayoutContent isScrollable>
              <form id={formId} onSubmit={onSubmit}>
                <input type="hidden" name="orderId" value={shipment.orderId} />
                <input type="hidden" name="status" value={step ?? ""} />
                <input type="hidden" name="expectedUpdatedAt" value={shipment.updatedAt ?? ""} />
                <VStack gap={4}>
                  {fields.includes("courier") ? (
                    <FormField
                      id={`${formId}-courier`}
                      label="Courier"
                      name="courier"
                      required={!shipment.courier}
                      defaultValue={shipment.courier ?? ""}
                      hint={`The courier's name, or "${OWN_RIDER_COURIER}" for our own delivery.${keepHint(shipment.courier)}`}
                      error={fieldErrors.courier}
                      inputClassName="min-h-11"
                    />
                  ) : null}
                  {fields.includes("trackingNumber") ? (
                    <FormField
                      id={`${formId}-tracking`}
                      label="Tracking number"
                      name="trackingNumber"
                      defaultValue={shipment.trackingNumber ?? ""}
                      hint={`A courier parcel needs one once it leaves; ${OWN_RIDER_COURIER} has none.${keepHint(shipment.trackingNumber)}`}
                      error={fieldErrors.trackingNumber}
                      inputClassName="min-h-11"
                    />
                  ) : null}
                  {fields.includes("trackingUrl") ? (
                    <FormField
                      id={`${formId}-tracking-url`}
                      label="Tracking link"
                      name="trackingUrl"
                      type="url"
                      defaultValue={shipment.trackingUrl ?? ""}
                      placeholder="https://"
                      hint={`The courier's page for this parcel. Customers see it.${keepHint(shipment.trackingUrl)}`}
                      error={fieldErrors.trackingUrl}
                      inputClassName="min-h-11"
                    />
                  ) : null}
                  {fields.includes("deliveryFailureReason") ? (
                    <TextAreaField
                      id={`${formId}-reason`}
                      label="Why delivery failed"
                      name="deliveryFailureReason"
                      required
                      placeholder="Customer not reachable on phone"
                      hint={`Up to ${DELIVERY_FAILURE_REASON_MAX_LENGTH} characters. Staff only: customers do not see it.`}
                      error={fieldErrors.deliveryFailureReason}
                    />
                  ) : null}
                  {fields.length === 0 && shipment.courier ? (
                    <Text as="p" type="supporting">The saved courier and tracking number stay as they are.</Text>
                  ) : null}
                  {error ? <Banner role="alert" status="error" title={error} /> : null}
                </VStack>
              </form>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack justify="end" gap={2} wrap="wrap">
                <Button
                  type="button"
                  label="Cancel"
                  variant="secondary"
                  className="min-h-11"
                  onClick={() => onOpenChange(false)}
                />
                <Button
                  type="submit"
                  form={formId}
                  label={step ? SHIPMENT_STEP_LABELS[step] : "Save"}
                  variant="primary"
                  className="min-h-11"
                  isLoading={pending}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </>
  );
}
