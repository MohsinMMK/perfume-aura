"use client";

import { useState, type FormEvent } from "react";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { useToast } from "@astryxdesign/core/Toast";
import { VStack } from "@astryxdesign/core/VStack";
import { useFormDialog } from "@/components/astryx/form-dialog";
import { FormField, TextAreaField } from "@/components/form-field";
import type { ActionResult } from "@/lib/action-result";
import { clearShipmentTrackingAction, updateShipmentAction } from "@/lib/commerce";
import {
  canClearShipmentTracking,
  DELIVERY_FAILURE_REASON_MAX_LENGTH,
  OWN_RIDER_COURIER,
  staffShipmentStatusOptions,
  type ShipmentStatus,
} from "@/lib/commerce-fulfilment";
import { keepHint } from "@/lib/keep-hint";
import { statusWord } from "@/lib/status-words";

export type ShipmentFormValue = {
  orderId: string;
  orderNumber: string;
  shipmentStatus: ShipmentStatus | null;
  courier: string | null;
  trackingNumber: string | null;
  /** The courier's https tracking page. */
  trackingUrl: string | null;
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

/** Corrects a parcel's saved details or undoes its packing. Sits in a `FormDialog`. */
export function ShipmentUpdateForm({ shipment }: Readonly<{ shipment: ShipmentFormValue }>) {
  const dialog = useFormDialog();
  const showToast = useToast();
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
    dialog?.setBusy(true);
    setMessage(null);
    setFieldErrors({});
    try {
      const result = await updateShipmentAction(new FormData(event.currentTarget));
      setFieldErrors(firstFieldErrors(result));
      setMessage(result.ok ? null : result.error);
      if (result.ok) {
        setSavedRevision((revision) => revision + 1);
        showToast({ body: "Parcel details saved" });
        dialog?.close();
      }
    } catch {
      setMessage("The page lost contact before the result came back. Reload the page to see what was saved.");
    } finally {
      setPending(false);
      dialog?.setBusy(false);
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
      setMessage(result.ok ? null : result.error);
      if (result.ok) showToast({ body: "Courier and tracking number removed" });
    } catch {
      setMessage("The page lost contact before the result came back. Reload the page to see what was saved.");
    } finally {
      setClearPending(false);
      setClearOpen(false);
    }
  }

  return (
    <VStack gap={4}>
      <form onSubmit={updateShipment} className="grid gap-3">
        <input type="hidden" name="orderId" value={shipment.orderId} />
        <input type="hidden" name="expectedUpdatedAt" value={shipment.updatedAt ?? ""} />
        <Selector
          id={`status-${shipment.orderId}`}
          label="Parcel"
          htmlName="status"
          value={status}
          onChange={(next) => setStatus(next as ShipmentStatus)}
          options={staffShipmentStatusOptions(savedStatus).map((value) => ({ value, label: statusWord("shipment", value).label }))}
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
          hint={`The courier's name, or "${OWN_RIDER_COURIER}".${keepHint(shipment.courier)}`}
          inputClassName="min-h-11"
        />
        <FormField
          key={`tracking-${fieldsKey}`}
          id={`tracking-${shipment.orderId}`}
          label="Tracking number"
          name="trackingNumber"
          defaultValue={shipment.trackingNumber ?? ""}
          error={fieldErrors.trackingNumber}
          hint={`Not needed for ${OWN_RIDER_COURIER}.${keepHint(shipment.trackingNumber)}`}
          inputClassName="min-h-11"
        />
        <FormField
          key={`tracking-url-${fieldsKey}`}
          id={`tracking-url-${shipment.orderId}`}
          label="Tracking link"
          name="trackingUrl"
          defaultValue={shipment.trackingUrl ?? ""}
          placeholder="https://"
          error={fieldErrors.trackingUrl}
          hint={`The courier's page for this parcel.${keepHint(shipment.trackingUrl)}`}
          inputClassName="min-h-11"
        />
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
        <HStack justify="end">
          <Button type="submit" variant="primary" label="Save parcel" className="min-h-11" isLoading={pending} />
        </HStack>
      </form>
      {canClear ? (
        <Button
          variant="secondary"
          label="Remove courier and tracking"
          className="min-h-11"
          onClick={() => setClearOpen(true)}
        />
      ) : null}
      {message ? <Banner role="alert" status="error" title={message} /> : null}
      <AlertDialog
        isOpen={isClearOpen}
        onOpenChange={(nextOpen) => {
          if (clearPending) return;
          setClearOpen(nextOpen);
        }}
        title={`Remove the courier from ${shipment.orderNumber}?`}
        description={`This removes ${[shipment.courier, shipment.trackingNumber, shipment.trackingUrl ? "the tracking link" : null].filter(Boolean).join(" · ")} from this parcel.`}
        cancelLabel="Keep them"
        actionLabel="Remove"
        actionVariant="destructive"
        isActionLoading={clearPending}
        onAction={clearTracking}
      />
    </VStack>
  );
}
