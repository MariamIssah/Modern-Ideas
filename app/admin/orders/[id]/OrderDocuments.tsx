"use client";

import { calculateOrderPaymentSummary, calculateOrderTotals } from "../../../lib/order-pricing";

type OrderDocumentData = {
  id: string;
  order_source: "customer" | "admin" | "legacy";
  customer_name: string;
  contact_person: string;
  customer_email: string;
  phone: string;
  school: string;
  location: string;
  notes: string;
  created_at: string;
  total_amount: number;
  amount_paid: number;
  pricing_status: "pending" | "confirmed";
  payments: Array<{
    id: string;
    amount: number;
    payment_method: "momo" | "bank" | "cash" | "legacy";
    reference: string;
    status: "pending" | "confirmed" | "rejected";
    created_at: string;
  }>;
  items: Array<{
    id: string;
    book_title: string;
    quantity: number;
    unit_price: number;
    discount_percent: number;
    line_total: number;
  }>;
};

function money(amount: number) {
  return `GHS ${Number(amount).toFixed(2)}`;
}

function CompanyDetails() {
  return (
    <header className="order-document-company">
      <div>
        <p className="eyebrow">Modern Ideas Enterprise</p>
        <p>Takoradi, Kwesimintsim, near Jemima Hospital</p>
        <p>Tel: 0256125886 / 0256125887 / 0246897911</p>
        <p>Email: modernideasenterprise@gmail.com</p>
      </div>
    </header>
  );
}

function PaymentDetails() {
  return (
    <section className="order-document-payment-details">
      <h2>Payment details</h2>
      <p>MoMo: 0247217105</p>
      <p>GT Bank — Modern Ideas Ent.: 3401001051278</p>
      <p>GCB Bank — Johnson Afuugu Azure: 4011011176610</p>
    </section>
  );
}

function Signatures() {
  return (
    <div className="order-document-signatures">
      <div><span>Customer signature</span><span>Date</span></div>
      <div><span>For Modern Ideas Enterprise</span><span>Date</span></div>
    </div>
  );
}

function printDocument(documentName: "invoice" | "receipt") {
  document.body.dataset.printDocument = documentName;
  window.print();
  window.setTimeout(() => {
    delete document.body.dataset.printDocument;
  }, 1000);
}

