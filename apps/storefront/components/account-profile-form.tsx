"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@perfume-aura/ui/components/button";
import { customerAuthClient } from "@/lib/customer-auth-client";
import { FormField, FormStatus } from "./form-field";
import { textLinkClass } from "./link-styles";
import { SectionCard } from "./section-card";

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
    <SectionCard title="Your details">
      <form onSubmit={onSubmit} className="grid gap-4">
        <FormField id="profile-name" name="name" label="Full name" defaultValue={name} autoComplete="name" maxLength={120} required disabled={pending} error={error} />
        <dl className="text-sm leading-6">
          <dt className="text-muted-foreground">Email address</dt>
          <dd className="break-all">{email}</dd>
          <dd className="text-muted-foreground">To change it, <Link href="/contact" className={textLinkClass}>contact us</Link>.</dd>
        </dl>
        <FormStatus>{saved ? "Name saved." : null}</FormStatus>
        <Button type="submit" variant="outline" className="justify-self-start" disabled={pending} focusableWhenDisabled>{pending ? "Saving…" : "Save name"}</Button>
      </form>
    </SectionCard>
  );
}
