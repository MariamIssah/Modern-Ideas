"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { calculateOrderPaymentSummary, calculateOrderTotals, ORDER_DISCOUNT_RATES } from "../lib/order-pricing";

type Publication = {
  id: string;
  name: string;
};

type Book = {
  id: string;
  title: string;
  series: string;
  level: string;
  subject: string;
  price: number | null;
  image: string | null;
};

type AdminOrder = {
  id: string;
  customer_id: string | null;
  customer_email: string;
  customer_name: string;
  contact_person: string;
  school: string;
  phone: string;
  location: string;
  book_title: string;
  book_id: string | null;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  total_amount: number;
  amount_paid: number;
  customer_is_agent: boolean;
  notes: string;
  request_type: "catalogue" | "typed";
  order_source: "customer" | "admin" | "legacy";
  pricing_status: "pending" | "confirmed";
  supply_status: "yet_to_supply" | "supplied" | "cancelled";
  fulfillment_status: "new" | "confirmed" | "preparing" | "supplied" | "received" | "cancelled";
  delivery_issue_status: "none" | "open" | "resolved";
  delivery_issue_message: string;
  delivery_issue_reported_at: string | null;
  delivery_issue_resolved_at: string | null;
  receipt_confirmation_sent_at: string | null;
  customer_confirmed_at: string | null;
  created_at: string;
  items: Array<{
    id: string;
    book_title: string;
    quantity: number;
    unit_price: number;
    discount_percent: number;
    line_total: number;
  }>;
  payments: AdminPayment[];
  returns: AdminReturn[];
};

type AdminPayment = {
  id: string;
  amount: number;
  payment_method: "momo" | "bank" | "cash" | "legacy";
  reference: string;
  notes: string;
  status: "pending" | "confirmed" | "rejected";
  submitted_by: "customer" | "admin";
  created_at: string;
};

type AdminReturn = {
  id: string;
  reason: string;
  status: "requested" | "received" | "rejected";
  credit_amount: number;
  created_at: string;
  items: Array<{
    id: string;
    book_title: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
};

type AdminCustomer = {
  id: string;
  email: string | null;
  name: string;
  contact_person: string;
  phone: string;
  school: string;
  location: string;
  customer_type: "school" | "agent" | "individual";
  created_at: string;
};

type CustomerProfileDraft = {
  id: string;
  name: string;
  contact_person: string;
  email: string;
  phone: string;
  school: string;
  location: string;
  customer_type: AdminCustomer["customer_type"];
};

type StockMovement = {
  id: string;
  order_id: string | null;
  return_id: string | null;
  book_id: string | null;
  book_title: string;
  movement_type: "incoming" | "supplied" | "adjustment" | "returned";
  quantity: number;
  notes: string;
  created_at: string;
};

type StockBalance = {
  book_id: string;
  book_title: string;
  available_quantity: number;
};

type StockSummary = {
  total_available: number;
  total_incoming: number;
  total_supplied: number;
  total_returned: number;
  net_adjustments: number;
};

type AdminExpense = {
  id: string;
  description: string;
  category: string;
  amount: number;
  amount_paid: number;
  due_date: string | null;
  status: "paid" | "part_paid" | "unpaid";
  created_at: string;
};

type AdminCreditRequest = {
  id: string;
  order_id: string;
  customer_id: string;
  amount: number;
  notes: string;
  status: "requested" | "approved" | "rejected";
  reviewed_by: string;
  reviewed_at: string | null;
  created_at: string;
};

type AdminSupportTicket = {
  id: string;
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  status: "new" | "in_progress" | "resolved";
  created_at: string;
  updated_at: string;
};

type ItemizationLine = { bookId: string; quantity: number };

function getOrderTotals(
  items: AdminOrder["items"],
  discountPercent?: number,
  priceDraft: Record<string, string> = {},
) {
  return calculateOrderTotals(
    items.map((item) => ({
      quantity: Number(item.quantity),
      unitPrice: priceDraft[item.id] === undefined ? Number(item.unit_price) : Number(priceDraft[item.id]),
      discountPercent: Number(item.discount_percent),
    })),
    discountPercent,
  );
}

type OrderPaymentStatus = "paid" | "partially_paid" | "unpaid" | "pending_confirmation";

function getOrderPaymentStatus(order: AdminOrder): OrderPaymentStatus {
  const summary = calculateOrderPaymentSummary(
    Number(order.total_amount),
    Number(order.amount_paid),
    order.payments
      .filter((payment) => payment.status === "pending")
      .map((payment) => Number(payment.amount)),
  );
  if (summary.pending > 0) return "pending_confirmation";
  if (summary.balance <= 0) return "paid";
  return summary.paid > 0 ? "partially_paid" : "unpaid";
}

function getOrderPaymentStatusLabel(status: OrderPaymentStatus) {
  if (status === "pending_confirmation") return "Pending confirmation";
  if (status === "partially_paid") return "Partially paid";
  return status === "paid" ? "Paid" : "Unpaid";
}

function getFulfillmentStatusLabel(status: AdminOrder["fulfillment_status"]) {
  switch (status) {
    case "new": return "New order";
    case "confirmed": return "Order confirmed";
    case "preparing": return "Preparing";
    case "supplied": return "Supplied / dispatched";
    case "received": return "Receipt confirmed";
    case "cancelled": return "Cancelled";
  }
}

function AdminBookEditor({
  book,
  publications,
  onSaved,
}: {
  book: Book;
  publications: Publication[];
  onSaved: (book: Book) => void;
}) {
  const [bookTitle, setBookTitle] = useState(book.title);
  const [series, setSeries] = useState(book.series);
  const [bookSubject, setBookSubject] = useState(book.subject);
  const [bookLevel, setBookLevel] = useState(book.level);
  const [price, setPrice] = useState(book.price === null ? "" : String(book.price));
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSaved(false);
    setSaving(true);

    try {
      let image = book.image;
      if (imageFile) {
        const uploadData = new FormData();
        uploadData.set("image", imageFile);
        const uploadResponse = await fetch("/api/admin/upload", { method: "POST", body: uploadData });
        if (!uploadResponse.ok) throw new Error(await readError(uploadResponse));
        const uploaded = (await uploadResponse.json()) as { image: string };
        image = uploaded.image;
      }

      const response = await fetch("/api/admin/books", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: book.id,
          title: bookTitle,
          series,
          subject: bookSubject,
          level: bookLevel,
          price: price === "" ? null : Number(price),
          image,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));

      const result = (await response.json()) as { book: Book };
      setBookTitle(result.book.title);
      setSeries(result.book.series);
      setBookSubject(result.book.subject);
      setBookLevel(result.book.level);
      setPrice(result.book.price === null ? "" : String(result.book.price));
      setImageFile(null);
      if (imageInput.current) imageInput.current.value = "";
      onSaved(result.book);
      setSaved(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not update the book.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <details className="admin-book-editor">
      <summary>Edit book details</summary>
      <form className="admin-form admin-book-editor__form" onSubmit={handleSave}>
        <label>
          Book title
          <input value={bookTitle} maxLength={180} onChange={(event) => { setBookTitle(event.target.value); setSaved(false); }} required />
        </label>
        <label>
          Publication
          <select value={series} onChange={(event) => { setSeries(event.target.value); setSaved(false); }} required>
            {!publications.some((publication) => publication.name === series) && (
              <option value={series}>{series} (current)</option>
            )}
            {publications.map((publication) => (
              <option key={publication.id} value={publication.name}>{publication.name}</option>
            ))}
          </select>
        </label>
        <label>
          Subject
          <input value={bookSubject} maxLength={120} onChange={(event) => { setBookSubject(event.target.value); setSaved(false); }} required />
        </label>
        <label>
          Class or level
          <input value={bookLevel} maxLength={80} onChange={(event) => { setBookLevel(event.target.value); setSaved(false); }} required />
        </label>
        <label>
          Price in GHS (leave blank for price on request)
          <input
            type="number"
            min="0"
            step="0.01"
            placeholder="Price on request"
            value={price}
            onChange={(event) => { setPrice(event.target.value); setSaved(false); }}
          />
        </label>
        <label>
          Replace book cover (optional, JPG, PNG or WebP, max 5 MB)
          <input
            ref={imageInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => { setImageFile(event.target.files?.[0] ?? null); setSaved(false); }}
          />
        </label>
        <button className="primary-button" type="submit" disabled={saving}>
          {saving ? "Saving changes..." : "Save book changes"}
        </button>
        {saved && <span className="admin-price-editor__saved" role="status">Book details saved.</span>}
        {error && <span className="admin-price-editor__error" role="alert">{error}</span>}
      </form>
    </details>
  );
}

const levels = [
  "Creche",
  "Nursery 1",
  "Nursery 2",
  "KG 1",
  "KG 2",
  ...Array.from({ length: 9 }, (_, index) => `Basic ${index + 1}`),
  "Basic 7-9 (Combined)",
  "JHS 1",
  "JHS 2",
  "JHS 3",
  "SHS 1",
  "SHS 2",
  "SHS 3",
  "SHS (combined)",
  "Other",
];

async function readError(response: Response) {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : "The request could not be completed.";
  } catch {
    return "The request could not be completed.";
  }
}

