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
import type { ShipmentFormValue } from "./shipment-update-form";

type StepField = "courier" | "trackingNumber" | "trackingUrl" | "deliveryFailureReason";

const STEP_DESCRIPTIONS: Readonly<Record<ShipmentStepStatus, string>> = {
  packed: "The parcel is packed and waiting to be booked with a courier.",
  booked: "Booked in the Shiprocket panel, or handed to our own rider.",
  shipped: "The courier or rider has picked the parcel up. Payment must be confirmed.",
  out_for_delivery: "The courier reports the parcel is out for delivery today.",
  delivery_failed: "The courier could not deliver. The order stays shipped and can go out again.",
  delivered: "The customer has the parcel. This starts the 7-day return window.",
  rto: "The parcel is returning to us (RTO).",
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
export function ShipmentStepActions({ shipment }: Readonly<{ shipment: ShipmentFormValue }>) {
  const router = useRouter();
  const showToast = useToast();
  const formId = useId();
  const [step, setStep] = useState<ShipmentStepStatus | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<StepField | "status", string>>>({});
  const steps = nextShipmentSteps(shipment.shipmentStatus);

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
      showToast({ body: `${shipment.orderNumber}: ${SHIPMENT_STEP_LABELS[step].toLowerCase()} saved` });
      setStep(null);
      router.refresh();
    } catch {
      setError("The shipment was not updated. Reload the page and try again.");
    } finally {
      setPending(false);
    }
  }

  if (steps.length === 0) return null;
  const fields = step ? STEP_FIELDS[step] : [];

  return (
    <VStack gap={2}>
      <Text as="p" weight="medium">Next step</Text>
      <HStack gap={2} wrap="wrap">
        {steps.map((next) => (
          <Button
            key={next}
            type="button"
            label={SHIPMENT_STEP_LABELS[next]}
            variant={next === "delivery_failed" || next === "rto" ? "secondary" : "primary"}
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
                      placeholder={`Shiprocket partner, or ${OWN_RIDER_COURIER}`}
                      hint={`The Shiprocket partner's name, or "${OWN_RIDER_COURIER}" for our own delivery. Blank keeps the saved courier.`}
                      error={fieldErrors.courier}
                      inputClassName="min-h-11"
                    />
                  ) : null}
                  {fields.includes("trackingNumber") ? (
                    <FormField
                      id={`${formId}-tracking`}
                      label="Tracking number (AWB)"
                      name="trackingNumber"
                      defaultValue={shipment.trackingNumber ?? ""}
                      hint={`Required for a courier once shipped; ${OWN_RIDER_COURIER} has none. Blank keeps the saved AWB.`}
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
                      hint="The courier's https tracking page for this AWB. Customers see it. Blank keeps the saved link while the AWB is unchanged."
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
                  {fields.length === 0 ? (
                    <Text as="p" type="supporting">Courier, AWB and tracking link stay as saved.</Text>
                  ) : null}
                  {error ? <Banner status="error" title={error} /> : null}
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
    </VStack>
  );
}
