"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { HStack } from "@astryxdesign/core/HStack";
import { useToast } from "@astryxdesign/core/Toast";
import { useFormDialog } from "@/components/astryx/form-dialog";
import { FormField, TextAreaField } from "@/components/form-field";
import { updateProductAction } from "@/lib/products";

type Props = {
  product: {
    id: string;
    name: string;
    brand: string | null;
    category: string | null;
    description: string | null;
    updatedAt: string;
  };
};

/** Name and private details; the website's own text is edited on its page. */
export function ProductEditForm({ product }: Props) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const formId = useId();
  const [pending, setPending] = useState(false);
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
    const text = (name: string) => String(form.get(name) ?? "").trim();
    try {
      const result = await updateProductAction({
        productId: product.id,
        expectedUpdatedAt: product.updatedAt,
        name: text("name"),
        brand: text("brand"),
        category: text("category"),
        description: text("description"),
      });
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
        <FormField
          label="Name"
          name="name"
          id={`${formId}-name`}
          required
          defaultValue={product.name}
          error={fieldError("name")}
          inputClassName="min-h-11"
        />
        <FormField
          label="Brand"
          name="brand"
          id={`${formId}-brand`}
          defaultValue={product.brand ?? ""}
          error={fieldError("brand")}
          inputClassName="min-h-11"
        />
        <FormField
          label="Category"
          name="category"
          id={`${formId}-category`}
          defaultValue={product.category ?? ""}
          error={fieldError("category")}
          inputClassName="min-h-11"
        />
        <TextAreaField
          label="Notes for staff"
          name="description"
          id={`${formId}-description`}
          defaultValue={product.description ?? ""}
          error={fieldError("description")}
        />
        {error ? <Banner role="alert" status="error" title={error} /> : null}
        <HStack justify="end">
          <Button
            type="submit"
            label="Save changes"
            variant="primary"
            isLoading={pending}
            className="min-h-11"
          />
        </HStack>
      </FormLayout>
    </form>
  );
}
