import type { ReactNode } from "react";
import { HStack } from "@astryxdesign/core/HStack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { PageBreadcrumbs, type PageCrumb } from "@/components/page-breadcrumbs";

type PageHeaderProps = {
  title: string;
  description?: ReactNode;
  /** Page-level actions, such as an Astryx Button with an href. */
  actions?: ReactNode;
  /** Shown beside the title, such as a StatusText. */
  status?: ReactNode;
  /** Trail above the title; the last crumb is this page and has no href. */
  breadcrumbs?: readonly PageCrumb[];
};

/** The heading row every Ops page starts with. */
export function PageHeader({
  title,
  description,
  actions,
  status,
  breadcrumbs,
}: PageHeaderProps) {
  const header = (
    <HStack justify="between" align="end" gap={4} wrap="wrap">
      <VStack gap={1}>
        <HStack gap={3} align="center" wrap="wrap">
          <Heading level={1}>{title}</Heading>
          {status}
        </HStack>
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
  );
  if (!breadcrumbs) return header;
  return (
    <VStack gap={3}>
      <PageBreadcrumbs items={breadcrumbs} />
      {header}
    </VStack>
  );
}
