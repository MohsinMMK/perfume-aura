/**
 * Convert the India Post All India Pincode Directory CSV into the Ops
 * "Import Telangana PIN codes" CSV. Reads a local file only: it never touches
 * a database, and the directory itself is not committed to the repository.
 *
 * Source: data.gov.in, "All India Pincode Directory" (India Post), published
 * under the Government Open Data License – India (GODL-India).
 *
 * Usage:
 *   pnpm --filter @perfume-aura/ops pincodes:telangana -- <directory.csv> \
 *     --courier shiprocket --min-days 2 --max-days 5 [--out telangana.csv]
 *
 * Rows are chosen by the state column (Telangana), not by the PIN prefix.
 * Review the output (couriers and day ranges per PIN) before importing it.
 */

import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { directoryToImportCsv } from "../lib/serviceability-import";

type Options = { input: string; courier: string; minDays: number; maxDays: number; out: string | null };

function usage(message: string): never {
  process.stderr.write(`${message}\nUsage: telangana-pincodes-from-directory <directory.csv> --courier shiprocket|manual --min-days N --max-days N [--out file.csv]\n`);
  process.exit(2);
}

function readOptions(argv: readonly string[]): Options {
  const args = argv.filter((arg) => arg !== "--");
  let input: string | null = null;
  let courier = "shiprocket";
  let minDays: number | null = null;
  let maxDays: number | null = null;
  let out: string | null = null;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const next = args[index + 1];
    if (arg === "--courier" || arg === "--min-days" || arg === "--max-days" || arg === "--out") {
      if (next === undefined) usage(`${arg} needs a value.`);
      index += 1;
      if (arg === "--courier") courier = next;
      else if (arg === "--out") out = next;
      else if (!/^\d{1,2}$/.test(next)) usage(`${arg} must be a whole number.`);
      else if (arg === "--min-days") minDays = Number(next);
      else maxDays = Number(next);
    } else if (arg?.startsWith("--")) {
      usage(`Unknown option ${arg}.`);
    } else if (arg !== undefined) {
      if (input !== null) usage("Give one directory file.");
      input = arg;
    }
  }
  if (input === null) usage("Give the directory CSV path.");
  if (minDays === null || maxDays === null) usage("Give --min-days and --max-days.");
  return { input, courier, minDays, maxDays, out };
}

async function main() {
  const options = readOptions(process.argv.slice(2));
  const directory = await readFile(resolve(options.input), "utf8");
  const result = directoryToImportCsv(directory, options);
  if (options.out) {
    await writeFile(resolve(options.out), result.csv, "utf8");
  } else {
    process.stdout.write(result.csv);
  }
  process.stderr.write(`Telangana PIN codes written: ${result.pinCount}\n`);
  if (result.conflictingPostalCodes.length > 0) {
    process.stderr.write(`Left out, listed under Telangana and another state (review by hand): ${result.conflictingPostalCodes.join(", ")}\n`);
  }
  if (result.nonDeliveryPostalCodes.length > 0) {
    process.stderr.write(`Left out, no post office there delivers: ${result.nonDeliveryPostalCodes.join(", ")}\n`);
  }
  if (result.multiDistrictPostalCodes.length > 0) {
    process.stderr.write(`More than one district named; the most common was kept: ${result.multiDistrictPostalCodes.join(", ")}\n`);
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
