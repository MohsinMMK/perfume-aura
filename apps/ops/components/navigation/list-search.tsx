import Form from "next/form";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { FormField } from "@/components/form-field";

/**
 * Search box for a list page, back on page 1. The words go in the address, or
 * to `action` when they can be a customer's name, phone or email.
 */
export function ListSearch({
  pathname,
  label,
  placeholder,
  value,
  filters = {},
  action,
}: {
  pathname: string;
  label: string;
  placeholder?: string;
  value: string;
  /** Other filters to keep, such as the chosen tab. */
  filters?: Readonly<Record<string, string | undefined>>;
  /** Server action that keeps the words out of the address. */
  action?: (formData: FormData) => Promise<void>;
}) {
  const kept = Object.entries(filters).filter(
    (entry): entry is [string, string] => Boolean(entry[1]),
  );
  const clearQuery = new URLSearchParams(kept).toString();
  const fields = (
    <HStack gap={2} align="end" wrap="wrap">
      {kept.map(([name, kept]) => (
        <input key={name} type="hidden" name={name} value={kept} />
      ))}
      <FormField
        // Clearing or going back changes the address, so the box follows it.
        key={value}
        label={label}
        name={action ? "search" : "q"}
        autoComplete={action ? "off" : undefined}
        defaultValue={value}
        placeholder={placeholder}
        className="min-w-0 max-w-md flex-1 basis-56"
        inputClassName="min-h-11"
      />
      <Button type="submit" label="Search" variant="secondary" className="min-h-11" />
      {value ? (
        <Button
          label="Clear"
          href={clearQuery ? `${pathname}?${clearQuery}` : pathname}
          variant="ghost"
          className="min-h-11"
        />
      ) : null}
    </HStack>
  );
  return action ? (
    <form action={action} role="search">{fields}</form>
  ) : (
    <Form action={pathname} role="search">{fields}</Form>
  );
}
