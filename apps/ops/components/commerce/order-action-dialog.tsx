"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { useToast } from "@astryxdesign/core/Toast";
import { VStack } from "@astryxdesign/core/VStack";
import type { ActionResult } from "@/lib/action-result";

type FieldErrors = Readonly<Record<string, string | undefined>>;

/**
 * A button that opens one audited order form. A refusal stays in the dialog
 * with its field errors; a success closes it and refreshes the page.
 */
export function OrderActionDialog({
  label,
  title,
  subtitle,
  submitLabel,
  isDestructive = false,
  successMessage,
  failureMessage,
  action,
  children,
}: Readonly<{
  label: string;
  title: string;
  subtitle: string;
  submitLabel: string;
  isDestructive?: boolean;
  successMessage: string;
  failureMessage: string;
  action: (formData: FormData) => Promise<ActionResult>;
  children: (fieldErrors: FieldErrors) => ReactNode;
}>) {
  const router = useRouter();
  const showToast = useToast();
  const formId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  function onOpenChange(nextOpen: boolean) {
    if (pending) return;
    setIsOpen(nextOpen);
    setError(null);
    setFieldErrors({});
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await action(new FormData(event.currentTarget));
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(Object.fromEntries(
          Object.entries(result.fieldErrors ?? {}).map(([field, messages]) => [field, messages[0]]),
        ));
        return;
      }
      showToast({ body: successMessage });
      setIsOpen(false);
      router.refresh();
    } catch {
      setError(failureMessage);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        label={label}
        variant={isDestructive ? "destructive" : "primary"}
        className="min-h-11"
        onClick={() => onOpenChange(true)}
      />
      <Dialog isOpen={isOpen} onOpenChange={onOpenChange} purpose="form" width={520} maxHeight="calc(100dvh - 2rem)">
        <Layout
          header={<DialogHeader title={title} subtitle={subtitle} onOpenChange={onOpenChange} />}
          content={
            <LayoutContent isScrollable>
              <form id={formId} onSubmit={onSubmit}>
                <VStack gap={4}>
                  {children(fieldErrors)}
                  {error ? <Banner role="alert" status="error" title={error} /> : null}
                </VStack>
              </form>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack justify="end" gap={2} wrap="wrap">
                <Button
                  type="button"
                  label="Go back"
                  variant="secondary"
                  className="min-h-11"
                  onClick={() => onOpenChange(false)}
                />
                <Button
                  type="submit"
                  form={formId}
                  label={submitLabel}
                  variant={isDestructive ? "destructive" : "primary"}
                  className="min-h-11"
                  isLoading={pending}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </>
  );
}
