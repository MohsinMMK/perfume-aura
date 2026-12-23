"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { cn } from "@/lib/cn";
import { paginationHref } from "@/lib/pagination";

export type PerfumeStatusFilter = "active" | "archived" | "all";

type Filters = { q: string; status: PerfumeStatusFilter; series: string };

type Props = Filters & {
  /** The order of the list, kept while the filters change. */
  sort: string | undefined;
  seriesOptions: { id: string; name: string }[];
};

const ANY = "any";

/** Search and filters for the perfume list. They live in the address, so a list can be shared. */
export function PerfumeFilters({ q, status, series, sort, seriesOptions }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState(q);

  function show(next: Partial<Filters>) {
    const filters = { q: search, status, series, ...next };
    startTransition(() => {
      router.push(
        paginationHref(pathname, 1, {
          q: filters.q.trim() || undefined,
          status: filters.status === "active" ? undefined : filters.status,
          series: filters.series || undefined,
          sort,
        }),
      );
    });
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    show({});
  }

  return (
    <HStack
      as="form"
      role="search"
      gap={2}
      align="end"
      wrap="wrap"
      className={cn(pending && "opacity-70")}
      onSubmit={onSubmit}
    >
      <TextInput
        label="Search perfumes"
        value={search}
        onChange={setSearch}
        placeholder="Name or item code"
        hasClear
        containerClassName="w-full sm:w-80"
        controlClassName="min-h-11"
      />
      <Button type="submit" label="Search" variant="secondary" className="min-h-11" />
      <Selector
        label="Series"
        value={series || ANY}
        onChange={(value) => show({ series: value === ANY ? "" : String(value) })}
        options={[
          { value: ANY, label: "All series" },
          ...seriesOptions.map((option) => ({ value: option.id, label: option.name })),
          { value: "none", label: "No series" },
        ]}
        containerClassName="min-w-0 flex-1 sm:w-48 sm:flex-none"
        controlClassName="min-h-11"
      />
      <Selector
        label="Status"
        value={status}
        onChange={(value) =>
          show({ status: value === "archived" || value === "all" ? value : "active" })
        }
        options={[
          { value: "active", label: "Active" },
          { value: "archived", label: "Archived" },
          { value: "all", label: "All" },
        ]}
        containerClassName="min-w-0 flex-1 sm:w-40 sm:flex-none"
        controlClassName="min-h-11"
      />
    </HStack>
  );
}
