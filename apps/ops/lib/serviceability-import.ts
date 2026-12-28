/**
 * Bulk PIN-code import for Commerce → Settings (COM-ADR-035, COM-ADR-042). Pure: parsing,
 * per-row validation and the India Post directory conversion. The database
 * write lives in `commerce-serviceability.ts`; the server actions that call
 * both live in `commerce.ts` and authorize first.
 */
import { createHash } from "node:crypto";
import {
  indianStateNames,
  resolveDeliverableState,
  validateServiceabilityRow,
  type IndianStateCode,
  type ServiceabilityRow,
} from "@perfume-aura/db";

export const SERVICEABILITY_IMPORT_HEADERS = [
  "postal_code",
  "state",
  "district",
  "courier",
  "min_days",
  "max_days",
] as const;

/** India has about 19,000 PIN codes, so its list is imported in parts. */
export const SERVICEABILITY_IMPORT_MAX_ROWS = 5_000;
export const SERVICEABILITY_IMPORT_MAX_CHARACTERS = 512 * 1024;
/** Problems shown in the preview; the total is always reported. */
export const SERVICEABILITY_IMPORT_ERROR_LIMIT = 200;

export type ServiceabilityImportRowError = Readonly<{
  /** 1-based line in the file, the header being line 1. */
  line: number;
  postalCode: string;
  messages: readonly string[];
}>;

export type ServiceabilityImportResult = Readonly<{
  /** A problem with the whole file; no row was checked. */
  fileError: string | null;
  rows: readonly ServiceabilityRow[];
  errors: readonly ServiceabilityImportRowError[];
  /** SHA-256 of the normalized rows: binds a confirmed import to its preview. */
  digest: string;
}>;

type ParsedCsv = Readonly<{ ok: true; records: string[][] } | { ok: false; error: string }>;

/** RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF, optional BOM. */
export function parseCsv(input: string): ParsedCsv {
  const text = input.startsWith("﻿") ? input.slice(1) : input;
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  let fieldStarted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += character;
      }
    } else if (character === '"') {
      if (fieldStarted || field !== "") return { ok: false, error: `Line ${records.length + 1}: a quote must start a field.` };
      quoted = true;
      fieldStarted = true;
    } else if (character === ",") {
      record.push(field);
      field = "";
      fieldStarted = false;
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
      fieldStarted = false;
    } else {
      field += character;
      fieldStarted = true;
    }
  }
  if (quoted) return { ok: false, error: "The file ends inside a quoted field." };
  if (field !== "" || fieldStarted || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return { ok: true, records };
}

function isBlank(record: readonly string[]): boolean {
  return record.every((value) => value.trim() === "");
}

