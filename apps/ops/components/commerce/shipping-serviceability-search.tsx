"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { TextInput } from "@astryxdesign/core/TextInput";

/** Finds saved PIN codes by their first digits; the list shows at most 50. */
export function ShippingServiceabilitySearch({ prefix }: Readonly<{ prefix: string | null }>) {
  const router = useRouter();
  const [value, setValue] = useState(prefix ?? "");
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = value.trim();
    router.push(/^[0-9]{1,6}$/.test(next) ? `/commerce/settings?pin=${next}` : "/commerce/settings");
  }
  return (
    <form onSubmit={onSubmit} role="search" aria-label="Saved PIN codes">
      <HStack gap={3} vAlign="end" wrap="wrap">
        <TextInput id="serviceability-search" label="Find PIN codes starting with" htmlName="pin" value={value} onChange={(next) => setValue(next)} description="1 to 6 digits. Leave empty to list from the start." />
        <Button type="submit" variant="secondary" label="Find" />
      </HStack>
    </form>
  );
}
