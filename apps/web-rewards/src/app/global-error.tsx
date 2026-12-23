"use client";

import { useEffect } from "react";

// The root layout itself threw: this replaces the whole
// document, so it draws its own <html> and <body>, and the catalogs (mounted
// by that layout) are out of reach: plain English. Reload keeps the URL.
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    console.error("[rewards global-error]", error);
  }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", textAlign: "center", padding: 24 }}>
        <title>Mesita Rewards</title>
        <div role="alert">
          <h1 style={{ fontSize: 20 }}>Something went wrong</h1>
          <p>This page did not load.</p>
          <button type="button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </body>
    </html>
  );
}
