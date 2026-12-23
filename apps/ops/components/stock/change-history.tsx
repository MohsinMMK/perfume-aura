import type { ReactNode } from "react";
import Link from "next/link";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List, ListItem } from "@astryxdesign/core/List";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { SectionCard } from "@/components/astryx/section-card";
import { StatusText } from "@/components/astryx/status-text";
import { formatBusinessDateTime } from "@/lib/business-date";
import type { MovementSource } from "@/lib/movement-source";
import type { StatusWord } from "@/lib/status-words";

export type ChangeRow = {
  id: string;
  when: Date;
  name: string;
  what: StatusWord;
  /** Who it came from, or why it was changed. */
  detail: string | null;
  change: string;
  after: string;
  cost: string | null;
  source: MovementSource | null;
};

type Props = {
  rows: readonly ChangeRow[];
  nameLabel: string;
  /** Leave out for people who may not see what stock cost. */
  costLabel?: string;
  emptyDescription: string;
  children?: ReactNode;
};

/** What changed the count of bottles or packaging, newest first. */
export function ChangeHistory({
  rows,
  nameLabel,
  costLabel,
  emptyDescription,
  children,
}: Props) {
  return (
    <SectionCard title="History">
      {rows.length === 0 ? (
        <EmptyState
          headingLevel={3}
          title="Nothing has happened yet"
          description={emptyDescription}
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table hasHover>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell className="w-44">When</TableHeaderCell>
                  <TableHeaderCell className="min-w-40">{nameLabel}</TableHeaderCell>
                  <TableHeaderCell className="min-w-40">What happened</TableHeaderCell>
                  <TableHeaderCell className="w-24 text-right">Change</TableHeaderCell>
                  <TableHeaderCell className="w-24 text-right">After</TableHeaderCell>
                  {costLabel ? (
                    <TableHeaderCell className="w-28 text-right">{costLabel}</TableHeaderCell>
                  ) : null}
                  <TableHeaderCell className="w-60">For</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{formatBusinessDateTime(row.when)}</TableCell>
                    <TableCell>
                      <Text weight="medium">{row.name}</Text>
                    </TableCell>
                    <TableCell>
                      <WhatHappened row={row} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{row.change}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.after}</TableCell>
                    {costLabel ? (
                      <TableCell className="text-right tabular-nums">{row.cost ?? "—"}</TableCell>
                    ) : null}
                    <TableCell>
                      <Source source={row.source} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="md:hidden">
            <List hasDividers>
              {rows.map((row) => (
                <ListItem
                  key={row.id}
                  align="start"
                  label={row.name}
                  endContent={
                    <VStack gap={0.5} align="end">
                      <Text hasTabularNumbers>{row.change}</Text>
                      <Text size="sm" color="secondary" hasTabularNumbers>
                        {row.after} after
                      </Text>
                    </VStack>
                  }
                  description={
                    <VStack gap={1}>
                      <Text size="sm" color="secondary">
                        {formatBusinessDateTime(row.when)}
                        {costLabel && row.cost ? ` · ${costLabel} ${row.cost}` : ""}
                      </Text>
                      <WhatHappened row={row} />
                      <Source source={row.source} />
                    </VStack>
                  }
                />
              ))}
            </List>
          </div>
        </>
      )}
      {children}
    </SectionCard>
  );
}

function WhatHappened({ row }: { row: ChangeRow }) {
  return (
    <VStack gap={0.5}>
      <StatusText status={row.what} />
      {row.detail ? (
        <Text size="sm" color="secondary">
          {row.detail}
        </Text>
      ) : null}
    </VStack>
  );
}

function Source({ source }: { source: MovementSource | null }) {
  return source ? (
    <Link
      href={source.href}
      className="text-primary underline underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
    >
      {source.label}
    </Link>
  ) : null;
}
