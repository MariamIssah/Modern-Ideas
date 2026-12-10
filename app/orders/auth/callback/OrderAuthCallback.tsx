"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

async function getErrorMessage(response: Response) {
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && "error" in body && typeof body.error === "string") {
      return body.error;
    }
  } catch {
    return "This sign-in link is invalid or has expired.";
  }
  return "This sign-in link is invalid or has expired.";
}

export function OrderAuthCallback() {
  const router = useRouter();
  const [message, setMessage] = useState("Verifying your Supabase sign-in link...");

  useEffect(() => {
    let active = true;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const accessToken = hash.get("access_token");
    const authError = new URLSearchParams(window.location.search).get("error_description");

    window.history.replaceState(null, "", window.location.pathname);

    if (!accessToken) {
      void Promise.resolve().then(() => {
        if (active) setMessage(authError ?? "The sign-in link is missing or has expired. Request a new link.");
      });
      return () => {
        active = false;
      };
    }

    void fetch("/api/customer/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accessToken }),
    }).then(async (response) => {
      if (!response.ok) throw new Error(await getErrorMessage(response));
      router.replace("/orders/account?verified=1");
    }).catch((error: unknown) => {
      if (active) {
        setMessage(error instanceof Error ? error.message : "The sign-in link could not be verified.");
      }
    });

    return () => {
      active = false;
    };
  }, [router]);

  return (
    <main className="page-shell">
      <section className="panel order-receipt-confirmation" role="status">
        <p className="eyebrow">Modern Ideas Enterprise</p>
        <h2>Customer sign-in</h2>
        <p>{message}</p>
        {message !== "Verifying your Supabase sign-in link..." && (
          <a className="primary-button" href="/orders/account">Request a new sign-in link</a>
        )}
      </section>
    </main>
  );
}
