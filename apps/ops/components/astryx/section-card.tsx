import type { ReactNode } from "react";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";

type SectionCardProps = {
  title: string;
  /** One plain sentence, only when the title is not enough. */
  description?: ReactNode;
  actions?: ReactNode;
  /** Tables run edge to edge; set `padded` for text, forms and lists of facts. */
  padded?: boolean;
  children: ReactNode;
};

/** One region of a page: a heading row, then a table, list or facts. */
export function SectionCard({
  title,
  description,
  actions,
  padded = false,
  children,
}: SectionCardProps) {
  return (
    <Card padding={0} className="min-w-0 overflow-hidden">
      <HStack
        gap={4}
        padding={4}
        justify="between"
        align="center"
        wrap="wrap"
        className="border-b border-border"
      >
        <VStack gap={1} className="min-w-0">
          <Heading level={2}>{title}</Heading>
          {description ? (
            <Text as="p" color="secondary">
              {description}
            </Text>
          ) : null}
        </VStack>
        {actions ? (
          <HStack gap={2} wrap="wrap">
            {actions}
          </HStack>
        ) : null}
      </HStack>
      {padded ? <div className="p-4">{children}</div> : children}
    </Card>
  );
}
