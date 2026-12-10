"use client";

type ReturnDocumentData = {
  id: string;
  order_id: string;
  reason: string;
  status: "requested" | "received" | "rejected";
  credit_amount: number;
  created_at: string;
  customer_name: string;
  customer_email: string;
  items: Array<{
    id: string;
    book_title: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
};

function printReturnNote() {
  document.body.dataset.printDocument = "return";
  window.print();
  window.setTimeout(() => {
    delete document.body.dataset.printDocument;
  }, 1000);
}

export function ReturnDocument({ record, backHref }: { record: ReturnDocumentData; backHref: string }) {
  return (
    <main className="page-shell order-documents-page">
      <div className="admin-document-toolbar">
        <a className="inline-link" href={backHref}>← Back</a>
        <button className="primary-button" type="button" disabled={record.status !== "received"} onClick={printReturnNote}>
          Print / save return note
        </button>
        {record.status !== "received" && <p>A credit note is available after the returned books are confirmed.</p>}
      </div>
      <section className="order-print-document" id="return-document">
        <p className="eyebrow">Modern Ideas Enterprise</p>
        <h1>Return / credit note</h1>
        <div className="order-document-meta">
          <span>Return reference: {record.id.slice(0, 8).toUpperCase()}</span>
          <span>Order reference: {record.order_id.slice(0, 8).toUpperCase()}</span>
          <span>Date: {new Date(record.created_at).toLocaleDateString()}</span>
          <span>Status: {record.status}</span>
        </div>
        <h2>Customer</h2>
        <p>{record.customer_name}</p>
        <p>{record.customer_email}</p>
        <p>Reason: {record.reason}</p>
        <table className="admin-table order-document-table">
          <thead><tr><th>Book</th><th>Quantity</th><th>Unit price</th><th>Credit</th></tr></thead>
          <tbody>{record.items.map((item) => (
            <tr key={item.id}>
              <td>{item.book_title}</td>
              <td>{item.quantity}</td>
              <td>GHS {Number(item.unit_price).toFixed(2)}</td>
              <td>GHS {Number(item.line_total).toFixed(2)}</td>
            </tr>
          ))}</tbody>
          <tfoot><tr><th colSpan={3}>Credit note total</th><th>GHS {Number(record.credit_amount).toFixed(2)}</th></tr></tfoot>
        </table>
        <p>This credit note records the value of returned books. Any refund or account credit is handled separately.</p>
      </section>
    </main>
  );
}
