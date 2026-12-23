"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useToast } from "@astryxdesign/core/Toast";
import { useFormDialog } from "@/components/astryx/form-dialog";
import type { ActionResult } from "@/lib/action-result";

/**
 * Saves a form with one server action. A refusal stays beside the fields; a
 * success says so, closes the dialog the form sits in, and refreshes the page.
 */
export function useDialogForm({ action, successMessage }: Readonly<{
  action: (formData: FormData) => Promise<ActionResult>;
  successMessage: string;
}>) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Readonly<Record<string, string[]>>>({});

  async function save(formData: FormData) {
    if (pending) return;
    setPending(true);
    dialog?.setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await action(formData);
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      showToast({ body: successMessage });
      dialog?.close();
      router.refresh();
    } catch {
      setError("This could not be saved. Reload the page and try again.");
    } finally {
      setPending(false);
      dialog?.setBusy(false);
    }
  }

  return {
    pending,
    error,
    fieldError: (name: string) => fieldErrors[name]?.[0],
    save,
    onSubmit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      void save(new FormData(event.currentTarget));
    },
  };
}
