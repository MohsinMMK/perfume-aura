import assert from "node:assert/strict";

export type CsvRow = Record<string, string>;

function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"') {
        if (input[index + 1] === '"') { field += '"'; index += 1; }
        else quoted = false;
      } else field += character;
    } else if (character === '"') {
      assert.equal(field, "", "quote must begin a CSV field"); quoted = true;
    } else if (character === ",") { row.push(field); field = ""; }
    else if (character === "\n") { row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = ""; }
    else field += character;
  }
  assert.equal(quoted, false, "CSV contains an unterminated quote");
  if (field !== "" || row.length > 0) { row.push(field.replace(/\r$/, "")); rows.push(row); }
  return rows.filter((candidate) => candidate.some((value) => value !== ""));
}

/** Rows keyed by header; `label` names the file in error messages. */
export function parseCsvRows(input: string, headers: readonly string[], label: string): CsvRow[] {
  const [actualHeaders, ...rows] = parseCsv(input);
  assert.deepEqual(actualHeaders, headers, `${label} headers changed`);
  return rows.map((values, index) => {
    assert.equal(values.length, headers.length, `${label}:${index + 2} has the wrong field count`);
    return Object.fromEntries(headers.map((header, column) => [header, values[column] ?? ""]));
  });
}
