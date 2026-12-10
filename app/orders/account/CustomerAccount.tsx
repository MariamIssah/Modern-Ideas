"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { calculateOrderPaymentSummary, calculateOrderTotals } from "../../lib/order-pricing";

type CatalogueBook = {
  id: string;
  title: string;
  series: string;
  level: string;
  subject: string;
  price: number | null;
};

type OrderItem = {
  id: string;
  book_id: string | null;
  book_title: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  line_total: number;
};

type Payment = {
  id: string;
  amount: number;
  payment_method: "momo" | "bank" | "cash" | "legacy";
  reference: string;
  notes: string;
  status: "pending" | "confirmed" | "rejected";
  created_at: string;
};

type ReturnItem = {
  id: string;
  order_item_id: string;
  book_title: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

type ReturnRecord = {
  id: string;
  reason: string;
  status: "requested" | "received" | "rejected";
  credit_amount: number;
  created_at: string;
  items: ReturnItem[];
};

type CreditRequest = {
  id: string;
  amount: number;
  notes: string;
  status: "requested" | "approved" | "rejected";
  reviewed_at: string | null;
  created_at: string;
};

type CustomerOrder = {
  id: string;
  customer_name: string;
  contact_person: string;
  total_amount: number;
  amount_paid: number;
  order_source: "customer" | "admin" | "legacy";
  request_type: "catalogue" | "typed";
  supply_status: "yet_to_supply" | "supplied" | "cancelled";
  fulfillment_status: "new" | "confirmed" | "preparing" | "supplied" | "received" | "cancelled";
  pricing_status: "pending" | "confirmed";
  customer_confirmed_at: string | null;
  delivery_issue_status: "none" | "open" | "resolved";
  delivery_issue_message: string;
  delivery_issue_reported_at: string | null;
  delivery_issue_resolved_at: string | null;
  created_at: string;
  notes: string;
  items: OrderItem[];
  payments: Payment[];
  returns: ReturnRecord[];
  creditRequests: CreditRequest[];
};

type AccountData = {
  customer: { id: string; email: string; name: string };
  orders: CustomerOrder[];
  workflowSchemaReady?: boolean;
  paymentInstructions: { momo: string; bank: string; cash: string };
};

type EditLine = { bookId: string; quantity: number };

async function responseMessage(response: Response, fallback: string) {
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && "error" in body && typeof body.error === "string") {
      if (response.status === 429 && "retryAt" in body && typeof body.retryAt === "string") {
        const retryAt = new Date(body.retryAt);
        if (Number.isFinite(retryAt.getTime())) {
          const retryTime = new Intl.DateTimeFormat(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
          }).format(retryAt);
          return `You can request another sign-in link after ${retryTime}.`;
        }
      }
      return body.error;
    }
    if (typeof body === "object" && body !== null && "message" in body && typeof body.message === "string") {
      return body.message;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function money(amount: number) {
  return `GHS ${Number(amount).toFixed(2)}`;
}

function statusLabel(status: string) {
  return status.replaceAll("_", " ");
}

function CustomerOrderCard({
  order,
  books,
  instructions,
  workflowSchemaReady,
  refresh,
  report,
}: {
  order: CustomerOrder;
  books: CatalogueBook[];
  instructions: AccountData["paymentInstructions"];
  workflowSchemaReady: boolean;
  refresh: () => Promise<void>;
  report: (message: string, isError?: boolean) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [editLines, setEditLines] = useState<EditLine[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<"momo" | "bank" | "cash">("momo");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [returnReason, setReturnReason] = useState("");
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [deliveryIssueMessage, setDeliveryIssueMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const reference = order.id.slice(0, 8).toUpperCase();
  const paymentSummary = calculateOrderPaymentSummary(
    Number(order.total_amount),
    Number(order.amount_paid),
    order.payments
      .filter((payment) => payment.status === "pending")
      .map((payment) => Number(payment.amount)),
  );
  const outstanding = paymentSummary.balance;
  const subtotal = calculateOrderTotals(
    order.items.map((item) => ({
      quantity: Number(item.quantity),
      unitPrice: Number(item.unit_price),
    })),
    0,
  ).subtotal;
  const discountAmount = Math.max(0, subtotal - paymentSummary.total);
  const pendingPayment = order.payments.some((payment) => payment.status === "pending");
  const canRequestReturn = order.supply_status === "supplied" && Boolean(order.customer_confirmed_at);
  const activeCreditRequest = order.creditRequests.find((request) => request.status === "requested" || request.status === "approved");
  const canPay = workflowSchemaReady
    && order.supply_status === "supplied"
    && Boolean(order.customer_confirmed_at)
    && order.delivery_issue_status !== "open"
    && order.pricing_status === "confirmed"
    && outstanding > 0;

  const startEditing = () => {
    setEditLines(order.items.map((item) => ({
      bookId: item.book_id ?? "",
      quantity: Number(item.quantity),
    })));
    setEditing(true);
  };

  const saveChanges = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    report("");
    setSaving(true);
    try {
      const response = await fetch(`/api/customer/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: editLines, notes: order.notes }),
      });
      if (!response.ok) throw new Error(await responseMessage(response, "Order changes could not be saved."));
      setEditing(false);
      report("Order changes saved. Any new unpriced books need price confirmation.");
      await refresh();
    } catch (error) {
      report(error instanceof Error ? error.message : "Order changes could not be saved.", true);
    } finally {
      setSaving(false);
    }
  };

  const cancelOrder = async () => {
    if (!window.confirm(`Cancel order ${reference}?`)) return;
    report("");
    setSaving(true);
    try {
      const response = await fetch(`/api/customer/orders/${order.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await responseMessage(response, "Order could not be cancelled."));
      report(`Order ${reference} was cancelled.`);
      await refresh();
    } catch (error) {
      report(error instanceof Error ? error.message : "Order could not be cancelled.", true);
    } finally {
      setSaving(false);
    }
  };

  const submitPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    report("");
    setSaving(true);
    try {
      const response = await fetch("/api/customer/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          amount: Number(paymentAmount),
          method: paymentMethod,
          reference: paymentReference,
          notes: paymentNotes,
        }),
      });
      if (!response.ok) throw new Error(await responseMessage(response, "Payment could not be submitted."));
      setPaymentAmount("");
      setPaymentReference("");
      setPaymentNotes("");
      report("Payment submitted. It will appear as paid after our team verifies it.");
      await refresh();
    } catch (error) {
      report(error instanceof Error ? error.message : "Payment could not be submitted.", true);
    } finally {
      setSaving(false);
    }
  };

  const confirmReceipt = async () => {
    if (!window.confirm(`Confirm that you received all books in order ${reference}?`)) return;
    report("");
    setSaving(true);
    try {
      const response = await fetch(`/api/customer/orders/${order.id}/receipt`, { method: "POST" });
      if (!response.ok) throw new Error(await responseMessage(response, "Receipt could not be confirmed."));
      report("Receipt confirmed. Payment options are now available for this order.");
      await refresh();
    } catch (error) {
      report(error instanceof Error ? error.message : "Receipt could not be confirmed.", true);
    } finally {
      setSaving(false);
    }
  };

  const reportDeliveryIssue = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    report("");
    setSaving(true);
    try {
      const response = await fetch(`/api/customer/orders/${order.id}/delivery-issue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: deliveryIssueMessage }),
      });
      if (!response.ok) throw new Error(await responseMessage(response, "Delivery issue could not be submitted."));
      setDeliveryIssueMessage("");
      report("Your delivery issue was sent to our team. Payment will remain unavailable until it is resolved and you confirm receipt.");
      await refresh();
    } catch (error) {
      report(error instanceof Error ? error.message : "Delivery issue could not be submitted.", true);
    } finally {
      setSaving(false);
    }
  };

  const requestCredit = async () => {
    report("");
    setSaving(true);
    try {
      const response = await fetch("/api/customer/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id }),
      });
      if (!response.ok) throw new Error(await responseMessage(response, "Credit request could not be submitted."));
      report("Pay-later request submitted. It remains an unpaid balance until an admin approves it.");
      await refresh();
    } catch (error) {
      report(error instanceof Error ? error.message : "Credit request could not be submitted.", true);
    } finally {
      setSaving(false);
    }
  };

  const submitReturn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    report("");
    const items = order.items
      .map((item) => ({ orderItemId: item.id, quantity: returnQuantities[item.id] ?? 0 }))
      .filter((item) => item.quantity > 0);
    if (!items.length) {
      report("Enter a quantity for at least one book to return.", true);
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/customer/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, reason: returnReason, items }),
      });
      if (!response.ok) throw new Error(await responseMessage(response, "Return request could not be submitted."));
      setReturnReason("");
      setReturnQuantities({});
      report("Return request submitted. We’ll confirm it after the books are checked.");
      await refresh();
    } catch (error) {
      report(error instanceof Error ? error.message : "Return request could not be submitted.", true);
    } finally {
      setSaving(false);
    }
  };

  const remainingForItem = (item: OrderItem) => {
    const alreadyRequested = order.returns
      .filter((record) => record.status !== "rejected")
      .flatMap((record) => record.items)
      .filter((returnItem) => returnItem.order_item_id === item.id)
      .reduce((sum, returnItem) => sum + Number(returnItem.quantity), 0);
    return Math.max(0, Number(item.quantity) - alreadyRequested);
  };

  return (
    <article className="panel customer-order-card">
      <header className="customer-order-card__header">
        <div>
          <p className="eyebrow">Order {reference}</p>
          <h3>{new Date(order.created_at).toLocaleDateString()}</h3>
          {order.contact_person && <small>Contact person: {order.contact_person}</small>}
          <small>{order.order_source === "admin" ? "Entered by Modern Ideas staff for you" : order.order_source === "customer" ? "Placed online" : "Recorded order"}</small>
        </div>
        <div className="customer-order-statuses">
          <span>{order.request_type === "typed" ? "Request awaiting itemization" : order.pricing_status === "pending" ? "Price pending" : statusLabel(order.fulfillment_status)}</span>
          {order.customer_confirmed_at && <span>Receipt confirmed {new Date(order.customer_confirmed_at).toLocaleString()}</span>}
          {order.delivery_issue_status === "open" && <span>Delivery issue under review</span>}
        </div>
      </header>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr><th>Book</th><th>Quantity</th><th>Unit price</th><th>Discount</th><th>Line total</th></tr></thead>
          <tbody>
            {order.request_type === "typed" ? (
              <tr><td colSpan={5}>Your request: {order.notes}</td></tr>
            ) : order.items.map((item) => (
              <tr key={item.id}>
                <td>{item.book_title}</td>
                <td>{item.quantity}</td>
                <td>{Number(item.unit_price) > 0 ? money(Number(item.unit_price)) : "Price pending"}</td>
                <td>{item.discount_percent ? `${item.discount_percent}%` : "-"}</td>
                <td>{Number(item.line_total) > 0 ? money(Number(item.line_total)) : "Price pending"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {order.items.length > 0 && (
        <div className="admin-order-book-detail">
          <small>Sub (before discount): {money(subtotal)}</small>
          <small>Discount applied ({Number(order.items[0]?.discount_percent ?? 0)}%): -{money(discountAmount)}</small>
          <strong>Total: {money(order.total_amount)}</strong>
        </div>
      )}
      <div className="summary-line"><span>Order total</span><strong>{order.pricing_status === "pending" ? "Price pending" : money(Number(order.total_amount))}</strong></div>
      <div className="summary-line"><span>Paid and confirmed</span><strong>{money(paymentSummary.paid)}</strong></div>
      <div className="summary-line"><span>Awaiting payment confirmation</span><strong>{money(paymentSummary.pending)}</strong></div>
      {order.pricing_status === "confirmed" && (
        <div className="summary-line"><span>Balance after pending payments</span><strong>{money(outstanding)}</strong></div>
      )}
      {order.notes && order.request_type !== "typed" && <p className="customer-order-notes">Notes: {order.notes}</p>}

      <div className="customer-order-actions">
        {order.request_type === "typed" ? (
          <span>Invoice and payment become available after our team itemizes the request and confirms prices.</span>
        ) : order.pricing_status === "pending" ? (
          <span>Invoice and payment become available after our team confirms prices.</span>
        ) : <a className="inline-button" href={`/orders/account/orders/${order.id}`}>Download invoice / receipts</a>}
        {order.supply_status === "yet_to_supply" && order.request_type !== "typed" && (
          <>
            <button className="inline-button" type="button" disabled={saving} onClick={startEditing}>Change order</button>
            <button className="inline-link" type="button" disabled={saving} onClick={() => void cancelOrder()}>Cancel order</button>
          </>
        )}
      </div>

      {workflowSchemaReady && order.supply_status === "supplied" && !order.customer_confirmed_at && order.delivery_issue_status !== "open" && (
        <section className="customer-workflow-form customer-delivery-confirmation">
          <h4>Confirm delivery</h4>
          <p>Payment is available only after you confirm that the supplied books have arrived. If anything is missing or incorrect, report it instead.</p>
          <button className="primary-button" type="button" disabled={saving} onClick={() => void confirmReceipt()}>
            {saving ? "Saving..." : "Confirm I received these books"}
          </button>
          <form onSubmit={(event) => void reportDeliveryIssue(event)}>
            <label>
              Report a delivery issue
              <textarea value={deliveryIssueMessage} maxLength={2000} minLength={1} rows={3} onChange={(event) => setDeliveryIssueMessage(event.target.value)} required />
            </label>
            <button className="inline-button" type="submit" disabled={saving}>{saving ? "Sending..." : "Report issue instead"}</button>
          </form>
        </section>
      )}
      {!workflowSchemaReady && order.supply_status === "supplied" && !order.customer_confirmed_at && (
        <p>Delivery confirmation and customer payment are temporarily unavailable until the system update is applied.</p>
      )}
      {order.delivery_issue_status === "open" && (
        <section className="customer-workflow-form">
          <h4>Delivery issue under review</h4>
          <p>Your report: {order.delivery_issue_message}</p>
          <p>Payment is unavailable until our team reviews the issue and you confirm receipt.</p>
        </section>
      )}

      {editing && (
        <form className="customer-workflow-form" onSubmit={(event) => void saveChanges(event)}>
          <h4>Edit books and quantities</h4>
          {editLines.map((line, index) => (
            <div className="field-row customer-edit-line" key={index}>
              <label>Book<select value={line.bookId} onChange={(event) => setEditLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, bookId: event.target.value } : item))} required>
                <option value="">Select a book</option>
                {books.map((book) => <option key={book.id} value={book.id}>{book.series} · {book.subject} · {book.level} · {book.title}{book.price === null ? " (price pending)" : ""}</option>)}
              </select></label>
              <label>Quantity<input type="number" min={1} max={1000} value={line.quantity} onChange={(event) => setEditLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: Math.max(1, Number(event.target.value) || 1) } : item))} required /></label>
              <button className="inline-link" type="button" onClick={() => setEditLines((current) => current.length === 1 ? [{ bookId: "", quantity: 1 }] : current.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
            </div>
          ))}
          <button className="inline-button" type="button" disabled={editLines.length >= 25} onClick={() => setEditLines((current) => [...current, { bookId: "", quantity: 1 }])}>Add a book</button>
          <div className="customer-order-actions">
            <button className="primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Save changes"}</button>
            <button className="inline-button" type="button" disabled={saving} onClick={() => setEditing(false)}>Keep original order</button>
          </div>
        </form>
      )}

      {canPay && (
        <form className="customer-workflow-form" onSubmit={(event) => void submitPayment(event)}>
          <h4>Submit a payment</h4>
          <p>Choose MoMo, bank transfer, or cash. Payments remain pending until our team verifies them; pending amounts are included in the balance shown above.</p>
          {pendingPayment && <p className="admin-success">A payment for this order is awaiting review.</p>}
          <div className="field-row">
            <label>Method<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value as "momo" | "bank" | "cash")}>
              <option value="momo">Mobile Money (MoMo)</option>
              <option value="bank">Bank transfer</option>
              <option value="cash">Cash</option>
            </select></label>
            <label>Amount (up to {money(outstanding)})<input type="number" min="0.01" max={outstanding} step="0.01" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} required /></label>
          </div>
          {paymentMethod !== "cash" && <label>Transaction reference<input value={paymentReference} maxLength={120} onChange={(event) => setPaymentReference(event.target.value)} required /></label>}
          <label>Payment note (optional)<textarea value={paymentNotes} maxLength={500} onChange={(event) => setPaymentNotes(event.target.value)} rows={2} /></label>
          {paymentMethod === "momo" && <p>{instructions.momo || "Contact our team for Mobile Money instructions before making payment."}</p>}
          {paymentMethod === "bank" && <p>{instructions.bank || "Contact our team for bank transfer instructions before making payment."}</p>}
          {paymentMethod === "cash" && <p>{instructions.cash}</p>}
          <button className="primary-button" type="submit" disabled={saving}>{saving ? "Submitting..." : "Submit payment for verification"}</button>
        </form>
      )}
      {order.supply_status !== "cancelled" && order.pricing_status === "confirmed" && outstanding > 0 && !canPay && (
        <p>Payment becomes available after you confirm that you received the supplied goods.</p>
      )}
      {canPay && (
        <section className="customer-workflow-form">
          <h4>Pay later / credit arrangement</h4>
          {activeCreditRequest ? (
            <p>
              Credit request {activeCreditRequest.status}: {money(Number(activeCreditRequest.amount))}.
              {activeCreditRequest.status === "approved"
                ? " This remains an outstanding balance, not a payment."
                : " It remains unpaid until an admin approves it."}
            </p>
          ) : (
            <>
              <p>Request admin approval to pay later. This does not mark the order paid or create a receipt.</p>
              <button className="inline-button" type="button" disabled={saving} onClick={() => void requestCredit()}>
                {saving ? "Submitting..." : "Request pay-later credit"}
              </button>
            </>
          )}
        </section>
      )}

      <div className="customer-payment-history">
        <h4>Payment history</h4>
        {order.payments.map((payment) => (
          <p key={payment.id}>
            {new Date(payment.created_at).toLocaleDateString()} · {money(Number(payment.amount))} · {statusLabel(payment.payment_method)} · {statusLabel(payment.status)}
            {payment.reference ? ` · Ref: ${payment.reference}` : ""}
          </p>
        ))}
        {!order.payments.length && <p>No payments have been recorded.</p>}
      </div>

      <div className="customer-return-history">
        <h4>Returns</h4>
        {order.returns.map((record) => (
          <p key={record.id}>
            {new Date(record.created_at).toLocaleDateString()} · {statusLabel(record.status)} · Credit note: {money(Number(record.credit_amount))}
            {record.status === "received" && <a className="inline-link" href={`/orders/account/returns/${record.id}`}>Download return note</a>}
          </p>
        ))}
        {!order.returns.length && <p>No returns have been requested.</p>}
      </div>

      {canRequestReturn && (
        <form className="customer-workflow-form" onSubmit={(event) => void submitReturn(event)}>
          <h4>Request a return</h4>
          <p>Select the books and quantities you are returning. We’ll review the books and confirm the credit note.</p>
          {order.items.map((item) => {
            const available = remainingForItem(item);
            return (
              <label className="customer-return-line" key={item.id}>
                <span>{item.book_title} · {available} available to return</span>
                <input
                  type="number"
                  min={0}
                  max={available}
                  value={returnQuantities[item.id] ?? 0}
                  disabled={!available}
                  onChange={(event) => setReturnQuantities((current) => ({
                    ...current,
                    [item.id]: Math.min(available, Math.max(0, Number(event.target.value) || 0)),
                  }))}
                />
              </label>
            );
          })}
          <label>Reason<textarea value={returnReason} maxLength={2000} onChange={(event) => setReturnReason(event.target.value)} required rows={2} /></label>
          <button className="primary-button" type="submit" disabled={saving}>{saving ? "Submitting..." : "Request return"}</button>
        </form>
      )}
    </article>
  );
}

export function CustomerAccount({ books }: { books: CatalogueBook[] }) {
  const [account, setAccount] = useState<AccountData | null>(null);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [linkSent, setLinkSent] = useState(false);
  const [sendingLink, setSendingLink] = useState(false);

  const loadAccount = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    const response = await fetch("/api/customer/orders", { cache: "no-store" });
    if (response.status === 401) {
      setAccount(null);
      setLoading(false);
      return null;
    }
    if (!response.ok) throw new Error(await responseMessage(response, "Orders could not be loaded."));
    const data = await response.json() as AccountData;
    setAccount(data);
    setError("");
    setLoading(false);
    return data;
  }, []);

  const refresh = useCallback(async () => {
    await loadAccount();
  }, [loadAccount]);

  useEffect(() => {
    const linkVerified = new URLSearchParams(window.location.search).get("verified") === "1";
    if (!linkVerified) return;

    window.history.replaceState(null, "", window.location.pathname);
    void Promise.resolve().then(() => loadAccount(true)).catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : "Orders could not be loaded.");
      setLoading(false);
    });
  }, [loadAccount]);

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setAccount(null);
      setLoading(false);
      setEmail("");
      setError("");
      setMessage("");
      setLinkSent(false);
    };

    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  const requestAccess = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    setError("");
    setMessage("");
    setSendingLink(true);
    const normalizedEmail = email.trim().toLowerCase();
    setEmail(normalizedEmail);
    try {
      const response = await fetch("/api/customer/access/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      if (response.status === 429) {
        throw new Error(await responseMessage(response, "A sign-in link was requested recently."));
      }
      if (!response.ok) {
        throw new Error(await responseMessage(response, "Could not request a sign-in link."));
      }
      const body: unknown = await response.json();
      if (typeof body === "object" && body !== null && "authenticated" in body && body.authenticated === true) {
        const accountData = await loadAccount(true);
        if (!accountData) {
          throw new Error("Your session could not be reopened. Please try again.");
        }
        setLinkSent(false);
        setMessage("");
        return;
      }
      const text = typeof body === "object" && body !== null && "message" in body && typeof body.message === "string"
        ? body.message
        : "If that email has orders, a sign-in link will arrive shortly.";
      setLinkSent(true);
      setMessage(text);
    } catch (requestError) {
      setLoading(false);
      setError(requestError instanceof Error ? requestError.message : "Could not request a sign-in link.");
    } finally {
      setSendingLink(false);
    }
  };

  const logout = async () => {
    setError("");
    try {
      const response = await fetch("/api/customer/access/logout", { method: "POST" });
      if (!response.ok) throw new Error(await responseMessage(response, "Could not sign out."));
      setAccount(null);
      setEmail("");
      setLinkSent(false);
      setMessage("You have signed out.");
    } catch (logoutError) {
      setError(logoutError instanceof Error ? logoutError.message : "Could not sign out.");
    }
  };

  const report = (text: string, isError = false) => {
    setMessage(isError ? "" : text);
    setError(isError ? text : "");
  };

  if (loading) {
    return <main className="page-shell"><p className="panel" role="status">Loading your orders...</p></main>;
  }

  if (!account) {
    return (
      <main className="page-shell">
        <div className="page-intro">
          <p className="eyebrow">Customer account</p>
          <h2>View your orders</h2>
          <p>Enter the email address used when ordering. We’ll send a secure sign-in link if you need one; an active verified session can sign you in immediately.</p>
        </div>
        <section className="panel customer-account-login">
          <form
            className="customer-workflow-form"
            onSubmit={(event) => void requestAccess(event)}
          >
            <label htmlFor="customer-login-email">Email address</label>
            <input
              id="customer-login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setLinkSent(false);
                setError("");
                setMessage("");
              }}
              required
            />
            <p className="customer-account-login__hint">
              No password needed. If a link is sent, open it once and your orders will load automatically.
            </p>
            {error && <p className="admin-error" role="alert">{error}</p>}
            {message && <p className="admin-success" role="status">{message}</p>}
            <button className="primary-button" type="submit" disabled={sendingLink}>
              {sendingLink ? "Checking your account..." : linkSent ? "Request another link" : "Login"}
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="page-shell customer-account-page">
      <div className="page-intro">
        <p className="eyebrow">Customer account</p>
        <h2>Welcome, {account.customer.name}</h2>
        <p>{account.customer.email}</p>
        <button className="inline-link" type="button" onClick={() => void logout()}>Sign out</button>
      </div>
      {error && <p className="admin-error" role="alert">{error}</p>}
      {message && <p className="admin-success" role="status">{message}</p>}
      {!account.orders.length && <p className="panel">No orders are linked to this email address yet.</p>}
      {account.workflowSchemaReady !== true && <p className="panel" role="status">Your existing orders are available. Delivery confirmation and customer payments will be enabled after the system update is applied.</p>}
      <div className="customer-order-list">
        {account.orders.map((order) => (
          <CustomerOrderCard
            key={order.id}
            order={order}
            books={books}
            instructions={account.paymentInstructions}
            workflowSchemaReady={account.workflowSchemaReady === true}
            refresh={refresh}
            report={report}
          />
        ))}
      </div>
    </main>
  );
}
