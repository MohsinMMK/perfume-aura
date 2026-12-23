"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { VStack } from "@astryxdesign/core/VStack";
import { FormField } from "@/components/form-field";
import type { ActionResult } from "@/lib/action-result";
import {
  bookShipmentAction,
  cancelBookingAction,
  findRoadCouriersAction,
  getShippingLabelAction,
  refreshTrackingAction,
  schedulePickupAction,
} from "@/lib/commerce";
import type { ShipmentStatus } from "@/lib/commerce-fulfilment";
import type { CommerceOrderDetail } from "@/lib/commerce-order-detail";
import { formatInr } from "@/lib/money";
import type { RoadCourier } from "@/lib/shiprocket";
import { OrderActionDialog } from "./order-action-dialog";

const PARCEL_FIELDS = [
  { name: "weightGrams", label: "Packed weight (grams)", min: 50, step: 1 },
  { name: "lengthCm", label: "Length (cm)", min: 1, step: 0.1 },
  { name: "breadthCm", label: "Width (cm)", min: 1, step: 0.1 },
  { name: "heightCm", label: "Height (cm)", min: 1, step: 0.1 },
] as const;

const LOST_CONTACT = "The page lost contact before the result came back. Refresh the page to see what was saved.";

type Task = "search" | "book" | "pickup" | "label" | "track";

/**
 * Books a packed parcel by road through Shiprocket, then follows it. Shown only
 * once Shiprocket is connected; the manual steps below stay available.
 */
export function ShiprocketBooking({
  orderId,
  orderNumber,
  status,
  updatedAt,
  booking,
}: Readonly<{
  orderId: string;
  orderNumber: string;
  status: ShipmentStatus;
  /** Sent back so a page opened before a shipment change is refused. */
  updatedAt: string;
  booking: NonNullable<CommerceOrderDetail["booking"]>;
}>) {
  const router = useRouter();
  const showToast = useToast();
  const id = useId();
  const [task, setTask] = useState<Task | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [couriers, setCouriers] = useState<RoadCourier[]>([]);
  const [courierId, setCourierId] = useState("");
  const [labelUrl, setLabelUrl] = useState<string | null>(null);

  async function run<T>(next: Task, action: () => Promise<ActionResult<T>>, onDone: (data: T | undefined) => void) {
    if (task) return;
    setTask(next);
    setError(null);
    setFieldErrors({});
    try {
      const result = await action();
      if (result.ok) onDone(result.data);
      else {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
      }
    } catch {
      setError(LOST_CONTACT);
    } finally {
      setTask(null);
    }
  }

  function parcelForm() {
    const data = new FormData();
    data.set("orderId", orderId);
    return data;
  }

  function onParcelChange() {
    // Prices belong to one weight and size.
    setCouriers([]);
    setCourierId("");
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    data.set("courierId", courierId);
    if (couriers.length === 0) {
      void run("search", () => findRoadCouriersAction(data), (found) => {
        setCouriers(found ?? []);
        setCourierId(found?.[0]?.id ?? "");
      });
      return;
    }
    void run("book", () => bookShipmentAction(data), () => {
      showToast({ body: `${orderNumber} booked` });
      router.refresh();
    });
  }

  function refreshAfter(body: string) {
    return () => {
      showToast({ body });
      router.refresh();
    };
  }

  const isBooked = booking.stage === "booked";
  const isBeforeDispatch = status === "packed" || status === "booked";
  if (!isBooked && status !== "packed") return null;

  return (
    <VStack gap={3}>
      <Heading level={3}>Book with Shiprocket</Heading>
      {isBooked ? (
        <HStack gap={2} wrap="wrap">
          {status === "booked" && !booking.isPickupRequested ? (
            <Button
              type="button"
              label="Request pickup"
              variant="primary"
              className="min-h-11"
              isLoading={task === "pickup"}
              onClick={() => void run("pickup", () => schedulePickupAction(parcelForm()), refreshAfter("Pickup requested"))}
            />
          ) : null}
          {status === "booked" ? (
            <Button
              type="button"
              label="Make label"
              variant="secondary"
              className="min-h-11"
              isLoading={task === "label"}
              onClick={() => void run("label", () => getShippingLabelAction(parcelForm()), (url) => setLabelUrl(url ?? null))}
            />
          ) : null}
          <Button
            type="button"
            label="Refresh tracking"
            variant="secondary"
            className="min-h-11"
            isLoading={task === "track"}
            onClick={() => void run("track", () => refreshTrackingAction(parcelForm()), refreshAfter("Tracking refreshed"))}
          />
        </HStack>
      ) : (
        <form onSubmit={onSubmit}>
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="expectedUpdatedAt" value={updatedAt} />
          <VStack gap={3}>
            <Text as="p" type="supporting">
              {booking.stage === "unfinished"
                ? "The last booking did not finish. Find couriers again to finish it with the same weight and size, or cancel it. Nothing is booked twice."
                : "Weigh and measure the packed box. Only road couriers are shown."}
            </Text>
            <Grid columns={{ minWidth: 200 }} gap={3}>
              {PARCEL_FIELDS.map((field) => (
                <FormField
                  key={field.name}
                  id={`${id}-${field.name}`}
                  label={field.label}
                  name={field.name}
                  type="number"
                  min={field.min}
                  step={field.step}
                  required
                  defaultValue={booking.parcel?.[field.name] ?? ""}
                  onChange={onParcelChange}
                  error={fieldErrors[field.name]?.[0]}
                  inputClassName="min-h-11"
                />
              ))}
            </Grid>
            {couriers.length > 0 ? (
              <RadioList label="Road courier" value={courierId} onChange={setCourierId}>
                {couriers.map((courier) => (
                  <RadioListItem
                    key={courier.id}
                    value={courier.id}
                    label={`${courier.name} · ${formatInr(courier.rateMinor)}`}
                    {...(courier.expectedBy ? { description: `Expected by ${courier.expectedBy}` } : {})}
                  />
                ))}
              </RadioList>
            ) : null}
            <HStack gap={2} wrap="wrap">
              <Button
                type="submit"
                label={couriers.length > 0 ? "Book this courier" : "Find road couriers"}
                variant="primary"
                className="min-h-11"
                isLoading={task === "search" || task === "book"}
              />
            </HStack>
          </VStack>
        </form>
      )}
      {labelUrl ? (
        <Link href={labelUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center">
          Open the label to print
        </Link>
      ) : null}
      {error ? <Banner role="alert" status="error" title={error} /> : null}
      {booking.stage !== "none" && isBeforeDispatch ? (
        <HStack>
          <OrderActionDialog
            label="Cancel booking"
            title={`Cancel the booking · ${orderNumber}`}
            subtitle="Shiprocket cancels the parcel first. The order stays open."
            submitLabel="Cancel booking"
            isDestructive
            successMessage="Booking cancelled"
            failureMessage={LOST_CONTACT}
            action={cancelBookingAction}
          >
            {() => (
              <>
                <input type="hidden" name="orderId" value={orderId} />
                <input type="hidden" name="expectedUpdatedAt" value={updatedAt} />
                <Text as="p">To send this order with another courier, mark it packed again and book it.</Text>
              </>
            )}
          </OrderActionDialog>
        </HStack>
      ) : null}
    </VStack>
  );
}
