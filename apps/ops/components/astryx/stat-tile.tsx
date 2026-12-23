import type { ReactNode } from "react";
import { Card } from "@astryxdesign/core/Card";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";

type StatTileProps = {
  label: string;
  value: string;
  /** What the number counts or needs, in a few words. */
  hint?: string;
  /** Opens the list behind the number. */
  href?: string;
};

/** One number with its name. Put two to four in a `StatGrid`. */
export function StatTile({ label, value, hint, href }: StatTileProps) {
  const content = (
    <VStack gap={1}>
      <Text color="secondary">{label}</Text>
      <Text size="2xl" weight="semibold" hasTabularNumbers>
        {value}
      </Text>
      {hint ? (
        <Text size="sm" color="secondary">
          {hint}
        </Text>
      ) : null}
    </VStack>
  );
  return href ? (
    <ClickableCard
      label={`${label}: ${value}${hint ? `. ${hint}` : ""}`}
      href={href}
      height="100%"
    >
      {content}
    </ClickableCard>
  ) : (
    <Card height="100%">{content}</Card>
  );
}

export function StatGrid({ children }: { children: ReactNode }) {
  return (
    <Grid columns={{ minWidth: 140, max: 4 }} gap={4}>
      {children}
    </Grid>
  );
}
