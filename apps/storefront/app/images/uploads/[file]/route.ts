import { db, eq, productPhotoFiles } from "@perfume-aura/db";

export const dynamic = "force-dynamic";

const contentTypes: Readonly<Record<string, string>> = { webp: "image/webp", jpg: "image/jpeg" };

/**
 * A photo uploaded in Ops. Its name is the hash of its content, so it can be
 * kept for good, and one nobody has approved yet cannot be guessed.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const [, sha256, extension] = /^([0-9a-f]{64})\.(webp|jpg)$/u.exec((await params).file) ?? [];
  if (!sha256 || !extension) return notFound();
  const [photo] = await db.select({
    contentType: productPhotoFiles.contentType,
    content: productPhotoFiles.content,
  }).from(productPhotoFiles).where(eq(productPhotoFiles.sha256, sha256)).limit(1);
  if (!photo || photo.contentType !== contentTypes[extension]) return notFound();
  return new Response(new Uint8Array(photo.content), {
    headers: {
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Type": photo.contentType,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const notFound = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
