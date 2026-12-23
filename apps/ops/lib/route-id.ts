import { notFound } from "next/navigation";

const RECORD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function isRecordId(value: string): boolean {
  return RECORD_ID.test(value);
}

/** A mistyped address is a missing page, not a failed database read. */
export function requireRouteId(value: string): string {
  if (!isRecordId(value)) notFound();
  return value;
}