export function AdminDashboard() {
  const [configured, setConfigured] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [password, setPassword] = useState("");
  const [publications, setPublications] = useState<Publication[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [publicationName, setPublicationName] = useState("");
  const [selectedPublication, setSelectedPublication] = useState("");
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [level, setLevel] = useState("Basic 1");
  const [customLevel, setCustomLevel] = useState("");
  const [price, setPrice] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [savingPublication, setSavingPublication] = useState(false);
  const [savingBook, setSavingBook] = useState(false);
  const [savingStockPublication, setSavingStockPublication] = useState("");
  const [activeSection, setActiveSection] = useState<"dashboard" | "catalogue" | "orders" | "customers" | "debt" | "stock" | "expenses" | "support">("dashboard");
  const [ordersView, setOrdersView] = useState<"all" | "customer" | "manual" | "returns">("all");
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [customers, setCustomers] = useState<AdminCustomer[]>([]);
  const [customerDataLoaded, setCustomerDataLoaded] = useState(false);
  const [customerDataError, setCustomerDataError] = useState("");
  const [customerDirectoryReady, setCustomerDirectoryReady] = useState(false);
  const [customerDirectoryWarning, setCustomerDirectoryWarning] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [customerListOpen, setCustomerListOpen] = useState(false);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerOrderSearch, setCustomerOrderSearch] = useState("");
  const [customerOrderType, setCustomerOrderType] = useState<"all" | "customer" | "admin" | "quote">("all");
  const [customerPaymentStatus, setCustomerPaymentStatus] = useState<"all" | OrderPaymentStatus>("all");
  const [customerSort, setCustomerSort] = useState<"name" | "sales" | "balance">("name");
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerContactPerson, setNewCustomerContactPerson] = useState("");
  const [newCustomerEmail, setNewCustomerEmail] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [newCustomerSchool, setNewCustomerSchool] = useState("");
  const [newCustomerLocation, setNewCustomerLocation] = useState("");
  const [newCustomerType, setNewCustomerType] = useState<"school" | "agent" | "individual">("individual");
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [customerEditDraft, setCustomerEditDraft] = useState<CustomerProfileDraft | null>(null);
  const [savingCustomerUpdate, setSavingCustomerUpdate] = useState(false);
  const [orderCustomerId, setOrderCustomerId] = useState("");
  const [stock, setStock] = useState<StockMovement[]>([]);
  const [stockBalances, setStockBalances] = useState<StockBalance[]>([]);
  const [stockSummary, setStockSummary] = useState<StockSummary>({
    total_available: 0,
    total_incoming: 0,
    total_supplied: 0,
    total_returned: 0,
    net_adjustments: 0,
  });
  const [stockDataLoaded, setStockDataLoaded] = useState(false);
  const [stockLoadError, setStockLoadError] = useState("");
  const [stockCountDrafts, setStockCountDrafts] = useState<Record<string, string>>({});
  const [stockPublication, setStockPublication] = useState("");
  const [stockEntryQuantities, setStockEntryQuantities] = useState<Record<string, string>>({});
  const [expenses, setExpenses] = useState<AdminExpense[]>([]);
  const [orderCustomer, setOrderCustomer] = useState("");
  const [orderContactPerson, setOrderContactPerson] = useState("");
  const [orderCustomerEmail, setOrderCustomerEmail] = useState("");
  const [orderPhone, setOrderPhone] = useState("");
  const [orderSchool, setOrderSchool] = useState("");
  const [orderLocation, setOrderLocation] = useState("");
  const [manualOrderItems, setManualOrderItems] = useState<Array<{ bookId: string; quantity: number }>>([{ bookId: "", quantity: 1 }]);
  const [orderPaid, setOrderPaid] = useState("0");
  const [orderPaymentMethod, setOrderPaymentMethod] = useState<"momo" | "bank" | "cash">("cash");
  const [manualOrderDiscount, setManualOrderDiscount] = useState(0);
  const [orderNotes, setOrderNotes] = useState("");
  const [pricingDrafts, setPricingDrafts] = useState<Record<string, Record<string, string>>>({});
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, Record<string, string>>>({});
  const [pricingDiscounts, setPricingDiscounts] = useState<Record<string, number>>({});
  const [agentFlags, setAgentFlags] = useState<Record<string, boolean>>({});
  const [applyingDiscountOrderId, setApplyingDiscountOrderId] = useState("");
  const [itemizingOrderId, setItemizingOrderId] = useState("");
  const [itemizationLines, setItemizationLines] = useState<ItemizationLine[]>([{ bookId: "", quantity: 1 }]);
  const [stockMovementType, setStockMovementType] = useState<"incoming" | "adjustment">("incoming");
  const [stockNotes, setStockNotes] = useState("");
  const [expenseDescription, setExpenseDescription] = useState("");
  const [expenseCategory, setExpenseCategory] = useState("General");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expensePaid, setExpensePaid] = useState("0");
  const [expensePaymentDrafts, setExpensePaymentDrafts] = useState<Record<string, string>>({});
  const [savingExpenseId, setSavingExpenseId] = useState("");
  const [supportTickets, setSupportTickets] = useState<AdminSupportTicket[]>([]);
  const [loadingSupportTickets, setLoadingSupportTickets] = useState(false);
  const [creditRequests, setCreditRequests] = useState<AdminCreditRequest[]>([]);
  const [workflowSchemaReady, setWorkflowSchemaReady] = useState(false);
  const [debtData, setDebtData] = useState<{
    customers: Array<{ id: string; name: string; email: string | null; phone: string }>;
    debts: Array<Record<string, unknown>>;
    repayments: Array<Record<string, unknown>>;
    allocations: Array<Record<string, unknown>>;
    totalOutstanding: number;
  }>({ customers: [], debts: [], repayments: [], allocations: [], totalOutstanding: 0 });
  const [debtDataLoaded, setDebtDataLoaded] = useState(false);
  const [debtCustomerId, setDebtCustomerId] = useState("");
  const [repaymentAmount, setRepaymentAmount] = useState("");
  const [repaymentMethod, setRepaymentMethod] = useState<"cash" | "momo" | "bank_transfer" | "credit_adjustment">("cash");
  const [repaymentReference, setRepaymentReference] = useState("");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<Array<Record<string, unknown>> | null>(null);
  const [importBatchId, setImportBatchId] = useState("");
  const [debtOriginYear, setDebtOriginYear] = useState("2026");
  const [debtInvoiceNumber, setDebtInvoiceNumber] = useState("");
  const [debtSource, setDebtSource] = useState("Historical debt");
  const [debtOriginalAmount, setDebtOriginalAmount] = useState("");
  const [debtDate, setDebtDate] = useState("");
  const [debtNotes, setDebtNotes] = useState("");
  const [repaymentNotes, setRepaymentNotes] = useState("");
  const [savingDebt, setSavingDebt] = useState(false);
  const manualOrderTotals = calculateOrderTotals(
    manualOrderItems.map((item) => ({
      quantity: item.quantity,
      unitPrice: Number(books.find((book) => book.id === item.bookId)?.price ?? 0),
    })),
    manualOrderDiscount,
  );
  const selectedOrderCustomer = customers.find((customer) => customer.id === orderCustomerId);
  const stockQuantities = new Map(stockBalances.map((balance) => [balance.book_id, Number(balance.available_quantity)]));
  const stockByPublication = Array.from(new Set(books.map((book) => book.series)))
    .sort((a, b) => a.localeCompare(b))
    .map((publication) => {
      const publicationBooks = books
        .filter((book) => book.series === publication)
        .sort((a, b) => a.title.localeCompare(b.title));
      return {
        publication,
        books: publicationBooks,
        total: publicationBooks.reduce((sum, book) => sum + (stockQuantities.get(book.id) ?? 0), 0),
      };
    });
  const stockMovementsByPublication = new Map<string, Array<{ movement: StockMovement; book: Book | undefined }>>();
  stock.forEach((movement) => {
    const book = books.find((candidate) => candidate.id === movement.book_id);
    const publication = book?.series || "Unassigned publication";
    const publicationMovements = stockMovementsByPublication.get(publication) ?? [];
    publicationMovements.push({ movement, book });
    stockMovementsByPublication.set(publication, publicationMovements);
  });
  const sortedStockMovementsByPublication = Array.from(stockMovementsByPublication.entries())
    .sort(([publicationA], [publicationB]) => publicationA.localeCompare(publicationB));
  const stockPublicationBooks = books
    .filter((book) => book.series === stockPublication)
    .sort((a, b) => a.level.localeCompare(b.level) || a.title.localeCompare(b.title));
  const stockEntryLines = stockPublicationBooks.flatMap((book) => {
    const rawQuantity = stockEntryQuantities[book.id] ?? "";
    if (!rawQuantity.trim()) return [];
    const quantity = Number(rawQuantity);
    return Number.isInteger(quantity) && quantity !== 0 ? [{ book, quantity }] : [];
  });
  const stockEntryTotal = stockEntryLines.reduce((total, item) => total + item.quantity, 0);
  const stockEntryHasInvalidQuantity = stockPublicationBooks.some((book) => {
    const rawQuantity = stockEntryQuantities[book.id] ?? "";
    if (!rawQuantity.trim()) return false;
    const quantity = Number(rawQuantity);
    return !Number.isInteger(quantity)
      || Math.abs(quantity) > 100000
      || (stockMovementType === "incoming" && quantity < 1)
      || (stockMovementType === "adjustment" && quantity === 0);
  });

  const loadCatalogue = useCallback(async () => {
    setStockDataLoaded(false);
    setCustomerDataLoaded(false);
    setCustomerDataError("");
    const [publicationResult, bookResult, operationsResult, customersResult] = await Promise.allSettled([
      fetch("/api/admin/publications"),
      fetch("/api/admin/books"),
      fetch("/api/admin/operations"),
      fetch("/api/admin/customers"),
    ]);

    if (bookResult.status === "rejected") {
      const detail = bookResult.reason instanceof Error ? bookResult.reason.message : "The book list could not be reached.";
      setStockLoadError(detail);
      setCustomerDataLoaded(true);
      setCustomerDataError("Customer profiles could not be loaded because admin data is unavailable.");
      throw new Error(detail);
    }
    const bookResponse = bookResult.value;
    if (!bookResponse.ok) {
      const detail = await readError(bookResponse);
      setStockLoadError(detail);
      setCustomerDataLoaded(true);
      setCustomerDataError("Customer profiles could not be loaded because admin data is unavailable.");
      throw new Error(detail);
    }
    const bookData = (await bookResponse.json()) as { books: Book[] };
    const loadWarnings: string[] = [];
    let loadedPublications: Publication[] = [];
    if (publicationResult.status === "fulfilled" && publicationResult.value.ok) {
      const publicationData = (await publicationResult.value.json()) as { publications: Publication[] };
      loadedPublications = publicationData.publications;
    } else {
      const detail = publicationResult.status === "rejected"
        ? publicationResult.reason instanceof Error ? publicationResult.reason.message : "The publication list could not be reached."
        : await readError(publicationResult.value);
      loadWarnings.push(`Publication list could not be loaded: ${detail}`);
    }
    const publicationsByName = new Map(loadedPublications.map((publication) => [publication.name, publication]));
    for (const book of bookData.books) {
      if (!publicationsByName.has(book.series)) {
        publicationsByName.set(book.series, { id: `catalog-${book.series}`, name: book.series });
      }
    }
    const availablePublications = [...publicationsByName.values()].sort((a, b) => a.name.localeCompare(b.name));
    setPublications(availablePublications);
    setBooks(bookData.books);
    setStockPublication((current) => current || bookData.books[0]?.series || availablePublications[0]?.name || "");
    setSelectedPublication((current) => current || availablePublications[0]?.name || "");

    if (operationsResult.status === "fulfilled" && operationsResult.value.ok) {
      const operationsData = (await operationsResult.value.json()) as {
        orders: AdminOrder[];
        stock: StockMovement[];
        stockBalances: StockBalance[];
        stockSummary: StockSummary;
        expenses: AdminExpense[];
        creditRequests: AdminCreditRequest[];
        workflowSchemaReady?: boolean;
      };
      setOrders(operationsData.orders);
      setStock(operationsData.stock);
      setStockBalances(operationsData.stockBalances);
      setStockSummary(operationsData.stockSummary);
      setStockCountDrafts({});
      setExpenses(operationsData.expenses);
      setCreditRequests(operationsData.creditRequests);
      setWorkflowSchemaReady(operationsData.workflowSchemaReady === true);
      setStockDataLoaded(true);
      setStockLoadError("");
    } else {
      const detail = operationsResult.status === "rejected"
        ? operationsResult.reason instanceof Error ? operationsResult.reason.message : "Inventory data could not be reached."
        : await readError(operationsResult.value);
      setStockDataLoaded(false);
      setStockLoadError(detail);
      loadWarnings.push(`Inventory and order data could not be loaded: ${detail}`);
    }

    if (customersResult.status === "fulfilled" && customersResult.value.ok) {
      const customersData = (await customersResult.value.json()) as {
        customers: AdminCustomer[];
        directorySchemaReady?: boolean;
        directoryWarning?: string;
      };
      setCustomers(customersData.customers);
      setCustomerDataLoaded(true);
      setCustomerDataError("");
      setCustomerDirectoryReady(customersData.directorySchemaReady === true);
      setCustomerDirectoryWarning(customersData.directoryWarning ?? "");
    } else {
      const detail = customersResult.status === "rejected"
        ? customersResult.reason instanceof Error ? customersResult.reason.message : "Customer data could not be reached."
        : await readError(customersResult.value);
      setCustomerDataLoaded(true);
      setCustomerDataError(detail);
      loadWarnings.push(`Customer data could not be loaded: ${detail}`);
    }

    setError(loadWarnings.join(" "));
  }, []);

  const retryLoadCatalogue = async () => {
    setError("");
    try {
      await loadCatalogue();
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not reload catalogue and stock data.");
    }
  };

  useEffect(() => {
    const checkSession = async () => {
      try {
        const response = await fetch("/api/admin/session", { cache: "no-store" });
        if (!response.ok) throw new Error(await readError(response));
        const data = (await response.json()) as { configured: boolean; authenticated: boolean };
        setConfigured(data.configured);
        setAuthenticated(data.authenticated);
        if (data.authenticated) await loadCatalogue();
      } catch (sessionError) {
        setError(sessionError instanceof Error ? sessionError.message : "Could not check admin sign-in.");
      } finally {
        setCheckingSession(false);
      }
    };
    void checkSession();
  }, [loadCatalogue]);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    try {
      const response = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) throw new Error(await readError(response));

      setAuthenticated(true);
      setPassword("");
      await loadCatalogue();
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load catalogue.");
    }
  };

  const handleAddPublication = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setSavingPublication(true);

    try {
      const response = await fetch("/api/admin/publications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: publicationName }),
      });
      if (!response.ok) throw new Error(await readError(response));

      const data = (await response.json()) as { publication: Publication };
      setPublications((current) => [...current, data.publication].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedPublication(data.publication.name);
      setPublicationName("");
      setMessage(`Publication "${data.publication.name}" added.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not add publication.");
    } finally {
      setSavingPublication(false);
    }
  };

  const handleAddBook = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setSavingBook(true);
    try {
      let image: string | null = null;
      if (imageFile) {
        const uploadData = new FormData();
        uploadData.set("image", imageFile);
        const uploadResponse = await fetch("/api/admin/upload", { method: "POST", body: uploadData });
        if (!uploadResponse.ok) throw new Error(await readError(uploadResponse));
        const uploaded = (await uploadResponse.json()) as { image: string };
        image = uploaded.image;
      }

      const bookResponse = await fetch("/api/admin/books", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          series: selectedPublication,
          level: level === "Other" ? customLevel : level,
          subject,
          price: price === "" ? null : Number(price),
          image,
        }),
      });
      if (!bookResponse.ok) throw new Error(await readError(bookResponse));

      const data = (await bookResponse.json()) as { book: Book };
      setBooks((current) => [data.book, ...current]);
      setTitle("");
      setSubject("");
      setLevel("Basic 1");
      setCustomLevel("");
      setPrice("");
      setImageFile(null);
      event.currentTarget.reset();
      setMessage(`Book "${data.book.title}" added to the catalogue.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not add book.");
    } finally {
      setSavingBook(false);
    }
  };

  const handleAddOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!manualOrderItems.length || manualOrderItems.some((item) => !books.some((book) => book.id === item.bookId))) {
      setError("Select a book for every order line.");
      return;
    }
    try {
      const response = await fetch("/api/admin/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "order",
          customer_id: orderCustomerId,
          customer_name: orderCustomer,
          contact_person: orderContactPerson,
          customer_email: orderCustomerEmail,
          school: orderSchool,
          phone: orderPhone,
          location: orderLocation,
          items: manualOrderItems,
          discount_percent: manualOrderDiscount,
          amount_paid: Number(orderPaid),
          payment_method: orderPaymentMethod,
          notes: orderNotes,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { record: AdminOrder; notificationWarning?: string | null };
      setOrders((current) => [data.record, ...current]);
      const customerId = data.record.customer_id;
      if (customerId) {
        setCustomers((current) => {
          const nextCustomer: AdminCustomer = {
            id: customerId,
            email: data.record.customer_email,
            name: data.record.customer_name,
            contact_person: data.record.contact_person,
            phone: data.record.phone,
            school: data.record.school,
            location: data.record.location,
            customer_type: data.record.customer_is_agent ? "agent" : "individual",
            created_at: data.record.created_at,
          };
          const existingIndex = current.findIndex((item) => item.id === customerId);
          if (existingIndex < 0) return [...current, nextCustomer].sort((a, b) => a.name.localeCompare(b.name));
          return current;
        });
      }
      setOrderCustomer("");
      setOrderContactPerson("");
      setOrderCustomerEmail("");
      setOrderCustomerId("");
      setOrderPhone("");
      setOrderSchool("");
      setOrderLocation("");
      setOrderNotes("");
      setOrderPaid("0");
      setOrderPaymentMethod("cash");
      setManualOrderDiscount(0);
      setManualOrderItems([{ bookId: "", quantity: 1 }]);
      if (data.notificationWarning) setError(data.notificationWarning);
      else setMessage("Order saved to the database.");
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Could not save order."); }
  };

  const handleAddCustomer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!customerDirectoryReady) {
      setError(customerDirectoryWarning || "Apply the customer directory migration before adding new directory entries.");
      return;
    }
    setSavingCustomer(true);
    try {
      const response = await fetch("/api/admin/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newCustomerName,
          contact_person: newCustomerContactPerson,
          email: newCustomerEmail,
          phone: newCustomerPhone,
          school: newCustomerSchool,
          location: newCustomerLocation,
          customer_type: newCustomerType,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { customer: AdminCustomer };
      setCustomers((current) => [...current.filter((customer) => customer.id !== data.customer.id), data.customer]
        .sort((a, b) => a.name.localeCompare(b.name)));
      setNewCustomerName("");
      setNewCustomerContactPerson("");
      setNewCustomerEmail("");
      setNewCustomerPhone("");
      setNewCustomerSchool("");
      setNewCustomerLocation("");
      setNewCustomerType("individual");
      setMessage(`${data.customer.name} added to the customer directory.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not add customer.");
    } finally {
      setSavingCustomer(false);
    }
  };

  const startCustomerEdit = (customer: AdminCustomer) => {
    setCustomerEditDraft({
      id: customer.id,
      name: customer.name,
      contact_person: customer.contact_person,
      email: customer.email ?? "",
      phone: customer.phone,
      school: customer.school,
      location: customer.location,
      customer_type: customer.customer_type,
    });
  };

  const handleUpdateCustomer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!customerEditDraft) return;
    setError("");
    setMessage("");
    if (!customerDirectoryReady) {
      setError(customerDirectoryWarning || "Apply the customer directory migration before editing customer details.");
      return;
    }

    setSavingCustomerUpdate(true);
    try {
      const response = await fetch("/api/admin/customers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(customerEditDraft),
      });
      if (!response.ok) throw new Error(await readError(response));

      const data = (await response.json()) as { customer: AdminCustomer };
      setCustomers((current) => current
        .map((customer) => customer.id === data.customer.id ? data.customer : customer)
        .sort((a, b) => a.name.localeCompare(b.name)));
      if (orderCustomerId === data.customer.id) {
        setOrderCustomer(data.customer.name);
        setOrderContactPerson(data.customer.contact_person);
        setOrderCustomerEmail(data.customer.email ?? "");
        setOrderPhone(data.customer.phone);
        setOrderSchool(data.customer.school);
        setOrderLocation(data.customer.location);
      }
      setCustomerEditDraft(null);
      setMessage(`${data.customer.name} details updated.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not update customer details.");
    } finally {
      setSavingCustomerUpdate(false);
    }
  };

  const updateOrder = async (id: string, changes: Partial<AdminOrder>) => {
    setError("");
    try {
      const response = await fetch("/api/admin/operations", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "order", id, ...changes }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as {
        record: AdminOrder;
        notificationWarning: string | null;
        stockBalances?: StockBalance[];
        stockSummary?: StockSummary;
      };
      setOrders((current) => current.map((order) => order.id === id ? data.record : order));
      if (data.stockBalances) {
        setStockBalances(data.stockBalances);
        setStockDataLoaded(true);
        setStockCountDrafts({});
      }
      if (data.stockSummary) setStockSummary(data.stockSummary);
      if (data.notificationWarning) setError(data.notificationWarning);
      else if (changes.supply_status === "supplied") setMessage("Order marked supplied. Customer must confirm receipt before online payment is enabled.");
      else if (changes.fulfillment_status) setMessage(`Order status updated to ${getFulfillmentStatusLabel(changes.fulfillment_status)}.`);
      else if (changes.delivery_issue_status === "resolved") setMessage("Delivery issue resolved. The customer can now confirm receipt.");
    } catch (updateError) { setError(updateError instanceof Error ? updateError.message : "Could not update order."); }
  };

  const reviewCreditRequest = async (creditRequest: AdminCreditRequest, status: "approved" | "rejected") => {
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/credits", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: creditRequest.id, status }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { creditRequest: AdminCreditRequest };
      setCreditRequests((current) => current.map((request) => request.id === data.creditRequest.id ? data.creditRequest : request));
      setMessage(status === "approved"
        ? `Pay-later credit approved for GHS ${Number(creditRequest.amount).toFixed(2)}. The order remains unpaid.`
        : "Pay-later credit request rejected. The order remains unpaid.");
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : "Could not review the credit request.");
    }
  };

  const resendOrderConfirmation = async (id: string) => {
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/operations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "resend-confirmation", id }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { record: AdminOrder; notificationWarning: string | null };
      setOrders((current) => current.map((order) => order.id === id ? data.record : order));
      if (data.notificationWarning) setError(data.notificationWarning);
      else setMessage("Receipt confirmation email sent again.");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Could not send confirmation email.");
    }
  };

  const reviewOrderPayment = async (id: string, status: "confirmed" | "rejected") => {
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/operations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "payment", id, status }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { record: AdminOrder; notificationWarning: string | null };
      setOrders((current) => current.map((order) => order.id === data.record.id ? data.record : order));
      if (data.notificationWarning) setError(data.notificationWarning);
      else setMessage(status === "confirmed" ? "Payment confirmed and receipt emailed to the customer." : "Payment marked as rejected.");
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : "Could not review payment.");
    }
  };

  const reviewReturn = async (id: string, status: "received" | "rejected") => {
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/operations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "return", id, status }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as {
        record: AdminOrder;
        stockBalances?: StockBalance[];
        stockSummary?: StockSummary;
        notificationWarning?: string | null;
      };
      setOrders((current) => current.map((order) => order.id === data.record.id ? data.record : order));
      if (data.stockBalances) {
        setStockBalances(data.stockBalances);
        setStockDataLoaded(true);
        setStockCountDrafts({});
      }
      if (data.stockSummary) setStockSummary(data.stockSummary);
      if (data.notificationWarning) setError(data.notificationWarning);
      else setMessage(status === "received" ? "Returned books confirmed and added to stock. The credit note is available to both parties." : "Return request rejected.");
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : "Could not review return.");
    }
  };

  const confirmOrderPrices = async (order: AdminOrder) => {
    setError("");
    setMessage("");
    const draft = pricingDrafts[order.id] ?? {};
    const discountPercent = pricingDiscounts[order.id] ?? Number(order.items[0]?.discount_percent ?? 0);
    if (order.items.some((item) => draft[item.id] === undefined
      ? Number(item.unit_price) <= 0
      : !draft[item.id].trim())) {
      setError("Enter a unit price for every book before confirming prices.");
      return;
    }
    const items = order.items.map((item) => ({
      id: item.id,
      unit_price: draft[item.id] === undefined ? Number(item.unit_price) : Number(draft[item.id]),
    }));
    if (items.some((item) => !Number.isFinite(item.unit_price) || item.unit_price < 0)) {
      setError("Enter a valid price for every book.");
      return;
    }

    try {
      const response = await fetch("/api/admin/operations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "order-pricing",
          id: order.id,
          discount_percent: discountPercent,
          customer_is_agent: agentFlags[order.id] ?? order.customer_is_agent,
          items,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as {
        record: AdminOrder;
        notificationWarning: string | null;
        notificationSent: boolean;
      };
      setOrders((current) => current.map((item) => item.id === order.id ? data.record : item));
      setPricingDrafts((current) => {
        const next = { ...current };
        delete next[order.id];
        return next;
      });
      if (data.notificationWarning) setError(data.notificationWarning);
      else setMessage(data.notificationSent
        ? "Prices and discount confirmed. The customer was notified by email."
        : "Order prices confirmed. The customer can view the total and submit payment.");
    } catch (priceError) {
      setError(priceError instanceof Error ? priceError.message : "Could not confirm order prices.");
    }
  };

  const saveOrderQuantities = async (order: AdminOrder) => {
    setError("");
    setMessage("");
    const draft = quantityDrafts[order.id] ?? {};
    const priceDraft = pricingDrafts[order.id] ?? {};
    const items = order.items.map((item) => {
      const enteredPrice = priceDraft[item.id];
      return {
        id: item.id,
        quantity: draft[item.id] === undefined ? Number(item.quantity) : Number(draft[item.id]),
        ...(enteredPrice !== undefined && enteredPrice.trim()
          ? { unit_price: Number(enteredPrice) }
          : {}),
      };
    });
    if (items.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000)) {
      setError("Enter a quantity from 1 to 1,000 for every book.");
      return;
    }
    if (items.some((item) => item.unit_price !== undefined && (!Number.isFinite(item.unit_price) || item.unit_price < 0))) {
      setError("Enter a valid unit price for every book you have edited.");
      return;
    }
    try {
      const response = await fetch("/api/admin/operations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "order-quantities", id: order.id, items }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { record: AdminOrder; notificationWarning: string | null };
      setOrders((current) => current.map((item) => item.id === order.id ? data.record : item));
      setQuantityDrafts((current) => ({ ...current, [order.id]: {} }));
      setPricingDrafts((current) => ({ ...current, [order.id]: {} }));
      if (data.notificationWarning) setError(data.notificationWarning);
      else setMessage("Customer order quantities updated.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not update order quantities.");
    }
  };

  const applyOrderDiscount = async (order: AdminOrder) => {
    setError("");
    setMessage("");
    setApplyingDiscountOrderId(order.id);
    try {
      const response = await fetch("/api/admin/operations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "order-discount",
          id: order.id,
          discount_percent: pricingDiscounts[order.id] ?? Number(order.items[0]?.discount_percent ?? 0),
          customer_is_agent: agentFlags[order.id] ?? order.customer_is_agent,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as {
        record: AdminOrder;
        notificationWarning: string | null;
        notificationSent: boolean;
      };
      setOrders((current) => current.map((item) => item.id === order.id ? data.record : item));
      if (data.notificationWarning) setError(data.notificationWarning);
      else setMessage(data.notificationSent
        ? "Order discount applied and the customer was notified."
        : "Order pricing updated.");
    } catch (discountError) {
      setError(discountError instanceof Error ? discountError.message : "Could not apply the order discount.");
    } finally {
      setApplyingDiscountOrderId("");
    }
  };

  const startItemizingRequest = (orderId: string) => {
    setItemizingOrderId(orderId);
    setItemizationLines([{ bookId: "", quantity: 1 }]);
  };

  const saveRequestItemization = async (event: FormEvent<HTMLFormElement>, orderId: string) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!itemizationLines.length || itemizationLines.some((line) => !line.bookId)) {
      setError("Choose a book for every request line.");
      return;
    }

    try {
      const response = await fetch("/api/admin/operations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "itemize-request", id: orderId, items: itemizationLines }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { record: AdminOrder };
      setOrders((current) => current.map((order) => order.id === orderId ? data.record : order));
      setItemizingOrderId("");
      setMessage("Request itemized. Review and confirm each price before payment or supply.");
    } catch (itemizeError) {
      setError(itemizeError instanceof Error ? itemizeError.message : "Could not itemize this request.");
    }
  };

  const refreshOrders = async () => {
    setError("");
    try {
      const response = await fetch("/api/admin/operations", { cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { orders: AdminOrder[]; workflowSchemaReady?: boolean };
      setOrders(data.orders);
      setWorkflowSchemaReady(data.workflowSchemaReady === true);
      const fullData = data as { orders: AdminOrder[]; creditRequests?: AdminCreditRequest[] };
      if (fullData.creditRequests) setCreditRequests(fullData.creditRequests);
      setMessage("Orders refreshed.");
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : "Could not refresh orders.");
    }
  };

  const loadDebtData = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/admin/customer-debt", { cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as typeof debtData;
      setDebtData(data);
      setDebtDataLoaded(true);
    } catch (loadError) {
      setDebtDataLoaded(false);
      setError(loadError instanceof Error ? loadError.message : "Could not load customer debts.");
    }
  }, []);

  const handleAddDebt = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setSavingDebt(true);
    try {
      const response = await fetch("/api/admin/customer-debt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "debt",
          customerId: debtCustomerId,
          originYear: Number(debtOriginYear),
          invoiceNumber: debtInvoiceNumber,
          source: debtSource,
          originalAmount: Number(debtOriginalAmount),
          debtDate: debtDate || null,
          notes: debtNotes,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setDebtInvoiceNumber("");
      setDebtOriginalAmount("");
      setDebtDate("");
      setDebtNotes("");
      setDebtDataLoaded(false);
      await loadDebtData();
      setMessage("Historical debt added.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not add the debt.");
    } finally {
      setSavingDebt(false);
    }
  };

  const handleRecordRepayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setSavingDebt(true);
    try {
      const amount = Number(repaymentAmount);
      if (!debtCustomerId) throw new Error("Choose a customer.");
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("Enter a repayment amount greater than zero.");

      const allocations: Array<{ debtId: string; amount: number }> = [];
      let remaining = amount;
      for (const debt of debtData.debts
        .filter((item) => item.customer_id === debtCustomerId && (item.status === "unpaid" || item.status === "part_paid"))
        .sort((a, b) => Number(a.origin_year) - Number(b.origin_year))) {
        const balance = Number(debt.remaining_balance);
        if (remaining <= 0 || balance <= 0) continue;
        const allocation = Math.min(remaining, balance);
        allocations.push({ debtId: String(debt.id), amount: allocation });
        remaining = Math.round((remaining - allocation) * 100) / 100;
      }
      if (remaining > 0) throw new Error("The repayment exceeds the customer's outstanding balance.");

      const response = await fetch("/api/admin/customer-debt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "repayment",
          customerId: debtCustomerId,
          amount,
          paymentMethod: repaymentMethod,
          reference: repaymentReference,
          notes: repaymentNotes,
          allocations,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setRepaymentAmount("");
      setRepaymentReference("");
      setRepaymentNotes("");
      setDebtDataLoaded(false);
      await loadDebtData();
      setMessage("Repayment recorded and allocated to oldest debts.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not record the repayment.");
    } finally {
      setSavingDebt(false);
    }
  };

  const handleImportPreview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!importFile) {
      setError("Choose a CSV or Excel file.");
      return;
    }
    setSavingDebt(true);
    try {
      const form = new FormData();
      form.set("file", importFile);
      const response = await fetch("/api/admin/customer-import", { method: "POST", body: form });
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json() as {
        batchId: string;
        preview: Array<Record<string, unknown>>;
        duplicateRows: number;
        totalRows: number;
      };
      setImportBatchId(data.batchId);
      setImportPreview(data.preview);
      setMessage(`${data.totalRows} rows loaded; ${data.duplicateRows} possible duplicate(s) require review.`);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Could not preview the import.");
    } finally {
      setSavingDebt(false);
    }
  };

  const handleImportCommit = async () => {
    setError("");
    setMessage("");
    if (!importBatchId || !importPreview) return;
    setSavingDebt(true);
    try {
      const approvedRowIds = importPreview
        .filter((row) => row.status !== "duplicate")
        .map((row) => String(row.id ?? ""));
      const response = await fetch("/api/admin/customer-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId: importBatchId, approvedRowIds }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json() as { importedRows: number };
      setImportPreview(null);
      setImportBatchId("");
      setImportFile(null);
      setDebtDataLoaded(false);
      await loadDebtData();
      setMessage(`${data.importedRows} customer row(s) imported.`);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Could not complete the import.");
    } finally {
      setSavingDebt(false);
    }
  };
  const refreshSupportTickets = async () => {
    setLoadingSupportTickets(true);
    setError("");
    try {
      const response = await fetch("/api/admin/support-tickets", { cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { tickets: AdminSupportTicket[] };
      setSupportTickets(data.tickets);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load support tickets.");
    } finally {
      setLoadingSupportTickets(false);
    }
  };

  const updateSupportTicketStatus = async (ticket: AdminSupportTicket, status: AdminSupportTicket["status"]) => {
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/support-tickets", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: ticket.id, status }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { ticket: AdminSupportTicket };
      setSupportTickets((current) => current.map((item) => item.id === data.ticket.id ? data.ticket : item));
      setMessage(`Ticket ${ticket.id.slice(0, 8).toUpperCase()} updated.`);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Could not update support ticket.");
    }
  };

  const handleAddStock = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(""); setMessage("");
    if (stockEntryHasInvalidQuantity) {
      setError("Enter a valid whole number for each quantity. Incoming stock must be positive; adjustments cannot be zero.");
      return;
    }
    if (!stockEntryLines.length) {
      setError("Enter a quantity for at least one class.");
      return;
    }
    try {
      const response = await fetch("/api/admin/operations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "stock",
          publication: stockPublication,
          movement_type: stockMovementType,
          items: stockEntryLines.map(({ book, quantity }) => ({ book_id: book.id, quantity })),
          notes: stockNotes,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as {
        records: StockMovement[];
        stockBalances: StockBalance[];
        stockSummary: StockSummary;
      };
      setStock((current) => [...data.records, ...current].slice(0, 200));
      setStockBalances(data.stockBalances);
      setStockSummary(data.stockSummary);
      setStockDataLoaded(true);
      setStockCountDrafts({});
      setStockEntryQuantities({});
      setStockNotes("");
      setMessage(
        stockMovementType === "incoming"
          ? `Recorded ${stockEntryTotal} incoming copies for ${stockPublication}.`
          : `Stock adjustment saved for ${stockEntryLines.length} book classes.`,
      );
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Could not record stock."); }
  };

  const handleSavePublicationCounts = async (publication: string, publicationBooks: Book[]) => {
    setError("");
    setMessage("");
    const items: Array<{ book_id: string; quantity: number }> = [];
    let totalQuantity = 0;
    for (const book of publicationBooks) {
      const currentQuantity = stockQuantities.get(book.id) ?? 0;
      const rawQuantity = stockCountDrafts[book.id] ?? String(Math.max(0, currentQuantity));
      const targetQuantity = Number(rawQuantity);
      if (!Number.isInteger(targetQuantity) || targetQuantity < 0 || targetQuantity > 100000) {
        setError(`Enter a whole-number physical count from 0 to 100,000 for ${book.title}.`);
        return;
      }
      totalQuantity += targetQuantity;
      const adjustment = targetQuantity - currentQuantity;
      if (Math.abs(adjustment) > 100000) {
        setError(`The difference for ${book.title} is too large for one adjustment. Use the incoming stock or adjustment form.`);
        return;
      }
      if (adjustment !== 0) items.push({ book_id: book.id, quantity: adjustment });
    }

    if (!items.length) {
      setMessage(`No stock counts changed for ${publication}.`);
      return;
    }
    if (items.length > 100) {
      setError("Save no more than 100 changed book classes at a time.");
      return;
    }

    setSavingStockPublication(publication);
    try {
      const response = await fetch("/api/admin/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "stock",
          publication,
          movement_type: "adjustment",
          items,
          notes: `Physical stock counts updated for ${publication}.`,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as {
        records: StockMovement[];
        stockBalances: StockBalance[];
        stockSummary: StockSummary;
      };
      setStock((current) => [...data.records, ...current].slice(0, 200));
      setStockBalances(data.stockBalances);
      setStockSummary(data.stockSummary);
      setStockDataLoaded(true);
      setStockCountDrafts({});
      setMessage(`Saved stock counts for ${publication}: ${totalQuantity.toLocaleString()} copies across ${publicationBooks.length} books.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not update publication stock counts.");
    } finally {
      setSavingStockPublication("");
    }
  };

  const handleAddExpense = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/operations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "expense", description: expenseDescription, category: expenseCategory, amount: Number(expenseAmount), amount_paid: Number(expensePaid), due_date: null }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { record: AdminExpense };
      setExpenses((current) => [data.record, ...current]); setExpenseDescription(""); setExpenseAmount(""); setExpensePaid("0");
      setMessage("Payment record saved.");
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Could not save payment record."); }
  };

  const handleExpensePayment = async (expense: AdminExpense) => {
    setError("");
    setMessage("");
    const rawAmountPaid = expensePaymentDrafts[expense.id] ?? String(expense.amount_paid);
    const amountPaid = Number(rawAmountPaid);
    if (!Number.isFinite(amountPaid) || amountPaid < 0 || amountPaid > Number(expense.amount)) {
      setError(`Enter an amount from GHS 0.00 to GHS ${Number(expense.amount).toFixed(2)}.`);
      return;
    }
    setSavingExpenseId(expense.id);
    try {
      const response = await fetch("/api/admin/operations", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "expense", id: expense.id, amount_paid: amountPaid }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { record: AdminExpense };
      setExpenses((current) => current.map((item) => item.id === expense.id ? data.record : item));
      setExpensePaymentDrafts((current) => ({ ...current, [expense.id]: String(data.record.amount_paid) }));
      setMessage("Paid amount saved.");
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Could not update payment.");
    } finally {
      setSavingExpenseId("");
    }
  };

  const handleLogout = async () => {
    setError("");
    try {
      const response = await fetch("/api/admin/session", { method: "DELETE" });
      if (!response.ok) throw new Error(await readError(response));
      setAuthenticated(false);
      setPublications([]);
      setBooks([]);
      setStockDataLoaded(false);
      setStockLoadError("");
      setStockBalances([]);
      setStockCountDrafts({});
      setCustomers([]);
      setCustomerDataLoaded(false);
      setCustomerDataError("");
      setOrders([]);
      setSelectedCustomerId("");
      setCustomerListOpen(false);
      setCustomerEditDraft(null);
    } catch (logoutError) {
      setError(logoutError instanceof Error ? logoutError.message : "Could not sign out.");
    }
  };

  const salesReceived = orders.reduce((sum, order) => sum + Number(order.amount_paid || 0), 0);
  const customerBalance = orders.reduce((sum, order) => sum + Math.max(0, Number(order.total_amount || 0) - Number(order.amount_paid || 0)), 0);
  const totalSales = orders
    .filter((order) => order.supply_status !== "cancelled")
    .reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
  const totalReturns = orders.reduce(
    (sum, order) => sum + order.returns
      .filter((record) => record.status === "received")
      .reduce((returnSum, record) => returnSum + Number(record.credit_amount || 0), 0),
    0,
  );
  const yetToSupply = orders.filter((order) => order.supply_status === "yet_to_supply").length;
  const receivedBalanceDue = orders
    .filter((order) => order.customer_confirmed_at && order.supply_status !== "cancelled")
    .reduce((sum, order) => sum + Math.max(0, Number(order.total_amount || 0) - Number(order.amount_paid || 0)), 0);
  const unpaidExpenses = expenses.reduce((sum, expense) => sum + Math.max(0, Number(expense.amount || 0) - Number(expense.amount_paid || 0)), 0);
  const selectedCustomer = customers.find((customer) => customer.id === selectedCustomerId);
  const selectedCustomerOrders = selectedCustomer
    ? orders.filter((order) => order.customer_id === selectedCustomer.id)
    : [];
  const selectedCustomerTotal = selectedCustomerOrders
    .filter((order) => order.supply_status !== "cancelled")
    .reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
  const customerOrderQuery = customerOrderSearch.trim().toLowerCase();
  const visibleCustomerOrders = selectedCustomerOrders.filter((order) => {
    const invoiceReference = order.id.slice(0, 8).toLowerCase();
    const matchesSearch = !customerOrderQuery
      || order.id.toLowerCase().includes(customerOrderQuery)
      || invoiceReference.includes(customerOrderQuery)
      || `inv-${invoiceReference}`.includes(customerOrderQuery);
    const matchesType = customerOrderType === "all"
      || (customerOrderType === "customer" && order.order_source !== "admin")
      || (customerOrderType === "admin" && order.order_source === "admin")
      || (customerOrderType === "quote" && order.request_type === "typed");
    const matchesPayment = customerPaymentStatus === "all"
      || getOrderPaymentStatus(order) === customerPaymentStatus;
    return matchesSearch && matchesType && matchesPayment;
  });
  const customerQuery = customerSearch.trim().toLowerCase();
  const filteredCustomers = customers.filter((customer) => [
    customer.name,
    customer.contact_person,
    customer.email ?? "",
    customer.phone,
    customer.school,
    customer.customer_type,
    customer.id,
    customer.id.slice(0, 8),
  ].some((value) => value.toLowerCase().includes(customerQuery)));
  const sortedCustomers = [...filteredCustomers].sort((a, b) => {
    const getCustomerSales = (customer: AdminCustomer) => orders
      .filter((order) => order.customer_id === customer.id && order.supply_status !== "cancelled")
      .reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
    const getCustomerBalance = (customer: AdminCustomer) => orders
      .filter((order) => order.customer_id === customer.id && order.supply_status !== "cancelled")
      .reduce((sum, order) => sum + Math.max(0, Number(order.total_amount || 0) - Number(order.amount_paid || 0)), 0);
    if (customerSort === "sales") return getCustomerSales(b) - getCustomerSales(a);
    if (customerSort === "balance") return getCustomerBalance(b) - getCustomerBalance(a);
    return a.name.localeCompare(b.name);
  });
  const visibleOrders = orders.filter((order) => (
    ordersView === "all"
    || (ordersView === "customer" && order.order_source !== "admin")
    || (ordersView === "manual" && order.order_source === "admin")
  ));
  const activityRecords = [
    ...orders.map((order) => ({
      id: `order-${order.id}`,
      type: "Order" as const,
      source: order.order_source === "admin" ? "Entered by admin" : order.order_source === "customer" ? "Placed online" : "Legacy order",
      details: `INV-${order.id.slice(0, 8).toUpperCase()} · ${order.customer_name} · ${order.phone || "No phone recorded"} · ${[order.school, order.location].filter(Boolean).join(" · ") || "No organization/location"} · ${order.items.map((item) => `${item.book_title} × ${item.quantity}`).join(", ") || order.book_title}`,
      amount: Number(order.total_amount),
      status: `${getFulfillmentStatusLabel(order.fulfillment_status)} · ${getOrderPaymentStatusLabel(getOrderPaymentStatus(order))}`,
      createdAt: order.created_at,
    })),
    ...expenses.map((expense) => ({
      id: `expense-${expense.id}`,
      type: "Expense" as const,
      source: "-",
      details: expense.description,
      amount: Number(expense.amount),
      status: expense.status.replaceAll("_", " "),
      createdAt: expense.created_at,
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const returnRequests = orders.flatMap((order) => order.returns.map((record) => ({
    ...record,
    customer_name: order.customer_name,
    customer_email: order.customer_email,
    order_id: order.id,
  })));

  if (checkingSession) {
    return <p className="admin-status">Checking admin access...</p>;
  }

  if (!configured) {
    return (
      <section className="panel admin-setup">
        <h3>Admin setup required</h3>
        <p>Configure Supabase and the admin environment values before using catalogue management.</p>
        <ul>
          <li>Apply all SQL files in <code>supabase/migrations</code> in filename order.</li>
          <li>Copy <code>.env.example</code> to <code>.env.local</code>, then replace all sample values with your private Supabase keys, a 16-character-or-longer admin password and a 32-character-or-longer random session secret.</li>
          <li>Restart the website after adding the environment values.</li>
        </ul>
      </section>
    );
  }

  if (!authenticated) {
    return (
      <section className="panel admin-login">
        <h3>Admin sign-in</h3>
        <p>Sign in to add publications, books and cover images to the catalogue.</p>
        <form className="admin-form" onSubmit={handleLogin}>
          <label>
            Admin password
            <input
              type="password"
              autoComplete="current-password"
              minLength={16}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {error && <p className="admin-error" role="alert">{error}</p>}
          <button className="primary-button" type="submit">Sign in</button>
        </form>
      </section>
    );
  }

  return (
    <div className="admin-dashboard admin-system">
      <div className="admin-dashboard__heading">
        <div>
          <p className="mini-label">Private management system</p>
          <h3>Modern Ideas Operations</h3>
        </div>
        <button className="ghost-btn" type="button" onClick={handleLogout}>Sign out</button>
      </div>

      <nav className="admin-tabs" aria-label="Administration sections">
        {([["dashboard", "Dashboard"], ["catalogue", "Catalogue"], ["orders", "Orders"], ["customers", "Customers"], ["debt", "Debts"], ["stock", "Stock"], ["expenses", "Money"], ["support", "Support"]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={activeSection === id ? "active" : ""}
            onClick={() => {
              setActiveSection(id);
              if (id === "support") void refreshSupportTickets();
              if (id === "debt" && !debtDataLoaded) void loadDebtData();
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      {message && <p className="admin-success" role="status">{message}</p>}
      {error && <p className="admin-error" role="alert">{error}</p>}

      {activeSection === "dashboard" && (
        <>
          <section className="admin-stats">
            <article><span>Total sales</span><strong>GHS {totalSales.toFixed(2)}</strong></article>
            <article><span>Total returns</span><strong>GHS {totalReturns.toFixed(2)}</strong></article>
            <article><span>Money collected</span><strong>GHS {salesReceived.toFixed(2)}</strong></article>
            <article><span>Customer balance total</span><strong>GHS {customerBalance.toFixed(2)}</strong></article>
            <article><span>Yet to supply</span><strong>{yetToSupply} orders</strong></article>
            <article><span>Received, balance due</span><strong>GHS {receivedBalanceDue.toFixed(2)}</strong></article>
            <article><span>Yet to be paid</span><strong>GHS {unpaidExpenses.toFixed(2)}</strong></article>
          </section>
          <section className="panel">
            <h3>Customer directory</h3>
            <p>{customers.length} directory entries. Open the directory to search, add, or review customer order histories.</p>
            <button
              className="admin-customer-action"
              type="button"
              onClick={() => {
                setSelectedCustomerId("");
                setCustomerEditDraft(null);
                setCustomerListOpen(true);
                setActiveSection("customers");
              }}
            >
              <span aria-hidden="true" className="admin-customer-action__icon">
                <svg viewBox="0 0 24 24" fill="none">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </span>
              Open Customer Directory
              <span aria-hidden="true" className="admin-customer-action__arrow">→</span>
            </button>
            <details className="admin-customer-list">
              <summary className="admin-customer-list__summary">
                <span>See All Customers</span>
                <span className="admin-customer-list__count">{customers.length} customers</span>
              </summary>
              <div className="admin-customer-list__content">
            <label className="admin-customer-search">
              Search by name, school/business, contact, phone, email, or ID
              <input
                type="search"
                value={customerSearch}
                onChange={(event) => setCustomerSearch(event.target.value)}
                placeholder="Search customers"
              />
            </label>
            <label className="admin-customer-search">
              Sort customers
              <select value={customerSort} onChange={(event) => setCustomerSort(event.target.value as typeof customerSort)}>
                <option value="name">Name A-Z</option>
                <option value="sales">Customer sales: high to low</option>
                <option value="balance">Customer balance: high to low</option>
              </select>
            </label>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Customer</th><th>Phone</th><th>Customer type</th><th>Orders</th><th>Total purchase value</th><th>Customer balance</th><th>Account status</th><th>Profile</th></tr></thead>
                <tbody>
                  {sortedCustomers.map((customer) => {
                    const customerOrders = orders.filter((order) => order.customer_id === customer.id);
                    const agentOrderCount = customerOrders.filter((order) => order.customer_is_agent).length;
                    const purchaseValue = customerOrders
                      .filter((order) => order.supply_status !== "cancelled")
                      .reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
                    const customerBalanceValue = customerOrders
                      .filter((order) => order.supply_status !== "cancelled")
                      .reduce((sum, order) => sum + Math.max(0, Number(order.total_amount || 0) - Number(order.amount_paid || 0)), 0);
                    const hasOpenOrders = customerOrders.some((order) => (
                      order.supply_status !== "cancelled"
                      && (order.supply_status === "yet_to_supply" || getOrderPaymentStatus(order) !== "paid")
                    ));
                    return (
                      <tr key={customer.id}>
                        <td>
                          <strong>{customer.name}</strong>
                          {customer.contact_person && <small>Contact: {customer.contact_person}</small>}
                          <small>{customer.email || "Email not recorded"}</small>
                          <small>ID: {customer.id}</small>
                        </td>
                        <td>{customer.phone || "-"}</td>
                        <td>{customer.customer_type === "school" || (!customerDirectoryReady && customer.school) ? "School / organization" : customer.customer_type === "agent" || agentOrderCount ? "Agent" : "Individual customer"}</td>
                        <td>{customerOrders.length}</td>
                        <td>GHS {purchaseValue.toFixed(2)}</td>
                        <td>GHS {customerBalanceValue.toFixed(2)}</td>
                        <td>{hasOpenOrders ? "Open orders" : "No open orders"}</td>
                        <td>
                          <button
                            className="admin-customer-action admin-customer-action--small"
                            type="button"
                            onClick={() => {
                              setSelectedCustomerId(customer.id);
                              setCustomerEditDraft(null);
                              setCustomerListOpen(true);
                              setCustomerOrderSearch("");
                              setCustomerOrderType("all");
                              setCustomerPaymentStatus("all");
                              setActiveSection("customers");
                            }}
                          >
                            Open profile
                            <span aria-hidden="true">→</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredCustomers.length === 0 && (
                    <tr>
                      <td colSpan={8}>
                        {!customerDataLoaded
                          ? "Loading customer profiles..."
                          : customerDataError
                            ? "Customer profiles could not be loaded. See the error message above."
                            : customers.length
                              ? "No customers match your search."
                              : "No customer profiles recorded yet."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
              </div>
            </details>
          </section>
          <section className="panel">
            <h3>All customer orders and expenses</h3>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Date</th><th>Record</th><th>Entered by</th><th>Customer / details</th><th>Amount</th><th>Status</th></tr></thead>
                <tbody>
                  {activityRecords.map((record) => (
                    <tr key={record.id}>
                      <td>{new Date(record.createdAt).toLocaleDateString()}</td>
                      <td>{record.type}</td>
                      <td>{record.source}</td>
                      <td>{record.details}</td>
                      <td>GHS {record.amount.toFixed(2)}</td>
                      <td>{record.status}</td>
                    </tr>
                  ))}
                  {activityRecords.length === 0 && <tr><td colSpan={6}>No operations recorded yet.</td></tr>}
              </tbody></table>
            </div>
          </section>
        </>
      )}

      {activeSection === "orders" && (
        <>
          <section className="panel">
            <h3>Orders</h3>
            {!workflowSchemaReady && <p role="status">Apply the delivery-confirmation migration before updating fulfillment or customer payments. Existing orders remain visible, but delivery actions are disabled.</p>}
            <div className="admin-order-tabs" role="tablist" aria-label="Order workflows">
              <button type="button" role="tab" aria-selected={ordersView === "all"} className={ordersView === "all" ? "active" : ""} onClick={() => setOrdersView("all")}>
                All orders ({orders.length})
              </button>
              <button type="button" role="tab" aria-selected={ordersView === "customer"} className={ordersView === "customer" ? "active" : ""} onClick={() => setOrdersView("customer")}>
                Customer orders ({orders.filter((order) => order.order_source !== "admin").length})
              </button>
              <button type="button" role="tab" aria-selected={ordersView === "manual"} className={ordersView === "manual" ? "active" : ""} onClick={() => setOrdersView("manual")}>
                Admin-entered ({orders.filter((order) => order.order_source === "admin").length})
              </button>
              <button type="button" role="tab" aria-selected={ordersView === "returns"} className={ordersView === "returns" ? "active" : ""} onClick={() => setOrdersView("returns")}>
                Returns ({returnRequests.filter((record) => record.status === "requested").length})
              </button>
              <button className="inline-button" type="button" onClick={() => void refreshOrders()}>Refresh</button>
            </div>
          </section>

          {ordersView === "manual" && (
            <section className="panel">
              <h3>Record an order for a customer</h3>
              <p>Use this for in-person orders or customers who cannot place an order online. School or organization details are optional.</p>
              <form className="admin-form admin-order-form" onSubmit={handleAddOrder}>
                <label>Customer<select value={orderCustomerId} onChange={(event) => {
                  const selected = customers.find((customer) => customer.id === event.target.value);
                  setOrderCustomerId(event.target.value);
                  setOrderCustomer(selected?.name ?? "");
                  setOrderContactPerson(selected?.contact_person ?? "");
                  setOrderCustomerEmail(selected?.email ?? "");
                  setOrderPhone(selected?.phone ?? "");
                  setOrderSchool(selected?.school ?? "");
                  setOrderLocation(selected?.location ?? "");
                }}>
                  <option value="">New customer — enter details</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name} · {customer.phone || "no phone"}{customer.email ? ` · ${customer.email}` : ""}
                    </option>
                  ))}
                </select></label>
                {selectedOrderCustomer && (
                  <div className="admin-order-book-detail">
                    <strong>Using saved customer details</strong>
                    <small>{selectedOrderCustomer.name} · {selectedOrderCustomer.phone || "No phone recorded"} · {selectedOrderCustomer.email || "No email recorded"}</small>
                  </div>
                )}
                <label>Customer / School / Business Name<input value={orderCustomer} onChange={(event) => setOrderCustomer(event.target.value)} maxLength={180} required /></label>
                <label>Contact Person<input value={orderContactPerson} onChange={(event) => setOrderContactPerson(event.target.value)} maxLength={180} required /></label>
                <label>Email<input type="email" autoComplete="email" value={orderCustomerEmail} onChange={(event) => setOrderCustomerEmail(event.target.value)} maxLength={254} required /></label>
                <label>Phone<input type="tel" autoComplete="tel" value={orderPhone} onChange={(event) => setOrderPhone(event.target.value)} maxLength={40} required /></label>
                <label>Associated school / organization (optional)<input value={orderSchool} onChange={(event) => setOrderSchool(event.target.value)} maxLength={180} /></label>
                <label>Location<input value={orderLocation} onChange={(event) => setOrderLocation(event.target.value)} maxLength={180} required /></label>
                {manualOrderItems.map((item, index) => (
                  <div className="admin-order-item-input" key={index}>
                    <label>Book {index + 1}<select value={item.bookId} onChange={(event) => setManualOrderItems((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, bookId: event.target.value } : line))} required>
                      <option value="">Select book</option>
                      {books.map((book) => <option key={book.id} value={book.id}>{book.series} · {book.subject} · {book.level} · {book.title}{book.price === null ? " (price pending)" : ` (GHS ${book.price.toFixed(2)})`}</option>)}
                    </select></label>
                    <label>Quantity<input type="number" min="1" max="1000" value={item.quantity} onChange={(event) => setManualOrderItems((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, quantity: Math.max(1, Number(event.target.value) || 1) } : line))} required /></label>
                    <button className="inline-link" type="button" aria-label={`Remove book ${index + 1}`} onClick={() => setManualOrderItems((current) => current.length === 1 ? [{ bookId: "", quantity: 1 }] : current.filter((_, lineIndex) => lineIndex !== index))}>Remove</button>
                  </div>
                ))}
                <button className="inline-button" type="button" disabled={manualOrderItems.length >= 25} onClick={() => setManualOrderItems((current) => [...current, { bookId: "", quantity: 1 }])}>Add another book</button>
                <label>Order discount<select value={manualOrderDiscount} onChange={(event) => setManualOrderDiscount(Number(event.target.value))}>
                  {ORDER_DISCOUNT_RATES.map((rate) => <option key={rate} value={rate}>{rate === 0 ? "No discount" : `${rate}%`}</option>)}
                </select></label>
                <div className="admin-order-book-detail">
                  <small>Sub (subtotal before discount): GHS {manualOrderTotals.subtotal.toFixed(2)}</small>
                  <small>SD (discount): GHS {manualOrderTotals.discount.toFixed(2)}</small>
                  <strong>Total after discount: GHS {manualOrderTotals.total.toFixed(2)}</strong>
                </div>
                <label>Initial amount paid<input type="number" min="0" step="0.01" value={orderPaid} onChange={(event) => setOrderPaid(event.target.value)} /></label>
                <label>Payment method<select value={orderPaymentMethod} onChange={(event) => setOrderPaymentMethod(event.target.value as "momo" | "bank" | "cash")}><option value="cash">Cash</option><option value="momo">Mobile Money (MoMo)</option><option value="bank">Bank transfer</option></select></label>
                <label>Notes<textarea value={orderNotes} onChange={(event) => setOrderNotes(event.target.value)} rows={3} /></label>
                <button className="primary-button" type="submit">Save manual order</button>
              </form>
            </section>
          )}

          {ordersView !== "returns" && (
            <section className="panel">
              <h3>{ordersView === "all" ? "All customer orders" : ordersView === "customer" ? "Orders placed by customers" : "Orders entered by admin for customers"}</h3>
              <div className="admin-order-cards">
                {visibleOrders.map((order) => {
                  const discountPercent = pricingDiscounts[order.id] ?? Number(order.items[0]?.discount_percent ?? 0);
                  const priceDraft = pricingDrafts[order.id] ?? {};
                  const totals = getOrderTotals(order.items, discountPercent, priceDraft);
                  const paymentSummary = calculateOrderPaymentSummary(
                    Number(order.total_amount),
                    Number(order.amount_paid),
                    order.payments
                      .filter((payment) => payment.status === "pending")
                      .map((payment) => Number(payment.amount)),
                  );
                  const hasPendingPayment = order.payments.some((payment) => payment.status === "pending");
                  const totalBelowPaid = totals.total < Number(order.amount_paid);

                  return (
                    <article className="admin-order-card" key={order.id}>
                      <header className="admin-order-card__header">
                        <div>
                          <strong>{order.customer_name}</strong>
                          {order.contact_person && <small>Contact person: {order.contact_person}</small>}
                          <small>{order.customer_email || "Email not recorded"}</small>
                          <small>{order.phone || "Phone not recorded"} · {[order.school, order.location].filter(Boolean).join(" · ") || "No school/location recorded"}</small>
                          <small>{order.order_source === "admin" ? "Entered by admin for this customer" : order.order_source === "customer" ? "Placed by customer online" : "Legacy order"} · {order.customer_is_agent ? "Agent" : order.school ? "School / organization" : "Individual customer"}</small>
                        </div>
                        <div className="admin-order-card__meta">
                          <strong>Order {order.id.slice(0, 8).toUpperCase()}</strong>
                          <span>{new Date(order.created_at).toLocaleDateString()}</span>
                          <span>{order.pricing_status === "pending" ? "Pricing pending" : "Pricing confirmed"} · {getFulfillmentStatusLabel(order.fulfillment_status)}</span>
                        </div>
                      </header>

                      {order.notes && (
                        <p className="admin-order-card__notes">
                          {order.request_type === "typed" ? "Customer request: " : "Notes: "}{order.notes}
                        </p>
                      )}

                      {order.request_type === "typed" && (
                        <section className="admin-order-quote">
                          <strong>Text-only quote request — add book lines before pricing.</strong>
                          {itemizingOrderId === order.id ? (
                            <form className="admin-form" onSubmit={(event) => void saveRequestItemization(event, order.id)}>
                              {itemizationLines.map((line, index) => (
                                <div className="admin-order-item-input" key={index}>
                                  <label>Book {index + 1}<select
                                    value={line.bookId}
                                    onChange={(event) => setItemizationLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, bookId: event.target.value } : item))}
                                    required
                                  >
                                    <option value="">Select book</option>
                                    {books.map((book) => (
                                      <option key={book.id} value={book.id}>
                                        {book.series} · {book.subject} · {book.level} · {book.title}
                                      </option>
                                    ))}
                                  </select></label>
                                  <label>Quantity<input
                                    type="number"
                                    min="1"
                                    max="1000"
                                    value={line.quantity}
                                    onChange={(event) => setItemizationLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: Math.max(1, Number(event.target.value) || 1) } : item))}
                                    required
                                  /></label>
                                  <button className="inline-link" type="button" onClick={() => setItemizationLines((current) => current.length === 1 ? [{ bookId: "", quantity: 1 }] : current.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
                                </div>
                              ))}
                              <button className="inline-button" type="button" disabled={itemizationLines.length >= 25} onClick={() => setItemizationLines((current) => [...current, { bookId: "", quantity: 1 }])}>Add another book</button>
                              <div className="customer-order-actions">
                                <button className="primary-button" type="submit">Save book lines</button>
                                <button className="inline-button" type="button" onClick={() => setItemizingOrderId("")}>Cancel</button>
                              </div>
                            </form>
                          ) : (
                            <button className="inline-button" type="button" onClick={() => startItemizingRequest(order.id)}>Add book lines</button>
                          )}
                        </section>
                      )}

                      {order.request_type !== "typed" && order.items.length > 0 && (
                        <div className="admin-order-item-wrap">
                          <table className="admin-table admin-order-item-table">
                            <thead><tr><th>Book</th><th>Quantity</th><th>Unit price</th><th>Discount</th><th>Line total</th></tr></thead>
                            <tbody>
                              {order.items.map((item) => {
                                const itemDiscount = order.pricing_status === "confirmed"
                                  ? Number(item.discount_percent)
                                  : discountPercent;
                                return (
                                  <tr key={item.id}>
                                    <td>{item.book_title}</td>
                                    <td>
                                      {order.supply_status === "yet_to_supply" ? (
                                        <input
                                          className="admin-table-input"
                                          type="number"
                                          min="1"
                                          max="1000"
                                          value={quantityDrafts[order.id]?.[item.id] ?? String(item.quantity)}
                                          onChange={(event) => setQuantityDrafts((current) => ({
                                            ...current,
                                            [order.id]: {
                                              ...current[order.id],
                                              [item.id]: event.target.value,
                                            },
                                          }))}
                                          aria-label={`Quantity for ${item.book_title}`}
                                        />
                                      ) : item.quantity}
                                    </td>
                                    <td>
                                      {order.pricing_status === "pending" ? (
                                        <input
                                          className="admin-table-input"
                                          type="number"
                                          min="0"
                                          step="0.01"
                                          value={priceDraft[item.id] ?? (Number(item.unit_price) > 0 ? String(item.unit_price) : "")}
                                          onChange={(event) => setPricingDrafts((current) => ({
                                            ...current,
                                            [order.id]: { ...current[order.id], [item.id]: event.target.value },
                                          }))}
                                          aria-label={`Unit price for ${item.book_title}`}
                                          placeholder="Enter unit price"
                                        />
                                      ) : `GHS ${Number(item.unit_price).toFixed(2)}`}
                                    </td>
                                    <td>{itemDiscount ? `${itemDiscount}%` : "-"}</td>
                                    <td>{order.pricing_status === "pending" ? "Price pending" : `GHS ${Number(item.line_total).toFixed(2)}`}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {order.supply_status === "yet_to_supply" && order.items.length > 0 && (
                        <button
                          className="inline-button"
                          type="button"
                          onClick={() => void saveOrderQuantities(order)}
                        >
                          Save quantities and entered prices
                        </button>
                      )}

                      <div className="admin-order-card__sections">
                        <section className="admin-order-card__section">
                          <h4>Order total</h4>
                          {order.pricing_status === "pending" ? (
                            <strong>Pricing pending</strong>
                          ) : (
                            <>
                              <span>Subtotal: GHS {getOrderTotals(order.items).subtotal.toFixed(2)}</span>
                              <span>Discount ({Number(order.items[0]?.discount_percent ?? 0)}%): -GHS {getOrderTotals(order.items).discount.toFixed(2)}</span>
                              <strong>Total: GHS {Number(order.total_amount).toFixed(2)}</strong>
                            </>
                          )}
                          {order.pricing_status === "pending" && order.request_type !== "typed" && (
                            <>
                              <label>Order discount<select
                                value={discountPercent}
                                onChange={(event) => setPricingDiscounts((current) => ({ ...current, [order.id]: Number(event.target.value) }))}
                              >
                                {ORDER_DISCOUNT_RATES.map((rate) => <option key={rate} value={rate}>{rate === 0 ? "No discount" : `${rate}%`}</option>)}
                              </select></label>
                              <label className="admin-order-agent-toggle">
                                <input
                                  type="checkbox"
                                  checked={agentFlags[order.id] ?? order.customer_is_agent}
                                  onChange={(event) => setAgentFlags((current) => ({ ...current, [order.id]: event.target.checked }))}
                                />
                                Agent customer
                              </label>
                              <span>Subtotal: GHS {totals.subtotal.toFixed(2)}</span>
                              <span>Discount: -GHS {totals.discount.toFixed(2)}</span>
                              <strong>Preview total: GHS {totals.total.toFixed(2)}</strong>
                              <button className="inline-button" type="button" onClick={() => void confirmOrderPrices(order)}>Confirm prices</button>
                            </>
                          )}
                          {order.pricing_status === "confirmed" && order.supply_status === "yet_to_supply" && order.items.length > 0 && (
                            <>
                              <label>Order discount<select
                                value={discountPercent}
                                onChange={(event) => setPricingDiscounts((current) => ({ ...current, [order.id]: Number(event.target.value) }))}
                              >
                                {ORDER_DISCOUNT_RATES.map((rate) => <option key={rate} value={rate}>{rate === 0 ? "No discount" : `${rate}%`}</option>)}
                              </select></label>
                              <label className="admin-order-agent-toggle">
                                <input
                                  type="checkbox"
                                  checked={agentFlags[order.id] ?? order.customer_is_agent}
                                  onChange={(event) => setAgentFlags((current) => ({ ...current, [order.id]: event.target.checked }))}
                                />
                                Agent customer
                              </label>
                              <span>Subtotal: GHS {totals.subtotal.toFixed(2)}</span>
                              <span>Discount: -GHS {totals.discount.toFixed(2)}</span>
                              <strong>Preview total: GHS {totals.total.toFixed(2)}</strong>
                              {hasPendingPayment && <small>Review pending payments before changing the discount.</small>}
                              {totalBelowPaid && <small>The discounted total cannot be less than the amount already paid.</small>}
                              <button
                                className="inline-button"
                                type="button"
                                disabled={hasPendingPayment || totalBelowPaid || applyingDiscountOrderId === order.id}
                                onClick={() => void applyOrderDiscount(order)}
                              >
                                {applyingDiscountOrderId === order.id ? "Applying discount..." : "Apply discount"}
                              </button>
                            </>
                          )}
                        </section>

                        <section className="admin-order-card__section">
                          <h4>Payments</h4>
                          <span>Paid and confirmed: GHS {paymentSummary.paid.toFixed(2)}</span>
                          <span>Awaiting confirmation: GHS {paymentSummary.pending.toFixed(2)}</span>
                          <span>Balance after pending payments: GHS {paymentSummary.balance.toFixed(2)}</span>
                          {order.payments.map((payment) => (
                            <div className="admin-order-payment" key={payment.id}>
                              <span>GHS {Number(payment.amount).toFixed(2)} · {payment.payment_method} · {payment.status}</span>
                              {payment.reference && <small>Ref: {payment.reference}</small>}
                              {payment.status === "pending" && <div className="admin-payment-actions">
                                <button className="inline-link" type="button" onClick={() => void reviewOrderPayment(payment.id, "confirmed")}>Confirm</button>
                                <button className="inline-link" type="button" onClick={() => void reviewOrderPayment(payment.id, "rejected")}>Reject</button>
                              </div>}
                            </div>
                          ))}
                          {!order.payments.length && <span>No payment recorded</span>}
                        </section>

                        <section className="admin-order-card__section">
                          <h4>Supply / receipt</h4>
                          <select className="admin-table-select" value={order.supply_status} disabled={!workflowSchemaReady || order.pricing_status !== "confirmed"} onChange={(event) => updateOrder(order.id, { supply_status: event.target.value as AdminOrder["supply_status"] })}>
                            <option value="yet_to_supply">Yet to supply</option>
                            <option value="supplied">Supplied</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                          <select
                            className="admin-table-select"
                            value={order.fulfillment_status}
                            disabled={!workflowSchemaReady || order.pricing_status !== "confirmed"}
                            onChange={(event) => {
                              const nextStatus = event.target.value as AdminOrder["fulfillment_status"];
                              if (nextStatus === "supplied") void updateOrder(order.id, { supply_status: "supplied" });
                              else if (nextStatus === "cancelled") void updateOrder(order.id, { supply_status: "cancelled" });
                              else if (nextStatus === "confirmed" || nextStatus === "preparing") {
                                void updateOrder(order.id, { fulfillment_status: nextStatus });
                              } else if (nextStatus === "new" && order.supply_status === "cancelled") {
                                void updateOrder(order.id, { supply_status: "yet_to_supply" });
                              }
                            }}
                          >
                            <option value="new">New order</option>
                            <option value="confirmed" disabled={order.fulfillment_status !== "new"}>Order confirmed</option>
                            <option value="preparing" disabled={order.fulfillment_status !== "confirmed"}>Preparing</option>
                            <option value="supplied" disabled={order.fulfillment_status !== "preparing"}>Supplied / dispatched</option>
                            <option value="received" disabled>Receipt confirmed</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                          {order.customer_confirmed_at && <small>Customer confirmed receipt: {new Date(order.customer_confirmed_at).toLocaleString()}</small>}
                          {order.supply_status === "supplied" && !order.customer_confirmed_at && order.delivery_issue_status !== "open" && <small>{order.receipt_confirmation_sent_at ? "Awaiting customer confirmation" : "Confirmation email not sent"}</small>}
                          {order.supply_status === "supplied" && !order.customer_confirmed_at && order.delivery_issue_status !== "open" && <button className="inline-link" type="button" onClick={() => void resendOrderConfirmation(order.id)}>Resend receipt confirmation</button>}
                          {order.delivery_issue_status === "open" && (
                            <>
                              <strong>Delivery issue reported {order.delivery_issue_reported_at ? new Date(order.delivery_issue_reported_at).toLocaleString() : ""}</strong>
                              <p>{order.delivery_issue_message}</p>
                              <button className="inline-link" type="button" onClick={() => void updateOrder(order.id, { delivery_issue_status: "resolved" })}>Resolve delivery issue</button>
                            </>
                          )}
                          {order.delivery_issue_status === "resolved" && <small>Delivery issue resolved {order.delivery_issue_resolved_at ? new Date(order.delivery_issue_resolved_at).toLocaleString() : ""}; awaiting customer receipt confirmation.</small>}
                        </section>

                        <section className="admin-order-card__section">
                          <h4>Documents</h4>
                          {order.pricing_status === "confirmed"
                            ? <Link className="inline-link" href={`/admin/orders/${order.id}`}>Invoice / receipt</Link>
                            : <span>Available after prices are confirmed.</span>}
                        </section>
                      </div>
                    </article>
                  );
                })}
                {visibleOrders.length === 0 && (
                  <p className="admin-order-empty">
                    {ordersView === "all" ? "No customer orders recorded." : ordersView === "customer" ? "No customer-submitted orders." : "No admin-entered orders recorded."}
                  </p>
                )}
              </div>
            </section>
          )}

          <section className="panel">
            <h3>Pay-later credit requests</h3>
            <p>Approved credit remains outstanding and does not increase payments received or generate a receipt.</p>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Requested</th><th>Customer / order</th><th>Amount</th><th>Notes</th><th>Status / action</th></tr></thead>
                <tbody>
                  {creditRequests.map((request) => {
                    const order = orders.find((item) => item.id === request.order_id);
                    return (
                      <tr key={request.id}>
                        <td>{new Date(request.created_at).toLocaleDateString()}</td>
                        <td>{order?.customer_name || "Customer"}<small>Order {request.order_id.slice(0, 8).toUpperCase()}</small></td>
                        <td>GHS {Number(request.amount).toFixed(2)}</td>
                        <td>{request.notes || "-"}</td>
                        <td>
                          {request.status}
                          {request.status === "requested" && <div className="admin-payment-actions">
                            <button className="inline-link" type="button" onClick={() => void reviewCreditRequest(request, "approved")}>Approve</button>
                            <button className="inline-link" type="button" onClick={() => void reviewCreditRequest(request, "rejected")}>Reject</button>
                          </div>}
                          {request.reviewed_at && <small>Reviewed {new Date(request.reviewed_at).toLocaleString()}</small>}
                        </td>
                      </tr>
                    );
                  })}
                  {!creditRequests.length && <tr><td colSpan={5}>No credit requests.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          {ordersView === "returns" && (
            <section className="panel">
              <h3>Customer return requests</h3>
              <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Customer / order</th><th>Books and reason</th><th>Credit note</th><th>Status / action</th></tr></thead><tbody>
                {returnRequests.map((record) => (
                  <tr key={record.id}>
                    <td>{record.customer_name}<small>{record.customer_email}</small><small>Order {record.order_id.slice(0, 8).toUpperCase()}</small></td>
                    <td>{record.items.map((item) => `${item.book_title} × ${item.quantity}`).join(", ")}<small>{record.reason}</small></td>
                    <td>GHS {Number(record.credit_amount).toFixed(2)}<small><Link className="inline-link" href={`/admin/returns/${record.id}`}>View / save return note</Link></small></td>
                    <td>{record.status}{record.status === "requested" && <div className="admin-payment-actions">
                      <button className="inline-link" type="button" onClick={() => void reviewReturn(record.id, "received")}>Confirm received</button>
                      <button className="inline-link" type="button" onClick={() => void reviewReturn(record.id, "rejected")}>Reject</button>
                    </div>}</td>
                  </tr>
                ))}
                {!returnRequests.length && <tr><td colSpan={4}>No return requests.</td></tr>}
              </tbody></table></div>
            </section>
          )}
        </>
      )}

      {activeSection === "customers" && (
        <section className="panel">
          <h3>Customer directory</h3>
          <p>Manage schools and organizations, agents, and individual customers. Public order search shows school and organization names only.</p>
          {!customerDirectoryReady && customerDirectoryWarning && (
            <p className="admin-error" role="status">
              {customerDirectoryWarning} Existing customer and order history remains available, but new directory entries need this update.
            </p>
          )}
          <details className="admin-customer-add">
            <summary>
              <span className="admin-customer-add__title">Add a customer, school, or agent</span>
              <span className="admin-customer-add__hint">Create a profile for future orders</span>
            </summary>
            <form className="admin-form" onSubmit={(event) => void handleAddCustomer(event)}>
              <label>
                Customer / School / Business Name
                <input value={newCustomerName} onChange={(event) => setNewCustomerName(event.target.value)} maxLength={180} required />
              </label>
              <label>Contact Person<input value={newCustomerContactPerson} onChange={(event) => setNewCustomerContactPerson(event.target.value)} maxLength={180} required /></label>
              <label>
                Type
                <select value={newCustomerType} onChange={(event) => setNewCustomerType(event.target.value as typeof newCustomerType)}>
                  <option value="individual">Individual customer</option>
                  <option value="school">School / organization</option>
                  <option value="agent">Agent</option>
                </select>
              </label>
              <label>Email<input type="email" value={newCustomerEmail} onChange={(event) => setNewCustomerEmail(event.target.value)} maxLength={254} required /></label>
              <label>Phone<input type="tel" value={newCustomerPhone} onChange={(event) => setNewCustomerPhone(event.target.value)} maxLength={40} required /></label>
              <label>Associated school / organization (optional)<input value={newCustomerSchool} onChange={(event) => setNewCustomerSchool(event.target.value)} maxLength={180} /></label>
              <label>Location<input value={newCustomerLocation} onChange={(event) => setNewCustomerLocation(event.target.value)} maxLength={180} required /></label>
              <button className="primary-button" type="submit" disabled={savingCustomer || !customerDirectoryReady}>
                {savingCustomer ? "Saving customer..." : "Add to directory"}
              </button>
            </form>
          </details>
          {selectedCustomer ? (
            <>
              <div className="admin-customer-profile-heading">
                <div>
                  <p className="mini-label">Customer profile</p>
                  <h3>{selectedCustomer.name}</h3>
                </div>
                <div className="admin-customer-actions">
                  <button
                    className="admin-customer-action admin-customer-action--subtle"
                    type="button"
                    onClick={() => {
                      setSelectedCustomerId("");
                      setCustomerEditDraft(null);
                    }}
                  >
                    Back to customers
                  </button>
                  {!customerEditDraft && (
                    <button
                      className="admin-customer-action"
                      type="button"
                      disabled={!customerDirectoryReady}
                      onClick={() => startCustomerEdit(selectedCustomer)}
                    >
                      Edit Customer
                    </button>
                  )}
                </div>
              </div>
              <div className="admin-customer-profile-details">
                <p><strong>Contact person</strong><span>{selectedCustomer.contact_person || "Not recorded"}</span></p>
                <p><strong>Email</strong><span>{selectedCustomer.email || "Email not recorded"}</span></p>
                <p><strong>Phone</strong><span>{selectedCustomer.phone || "Phone not recorded"}</span></p>
                <p><strong>School / business</strong><span>{selectedCustomer.school || "Not recorded"}</span></p>
                <p><strong>Location</strong><span>{selectedCustomer.location || "Not recorded"}</span></p>
                <p><strong>Customer type</strong><span>{selectedCustomer.customer_type.replaceAll("_", " ")}</span></p>
              </div>
              {customerEditDraft?.id === selectedCustomer.id && (
                <form className="admin-form admin-customer-edit-form" onSubmit={(event) => void handleUpdateCustomer(event)}>
                  <div className="admin-customer-edit-form__heading">
                    <div>
                      <h4>Edit customer details</h4>
                      <p>Updates the customer profile used for future orders. Existing order records remain unchanged.</p>
                    </div>
                  </div>
                  <div className="admin-customer-edit-form__grid">
                    <label>
                      Customer / School / Business Name
                      <input value={customerEditDraft.name} maxLength={180} required onChange={(event) => setCustomerEditDraft({ ...customerEditDraft, name: event.target.value })} />
                    </label>
                    <label>
                      Contact Person
                      <input value={customerEditDraft.contact_person} maxLength={180} required onChange={(event) => setCustomerEditDraft({ ...customerEditDraft, contact_person: event.target.value })} />
                    </label>
                    <label>
                      Customer type
                      <select value={customerEditDraft.customer_type} onChange={(event) => setCustomerEditDraft({ ...customerEditDraft, customer_type: event.target.value as AdminCustomer["customer_type"] })}>
                        <option value="individual">Individual customer</option>
                        <option value="school">School / organization</option>
                        <option value="agent">Agent</option>
                      </select>
                    </label>
                    <label>
                      Email
                      <input type="email" value={customerEditDraft.email} maxLength={254} required onChange={(event) => setCustomerEditDraft({ ...customerEditDraft, email: event.target.value })} />
                    </label>
                    <label>
                      Phone
                      <input type="tel" value={customerEditDraft.phone} maxLength={40} required onChange={(event) => setCustomerEditDraft({ ...customerEditDraft, phone: event.target.value })} />
                    </label>
                    <label>
                      Associated school / organization
                      <input value={customerEditDraft.school} maxLength={180} onChange={(event) => setCustomerEditDraft({ ...customerEditDraft, school: event.target.value })} />
                    </label>
                    <label>
                      Location
                      <input value={customerEditDraft.location} maxLength={180} required onChange={(event) => setCustomerEditDraft({ ...customerEditDraft, location: event.target.value })} />
                    </label>
                  </div>
                  <div className="admin-customer-actions">
                    <button className="primary-button" type="submit" disabled={savingCustomerUpdate}>
                      {savingCustomerUpdate ? "Saving changes..." : "Save customer details"}
                    </button>
                    <button className="admin-customer-action admin-customer-action--subtle" type="button" disabled={savingCustomerUpdate} onClick={() => setCustomerEditDraft(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}
              <div className="admin-stats">
                <article><span>Orders</span><strong>{selectedCustomerOrders.length}</strong></article>
                <article><span>Order value</span><strong>GHS {selectedCustomerTotal.toFixed(2)}</strong></article>
                <article>
                  <span>Agent orders</span>
                  <strong>{selectedCustomerOrders.filter((order) => order.customer_is_agent).length}</strong>
                </article>
              </div>
              <h4>Order history</h4>
              <div className="admin-customer-order-filters">
                <label>
                  Search invoice number
                  <input
                    type="search"
                    value={customerOrderSearch}
                    onChange={(event) => setCustomerOrderSearch(event.target.value)}
                    placeholder="Invoice number"
                  />
                </label>
                <label>
                  Order type
                  <select value={customerOrderType} onChange={(event) => setCustomerOrderType(event.target.value as typeof customerOrderType)}>
                    <option value="all">All order types</option>
                    <option value="customer">Customer-submitted</option>
                    <option value="admin">Admin-recorded</option>
                    <option value="quote">Quote requests</option>
                  </select>
                </label>
                <label>
                  Payment status
                  <select value={customerPaymentStatus} onChange={(event) => setCustomerPaymentStatus(event.target.value as typeof customerPaymentStatus)}>
                    <option value="all">All payment statuses</option>
                    <option value="paid">Paid</option>
                    <option value="partially_paid">Partially paid</option>
                    <option value="unpaid">Unpaid</option>
                    <option value="pending_confirmation">Pending confirmation</option>
                  </select>
                </label>
              </div>
              <div className="admin-customer-order-list">
                {visibleCustomerOrders.map((order) => {
                  const paymentSummary = calculateOrderPaymentSummary(
                    Number(order.total_amount),
                    Number(order.amount_paid),
                    order.payments
                      .filter((payment) => payment.status === "pending")
                      .map((payment) => Number(payment.amount)),
                  );
                  const subtotal = getOrderTotals(order.items, 0).subtotal;
                  const discountAmount = Math.max(0, subtotal - paymentSummary.total);
                  const orderType = order.request_type === "typed"
                    ? "Quote request"
                    : order.order_source === "admin"
                      ? "Admin-recorded"
                      : "Customer-submitted";
                  return (
                    <article className="admin-customer-order-card" key={order.id}>
                      <header className="admin-customer-order-card__header">
                        <div>
                          <strong>INV-{order.id.slice(0, 8).toUpperCase()}</strong>
                          <span>{new Date(order.created_at).toLocaleDateString()} · {orderType}</span>
                        </div>
                        <div className="admin-customer-order-card__actions">
                          <span className={`admin-order-status admin-order-status--${getOrderPaymentStatus(order)}`}>
                            {getOrderPaymentStatusLabel(getOrderPaymentStatus(order))}
                          </span>
                          <span className="admin-order-status">{order.supply_status.replaceAll("_", " ")}</span>
                          {order.pricing_status === "confirmed" && order.request_type !== "typed"
                            ? <Link className="inline-button" href={`/admin/orders/${order.id}`}>Invoice / receipt</Link>
                            : <small>Invoice available after itemization and price confirmation.</small>}
                        </div>
                      </header>

                      <div className="admin-customer-order-card__content">
                        <section className="admin-customer-order-card__items">
                          <h5>Books purchased</h5>
                          {order.items.length > 0 ? (
                            <div className="admin-customer-order-items-wrap">
                              <table className="admin-table admin-customer-order-items">
                                <thead><tr><th>Book</th><th>Quantity</th><th>Unit price</th><th>Discount</th><th>Line total</th></tr></thead>
                                <tbody>
                                  {order.items.map((item) => (
                                    <tr key={item.id}>
                                      <td>{item.book_title}</td>
                                      <td>{item.quantity}</td>
                                      <td>GHS {Number(item.unit_price).toFixed(2)}</td>
                                      <td>{Number(item.discount_percent) ? `${Number(item.discount_percent)}%` : "-"}</td>
                                      <td>GHS {Number(item.line_total).toFixed(2)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <p className="admin-customer-order-card__empty-items">
                              {order.request_type === "typed" ? "Books have not been itemized yet." : "No book lines recorded."}
                            </p>
                          )}
                        </section>

                        <section className="admin-customer-order-card__summary">
                          <h5>Payment summary</h5>
                          <dl>
                            <div><dt>Subtotal</dt><dd>GHS {subtotal.toFixed(2)}</dd></div>
                            <div><dt>Discount ({Number(order.items[0]?.discount_percent ?? 0)}%)</dt><dd>-GHS {discountAmount.toFixed(2)}</dd></div>
                            <div className="admin-customer-order-card__total"><dt>Total after discount</dt><dd>GHS {paymentSummary.total.toFixed(2)}</dd></div>
                            <div><dt>Paid and confirmed</dt><dd>GHS {paymentSummary.paid.toFixed(2)}</dd></div>
                            <div><dt>Awaiting confirmation</dt><dd>GHS {paymentSummary.pending.toFixed(2)}</dd></div>
                            <div><dt>Balance after pending</dt><dd>GHS {paymentSummary.balance.toFixed(2)}</dd></div>
                          </dl>
                          {order.payments.length > 0 && (
                            <p>Payment methods: {[...new Set(order.payments.map((payment) => payment.payment_method === "legacy" ? "Previously recorded" : payment.payment_method))].join(", ")}</p>
                          )}
                        </section>
                      </div>
                    </article>
                  );
                })}
                {visibleCustomerOrders.length === 0 && (
                  <p className="admin-order-empty">
                    {selectedCustomerOrders.length ? "No orders match these filters." : "No linked orders for this customer."}
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="admin-customer-directory__intro">
                {customers.length} customer profiles connected to their saved orders and payments. Expand a customer for a summary, or open their full history.
              </p>
              <details
                className="admin-customer-list"
                open={customerListOpen}
                onToggle={(event) => {
                  if (event.currentTarget.open !== customerListOpen) {
                    setCustomerListOpen(event.currentTarget.open);
                  }
                }}
              >
                <summary className="admin-customer-list__summary">
                  <span>
                    <strong>See All Customers</strong>
                    <small>Search the directory, then open a customer profile</small>
                  </span>
                  <span className="admin-customer-list__count">{customers.length} customers</span>
                </summary>
                <div className="admin-customer-list__content">
                  <div className="admin-customer-controls">
                    <label className="admin-customer-search">
                      Search by name, school/business, contact, phone, email, or ID
                      <input
                        type="search"
                        value={customerSearch}
                        onChange={(event) => setCustomerSearch(event.target.value)}
                        placeholder="e.g. school, customer, phone or email"
                      />
                    </label>
                    <label className="admin-customer-search">
                      Sort customers
                      <select value={customerSort} onChange={(event) => setCustomerSort(event.target.value as typeof customerSort)}>
                        <option value="name">Name A-Z</option>
                        <option value="sales">Customer sales: high to low</option>
                        <option value="balance">Customer balance: high to low</option>
                      </select>
                    </label>
                  </div>
                  <p className="admin-customer-results" role="status" aria-live="polite">
                    {!customerDataLoaded
                      ? "Loading customer profiles..."
                      : customerDataError
                        ? `Customer profiles may be incomplete: ${customerDataError}`
                        : `${sortedCustomers.length} of ${customers.length} customers shown`}
                  </p>
                  <div className="admin-customer-directory">
                {sortedCustomers.map((customer) => {
                  const customerOrders = orders.filter((order) => order.customer_id === customer.id);
                  const agentOrderCount = customerOrders.filter((order) => order.customer_is_agent).length;
                  const type = customer.customer_type === "school" || (!customerDirectoryReady && Boolean(customer.school))
                    ? "School / organization"
                    : customer.customer_type === "agent" || agentOrderCount > 0
                      ? "Agent"
                      : "Individual customer";
                  const orderValue = customerOrders
                    .filter((order) => order.supply_status !== "cancelled")
                    .reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
                  const customerBalanceValue = customerOrders
                    .filter((order) => order.supply_status !== "cancelled")
                    .reduce((sum, order) => sum + Math.max(0, Number(order.total_amount || 0) - Number(order.amount_paid || 0)), 0);
                  const hasOpenOrders = customerOrders.some((order) => (
                    order.supply_status !== "cancelled"
                    && (order.supply_status === "yet_to_supply" || getOrderPaymentStatus(order) !== "paid")
                  ));
                  return (
                    <details className="admin-customer-directory__item" name="admin-customer-directory" key={customer.id}>
                      <summary className="admin-customer-directory__summary">
                        <span className="admin-customer-directory__identity">
                          <span className="admin-customer-avatar" aria-hidden="true">
                            {customer.name.trim().charAt(0).toUpperCase() || "C"}
                          </span>
                          <span className="admin-customer-directory__identity-copy">
                            <strong>{customer.name}</strong>
                            <small>{type} · {customer.contact_person || "Contact not recorded"}</small>
                          </span>
                        </span>
                        <span className="admin-customer-directory__quick-stats">
                          <strong>{customerOrders.length} {customerOrders.length === 1 ? "order" : "orders"}</strong>
                          <small>Balance GHS {customerBalanceValue.toFixed(2)}</small>
                        </span>
                      </summary>
                      <div className="admin-customer-directory__content">
                        <div className="admin-customer-directory__details">
                          <p><small>Email</small><strong>{customer.email || "Not recorded"}</strong></p>
                          <p><small>Phone</small><strong>{customer.phone || "Not recorded"}</strong></p>
                          <p><small>School / business</small><strong>{customer.school || (customer.customer_type === "school" ? customer.name : "Not recorded")}</strong></p>
                          <p><small>Location</small><strong>{customer.location || "Not recorded"}</strong></p>
                        </div>
                        <div className="admin-stats">
                          <article><span>Total purchase value</span><strong>GHS {orderValue.toFixed(2)}</strong></article>
                          <article><span>Customer balance</span><strong>GHS {customerBalanceValue.toFixed(2)}</strong></article>
                          <article><span>Account status</span><strong>{hasOpenOrders ? "Open orders" : "No open orders"}</strong></article>
                        </div>
                        <h4>Orders ({customerOrders.length})</h4>
                        {customerOrders.length ? (
                          <div className="admin-table-wrap">
                            <table className="admin-table">
                              <thead><tr><th>Date</th><th>Invoice</th><th>Books</th><th>Total</th><th>Payment</th><th>Supply</th></tr></thead>
                              <tbody>
                                {customerOrders.map((order) => (
                                  <tr key={order.id}>
                                    <td>{new Date(order.created_at).toLocaleDateString()}</td>
                                    <td>INV-{order.id.slice(0, 8).toUpperCase()}</td>
                                    <td>{order.items.map((item) => `${item.book_title} × ${item.quantity}`).join(", ") || order.book_title}</td>
                                    <td>GHS {Number(order.total_amount).toFixed(2)}</td>
                                    <td>{getOrderPaymentStatusLabel(getOrderPaymentStatus(order))}</td>
                                    <td>{order.supply_status.replaceAll("_", " ")}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <p>No orders linked to this directory entry yet.</p>
                        )}
                        <button
                          className="admin-customer-action admin-customer-action--small"
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId(customer.id);
                            setCustomerEditDraft(null);
                            setCustomerListOpen(true);
                            setCustomerOrderSearch("");
                            setCustomerOrderType("all");
                            setCustomerPaymentStatus("all");
                          }}
                        >
                          Open full customer history
                          <span aria-hidden="true">→</span>
                        </button>
                      </div>
                    </details>
                  );
                })}
                {filteredCustomers.length === 0 && (
                  <p className="admin-customer-empty" role="status">
                    {!customerDataLoaded
                      ? "Loading customer profiles..."
                      : customerDataError
                        ? `Customer profiles could not be loaded. ${customerDataError}`
                        : customers.length
                          ? "No customers match your search."
                          : "No customer profiles recorded yet."}
                  </p>
                )}
                  </div>
                </div>
              </details>
            </>
          )}
        </section>
      )}

      {activeSection === "debt" && (
        <>
          <section className="panel">
            <div className="admin-dashboard__heading">
              <div>
                <h3>Customer debt and repayments</h3>
                <p>Review outstanding balances and record repayments against the oldest debts first.</p>
              </div>
              <button className="inline-button" type="button" onClick={() => void loadDebtData()} disabled={!debtDataLoaded && savingDebt}>
                Refresh
              </button>
            </div>
            <div className="stock-summary">
              <div className="summary-card"><span>Total outstanding</span><strong>GHS {debtData.totalOutstanding.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></div>
              <div className="summary-card"><span>Customers with debt records</span><strong>{new Set(debtData.debts.map((debt) => String(debt.customer_id))).size}</strong></div>
              <div className="summary-card"><span>Repayment records</span><strong>{debtData.repayments.length}</strong></div>
            </div>
            {!debtDataLoaded && <p>Loading customer debt records...</p>}
          </section>

          <section className="panel">
            <h3>Add historical debt</h3>
            <form className="admin-form" onSubmit={(event) => void handleAddDebt(event)}>
              <label>
                Customer
                <select value={debtCustomerId} onChange={(event) => setDebtCustomerId(event.target.value)} required>
                  <option value="">Choose a customer</option>
                  {debtData.customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
                </select>
              </label>
              <label>Origin year<input type="number" min="2020" max="2100" value={debtOriginYear} onChange={(event) => setDebtOriginYear(event.target.value)} required /></label>
              <label>Original amount<input type="number" min="0.01" step="0.01" value={debtOriginalAmount} onChange={(event) => setDebtOriginalAmount(event.target.value)} required /></label>
              <label>Invoice number (optional)<input value={debtInvoiceNumber} onChange={(event) => setDebtInvoiceNumber(event.target.value)} /></label>
              <label>Source<input value={debtSource} onChange={(event) => setDebtSource(event.target.value)} /></label>
              <label>Debt date (optional)<input type="date" value={debtDate} onChange={(event) => setDebtDate(event.target.value)} /></label>
              <label>Notes<textarea value={debtNotes} onChange={(event) => setDebtNotes(event.target.value)} /></label>
              <button className="primary-button" type="submit" disabled={savingDebt || !debtDataLoaded}>Save debt</button>
            </form>
          </section>

          <section className="panel">
            <h3>Record repayment</h3>
            <form className="admin-form" onSubmit={(event) => void handleRecordRepayment(event)}>
              <label>
                Customer
                <select value={debtCustomerId} onChange={(event) => setDebtCustomerId(event.target.value)} required>
                  <option value="">Choose a customer</option>
                  {debtData.customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
                </select>
              </label>
              <label>Amount received<input type="number" min="0.01" step="0.01" value={repaymentAmount} onChange={(event) => setRepaymentAmount(event.target.value)} required /></label>
              <label>
                Payment method
                <select value={repaymentMethod} onChange={(event) => setRepaymentMethod(event.target.value as typeof repaymentMethod)}>
                  <option value="cash">Cash</option>
                  <option value="momo">Mobile money</option>
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="credit_adjustment">Credit adjustment</option>
                </select>
              </label>
              <label>Reference (optional)<input value={repaymentReference} onChange={(event) => setRepaymentReference(event.target.value)} /></label>
              <label>Notes<textarea value={repaymentNotes} onChange={(event) => setRepaymentNotes(event.target.value)} /></label>
              <button className="primary-button" type="submit" disabled={savingDebt || !debtDataLoaded}>Record repayment</button>
            </form>
          </section>

          <section className="panel">
            <h3>Outstanding debt ledger</h3>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Customer</th><th>Year</th><th>Invoice / source</th><th>Original</th><th>Balance</th><th>Status</th></tr></thead>
                <tbody>
                  {debtData.debts.map((debt) => {
                    const customer = debtData.customers.find((item) => item.id === debt.customer_id);
                    return (
                      <tr key={String(debt.id)}>
                        <td>{customer?.name ?? "Unknown customer"}</td>
                        <td>{String(debt.origin_year)}</td>
                        <td>{String(debt.invoice_number || debt.source || "-")}</td>
                        <td>GHS {Number(debt.original_amount).toFixed(2)}</td>
                        <td>GHS {Number(debt.remaining_balance).toFixed(2)}</td>
                        <td>{String(debt.status).replaceAll("_", " ")}</td>
                      </tr>
                    );
                  })}
                  {debtData.debts.length === 0 && <tr><td colSpan={6}>No debt records.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <h3>Import historical customers and debts</h3>
            <form className="admin-form" onSubmit={(event) => void handleImportPreview(event)}>
              <label>CSV or Excel file<input type="file" accept=".csv,.xls,.xlsx" onChange={(event) => setImportFile(event.target.files?.[0] ?? null)} /></label>
              <button className="primary-button" type="submit" disabled={savingDebt || !importFile}>Preview import</button>
            </form>
            {importPreview && (
              <>
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead><tr><th>Row</th><th>Customer</th><th>External ID</th><th>Phone</th><th>Debts</th><th>Review status</th></tr></thead>
                    <tbody>
                      {importPreview.map((row) => (
                        <tr key={String(row.id)}>
                          <td>{String(row.rowNumber)}</td>
                          <td>{String(row.name)}</td>
                          <td>{String(row.externalCustomerId || "-")}</td>
                          <td>{String(row.phone || "-")}</td>
                          <td>{Array.isArray(row.debts) ? row.debts.length : 0}</td>
                          <td>{String(row.status)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button className="primary-button" type="button" onClick={() => void handleImportCommit()} disabled={savingDebt}>
                  Import non-duplicate rows
                </button>
              </>
            )}
          </section>
        </>
      )}

      {activeSection === "stock" && (
        <>
          <section className="panel">
            <h3>Stock movement summary</h3>
            {stockDataLoaded ? (
              <div className="stock-summary">
                <div className="summary-card"><span>Books on hand</span><strong>{Number(stockSummary.total_available).toLocaleString()}</strong></div>
                <div className="summary-card"><span>Stock added / restocked</span><strong>{Number(stockSummary.total_incoming).toLocaleString()}</strong></div>
                <div className="summary-card"><span>Books supplied (gross)</span><strong>{Number(stockSummary.total_supplied).toLocaleString()}</strong></div>
                <div className="summary-card"><span>Books returned</span><strong>{Number(stockSummary.total_returned).toLocaleString()}</strong></div>
                <div className="summary-card"><span>Net adjustments</span><strong>{Number(stockSummary.net_adjustments).toLocaleString()}</strong></div>
              </div>
            ) : (
              <p className="admin-error">
                Stock balances are unavailable, so no quantities are shown as zero. {stockLoadError || "Reload the stock data."}
                {" "}
                <button className="inline-link" type="button" onClick={() => void retryLoadCatalogue()}>Retry</button>
              </p>
            )}
          </section>

          <section className="panel">
            <h3>Add quantities for a publication</h3>
            <form className="admin-form" onSubmit={handleAddStock}>
              <label>
                Publication
                <select
                  value={stockPublication}
                  onChange={(event) => {
                    setStockPublication(event.target.value);
                    setStockEntryQuantities({});
                  }}
                  required
                  disabled={!stockDataLoaded || !stockByPublication.length}
                >
                  {stockByPublication.map(({ publication }) => <option key={publication} value={publication}>{publication}</option>)}
                </select>
              </label>
              <label>
                Movement
                <select
                  value={stockMovementType}
                  disabled={!stockDataLoaded}
                  onChange={(event) => {
                    setStockMovementType(event.target.value as "incoming" | "adjustment");
                    setStockEntryQuantities({});
                  }}
                >
                  <option value="incoming">Add incoming stock</option>
                  <option value="adjustment">Adjust physical count</option>
                </select>
              </label>
              <label>Notes<input value={stockNotes} onChange={(event) => setStockNotes(event.target.value)} disabled={!stockDataLoaded} /></label>
              {stockPublicationBooks.length > 0 ? (
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Class</th>
                        <th>Book</th>
                        <th>Available now</th>
                        <th>{stockMovementType === "incoming" ? "Quantity to add" : "Adjustment (+/-)"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stockPublicationBooks.map((book) => (
                        <tr key={book.id}>
                          <td>{book.level}</td>
                          <td>{book.title}</td>
                          <td>{stockDataLoaded ? stockQuantities.get(book.id) ?? 0 : "-"}</td>
                          <td>
                            <input
                              className="admin-table-input"
                              type="number"
                              step="1"
                              min={stockMovementType === "incoming" ? "1" : "-100000"}
                              max="100000"
                              value={stockEntryQuantities[book.id] ?? ""}
                              disabled={!stockDataLoaded}
                              onChange={(event) => setStockEntryQuantities((current) => ({
                                ...current,
                                [book.id]: event.target.value,
                              }))}
                              aria-label={`${stockMovementType === "incoming" ? "Quantity to add" : "Stock adjustment"} for ${book.level} ${book.title}`}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>No books are currently listed under this publication.</p>
              )}
              <p>
                {stockEntryHasInvalidQuantity
                  ? "Fix invalid quantities before saving."
                  : stockMovementType === "incoming"
                    ? `Total incoming for this save: ${stockEntryTotal.toLocaleString()} copies`
                    : `Net adjustment for this save: ${stockEntryTotal.toLocaleString()} copies`}
              </p>
              <button className="primary-button" type="submit" disabled={!stockDataLoaded || !stockPublicationBooks.length}>
                {stockMovementType === "incoming" ? "Save publication stock" : "Save publication adjustment"}
              </button>
            </form>
          </section>

          <section className="panel">
            <h3>Current stock by publication</h3>
            {!stockDataLoaded ? (
              <p>Current quantities are hidden until the stock ledger loads.</p>
            ) : (
              <>
                {stockByPublication.map(({ publication, books: publicationBooks, total }) => {
                  const physicalCountTotal = publicationBooks.reduce((sum, book) => {
                    const current = stockQuantities.get(book.id) ?? 0;
                    const quantity = Number(stockCountDrafts[book.id] ?? String(Math.max(0, current)));
                    return sum + (Number.isInteger(quantity) && quantity >= 0 && quantity <= 100000 ? quantity : 0);
                  }, 0);
                  const hasInvalidPhysicalCount = publicationBooks.some((book) => {
                    const current = stockQuantities.get(book.id) ?? 0;
                    const quantity = Number(stockCountDrafts[book.id] ?? String(Math.max(0, current)));
                    return !Number.isInteger(quantity) || quantity < 0 || quantity > 100000;
                  });
                  return (
                    <details key={publication} className="admin-stock-publication">
                      <summary>
                        <span>{publication}</span>
                        <span>{total.toLocaleString()} copies · {publicationBooks.length} books</span>
                      </summary>
                      <div className="admin-stock-publication__content">
                        <form
                          className="admin-form"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void handleSavePublicationCounts(publication, publicationBooks);
                          }}
                        >
                          <table className="admin-table">
                            <thead>
                              <tr>
                                <th>Class</th>
                                <th>Book</th>
                                <th>Subject</th>
                                <th>Available</th>
                                <th>Set physical count</th>
                              </tr>
                            </thead>
                            <tbody>
                              {publicationBooks.map((book) => {
                                const currentQuantity = stockQuantities.get(book.id) ?? 0;
                                return (
                                  <tr key={book.id}>
                                    <td>{book.level}</td>
                                    <td>
                                      {book.image
                                        ? (
                                          <span className="admin-book-cover admin-book-cover--stock">
                                            <Image src={book.image} alt={`${book.title} cover`} fill sizes="36px" unoptimized />
                                          </span>
                                        )
                                        : <span>No cover</span>}
                                      {" "}
                                      {book.title}
                                    </td>
                                    <td>{book.subject}</td>
                                    <td>{currentQuantity}</td>
                                    <td>
                                      <input
                                        className="admin-table-input"
                                        type="number"
                                        min="0"
                                        max="100000"
                                        step="1"
                                        value={stockCountDrafts[book.id] ?? String(Math.max(0, currentQuantity))}
                                        disabled={savingStockPublication === publication}
                                        onChange={(event) => setStockCountDrafts((current) => ({
                                          ...current,
                                          [book.id]: event.target.value,
                                        }))}
                                        aria-label={`Set physical count for ${book.level} ${book.title}`}
                                      />
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                          <p>
                            {hasInvalidPhysicalCount
                              ? "Enter a whole-number physical count from 0 to 100,000 for each book."
                              : `Total physical count for ${publication}: ${physicalCountTotal.toLocaleString()} copies`}
                          </p>
                          <button
                            className="primary-button"
                            type="submit"
                            disabled={hasInvalidPhysicalCount || savingStockPublication === publication}
                          >
                            {savingStockPublication === publication ? "Saving counts..." : `Save all counts for ${publication}`}
                          </button>
                        </form>
                      </div>
                    </details>
                  );
                })}
                {stockByPublication.length === 0 && <p>No publications or books are available.</p>}
              </>
            )}
          </section>

          <section className="panel">
            <h3>Recent stock movements</h3>
            {!stockDataLoaded ? (
              <p>Movement history is unavailable until the stock ledger loads.</p>
            ) : (
              <>
                <p>Showing the latest 200 movements. The summary above includes the full stock ledger.</p>
                {sortedStockMovementsByPublication.map(([publication, publicationMovements]) => (
                  <details key={publication} className="admin-stock-publication">
                    <summary>
                      <span>{publication}</span>
                      <span>{publicationMovements.length} recent movement{publicationMovements.length === 1 ? "" : "s"}</span>
                    </summary>
                    <div className="admin-stock-publication__content">
                      <div className="admin-table-wrap">
                        <table className="admin-table">
                          <thead><tr><th>Date</th><th>Class</th><th>Book</th><th>Movement</th><th>Quantity</th><th>Notes</th></tr></thead>
                          <tbody>
                            {publicationMovements.map(({ movement, book }) => {
                              const signedQuantity = movement.movement_type === "supplied"
                                ? -movement.quantity
                                : (movement.movement_type === "incoming" || movement.movement_type === "returned") && movement.quantity > 0
                                  ? `+${movement.quantity}`
                                  : movement.quantity;
                              return (
                                <tr key={movement.id}>
                                  <td>{new Date(movement.created_at).toLocaleDateString()}</td>
                                  <td>{book?.level || "-"}</td>
                                  <td>{movement.book_title}</td>
                                  <td>{movement.movement_type}</td>
                                  <td>{signedQuantity}</td>
                                  <td>{movement.notes || "-"}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </details>
                ))}
                {sortedStockMovementsByPublication.length === 0 && <p>No stock movements recorded.</p>}
              </>
            )}
          </section>
        </>
      )}

      {activeSection === "expenses" && (
        <>
          <section className="panel"><h3>Add a bill or payment record</h3><form className="admin-form" onSubmit={handleAddExpense}><label>Description<input value={expenseDescription} onChange={(event) => setExpenseDescription(event.target.value)} required /></label><label>Category<input value={expenseCategory} onChange={(event) => setExpenseCategory(event.target.value)} /></label><label>Total amount<input type="number" min="0" step="0.01" value={expenseAmount} onChange={(event) => setExpenseAmount(event.target.value)} required /></label><label>Amount paid<input type="number" min="0" step="0.01" value={expensePaid} onChange={(event) => setExpensePaid(event.target.value)} /></label><button className="primary-button" type="submit">Save record</button></form></section>
          <section className="panel">
            <h3>Money due and paid</h3>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Description</th><th>Category</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead>
                <tbody>
                  {expenses.map((expense) => {
                    const paymentDraft = expensePaymentDrafts[expense.id] ?? String(expense.amount_paid);
                    return (
                      <tr key={expense.id}>
                        <td>{expense.description}</td>
                        <td>{expense.category}</td>
                        <td>GHS {Number(expense.amount).toFixed(2)}</td>
                        <td>
                          <div className="admin-expense-payment-editor">
                            <input
                              className="admin-table-input"
                              type="number"
                              min="0"
                              max={expense.amount}
                              step="0.01"
                              value={paymentDraft}
                              onChange={(event) => setExpensePaymentDrafts((current) => ({
                                ...current,
                                [expense.id]: event.target.value,
                              }))}
                              aria-label={`Amount paid for ${expense.description}`}
                            />
                            <button
                              className="inline-link"
                              type="button"
                              disabled={savingExpenseId === expense.id || Number(paymentDraft) === Number(expense.amount_paid)}
                              onClick={() => void handleExpensePayment(expense)}
                            >
                              {savingExpenseId === expense.id ? "Saving..." : "Save"}
                            </button>
                          </div>
                        </td>
                        <td>GHS {(Number(expense.amount) - Number(expense.amount_paid)).toFixed(2)}</td>
                        <td>{expense.status.replaceAll("_", " ")}</td>
                      </tr>
                    );
                  })}
                  {expenses.length === 0 && <tr><td colSpan={6}>No payment records.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {activeSection === "support" && (
        <section className="panel">
          <div className="admin-dashboard__heading">
            <div>
              <h3>Support tickets</h3>
              <p>Customer requests sent from the Contact page. Showing the latest 200 tickets.</p>
            </div>
            <button className="inline-button" type="button" onClick={() => void refreshSupportTickets()} disabled={loadingSupportTickets}>
              {loadingSupportTickets ? "Refreshing..." : "Refresh"}
            </button>
          </div>
          <div className="admin-support-ticket-list">
            {supportTickets.map((ticket) => (
              <article className="admin-support-ticket" key={ticket.id}>
                <header>
                  <div>
                    <strong>Ticket {ticket.id.slice(0, 8).toUpperCase()} · {ticket.subject}</strong>
                    <small>{new Date(ticket.created_at).toLocaleString()} · {ticket.name}</small>
                  </div>
                  <span className={`admin-order-status admin-order-status--${ticket.status}`}>{ticket.status.replaceAll("_", " ")}</span>
                </header>
                <p>{ticket.message}</p>
                <div className="admin-support-ticket__contact">
                  <a href={`mailto:${ticket.email}`}>{ticket.email}</a>
                  {ticket.phone && <a href={`tel:${ticket.phone}`}>{ticket.phone}</a>}
                </div>
                <label>
                  Ticket status
                  <select
                    value={ticket.status}
                    onChange={(event) => void updateSupportTicketStatus(ticket, event.target.value as AdminSupportTicket["status"])}
                  >
                    <option value="new">New</option>
                    <option value="in_progress">In progress</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </label>
              </article>
            ))}
            {!supportTickets.length && !loadingSupportTickets && <p>No support tickets recorded yet.</p>}
            {loadingSupportTickets && !supportTickets.length && <p>Loading support tickets...</p>}
          </div>
        </section>
      )}

      {activeSection === "catalogue" && (
      <> 
      <div className="admin-form-grid">
        <section className="panel">
          <h3>Add a publication</h3>
          <p>Create a series/publication first, then select it when adding books.</p>
          <form className="admin-form" onSubmit={handleAddPublication}>
            <label>
              Publication name
              <input
                value={publicationName}
                onChange={(event) => setPublicationName(event.target.value)}
                maxLength={120}
                required
              />
            </label>
            <button className="primary-button" type="submit" disabled={savingPublication}>
              {savingPublication ? "Adding..." : "Add publication"}
            </button>
          </form>
        </section>

        <section className="panel">
          <h3>Add a book</h3>
          <p>Add the title, subject, level and price. A cover image is optional. Leave price blank to show “Price on request.”</p>
          <form className="admin-form" onSubmit={handleAddBook}>
            <label>
              Publication
              <select
                value={selectedPublication}
                onChange={(event) => setSelectedPublication(event.target.value)}
                required
              >
                {publications.map((publication) => (
                  <option key={publication.id} value={publication.name}>{publication.name}</option>
                ))}
              </select>
            </label>
            <label>
              Book title
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} required />
            </label>
            <label>
              Subject
              <input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={120} required />
              <small>Use Numeracy for Nursery and KG; use Mathematics for other class levels.</small>
            </label>
            <label>
              Class or level
              <select value={level} onChange={(event) => setLevel(event.target.value)}>
                {levels.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            {level === "Other" && (
              <label>
                Enter class or level
                <input value={customLevel} onChange={(event) => setCustomLevel(event.target.value)} maxLength={80} required />
              </label>
            )}
            <label>
              Price in GHS (optional)
              <input
                type="number"
                min="0"
                step="0.01"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
              />
            </label>
            <label>
              Book cover (optional, JPG, PNG or WebP, max 5 MB)
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => setImageFile(event.target.files?.[0] ?? null)}
              />
            </label>
            <button className="primary-button" type="submit" disabled={savingBook || publications.length === 0}>
              {savingBook ? "Uploading and saving..." : "Add book to catalogue"}
            </button>
          </form>
        </section>
      </div>

      <section className="panel admin-recent">
        <div className="admin-dashboard__heading">
          <div>
            <h3>Current catalogue</h3>
            <p>{publications.length} publications · {books.length} books. Add new books or edit existing book details below.</p>
          </div>
        </div>
        <div className="admin-book-list">
          {books.map((book) => {
            return (
              <article className="admin-book-item" key={book.id}>
                {book.image ? (
                  <span className="admin-book-cover admin-book-cover--catalogue">
                    <Image src={book.image} alt={`${book.title} cover`} fill sizes="52px" unoptimized />
                  </span>
                ) : (
                  <div className="book-cover-placeholder book-cover-placeholder--thumbnail" aria-label="No cover image available">
                    No cover
                  </div>
                )}
                <div>
                  <strong>{book.title}</strong>
                  <span>{book.series} · {book.subject} · {book.level}</span>
                  <small>{book.price === null ? "Current price: price on request" : `Current price: GHS ${book.price}`}</small>
                </div>
                <AdminBookEditor
                  book={book}
                  publications={publications}
                  onSaved={(updatedBook) => {
                    setBooks((current) => current.map((item) => item.id === updatedBook.id ? updatedBook : item));
                  }}
                />
              </article>
            );
          })}
        </div>
        {books.length === 0 && <p>No books are currently loaded. Check the message above and retry.</p>}
      </section>
      </>
      )}
    </div>
  );
}
