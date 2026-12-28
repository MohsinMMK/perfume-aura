/**
 * Convert the India Post All India Pincode Directory CSV into the Ops
 * "Import PIN codes" CSVs. Reads a local file only: it never touches
 * a database, and the directory itself is not committed to the repository.
 *
 * Source: data.gov.in, "All India Pincode Directory" (India Post), published
 * under the Government Open Data License – India (GODL-India).
 *
 * Usage:
 *   pnpm --filter @perfume-aura/ops pincodes -- <directory.csv> \
 *     --courier shiprocket --min-days 2 --max-days 5 --out pins.csv
 *
 * Writes pins-1.csv, pins-2.csv and so on, each small enough for one import.
 * The state comes from the state column, not from the PIN prefix.
 * Review the output (couriers and day ranges per PIN) before importing it.
 */

import { readFile, writeFile } from "node:fs/promises";
import { parse, resolve } from "node:path";
import { directoryToImportCsv } from "../lib/serviceability-import";

type Options = { input: string; courier: string; minDays: number; maxDays: number; out: string };

function usage(message: string): never {
  process.stderr.write(`${message}\nUsage: pincodes-from-directory <directory.csv> --courier shiprocket|manual --min-days N --max-days N --out file.csv\n`);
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
  if (out === null) usage("Give --out.");
  return { input, courier, minDays, maxDays, out };
}

async function main() {
  const options = readOptions(process.argv.slice(2));
  const directory = await readFile(resolve(options.input), "utf8");
  const result = directoryToImportCsv(directory, options);
  const { dir, name, ext } = parse(resolve(options.out));
  for (const [index, csv] of result.csvParts.entries()) {
    await writeFile(resolve(dir, `${name}-${index + 1}${ext}`), csv, "utf8");
  }
  process.stderr.write(`PIN codes written: ${result.pinCount}, in ${result.csvParts.length} files\n`);
  if (result.unknownStates.length > 0) {
    process.stderr.write(`Left out, not an Indian state: ${result.unknownStates.map((state) => `"${state}"`).join(", ")}\n`);
  }
  if (result.conflictingPostalCodes.length > 0) {
    process.stderr.write(`Left out, listed under more than one state (review by hand): ${result.conflictingPostalCodes.join(", ")}\n`);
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
