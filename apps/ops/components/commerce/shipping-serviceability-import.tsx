"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FileInput } from "@astryxdesign/core/FileInput";
import { HStack } from "@astryxdesign/core/HStack";
import { Table, type TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { indianStateNames } from "@perfume-aura/db/indian-states";
import { TextAreaField } from "@/components/form-field";
import {
  importShippingServiceabilityAction,
  previewShippingServiceabilityImportAction,
  type ServiceabilityImportPreview,
} from "@/lib/commerce";

const MAX_FILE_BYTES = 512 * 1024;
const header = "postal_code,state,district,courier,min_days,max_days";

type ErrorRow = ServiceabilityImportPreview["errors"][number];
type SampleRow = ServiceabilityImportPreview["sample"][number];

const errorColumns: TableColumn<ErrorRow>[] = [
  { key: "line", header: "Line" },
  { key: "postalCode", header: "PIN code", renderCell: (row: ErrorRow) => row.postalCode || "—" },
  { key: "messages", header: "Problem", renderCell: (row: ErrorRow) => row.messages.join(" ") },
];

const sampleColumns: TableColumn<SampleRow>[] = [
  { key: "postalCode", header: "PIN code" },
  { key: "stateCode", header: "State", renderCell: (row: SampleRow) => indianStateNames[row.stateCode] },
  { key: "district", header: "District", renderCell: (row: SampleRow) => row.district ?? "—" },
  { key: "courier", header: "Courier", renderCell: (row: SampleRow) => (row.courier === "manual" ? "Own rider" : "Shiprocket") },
  { key: "days", header: "Working days", renderCell: (row: SampleRow) => `${row.deliveryMinBusinessDays}–${row.deliveryMaxBusinessDays}` },
];

/**
 * Bulk import of PIN codes: check first, then import the same file
 * in one transaction. Any row error refuses the whole file.
 */
export function ShippingServiceabilityImport() {
  const [csv, setCsv] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ServiceabilityImportPreview | null>(null);
  const [pending, setPending] = useState<"preview" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  function reset(next: string) {
    setCsv(next); setPreview(null); setMessage(null); setError(null);
  }

  async function onFile(next: File | File[] | null) {
    const chosen = Array.isArray(next) ? next[0] ?? null : next;
    setFile(chosen);
    if (!chosen) return;
    if (chosen.size > MAX_FILE_BYTES) { reset(""); setError("The file is larger than 512 KB. Split it into smaller files."); return; }
    reset(await chosen.text());
  }

  function formData(confirmedDigest?: string) {
    const data = new FormData();
    data.set("csv", csv);
    if (confirmedDigest) data.set("confirmedDigest", confirmedDigest);
    return data;
  }

  async function onPreview() {
    if (pending) return;
    setPending("preview"); setError(null); setMessage(null); setPreview(null);
    try {
      const result = await previewShippingServiceabilityImportAction(formData());
      if (!result.ok || !result.data) { setError(result.ok ? "The file could not be checked." : result.error); return; }
      setPreview(result.data);
    } catch { setError("The file could not be checked. Reload and try again."); }
    finally { setPending(null); }
  }

  async function onImport() {
    if (!preview || pending) return;
    setPending("import"); setError(null); setMessage(null);
    try {
      const result = await importShippingServiceabilityAction(formData(preview.digest));
      if (!result.ok || !result.data) { setError(result.ok ? "The import did not finish." : result.error); return; }
      setMessage(`Imported ${result.data.inserted} new and ${result.data.updated} updated PIN codes.`);
      setPreview(null); setCsv(""); setFile(null);
    } catch { setError("We could not tell if the import was saved. Reload to check."); }
    finally { setPending(null); }
  }

  const canImport = preview !== null && preview.fileError === null && preview.errorCount === 0 && preview.rowCount > 0;

  return (
    <VStack gap={4}>
      <VStack gap={2}>
        <Text as="p">Choose a file or paste the list. The first line must be exactly:</Text>
        <Text as="p" type="code" wordBreak="break-all">{header}</Text>
        <Text as="p" color="secondary">
          For courier, write shiprocket, or manual for your own rider. Days are working days, 1 to 15. You deliver to these PIN codes as soon as they are imported. A file holds up to 5,000 PIN codes; import a longer list in parts.
        </Text>
      </VStack>
      <FileInput label="File from a spreadsheet (CSV)" accept=".csv,text/csv" value={file} onChange={(next) => void onFile(next)} maxSize={MAX_FILE_BYTES} isOptional width="100%" />
      <TextAreaField label="Or paste the list" name="csv" value={csv} onChange={reset} rows={6} placeholder={`${header}\n500001,Telangana,Hyderabad,shiprocket,2,4`} />
      <HStack gap={3} wrap="wrap">
        <Button type="button" variant="secondary" className="min-h-11" label={pending === "preview" ? "Checking…" : "Check file"} isLoading={pending === "preview"} isDisabled={csv.trim() === ""} onClick={() => void onPreview()} />
        {canImport ? <Button type="button" variant="primary" className="min-h-11" label={pending === "import" ? "Importing…" : `Import ${preview.rowCount} PIN codes`} isLoading={pending === "import"} onClick={() => void onImport()} /> : null}
      </HStack>
      {error ? <Banner status="error" title={error} role="alert" /> : null}
      {message ? <Banner status="success" title={message} role="status" /> : null}
      {preview?.fileError ? <Banner status="error" title={preview.fileError} role="alert" /> : null}
      {preview && !preview.fileError && preview.errorCount > 0 ? (
        <VStack gap={2}>
          <Banner status="error" role="alert" title={`${preview.errorCount} ${preview.errorCount === 1 ? "row has" : "rows have"} a problem. Nothing is imported until every row is right.`} />
          {preview.errorCount > preview.errors.length ? <Text as="p" color="secondary">The first {preview.errors.length} problems:</Text> : null}
          <Table data={[...preview.errors]} columns={errorColumns} idKey={(row) => `${row.line}`} density="compact" />
        </VStack>
      ) : null}
      {canImport ? (
        <VStack gap={2}>
          <Banner status="info" role="status" title={`${preview.rowCount} PIN codes are ready: ${preview.insertCount} new, ${preview.updateCount} updated.`} />
          <Text as="p" color="secondary">First {preview.sample.length} rows:</Text>
          <Table data={[...preview.sample]} columns={sampleColumns} idKey="postalCode" density="compact" />
        </VStack>
      ) : null}
    </VStack>
  );
}
