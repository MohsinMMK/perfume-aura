import Form from "next/form";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { FormField } from "@/components/form-field";

/** Search box for a list page. The words go in the address, back on page 1. */
export function ListSearch({
  pathname,
  label,
  placeholder,
  value,
  filters = {},
}: {
  pathname: string;
  label: string;
  placeholder?: string;
  value: string;
  /** Other filters to keep, such as the chosen tab. */
  filters?: Readonly<Record<string, string | undefined>>;
}) {
  const kept = Object.entries(filters).filter(
    (entry): entry is [string, string] => Boolean(entry[1]),
  );
  const clearQuery = new URLSearchParams(kept).toString();
  return (
    <Form action={pathname} role="search">
      <HStack gap={2} align="end" wrap="wrap">
        {kept.map(([name, kept]) => (
          <input key={name} type="hidden" name={name} value={kept} />
        ))}
        <FormField
          // Clearing or going back changes the address, so the box follows it.
          key={value}
          label={label}
          name="q"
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
    </Form>
  );
}
