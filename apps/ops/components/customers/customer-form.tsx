"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { useToast } from "@astryxdesign/core/Toast";
import { VStack } from "@astryxdesign/core/VStack";
import {
  createCustomerAction,
  updateCustomerAction,
} from "@/lib/customers";
import { PhoneMatch, type PhoneMatchOption } from "@/components/customers/phone-match";
import type { NewCustomerResult } from "@/lib/customer-reads";
import { FormDialog, useFormDialog } from "@/components/astryx/form-dialog";
import { FormField, TextAreaField } from "@/components/form-field";

type Props = {
  mode: "create" | "edit";
  customerId?: string;
  /** When the saved details shown here were last changed. */
  updatedAt?: string;
  defaults?: {
    name: string;
    email: string;
    phone: string;
    addressLine: string;
    city: string;
    notes: string;
  };
};

export function EditCustomer({
  customerId,
  updatedAt,
  defaults,
}: {
  customerId: string;
  updatedAt: string;
  defaults: NonNullable<Props["defaults"]>;
}) {
  return (
    <FormDialog label="Edit details" title="Edit customer">
      <CustomerForm mode="edit" customerId={customerId} updatedAt={updatedAt} defaults={defaults} />
    </FormDialog>
  );
}

export function CustomerForm({ mode, customerId, updatedAt, defaults }: Props) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [phoneMatches, setPhoneMatches] = useState<PhoneMatchOption[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const allowSharedPhone = useRef(false);

  /** Saves what the form says now, checked by the browser like any submit. */
  function saveSeparately() {
    allowSharedPhone.current = true;
    formRef.current?.requestSubmit();
    allowSharedPhone.current = false;
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    dialog?.setBusy(true);
    setError(null);
    setFieldErrors({});
    const fd = new FormData(e.currentTarget);
    const payload = {
      name: String(fd.get("name") ?? "").trim(),
      email: String(fd.get("email") ?? "").trim(),
      phone: String(fd.get("phone") ?? "").trim(),
      addressLine: String(fd.get("addressLine") ?? "").trim(),
      city: String(fd.get("city") ?? "").trim(),
      notes: String(fd.get("notes") ?? "").trim(),
    };

    try {
      const result: NewCustomerResult<{ customerId: string } | undefined> =
        mode === "create"
          ? await createCustomerAction({
              ...payload,
              allowSharedPhone: allowSharedPhone.current,
            })
          : await updateCustomerAction({
              ...payload,
              customerId: customerId!,
              expectedUpdatedAt: updatedAt,
              allowSharedPhone: allowSharedPhone.current,
            });
      if (!result.ok) {
        if (result.phoneMatches) setPhoneMatches(result.phoneMatches);
        else setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        setPending(false);
        dialog?.setBusy(false);
        return;
      }
      const id =
        mode === "create"
          ? (result as { ok: true; data?: { customerId: string } }).data
              ?.customerId
          : customerId;
      showToast({ body: mode === "create" ? "Customer added" : "Customer saved" });
      dialog?.close();
      if (mode === "create") router.push(id ? `/customers/${id}` : "/customers");
      router.refresh();
    } catch {
      setError("We could not tell if that was saved. Check the customer list before trying again.");
      setPending(false);
      dialog?.setBusy(false);
    }
  }

  const fe = (k: string) => fieldErrors[k]?.[0];
  const d = defaults;

  return (
    <form ref={formRef} onSubmit={onSubmit}>
        <VStack gap={4}>
          <Grid columns={{ minWidth: 200, max: 2 }} gap={4}>
            <FormField
              label="Name"
              name="name"
              required
              defaultValue={d?.name}
              error={fe("name")}
              className="col-span-full"
            />
            <FormField
              label="Email"
              name="email"
              type="email"
              defaultValue={d?.email}
              error={fe("email")}
            />
            <FormField
              label="Phone"
              name="phone"
              defaultValue={d?.phone}
              onChange={() => setPhoneMatches([])}
              error={fe("phone")}
            />
            <FormField
              label="Address"
              name="addressLine"
              defaultValue={d?.addressLine}
              error={fe("addressLine")}
              className="col-span-full"
            />
            <FormField
              label="City"
              name="city"
              defaultValue={d?.city}
              error={fe("city")}
            />
            <TextAreaField
              label="Notes"
              name="notes"
              defaultValue={d?.notes}
              error={fe("notes")}
              className="col-span-full"
            />
          </Grid>
          {phoneMatches.length > 0 ? (
            <PhoneMatch
              matches={phoneMatches}
              isEditing={mode === "edit"}
              onUse={(customer) => {
                dialog?.close();
                router.push(`/customers/${customer.id}`);
              }}
              onSeparate={saveSeparately}
              isPending={pending}
            />
          ) : null}
          {error ? <Banner status="error" title={error} role="alert" /> : null}
          <HStack justify="end" gap={2}>
            <Button
              type="submit"
              variant="primary"
              label={mode === "create" ? "Add customer" : "Save"}
              isLoading={pending}
            />
          </HStack>
        </VStack>
    </form>
  );
}
