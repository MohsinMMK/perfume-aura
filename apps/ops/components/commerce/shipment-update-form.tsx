"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { FormField, TextAreaField } from "@/components/form-field";
import type { ActionResult } from "@/lib/action-result";
import { clearShipmentTrackingAction, updateShipmentAction } from "@/lib/commerce";
import {
  canClearShipmentTracking,
  DELIVERY_FAILURE_REASON_MAX_LENGTH,
  humanizeCode,
  OWN_RIDER_COURIER,
  staffShipmentStatusOptions,
  type ShipmentStatus,
} from "@/lib/commerce-fulfilment";

export type ShipmentFormValue = {
  orderId: string;
  orderNumber: string;
  shipmentStatus: ShipmentStatus | null;
  courier: string | null;
  trackingNumber: string | null;
  /** The courier's https tracking page; the orders list does not load it. */
  trackingUrl?: string | null;
  /** The saved shipment's `updated_at` (ISO 8601); null before one exists. */
  updatedAt: string | null;
};

const FORM_FIELDS = ["status", "courier", "trackingNumber", "trackingUrl", "deliveryFailureReason"] as const;

type FieldErrors = Partial<Record<(typeof FORM_FIELDS)[number], string>>;

function firstFieldErrors(result: ActionResult): FieldErrors {
  if (result.ok) return {};
  const errors: FieldErrors = {};
  for (const field of FORM_FIELDS) {
    const message = result.fieldErrors?.[field]?.[0];
    if (message) errors[field] = message;
  }
  return errors;
}

