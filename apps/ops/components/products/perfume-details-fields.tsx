import { FormField, TextAreaField } from "@/components/form-field";

/** Private details that can wait: they are never needed to sell a perfume. */
export function PerfumeDetailsFields({
  fieldError,
}: {
  fieldError: (name: string) => string | undefined;
}) {
  return (
    <>
      <FormField
        label="Brand"
        name="brand"
        error={fieldError("brand")}
        inputClassName="min-h-11"
      />
      <FormField
        label="Category"
        name="category"
        placeholder="Oriental"
        error={fieldError("category")}
        inputClassName="min-h-11"
      />
      <TextAreaField
        label="Notes for staff"
        name="description"
        rows={3}
        error={fieldError("description")}
      />
    </>
  );
}

/** The private details as the create actions expect them. */
export function perfumeDetails(form: FormData) {
  const text = (name: string) => String(form.get(name) ?? "").trim();
  return { brand: text("brand"), category: text("category"), description: text("description") };
}
