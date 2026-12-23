"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";

type FormDialogControls = {
  close: () => void;
  /** Keeps the dialog open while a save is running. */
  setBusy: (busy: boolean) => void;
};

const FormDialogContext = createContext<FormDialogControls | null>(null);

/** For a form that may sit in a `FormDialog`; null when it is on a page. */
export function useFormDialog(): FormDialogControls | null {
  return useContext(FormDialogContext);
}

type FormDialogProps = {
  /** The button's words, such as "Add oil". */
  label: string;
  /** Names the record for screen readers when a table repeats the button. */
  accessibleLabel?: string;
  title: string;
  subtitle?: string;
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md";
  width?: number;
  children: ReactNode;
};

/**
 * A button that opens a form in a dialog, so pages lead with their numbers.
 * The form is mounted only while open, and calls `close()` after it saves.
 */
export function FormDialog({
  label,
  accessibleLabel,
  title,
  subtitle,
  variant = "secondary",
  size,
  width = 560,
  children,
}: FormDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const controls = useMemo<FormDialogControls>(
    () => ({
      close: () => {
        setBusy(false);
        setIsOpen(false);
      },
      setBusy,
    }),
    [],
  );
  const onOpenChange = (next: boolean) => {
    if (!isBusy) setIsOpen(next);
  };

  return (
    <>
      <Button
        type="button"
        label={label}
        aria-label={accessibleLabel}
        variant={variant}
        size={size}
        onClick={() => setIsOpen(true)}
      />
      <Dialog
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        purpose="form"
        width={width}
        maxHeight="calc(100dvh - 2rem)"
      >
        <Layout
          header={
            <DialogHeader title={title} subtitle={subtitle} onOpenChange={onOpenChange} />
          }
          content={
            <LayoutContent isScrollable>
              <FormDialogContext value={controls}>
                {isOpen ? children : null}
              </FormDialogContext>
            </LayoutContent>
          }
        />
      </Dialog>
    </>
  );
}
