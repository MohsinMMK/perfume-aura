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
import { PaginationNav } from "@/components/pagination-nav";
import { formatBusinessDateTime } from "@/lib/business-date";
import type { OilHistoryRow } from "@/lib/oil-reads";
import type { PaginatedResult } from "@/lib/pagination";
import { statusWord } from "@/lib/status-words";
import { formatVolume } from "@/lib/volume";

const change = (ml: number) => `${ml > 0 ? "+" : ""}${formatVolume(ml)}`;

function WhatHappened({ row }: { row: OilHistoryRow }) {
  return (
    <VStack gap={0.5}>
      <StatusText status={statusWord("movement", row.isFillAhead ? "used" : row.type)} />
      {row.type === "adjust" && row.note ? (
        <Text size="sm" color="secondary">
          {row.note}
        </Text>
      ) : null}
    </VStack>
  );
}

function Source({ row }: { row: OilHistoryRow }) {
  return row.source ? (
    <Link
      href={row.source.href}
      className="text-primary underline underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
    >
      {row.source.label}
    </Link>
  ) : null;
}

export function OilHistory({ result }: { result: PaginatedResult<OilHistoryRow> }) {
  return (
    <SectionCard title="History">
      {result.items.length === 0 ? (
        <EmptyState
          headingLevel={3}
          title="Nothing has happened yet"
          description="Press Add oil when you buy some. Sales and corrections show here too."
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table hasHover>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell className="w-44">When</TableHeaderCell>
                  <TableHeaderCell className="min-w-40">Perfume</TableHeaderCell>
                  <TableHeaderCell className="min-w-44">What happened</TableHeaderCell>
                  <TableHeaderCell className="w-28 text-right">Change</TableHeaderCell>
                  <TableHeaderCell className="w-28 text-right">Left after</TableHeaderCell>
                  <TableHeaderCell className="w-52">For</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{formatBusinessDateTime(row.createdAt)}</TableCell>
                    <TableCell>
                      <Text weight="medium">{row.productName}</Text>
                    </TableCell>
                    <TableCell>
                      <WhatHappened row={row} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{change(row.deltaMl)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatVolume(row.leftAfterMl)}
                    </TableCell>
                    <TableCell>
                      <Source row={row} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="md:hidden">
            <List hasDividers>
              {result.items.map((row) => (
                <ListItem
                  key={row.id}
                  align="start"
                  label={row.productName}
                  endContent={
                    <VStack gap={0.5} align="end">
                      <Text hasTabularNumbers>{change(row.deltaMl)}</Text>
                      <Text size="sm" color="secondary" hasTabularNumbers>
                        {formatVolume(row.leftAfterMl)} left
                      </Text>
                    </VStack>
                  }
                  description={
                    <VStack gap={1}>
                      <Text size="sm" color="secondary">
                        {formatBusinessDateTime(row.createdAt)}
                      </Text>
                      <WhatHappened row={row} />
                      <Source row={row} />
                    </VStack>
                  }
                />
              ))}
            </List>
          </div>
        </>
      )}
      <PaginationNav
        pathname="/stock/oil"
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        search={{ view: "history" }}
      />
    </SectionCard>
  );
}
