"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@perfume-aura/ui/components/button";
import { Field, FieldError, FieldLabel } from "@perfume-aura/ui/components/field";
import { Input } from "@perfume-aura/ui/components/input";
import { customerAuthClient } from "@/lib/customer-auth-client";
import {
  accountInput,
  accountMuted,
  accountOutlineAction,
  accountPanel,
  accountPanelTitle,
} from "./account-styles";

export function AccountProfileForm({ name, email }: Readonly<{ name: string; email: string }>) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const nextName = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    setSaved(false);
    setError(null);
    if (!nextName) return setError("Enter your name.");
    setPending(true);
    try {
      const result = await customerAuthClient.updateUser({ name: nextName });
      if (result.error) setError("Your name could not be saved. Please try again.");
      else {
        setSaved(true);
        router.refresh();
      }
    } catch {
      setError("Your name could not be saved. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="settings-profile" className={accountPanel}>
      <h2 id="settings-profile" className={accountPanelTitle}>Your details</h2>
      <form onSubmit={onSubmit} className="mt-4 grid gap-4">
        <Field data-invalid={Boolean(error) || undefined}>
          <FieldLabel htmlFor="profile-name" className="text-sm font-semibold">Full name</FieldLabel>
          <Input id="profile-name" name="name" defaultValue={name} autoComplete="name" maxLength={120} required disabled={pending} aria-invalid={Boolean(error) || undefined} aria-describedby={error ? "profile-name-error" : undefined} className={accountInput} />
          {error ? <FieldError id="profile-name-error">{error}</FieldError> : null}
        </Field>
        <dl className="text-sm leading-6">
          <dt className="font-semibold">Email address</dt>
          <dd className="break-all">{email}</dd>
          <dd className={accountMuted}>To change it, <Link href="/contact" className="font-semibold text-[var(--aura-ink)] underline underline-offset-4">contact us</Link>.</dd>
        </dl>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" variant="outline" className={accountOutlineAction} disabled={pending} focusableWhenDisabled>{pending ? "Saving…" : "Save name"}</Button>
          <p role="status" className="text-sm text-emerald-900">{saved ? "Name saved." : null}</p>
        </div>
      </form>
    </section>
  );
}
