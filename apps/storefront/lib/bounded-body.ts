const defaultMaximumBytes = 8 * 1024;

/** The request body, or null when it is missing, larger than allowed or not UTF-8. */
export async function readBoundedText(
  request: Request,
  maximumBytes = defaultMaximumBytes,
): Promise<string | null> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) > maximumBytes)) return null;
  if (!request.body) return null;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maximumBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    return null;
  }
}

/** The request body as JSON, or null when it is missing, too large or not JSON. */
export async function readBoundedJson(request: Request, maximumBytes = defaultMaximumBytes): Promise<unknown> {
  try {
    const text = await readBoundedText(request, maximumBytes);
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}