export function ShipmentUpdateForm({
  shipment,
  isCollapsible = true,
}: Readonly<{
  shipment: ShipmentFormValue;
  /** The orders list collapses the form; the order page shows it open. */
  isCollapsible?: boolean;
}>) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const savedVersion = `${shipment.shipmentStatus ?? ""}\u0000${shipment.updatedAt ?? ""}`;
  const [status, setStatus] = useState<ShipmentStatus>(shipment.shipmentStatus ?? "pending");
  const [statusVersion, setStatusVersion] = useState(savedVersion);
  // After a refresh the select follows the saved status, not the last choice.
  if (statusVersion !== savedVersion) {
    setStatusVersion(savedVersion);
    setStatus(shipment.shipmentStatus ?? "pending");
  }
  const [isClearOpen, setClearOpen] = useState(false);
  const [clearPending, setClearPending] = useState(false);
  const [savedRevision, setSavedRevision] = useState(0);

  const savedStatus = shipment.shipmentStatus;
  const hasSavedTracking = Boolean(shipment.courier || shipment.trackingNumber || shipment.trackingUrl);
  const canClear = savedStatus !== null && canClearShipmentTracking(savedStatus) && hasSavedTracking;
  // Remount the inputs after each save and whenever the saved values change,
  // so they show what is stored: a field left blank shows the kept value
  // again, and a cleared value is not resubmitted from the previous render.
  const fieldsKey = `${savedRevision}\u0000${shipment.updatedAt ?? ""}\u0000${shipment.courier ?? ""}\u0000${shipment.trackingNumber ?? ""}\u0000${shipment.trackingUrl ?? ""}`;

  async function updateShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    setFieldErrors({});
    try {
      const result = await updateShipmentAction(new FormData(event.currentTarget));
      setFieldErrors(firstFieldErrors(result));
      setMessage(result.ok ? "Shipment saved" : result.error);
      if (result.ok) setSavedRevision((revision) => revision + 1);
    } catch {
      setMessage("Shipment update failed. Reload the page and try again.");
    } finally {
      setPending(false);
    }
  }

  async function clearTracking() {
    setClearPending(true);
    setMessage(null);
    setFieldErrors({});
    const formData = new FormData();
    formData.set("orderId", shipment.orderId);
    if (shipment.updatedAt) formData.set("expectedUpdatedAt", shipment.updatedAt);
    try {
      const result = await clearShipmentTrackingAction(formData);
      setFieldErrors(firstFieldErrors(result));
      setMessage(result.ok ? "Courier and tracking number cleared" : result.error);
    } catch {
      setMessage("Courier and tracking number were not cleared. Reload the page and try again.");
    } finally {
      setClearPending(false);
      setClearOpen(false);
    }
  }

  const form = (
    <div className="grid min-w-[18rem] gap-4 rounded-md border border-border bg-surface p-3">
      <form onSubmit={updateShipment} className="grid gap-3">
        <input type="hidden" name="orderId" value={shipment.orderId} />
        <input type="hidden" name="expectedUpdatedAt" value={shipment.updatedAt ?? ""} />
        <Selector
          id={`status-${shipment.orderId}`}
          label="Shipment status"
          htmlName="status"
          value={status}
          onChange={(next) => setStatus(next as ShipmentStatus)}
          options={staffShipmentStatusOptions(savedStatus).map((value) => ({ value, label: humanizeCode(value) }))}
          status={fieldErrors.status ? { type: "error", message: fieldErrors.status } : undefined}
          width="100%"
          controlClassName="min-h-11"
        />
        <FormField
          key={`courier-${fieldsKey}`}
          id={`courier-${shipment.orderId}`}
          label="Courier"
          name="courier"
          defaultValue={shipment.courier ?? ""}
          error={fieldErrors.courier}
          hint={`A Shiprocket partner's name, or "${OWN_RIDER_COURIER}". Leaving this blank keeps the saved courier.`}
          inputClassName="min-h-11"
        />
        <FormField
          key={`tracking-${fieldsKey}`}
          id={`tracking-${shipment.orderId}`}
          label="Tracking number (AWB)"
          name="trackingNumber"
          defaultValue={shipment.trackingNumber ?? ""}
          error={fieldErrors.trackingNumber}
          hint={`Not needed for ${OWN_RIDER_COURIER}. Leaving this blank keeps the saved tracking number.`}
          inputClassName="min-h-11"
        />
        {shipment.trackingUrl !== undefined ? (
          <FormField
            key={`tracking-url-${fieldsKey}`}
            id={`tracking-url-${shipment.orderId}`}
            label="Tracking link"
            name="trackingUrl"
            defaultValue={shipment.trackingUrl ?? ""}
            placeholder="https://"
            error={fieldErrors.trackingUrl}
            hint="The courier's https tracking page. Leaving this blank keeps the saved link while the AWB is unchanged."
            inputClassName="min-h-11"
          />
        ) : null}
        {status === "delivery_failed" ? (
          <TextAreaField
            key={`reason-${fieldsKey}`}
            id={`reason-${shipment.orderId}`}
            label="Why delivery failed"
            name="deliveryFailureReason"
            required={savedStatus !== "delivery_failed"}
            error={fieldErrors.deliveryFailureReason}
            hint={`Up to ${DELIVERY_FAILURE_REASON_MAX_LENGTH} characters. Staff only: customers do not see it.`}
          />
        ) : null}
        <Button
          type="submit"
          size="sm"
          variant="primary"
          label={pending ? "Saving…" : "Save shipment"}
          className="min-h-11"
          isLoading={pending}
        />
      </form>
      {canClear ? (
        <Button
          size="sm"
          variant="secondary"
          label="Clear courier and AWB"
          className="min-h-11"
          onClick={() => setClearOpen(true)}
        />
      ) : null}
      <Text as="p" type="supporting" role="status">
        {message}
      </Text>
      <AlertDialog
        isOpen={isClearOpen}
        onOpenChange={(nextOpen) => {
          if (clearPending) return;
          setClearOpen(nextOpen);
        }}
        title={`Clear courier and AWB for ${shipment.orderNumber}?`}
        description={`This removes ${[shipment.courier, shipment.trackingNumber, shipment.trackingUrl ? "the tracking link" : null].filter(Boolean).join(" · ")} from the shipment. The change is recorded in the audit trail.`}
        cancelLabel="Keep them"
        actionLabel={clearPending ? "Clearing…" : "Clear courier and AWB"}
        actionVariant="destructive"
        isActionLoading={clearPending}
        onAction={clearTracking}
      />
    </div>
  );

  return isCollapsible ? <CollapsedShipmentForm>{form}</CollapsedShipmentForm> : form;
}

function CollapsedShipmentForm({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <details className="mt-2">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-xs font-medium text-primary underline underline-offset-4">
        Update
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}