function digestRows(rows: readonly ServiceabilityRow[]): string {
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

function fileFailure(fileError: string): ServiceabilityImportResult {
  return { fileError, rows: [], errors: [], digest: digestRows([]) };
}

/**
 * Checks a whole import file: the exact header, then every row. Refuses any
 * row with an unknown state, bad PINs, unknown couriers, bad day ranges and PINs
 * listed twice. The import is all-or-nothing, so any error blocks it.
 */
export function validateServiceabilityImport(text: string): ServiceabilityImportResult {
  if (text.length > SERVICEABILITY_IMPORT_MAX_CHARACTERS) {
    return fileFailure("The file is larger than 512 KB. Split it and import each part.");
  }
  const parsed = parseCsv(text);
  if (!parsed.ok) return fileFailure(parsed.error);
  const [header, ...body] = parsed.records;
  if (!header || isBlank(header)) return fileFailure("The file is empty.");
  const actualHeader = header.map((value) => value.trim().toLowerCase());
  if (actualHeader.join(",") !== SERVICEABILITY_IMPORT_HEADERS.join(",")) {
    return fileFailure(`The first line must be exactly: ${SERVICEABILITY_IMPORT_HEADERS.join(",")}`);
  }
  const dataRows = body
    .map((record, index) => ({ record, line: index + 2 }))
    .filter(({ record }) => !isBlank(record));
  if (dataRows.length === 0) return fileFailure("The file has no PIN-code rows.");
  if (dataRows.length > SERVICEABILITY_IMPORT_MAX_ROWS) {
    return fileFailure(`The file has ${dataRows.length} rows; the limit is ${SERVICEABILITY_IMPORT_MAX_ROWS}.`);
  }

  const rows: ServiceabilityRow[] = [];
  const errors: ServiceabilityImportRowError[] = [];
  const firstLineByPostalCode = new Map<string, number>();
  for (const { record, line } of dataRows) {
    const [postalCode = "", state = "", district = "", courier = "", minDays = "", maxDays = ""] = record;
    const messages: string[] = [];
    if (record.length !== SERVICEABILITY_IMPORT_HEADERS.length) {
      messages.push(`Expected ${SERVICEABILITY_IMPORT_HEADERS.length} fields, found ${record.length}.`);
    }
    const checked = validateServiceabilityRow({ postalCode, state, district, courier, minDays, maxDays });
    if (!checked.ok) messages.push(...checked.errors);
    const pin = postalCode.trim();
    const firstLine = firstLineByPostalCode.get(pin);
    if (pin && firstLine !== undefined) {
      messages.push(`Duplicate PIN code; first listed on line ${firstLine}.`);
    } else if (pin) {
      firstLineByPostalCode.set(pin, line);
    }
    if (messages.length > 0) {
      errors.push({ line, postalCode: pin, messages });
    } else if (checked.ok) {
      rows.push(checked.row);
    }
  }
  const sorted = errors.length > 0 ? [] : [...rows].sort((left, right) => left.postalCode.localeCompare(right.postalCode));
  return { fileError: null, rows: sorted, errors, digest: digestRows(sorted) };
}

export type DirectoryConversionOptions = Readonly<{
  courier: string;
  minDays: number;
  maxDays: number;
}>;

export type DirectoryConversion = Readonly<{
  /** Import files, each within the row limit. */
  csvParts: readonly string[];
  pinCount: number;
  /** PINs listed under more than one state; left out for review. */
  conflictingPostalCodes: readonly string[];
  /** PINs whose offices name more than one district; the most common is kept. */
  multiDistrictPostalCodes: readonly string[];
  /** PINs where no post office delivers; left out. */
  nonDeliveryPostalCodes: readonly string[];
  /** State values that name no Indian state; PINs listed only under these are left out. */
  unknownStates: readonly string[];
}>;

function headerIndex(header: readonly string[], names: readonly string[]): number {
  const normalized = header.map((value) => value.trim().toLowerCase());
  for (const name of names) {
    const index = normalized.indexOf(name);
    if (index !== -1) return index;
  }
  throw new Error(`The directory has no ${names.join(" or ")} column. Found: ${header.join(",")}`);
}

/** An unknown value stops the conversion instead of guessing. */
function officeDelivers(value: string, pin: string): boolean {
  const normalized = value.toLowerCase().replace(/[^a-z]/g, "");
  if (normalized === "delivery") return true;
  if (normalized === "nondelivery") return false;
  throw new Error(`PIN ${pin}: delivery must be Delivery or Non Delivery, found "${value}".`);
}

function titleCase(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_match, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`);
}

function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/**
 * Turns the India Post All India Pincode Directory CSV (data.gov.in,
 * GODL-India) into the import CSV. The directory has one row per post office,
 * so PINs repeat; they are merged. The state comes from the state column,
 * never from the PIN prefix (some border PINs changed state in 2014).
 */
export function directoryToImportCsv(directoryText: string, options: DirectoryConversionOptions): DirectoryConversion {
  const parsed = parseCsv(directoryText);
  if (!parsed.ok) throw new Error(parsed.error);
  const [header, ...records] = parsed.records;
  if (!header) throw new Error("The directory file is empty.");
  const pinColumn = headerIndex(header, ["pincode"]);
  const stateColumn = headerIndex(header, ["statename"]);
  const districtColumn = headerIndex(header, ["district", "districtname"]);
  const deliveryColumn = headerIndex(header, ["delivery", "deliverystatus"]);

  const statesByPin = new Map<string, Set<IndianStateCode | null>>();
  const unknownStates = new Set<string>();
  const districtsByPin = new Map<string, Map<string, number>>();
  const deliveryPins = new Set<string>();
  for (const record of records) {
    if (isBlank(record)) continue;
    const pin = (record[pinColumn] ?? "").trim();
    const state = (record[stateColumn] ?? "").trim();
    if (!pin) continue;
    const stateCode = resolveDeliverableState(state);
    const states = statesByPin.get(pin) ?? new Set<IndianStateCode | null>();
    states.add(stateCode);
    statesByPin.set(pin, states);
    if (!stateCode) {
      unknownStates.add(state);
      continue;
    }
    if (officeDelivers(record[deliveryColumn] ?? "", pin)) deliveryPins.add(pin);
    const district = titleCase(record[districtColumn] ?? "");
    if (!district) continue;
    const counts = districtsByPin.get(pin) ?? new Map<string, number>();
    counts.set(district, (counts.get(district) ?? 0) + 1);
    districtsByPin.set(pin, counts);
  }

  const lines: string[] = [];
  const conflicting: string[] = [];
  const multiDistrict: string[] = [];
  const nonDelivery: string[] = [];
  for (const pin of [...statesByPin.keys()].sort()) {
    const [stateCode, otherState] = [...(statesByPin.get(pin) ?? [])];
    if (otherState !== undefined) {
      conflicting.push(pin);
      continue;
    }
    if (!stateCode) continue;
    if (!deliveryPins.has(pin)) {
      nonDelivery.push(pin);
      continue;
    }
    const counts = [...(districtsByPin.get(pin) ?? new Map<string, number>())]
      .sort(([leftName, left], [rightName, right]) => right - left || leftName.localeCompare(rightName));
    if (counts.length > 1) multiDistrict.push(pin);
    const district = counts[0]?.[0] ?? "";
    const state = indianStateNames[stateCode];
    const row = [pin, state, district, options.courier, String(options.minDays), String(options.maxDays)];
    const checked = validateServiceabilityRow({
      postalCode: pin,
      state,
      district,
      courier: options.courier,
      minDays: String(options.minDays),
      maxDays: String(options.maxDays),
    });
    if (!checked.ok) throw new Error(`PIN ${pin}: ${checked.errors.join(" ")}`);
    lines.push(row.map(csvField).join(","));
  }
  const csvParts: string[] = [];
  for (let start = 0; start < lines.length; start += SERVICEABILITY_IMPORT_MAX_ROWS) {
    csvParts.push(`${[SERVICEABILITY_IMPORT_HEADERS.join(","), ...lines.slice(start, start + SERVICEABILITY_IMPORT_MAX_ROWS)].join("\n")}\n`);
  }
  return {
    csvParts,
    pinCount: lines.length,
    conflictingPostalCodes: conflicting,
    multiDistrictPostalCodes: multiDistrict,
    nonDeliveryPostalCodes: nonDelivery,
    unknownStates: [...unknownStates].sort(),
  };
}
