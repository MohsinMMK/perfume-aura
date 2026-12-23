"use client";

import { useMemo } from "react";
import { encode } from "uqr";

/** Quiet space scanners need around the code, in squares. */
const BORDER = 4;

/**
 * Draws the setup link on this device. It holds the sign-in secret, so it must
 * never go to an outside image service. Always dark on white: many phone apps
 * cannot read a code with its colours swapped.
 */
export function AuthenticatorQrCode({ uri }: { uri: string }) {
  const { path, size } = useMemo(() => {
    const code = encode(uri, { ecc: "M", border: BORDER });
    return {
      size: code.size,
      path: code.data
        .flatMap((row, y) => row.map((isDark, x) => (isDark ? `M${x} ${y}h1v1h-1z` : "")))
        .join(""),
    };
  }, [uri]);

  return (
    <svg
      role="img"
      aria-label="QR code to scan with your authenticator app"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="block size-48 rounded-md"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
