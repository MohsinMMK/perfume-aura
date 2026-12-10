import { runInNewContext } from "node:vm";

// Next 16.5 emits each manifest as a script that assigns one route's data to
// globalThis.__RSC_MANIFEST, so run our own build output instead of parsing it.
export function readClientReferenceManifest(source, file) {
  const context = { __RSC_MANIFEST: {} };
  runInNewContext(source, context, { filename: file, timeout: 5_000 });

  const entries = Object.entries(context.__RSC_MANIFEST);
  const manifest = entries[0]?.[1];
  if (entries.length !== 1 || !manifest?.clientModules) {
    throw new Error(`Unsupported client reference manifest: ${file}`);
  }
  return entries[0];
}

export function clientChunkPath(chunk) {
  return decodeURIComponent(chunk.replace(/^\/_next\//, ""));
}
