import Form from "next/form";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { FormField } from "@/components/form-field";

/** Finds saved PIN codes by their first digits. */
export function ShippingServiceabilitySearch({ prefix }: Readonly<{ prefix: string | null }>) {
  return (
    <Form action="/commerce/settings" role="search">
      <HStack gap={2} align="end" wrap="wrap">
        <input type="hidden" name="tab" value="areas" />
        <FormField
          key={prefix ?? ""}
          label="Find PIN codes starting with"
          name="pin"
          defaultValue={prefix ?? ""}
          placeholder="5000"
          className="min-w-0 max-w-md flex-1 basis-56"
          inputClassName="min-h-11"
        />
        <Button type="submit" variant="secondary" label="Search" className="min-h-11" />
        {prefix ? <Button label="Clear" href="/commerce/settings?tab=areas" variant="ghost" className="min-h-11" /> : null}
      </HStack>
    </Form>
  );
}
