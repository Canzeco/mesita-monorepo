"use client";

import { useEffect } from "react";

// The root layout itself threw (MESITA-6133): this replaces the whole
// document, so it draws its own <html> and <body>, and the catalogs (mounted
// by that layout) are out of reach: plain English. Reload keeps the URL.
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    console.error("[visit/global-error]", error);
  }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", textAlign: "center", padding: 24 }}>
        <title>Mesita Service</title>
        <div role="alert">
          <h1 style={{ fontSize: 20 }}>Something went wrong</h1>
          <p>This screen did not load. Reload to pick up where you were.</p>
          <button type="button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </body>
    </html>
  );
}
