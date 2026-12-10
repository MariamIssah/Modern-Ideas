"use client";

import { useState } from "react";
import type { FormEvent } from "react";

async function getError(response: Response) {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : "Your ticket could not be submitted. Please try again.";
  } catch {
    return "Your ticket could not be submitted. Please try again.";
  }
}

export function SupportTicketForm() {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const submitTicket = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setSuccess("");

    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const response = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.get("name"),
          email: formData.get("email"),
          phone: formData.get("phone"),
          subject: formData.get("subject"),
          message: formData.get("message"),
          companyWebsite: formData.get("companyWebsite"),
        }),
      });
      if (!response.ok) throw new Error(await getError(response));
      const data = (await response.json()) as { ticketReference: string; notificationWarning?: string | null };
      setSuccess(`Your support ticket is submitted. Reference: ${data.ticketReference}.${data.notificationWarning ? ` ${data.notificationWarning}` : " We will contact you using the details provided."}`);
      form.reset();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Your ticket could not be submitted. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="support-ticket-form" onSubmit={(event) => void submitTicket(event)}>
      <div className="support-ticket-form__honeypot" aria-hidden="true">
        <label htmlFor="support-company-website">Leave this field empty</label>
        <input id="support-company-website" name="companyWebsite" tabIndex={-1} autoComplete="off" />
      </div>
      <label>
        Your name
        <input name="name" autoComplete="name" maxLength={180} required />
      </label>
      <label>
        Email address
        <input name="email" type="email" autoComplete="email" maxLength={254} required />
      </label>
      <label>
        Phone number (optional)
        <input name="phone" type="tel" autoComplete="tel" maxLength={40} />
      </label>
      <label>
        Subject
        <input name="subject" maxLength={180} required />
      </label>
      <label>
        How can we help?
        <textarea name="message" rows={6} minLength={10} maxLength={4000} required />
      </label>
      <p>We will use these details only to respond to your support request.</p>
      {error && <p className="admin-error" role="alert">{error}</p>}
      {success && <p className="admin-success" role="status">{success}</p>}
      <button className="primary-button" type="submit" disabled={submitting}>
        {submitting ? "Sending ticket..." : "Send support ticket"}
      </button>
    </form>
  );
}
