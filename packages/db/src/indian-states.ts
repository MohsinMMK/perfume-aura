/**
 * The 36 ISO 3166-2:IN state and union territory subdivision codes, stored
 * without the `IN-` prefix (`country` is a separate column), and their names.
 * Source: ISO 3166-2:IN including the 2023-11-23 newsletter (CT→CG, OR→OD,
 * TG→TS, UT→UK) and the 2020 DH merger.
 *
 * Pure: no database import, safe in the browser.
 */
export const indianStateCodes = [
  "AN", "AP", "AR", "AS", "BR", "CG", "CH", "DH", "DL", "GA", "GJ", "HP",
  "HR", "JH", "JK", "KA", "KL", "LA", "LD", "MH", "ML", "MN", "MP", "MZ",
  "NL", "OD", "PB", "PY", "RJ", "SK", "TN", "TR", "TS", "UK", "UP", "WB",
] as const;

export type IndianStateCode = (typeof indianStateCodes)[number];

export const indianStateNames: Readonly<Record<IndianStateCode, string>> = {
  AN: "Andaman and Nicobar Islands",
  AP: "Andhra Pradesh",
  AR: "Arunachal Pradesh",
  AS: "Assam",
  BR: "Bihar",
  CG: "Chhattisgarh",
  CH: "Chandigarh",
  DH: "Dadra and Nagar Haveli and Daman and Diu",
  DL: "Delhi",
  GA: "Goa",
  GJ: "Gujarat",
  HP: "Himachal Pradesh",
  HR: "Haryana",
  JH: "Jharkhand",
  JK: "Jammu and Kashmir",
  KA: "Karnataka",
  KL: "Kerala",
  LA: "Ladakh",
  LD: "Lakshadweep",
  MH: "Maharashtra",
  ML: "Meghalaya",
  MN: "Manipur",
  MP: "Madhya Pradesh",
  MZ: "Mizoram",
  NL: "Nagaland",
  OD: "Odisha",
  PB: "Punjab",
  PY: "Puducherry",
  RJ: "Rajasthan",
  SK: "Sikkim",
  TN: "Tamil Nadu",
  TR: "Tripura",
  TS: "Telangana",
  UK: "Uttarakhand",
  UP: "Uttar Pradesh",
  WB: "West Bengal",
};

/** Every state as a choice, in name order. */
export const indianStateOptions: readonly Readonly<{ value: IndianStateCode; label: string }>[] =
  indianStateCodes
    .map((value) => ({ value, label: indianStateNames[value] }))
    .sort((left, right) => left.label.localeCompare(right.label));

/** Codes ISO replaced, and names India Post files and older records still use. */
const olderSpellings: Readonly<Record<string, IndianStateCode>> = {
  ct: "CG", or: "OD", tg: "TS", ut: "UK",
  chattisgarh: "CG",
  "dadra and nagar haveli": "DH",
  "daman and diu": "DH",
  "nct of delhi": "DL",
  "new delhi": "DL",
  orissa: "OD",
  pondicherry: "PY",
  uttaranchal: "UK",
};

const stateCodesBySpelling = new Map<string, IndianStateCode>([
  ...Object.entries(olderSpellings),
  ...indianStateCodes.flatMap((code) => [
    [code.toLowerCase(), code],
    [indianStateNames[code].toLowerCase(), code],
  ] as const),
]);

/** The code for a state written as its name or code, in any case, or null. */
export function resolveIndianState(value: string): IndianStateCode | null {
  const normalized = value.trim().toLowerCase().replace(/&/g, " and ").replace(/\s+/g, " ").replace(/^the /, "");
  return stateCodesBySpelling.get(normalized) ?? null;
}
