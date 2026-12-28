import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  directoryToImportCsv,
  parseCsv,
  SERVICEABILITY_IMPORT_MAX_ROWS,
  validateServiceabilityImport,
} from "./serviceability-import";

const header = "postal_code,state,district,courier,min_days,max_days";

function file(...rows: string[]): string {
  return [header, ...rows].join("\n");
}

describe("serviceability CSV import validation", () => {
  it("accepts rows, normalizes them and sorts by PIN", () => {
    const result = validateServiceabilityImport(
      `﻿${header}\r\n500081,TG,Hyderabad,Shiprocket,2,4\r\n500001,telangana,,manual,1,1\r\n\r\n`,
    );
    assert.equal(result.fileError, null);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.rows, [
      { postalCode: "500001", stateCode: "TS", district: null, courier: "manual", deliveryMinBusinessDays: 1, deliveryMaxBusinessDays: 1 },
      { postalCode: "500081", stateCode: "TS", district: "Hyderabad", courier: "shiprocket", deliveryMinBusinessDays: 2, deliveryMaxBusinessDays: 4 },
    ]);
    assert.match(result.digest, /^[a-f0-9]{64}$/);
  });

  it("gives the same digest for the same rows and a different one when a row changes", () => {
    const first = validateServiceabilityImport(file("500001,Telangana,Hyderabad,shiprocket,2,4"));
    const again = validateServiceabilityImport(`${file("500001,Telangana,Hyderabad,shiprocket,2,4")}\n`);
    const changed = validateServiceabilityImport(file("500001,Telangana,Hyderabad,shiprocket,2,5"));
    assert.equal(first.digest, again.digest);
    assert.notEqual(first.digest, changed.digest);
  });

  it("takes rows from any state and refuses ones without a known state", () => {
    const india = validateServiceabilityImport(file(
      "400001,Maharashtra,Mumbai,shiprocket,3,5",
      "507130,Andhra Pradesh,Alluri Sitharama Raju,shiprocket,3,5",
    ));
    assert.deepEqual(india.rows.map((row) => row.stateCode), ["MH", "AP"]);

    const result = validateServiceabilityImport(file(
      "400001,,Mumbai,shiprocket,3,5",
      "507001,Nepal,Khammam,shiprocket,3,5",
      "500001,Telangana,Hyderabad,shiprocket,2,4",
    ));
    assert.deepEqual(result.rows, [], "any error blocks the whole file");
    assert.deepEqual(result.errors.map((error) => [error.line, error.postalCode]), [[2, "400001"], [3, "507001"]]);
    for (const error of result.errors) assert.match(error.messages.join(" "), /State must be/);
  });

  it("reports every problem on a row with its line", () => {
    const result = validateServiceabilityImport(file(
      "5000A1,Telangana,Hyderabad,shiprocket,2,4",
      "500002,Telangana,Hyderabad,delhivery,2,4",
      "500003,Telangana,Hyderabad,india_post,0,16",
      "500004,Telangana,Hyderabad,shiprocket,5,2",
      "500005,Telangana,Hyderabad,shiprocket,2.5,4",
      "500006,Telangana,Hyderabad,shiprocket,2",
    ));
    const byLine = new Map(result.errors.map((error) => [error.line, error.messages.join(" ")]));
    assert.match(byLine.get(2) ?? "", /PIN code/);
    assert.match(byLine.get(3) ?? "", /Courier must be shiprocket or manual/);
    assert.match(byLine.get(4) ?? "", /Courier must be.*Delivery days must be whole numbers/);
    assert.match(byLine.get(5) ?? "", /Delivery days/);
    assert.match(byLine.get(6) ?? "", /Delivery days/);
    assert.match(byLine.get(7) ?? "", /Expected 6 fields, found 5/);
    assert.equal(result.rows.length, 0);
  });

  it("refuses a PIN listed twice and names the first line", () => {
    const result = validateServiceabilityImport(file(
      "500001,Telangana,Hyderabad,shiprocket,2,4",
      "500001,Telangana,Hyderabad,manual,1,2",
    ));
    assert.deepEqual(result.errors, [{ line: 3, postalCode: "500001", messages: ["Duplicate PIN code; first listed on line 2."] }]);
  });

  it("requires the exact header and at least one row", () => {
    assert.match(validateServiceabilityImport("pin,state\n500001,Telangana").fileError ?? "", /first line must be exactly/);
    assert.match(validateServiceabilityImport(`${header},active\n500001,Telangana,,shiprocket,2,4,true`).fileError ?? "", /first line must be exactly/);
    assert.match(validateServiceabilityImport(`${header}\n\n`).fileError ?? "", /no PIN-code rows/);
    assert.match(validateServiceabilityImport("").fileError ?? "", /empty/);
  });

  it("refuses files over the row and size limits", () => {
    const rows = Array.from({ length: SERVICEABILITY_IMPORT_MAX_ROWS + 1 }, (_, index) => `${500000 + index},Telangana,,shiprocket,2,4`);
    assert.match(validateServiceabilityImport(file(...rows)).fileError ?? "", /limit is 5000/);
    assert.match(validateServiceabilityImport(`${header}\n${"x".repeat(512 * 1024)}`).fileError ?? "", /larger than 512 KB/);
  });

  it("reads quoted fields, including commas and doubled quotes", () => {
    const result = validateServiceabilityImport(file('500001,"Telangana","Medchal, Malkajgiri",shiprocket,2,4'));
    assert.equal(result.rows[0]?.district, "Medchal, Malkajgiri");
    assert.deepEqual(parseCsv('a,"b ""c""",d'), { ok: true, records: [["a", 'b "c"', "d"]] });
    assert.equal(parseCsv('a,"b').ok, false);
    assert.equal(parseCsv('a,b"c"').ok, false);
  });
});

