type DatabaseCause = { code?: unknown; constraint?: unknown };

/** Error facts that are safe to log: a database error's message holds the saved values. */
export function errorFacts(error: unknown): Record<string, string> {
  if (!(error instanceof Error)) return { name: "UnknownError" };
  const facts: Record<string, string> = { name: error.name };
  const source = (error.cause ?? error) as DatabaseCause;
  if (typeof source.code === "string") facts.code = source.code;
  if (typeof source.constraint === "string") facts.constraint = source.constraint;
  const at = error.stack?.split("\n").find((line) => /^\s+at /.test(line));
  if (at) facts.at = at.trim();
  return facts;
}

/** Logs what failed without the error's message, which can hold customer details. */
export function logError(context: string, error: unknown): void {
  console.error(context, errorFacts(error));
}
