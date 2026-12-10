"use client";

import { useState } from "react";

async function readError(response: Response) {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : "Receipt confirmation could not be completed.";
  } catch {
    return "Receipt confirmation could not be completed.";
  }
}

export function OrderConfirmation({ token, orderId, customerName }: { token: string; orderId: string; customerName: string }) {
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const confirmReceipt = async () => {
    setError("");
    setSubmitting(true);
    try {
      const response = await fetch("/api/orders/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setConfirmed(true);
    } catch (confirmError) {
      setError(confirmError instanceof Error ? confirmError.message : "Receipt confirmation could not be completed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="page-shell">
      <section className="panel order-receipt-confirmation">
        <p className="eyebrow">Modern Ideas Enterprise</p>
        <h2>{confirmed ? "Receipt confirmed" : "Confirm receipt of your books"}</h2>
        {confirmed ? (
          <p>Thank you, {customerName}. Your confirmation for order {orderId.slice(0, 8).toUpperCase()} has been recorded.</p>
        ) : (
          <>
            <p>Hello {customerName}. Please confirm only if you have received the books for order {orderId.slice(0, 8).toUpperCase()}.</p>
            {error && <p className="admin-error" role="alert">{error}</p>}
            <button className="primary-button" type="button" disabled={submitting} onClick={() => void confirmReceipt()}>
              {submitting ? "Recording confirmation..." : "I have received my books"}
            </button>
          </>
        )}
      </section>
    </main>
  );
}