describe("India Post directory conversion", () => {
  const directory = [
    "circlename,regionname,divisionname,officename,pincode,officetype,delivery,district,statename,latitude,longitude",
    "Telangana Circle,Hyderabad Region,Hyderabad City,Abids S.O,500001,S.O,Delivery,HYDERABAD,TELANGANA,NA,NA",
    "Telangana Circle,Hyderabad Region,Hyderabad City,Gpo B.O,500001,B.O,Delivery,HYDERABAD,TELANGANA,NA,NA",
    "Telangana Circle,Hyderabad Region,Secunderabad,One B.O,500010,B.O,Delivery,MEDCHAL MALKAJGIRI,TELANGANA,NA,NA",
    "Telangana Circle,Hyderabad Region,Secunderabad,Two B.O,500010,B.O,Delivery,HYDERABAD,TELANGANA,NA,NA",
    "Telangana Circle,Hyderabad Region,Secunderabad,Three B.O,500010,B.O,Delivery,HYDERABAD,TELANGANA,NA,NA",
    "Telangana Circle,Hyderabad Region,Khammam,Bhadrachalam S.O,507111,S.O,Delivery,BHADRADRI KOTHAGUDEM,TELANGANA,NA,NA",
    "Andhra Pradesh Circle,Vijayawada Region,Krishna,Some B.O,500999,B.O,Delivery,KRISHNA,ANDHRA PRADESH,NA,NA",
    "Andhra Pradesh Circle,Vijayawada Region,Krishna,Other B.O,520001,B.O,Delivery,KRISHNA,ANDHRA PRADESH,NA,NA",
    "Telangana Circle,Hyderabad Region,Border,Shared B.O,507130,B.O,Delivery,BHADRADRI KOTHAGUDEM,TELANGANA,NA,NA",
    "Andhra Pradesh Circle,Vijayawada Region,Border,Shared S.O,507130,S.O,Delivery,EAST GODAVARI,ANDHRA PRADESH,NA,NA",
  ].join("\n");

  it("reads the state from its column, not from the PIN prefix", () => {
    const result = directoryToImportCsv(directory, { courier: "shiprocket", minDays: 2, maxDays: 5 });
    assert.deepEqual(result.csvParts, [[
      header,
      "500001,Telangana,Hyderabad,shiprocket,2,5",
      "500010,Telangana,Hyderabad,shiprocket,2,5",
      "500999,Andhra Pradesh,Krishna,shiprocket,2,5",
      "507111,Telangana,Bhadradri Kothagudem,shiprocket,2,5",
      "520001,Andhra Pradesh,Krishna,shiprocket,2,5",
      "",
    ].join("\n")]);
    assert.equal(result.pinCount, 5);
    assert.deepEqual(result.conflictingPostalCodes, ["507130"]);
    assert.deepEqual(result.multiDistrictPostalCodes, ["500010"]);
  });

  it("splits a long list into files the importer accepts, losing no PIN", () => {
    const total = SERVICEABILITY_IMPORT_MAX_ROWS + 1;
    const offices = Array.from({ length: total }, (_, index) => `Office,${400000 + index},Delivery,"DADRA, NAGAR HAVELI AND DAMAN",THE DADRA AND NAGAR HAVELI AND DAMAN AND DIU`);
    const result = directoryToImportCsv(["officename,pincode,delivery,district,statename", ...offices].join("\n"), { courier: "shiprocket", minDays: 10, maxDays: 15 });
    const checked = result.csvParts.map(validateServiceabilityImport);
    assert.deepEqual(checked.map((part) => [part.fileError, part.errors.length, part.rows.length]), [[null, 0, SERVICEABILITY_IMPORT_MAX_ROWS], [null, 0, 1]]);
    assert.equal(new Set(checked.flatMap((part) => part.rows.map((row) => row.postalCode))).size, total);
  });

  it("leaves out and names states it does not know", () => {
    const result = directoryToImportCsv([
      "officename,pincode,delivery,district,statename",
      "One S.O,500001,Delivery,HYDERABAD,TELANGANA",
      "Two S.O,560001,Delivery,BENGALURU,NA",
      "Three S.O,560002,Delivery,BENGALURU,KARNATAKA",
      "Four S.O,560002,Delivery,BENGALURU,NA",
    ].join("\n"), { courier: "shiprocket", minDays: 2, maxDays: 5 });
    assert.equal(result.pinCount, 1);
    assert.deepEqual(result.unknownStates, ["NA"]);
    assert.deepEqual(result.conflictingPostalCodes, ["560002"]);
  });

  it("produces a file the importer accepts", () => {
    const result = directoryToImportCsv(directory, { courier: "manual", minDays: 1, maxDays: 2 });
    const checked = validateServiceabilityImport(result.csvParts[0] ?? "");
    assert.equal(checked.fileError, null);
    assert.deepEqual(checked.errors, []);
    assert.equal(checked.rows.length, 5);
  });

  it("leaves out PINs where no post office delivers", () => {
    const result = directoryToImportCsv([
      "officename,pincode,delivery,district,statename",
      "Counter S.O,500002,Non Delivery,HYDERABAD,TELANGANA",
      "Mixed S.O,500003,Non-Delivery,HYDERABAD,TELANGANA",
      "Mixed B.O,500003,Delivery,HYDERABAD,TELANGANA",
      "Elsewhere S.O,520001,Non Delivery,KRISHNA,ANDHRA PRADESH",
    ].join("\n"), { courier: "shiprocket", minDays: 2, maxDays: 5 });
    assert.deepEqual(result.csvParts, [`${header}\n500003,Telangana,Hyderabad,shiprocket,2,5\n`]);
    assert.deepEqual(result.nonDeliveryPostalCodes, ["500002", "520001"]);
  });

  it("stops on an unknown delivery value", () => {
    assert.throws(() => directoryToImportCsv(
      "pincode,delivery,district,statename\n500001,NA,HYDERABAD,TELANGANA",
      { courier: "shiprocket", minDays: 2, maxDays: 5 },
    ), /found "NA"/);
  });

  it("refuses bad options and a directory without the needed columns", () => {
    assert.throws(() => directoryToImportCsv(directory, { courier: "delhivery", minDays: 2, maxDays: 5 }), /Courier/);
    assert.throws(() => directoryToImportCsv(directory, { courier: "shiprocket", minDays: 6, maxDays: 5 }), /Delivery days/);
    assert.throws(() => directoryToImportCsv("officename,pincode\nX,500001", { courier: "shiprocket", minDays: 2, maxDays: 5 }), /no statename column/);
  });
});
