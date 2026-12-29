"use client";

import type { Ref } from "react";
import { OTPField } from "@base-ui/react/otp-field";
import { Field } from "@astryxdesign/core/Field";

/** One box per digit. Pasting or autofilling the whole code fills every box. */
export function OneTimeCodeField({
  id,
  label,
  description,
  length,
  value,
  onChange,
  isInvalid,
  isReadOnly,
  firstBoxRef,
}: Readonly<{
  id: string;
  label: string;
  description: string;
  length: number;
  value: string;
  onChange: (value: string) => void;
  isInvalid: boolean;
  isReadOnly: boolean;
  firstBoxRef: Ref<HTMLInputElement>;
}>) {
  const descriptionId = `${id}-description`;
  return (
    <Field label={label} inputID={id} description={description} descriptionID={descriptionId} width="100%">
      <OTPField.Root
        id={id}
        name="code"
        length={length}
        value={value}
        onValueChange={onChange}
        autoSubmit
        required
        readOnly={isReadOnly}
        aria-describedby={descriptionId}
        className="flex w-full gap-2"
      >
        {Array.from({ length }, (_, index) => (
          <OTPField.Input
            key={index}
            ref={index === 0 ? firstBoxRef : undefined}
            aria-label={index === 0 ? undefined : `Digit ${index + 1} of ${length}`}
            aria-invalid={isInvalid || undefined}
            className="ops-native-input min-h-11 min-w-0 flex-1 border-border-control aria-invalid:border-error px-0 text-center text-lg font-semibold tabular-nums"
          />
        ))}
      </OTPField.Root>
    </Field>
  );
}