export function OrderDocuments({ order, backHref = "/admin" }: { order: OrderDocumentData; backHref?: string }) {
  const reference = order.id.slice(0, 8).toUpperCase();
  const date = new Date(order.created_at).toLocaleDateString();
  const confirmedPayments = order.payments.filter((payment) => payment.status === "confirmed");
  const paymentSummary = calculateOrderPaymentSummary(
    Number(order.total_amount),
    Number(order.amount_paid),
    order.payments
      .filter((payment) => payment.status === "pending")
      .map((payment) => Number(payment.amount)),
  );
  const subtotal = calculateOrderTotals(
    order.items.map((item) => ({
      quantity: Number(item.quantity),
      unitPrice: Number(item.unit_price),
    })),
    0,
  ).subtotal;
  const discountAmount = Math.max(0, subtotal - paymentSummary.total);

  return (
    <main className="page-shell admin-page order-documents-page">
      <div className="admin-document-toolbar">
        <a className="inline-link" href={backHref}>← Back</a>
        <div>
          <button className="primary-button" type="button" onClick={() => printDocument("invoice")}>Print / save invoice</button>
          <button className="inline-button" type="button" disabled={!confirmedPayments.length} onClick={() => printDocument("receipt")}>
            Print / save receipt
          </button>
        </div>
        {!confirmedPayments.length && <p>A receipt becomes available after a payment is confirmed.</p>}
      </div>

      <section className="order-print-document" id="invoice-document">
        <CompanyDetails />
        <h1>Invoice</h1>
        <div className="order-document-meta">
          <span>Order reference: {reference}</span>
          <span>Date: {date}</span>
          <span>Status: {order.pricing_status === "pending" ? "Price pending" : order.amount_paid >= order.total_amount ? "Paid" : "Payment due"}</span>
          <span>Order entered: {order.order_source === "admin" ? "By admin for customer" : order.order_source === "customer" ? "By customer online" : "Legacy"}</span>
        </div>
        <h2>Bill to</h2>
        <p>{order.customer_name}</p>
        {order.contact_person && <p>Contact person: {order.contact_person}</p>}
        {order.customer_email && <p>{order.customer_email}</p>}
        {order.phone && <p>{order.phone}</p>}
        {order.school && <p>School / organization: {order.school}</p>}
        {order.location && <p>{order.location}</p>}
        <table className="admin-table order-document-table">
          <thead><tr><th>Book</th><th>Quantity</th><th>Unit price</th><th>Discount</th><th>Line total</th></tr></thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id}>
                <td>{item.book_title}</td>
                <td>{item.quantity}</td>
                <td>{Number(item.unit_price) > 0 || order.pricing_status === "confirmed" ? money(item.unit_price) : "Price pending"}</td>
                <td>{item.discount_percent ? `${item.discount_percent}%` : "-"}</td>
                <td>{Number(item.line_total) > 0 || order.pricing_status === "confirmed" ? money(item.line_total) : "Price pending"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th colSpan={4}>Sub (before discount)</th><th>{money(subtotal)}</th></tr>
            <tr><th colSpan={4}>Discount applied ({Number(order.items[0]?.discount_percent ?? 0)}%)</th><th>-{money(discountAmount)}</th></tr>
            <tr><th colSpan={4}>Total</th><th>{order.pricing_status === "pending" ? "Price pending" : money(order.total_amount)}</th></tr>
          </tfoot>
        </table>
        <p>Amount paid and confirmed: {money(paymentSummary.paid)}</p>
        <p>Awaiting payment confirmation: {money(paymentSummary.pending)}</p>
        <p>Balance after pending payments: {money(paymentSummary.balance)}</p>
        {order.notes && <p>Order notes: {order.notes}</p>}
        <PaymentDetails />
        <Signatures />
      </section>

      {confirmedPayments.length > 0 && (
        <section className="order-print-document" id="receipt-document">
          <CompanyDetails />
          <h1>Payment receipts</h1>
          <div className="order-document-meta">
            <span>Order reference: {reference}</span>
            <span>Order date: {date}</span>
            <span>Order entered: {order.order_source === "admin" ? "By admin for customer" : order.order_source === "customer" ? "By customer online" : "Legacy"}</span>
          </div>
          <h2>Received from</h2>
          <p>{order.customer_name}</p>
          {order.contact_person && <p>Contact person: {order.contact_person}</p>}
          {order.customer_email && <p>{order.customer_email}</p>}
          {order.phone && <p>{order.phone}</p>}
          {order.school && <p>School / organization: {order.school}</p>}
          <table className="admin-table order-document-table">
            <thead><tr><th>Payment date</th><th>Method</th><th>Reference</th><th>Amount</th></tr></thead>
            <tbody>{confirmedPayments.map((payment) => (
              <tr key={payment.id}>
                <td>{new Date(payment.created_at).toLocaleDateString()}</td>
                <td>{payment.payment_method === "legacy" ? "Previously recorded" : payment.payment_method}</td>
                <td>{payment.reference || "-"}</td>
                <td>{money(Number(payment.amount))}</td>
              </tr>
            ))}</tbody>
          </table>
          <p>Payments received and confirmed: <strong>{money(paymentSummary.paid)}</strong></p>
          <p>Sub (before discount): {money(subtotal)}</p>
          <p>Discount applied ({Number(order.items[0]?.discount_percent ?? 0)}%): -{money(discountAmount)}</p>
          <p>Order total after discount: {money(paymentSummary.total)}</p>
          <p>Awaiting payment confirmation: {money(paymentSummary.pending)}</p>
          <p>Balance after pending payments: {money(paymentSummary.balance)}</p>
          <p>Thank you for your order.</p>
          <PaymentDetails />
          <Signatures />
        </section>
      )}
    </main>
  );
}
