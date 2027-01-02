import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import {
  Alert02Icon,
  DatabaseIcon,
  Package01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { ReloadButton } from "@/components/reload-button";

/** EmptyState art; a plain SVG element so server pages can render it. */
function emptyIcon(icon: IconSvgElement) {
  return (
    <HugeiconsIcon
      icon={icon}
      size={32}
      strokeWidth={1.75}
      className="text-secondary"
    />
  );
}

type DbUnavailableProps = {
  message?: string;
};

/** Shown when a page cannot read its data. */
export function DbUnavailableState({
  message = "Try again in a minute.",
}: DbUnavailableProps) {
  return (
    <Card variant="muted">
      <EmptyState
        headingLevel={2}
        icon={emptyIcon(DatabaseIcon)}
        title="This page did not load"
        description={message}
        actions={<ReloadButton />}
      />
    </Card>
  );
}

type CatalogEmptyProps = {
  /** Only staff who may create products get the create action. */
  canCreate: boolean;
};

/** Astryx EmptyState for an empty product catalog. */
export function CatalogEmptyState({ canCreate }: CatalogEmptyProps) {
  return (
    <Card variant="muted">
      <EmptyState
        headingLevel={2}
        icon={emptyIcon(Package01Icon)}
        title="No perfumes yet"
        description={
          canCreate
            ? "Add your first perfume to start tracking stock."
            : "Perfumes appear here once the owner adds them."
        }
        actions={
          canCreate ? (
            <Button label="New perfume" href="/products/new" variant="primary" />
          ) : undefined
        }
      />
    </Card>
  );
}

/** Astryx EmptyState when the low-stock list is clear. */
export function LowStockClearState() {
  return (
    <Card variant="muted">
      <EmptyState
        headingLevel={2}
        icon={emptyIcon(Alert02Icon)}
        title="Nothing to buy"
        description="Oil, base, packaging and ready bottles are all above their reorder levels."
      />
    </Card>
  );
}
