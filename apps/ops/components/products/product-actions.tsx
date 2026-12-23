"use client";

import { useState } from "react";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import { FormDialog, FormDialogWindow } from "@/components/astryx/form-dialog";
import { ProductEditForm } from "@/components/products/product-edit-form";
import { ProductSeriesForm, type SeriesOption } from "@/components/products/product-series-form";
import { StatusChangeDialog } from "@/components/products/status-change-dialog";
import { archiveProductAction, reactivateProductAction } from "@/lib/products";

type Props = {
  product: {
    id: string;
    name: string;
    brand: string | null;
    category: string | null;
    description: string | null;
    status: "active" | "archived";
    seriesId: string | null;
    updatedAt: string;
  };
  seriesOptions: SeriesOption[];
  canEdit: boolean;
  /** Series and archiving are the owner's. */
  canManage: boolean;
};

/** Edit, and the owner's less frequent changes, for one perfume. */
export function ProductActions({ product, seriesOptions, canEdit, canManage }: Props) {
  const [isSeriesOpen, setIsSeriesOpen] = useState(false);
  const [isStatusOpen, setIsStatusOpen] = useState(false);
  const isActive = product.status === "active";

  return (
    <>
      {canEdit ? (
        <FormDialog
          label="Edit"
          accessibleLabel={`Edit ${product.name}`}
          title="Edit perfume"
          subtitle={product.name}
        >
          <ProductEditForm product={product} />
        </FormDialog>
      ) : null}
      {canManage ? (
        <>
          <MoreMenu
            label={`More for ${product.name}`}
            alignment="end"
            items={[
              ...(isActive
                ? [{ label: "Change series", onClick: () => setIsSeriesOpen(true) }]
                : []),
              {
                label: isActive ? "Archive perfume" : "Use perfume again",
                onClick: () => setIsStatusOpen(true),
              },
            ]}
          />
          <FormDialogWindow
            isOpen={isSeriesOpen}
            onOpenChange={setIsSeriesOpen}
            title="Change series"
            subtitle={product.name}
            width={480}
          >
            <ProductSeriesForm
              productId={product.id}
              seriesId={product.seriesId}
              options={seriesOptions}
            />
          </FormDialogWindow>
          <StatusChangeDialog
            isOpen={isStatusOpen}
            onOpenChange={setIsStatusOpen}
            isArchiving={isActive}
            name={product.name}
            description={
              isActive
                ? "It and all its sizes can no longer be sold. Its count and history stay."
                : "Its sizes stay archived until you bring each one back."
            }
            save={() =>
              (isActive ? archiveProductAction : reactivateProductAction)({
                productId: product.id,
                expectedUpdatedAt: product.updatedAt,
              })
            }
          />
        </>
      ) : null}
    </>
  );
}
