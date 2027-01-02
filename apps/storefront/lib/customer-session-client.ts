let pending: Promise<boolean | null> | null = null;

async function readSignedIn(): Promise<boolean | null> {
  try {
    const response = await fetch("/api/customer-auth/get-session", {
      credentials: "same-origin",
      headers: { accept: "application/json" },
    });
    if (!response.ok) return null;
    const session = await response.json() as { user?: unknown } | null;
    return Boolean(session?.user);
  } catch {
    return null;
  }
}

/**
 * Whether the visitor is signed in, or null when the answer did not arrive.
 * Callers that ask at the same time share one request; a later call asks again,
 * so a sign-in or sign-out is never answered from memory.
 */
export function isCustomerSignedIn(): Promise<boolean | null> {
  pending ??= readSignedIn().finally(() => {
    pending = null;
  });
  return pending;
}
