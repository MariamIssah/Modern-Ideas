"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export function OrderAccess({ token }: { token: string }) {
  const router = useRouter();
  const [message, setMessage] = useState("Verifying your secure sign-in link...");

  useEffect(() => {
    let active = true;
    void fetch("/api/customer/access/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }).then(async (response) => {
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const error = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
          ? body.error
          : "This sign-in link is invalid or has expired.";
        throw new Error(error);
      }
      router.replace("/orders/account?verified=1");
    }).catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : "This sign-in link is invalid or has expired.");
    });

    return () => {
      active = false;
    };
  }, [router, token]);

  return (
    <main className="page-shell">
      <section className="panel order-receipt-confirmation" role="status">
        <p className="eyebrow">Modern Ideas Enterprise</p>
        <h2>Secure customer sign-in</h2>
        <p>{message}</p>
        {message !== "Verifying your secure sign-in link..." && (
          <a className="primary-button" href="/orders/account">Request a new sign-in link</a>
        )}
      </section>
    </main>
  );
}
