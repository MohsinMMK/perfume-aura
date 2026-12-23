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

type FormDialogWindowProps = {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  width?: number;
  children: ReactNode;
};

/**
 * The dialog without a button, for a row menu that opens it. The form is
 * mounted only while open, and calls `close()` after it saves.
 */
export function FormDialogWindow({
  isOpen,
  onOpenChange,
  title,
  subtitle,
  width = 560,
  children,
}: FormDialogWindowProps) {
  const [isBusy, setBusy] = useState(false);
  const controls = useMemo<FormDialogControls>(
    () => ({
      close: () => {
        setBusy(false);
        onOpenChange(false);
      },
      setBusy,
    }),
    [onOpenChange],
  );
  const requestOpenChange = (next: boolean) => {
    if (!isBusy) onOpenChange(next);
  };

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={requestOpenChange}
      purpose="form"
      width={width}
      maxHeight="calc(100dvh - 2rem)"
    >
      <Layout
        header={
          <DialogHeader title={title} subtitle={subtitle} onOpenChange={requestOpenChange} />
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
  );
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
  /** Opens on arrival, for a link that leads straight to this form. */
  defaultOpen?: boolean;
  children: ReactNode;
};

/** A button that opens a form in a dialog, so pages lead with their numbers. */
export function FormDialog({
  label,
  accessibleLabel,
  title,
  subtitle,
  variant = "secondary",
  size,
  width,
  defaultOpen = false,
  children,
}: FormDialogProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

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
      <FormDialogWindow
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        title={title}
        subtitle={subtitle}
        width={width}
      >
        {children}
      </FormDialogWindow>
    </>
  );
}
