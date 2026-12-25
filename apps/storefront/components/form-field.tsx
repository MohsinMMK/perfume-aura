import type { ComponentProps, ReactNode } from "react";
import { Alert, AlertDescription } from "@perfume-aura/ui/components/alert";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@perfume-aura/ui/components/field";
import { Input } from "@perfume-aura/ui/components/input";
import { Textarea } from "@perfume-aura/ui/components/textarea";

/** Where a label sits inside a field. */
export const fieldLabelClass = "pointer-events-none absolute left-3 top-2 z-10 text-xs font-normal leading-4 text-muted-foreground";

type FormFieldProps = Omit<ComponentProps<typeof Input>, "id"> & Readonly<{
  id: string;
  label: string;
  error?: ReactNode;
  hint?: ReactNode;
  /** A control inside the field, at its end. */
  trailing?: ReactNode;
  inputClassName?: string;
}>;

/** A text field on the dark pages. Its label sits inside the border and always shows. */
export function FormField({
  id,
  label,
  error,
  hint,
  trailing,
  className,
  inputClassName = "",
  "aria-describedby": describedBy,
  ...input
}: FormFieldProps) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <Field data-invalid={Boolean(error) || undefined} className={`gap-2 ${className ?? ""}`}>
      <div className="relative">
        <FieldLabel htmlFor={id} className={fieldLabelClass}>
          {label}
        </FieldLabel>
        <Input
          id={id}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={[describedBy, hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined}
          className={`pb-1.5 pt-6 ${trailing ? "pr-20" : ""} ${inputClassName}`}
          {...input}
        />
        {trailing}
      </div>
      {hint ? <FieldDescription id={hintId}>{hint}</FieldDescription> : null}
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </Field>
  );
}

export function FormTextarea({ id, label, ...textarea }: Omit<ComponentProps<typeof Textarea>, "id" | "className"> & Readonly<{ id: string; label: string }>) {
  return (
    <Field className="relative">
      <FieldLabel htmlFor={id} className={fieldLabelClass}>{label}</FieldLabel>
      <Textarea id={id} className="min-h-28 pt-7" {...textarea} />
    </Field>
  );
}

/** What went wrong, beside the button that was pressed. */
export function FormError({ children }: Readonly<{ children: ReactNode }>) {
  return children ? (
    <Alert variant="destructive"><AlertDescription>{children}</AlertDescription></Alert>
  ) : null;
}

/** What worked. The status element stays in the page, so the change is read out. */
export function FormStatus({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div role="status" className="empty:sr-only">
      {children ? (
        <Alert role="presentation"><AlertDescription className="text-foreground">{children}</AlertDescription></Alert>
      ) : null}
    </div>
  );
}
