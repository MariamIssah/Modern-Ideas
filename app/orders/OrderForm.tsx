"use client";

import { useEffect, useMemo, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { levelOrder } from "../data/catalog";

type OrderBook = {
  id: string;
  title: string;
  series: string;
  subject: string;
  level: string;
  price: number | null;
};

type OrderLine = {
  publication: string;
  subject: string;
  level: string;
  bookId: string;
  search: string;
  quantity: number;
};

type CustomerDetails = {
  name: string;
  contactPerson: string;
  email: string;
  phone: string;
  school: string;
  location: string;
  notes: string;
};

type SubmittedOrder = {
  id: string;
  requestType: "catalogue" | "typed";
  pricingStatus: "pending" | "confirmed";
  totalAmount: number;
  items: Array<{ title: string; quantity: number; unitPrice: number }>;
  requestText: string;
};

async function readError(response: Response) {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : "The order could not be submitted.";
  } catch {
    return "The order could not be submitted.";
  }
}

function emptyOrderLine(): OrderLine {
  return { publication: "", subject: "", level: "", bookId: "", search: "", quantity: 1 };
}

function SearchableBookPicker({
  id,
  books,
  value,
  onChange,
  onSelect,
  selectionComplete,
}: {
  id: string;
  books: OrderBook[];
  value: string;
  onChange: (value: string) => void;
  onSelect: (book: OrderBook) => void;
  selectionComplete: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const matches = books
    .filter((book) => book.title.toLocaleLowerCase().includes(value.trim().toLocaleLowerCase()))
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" }))
    .slice(0, 12);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setIsOpen(false);
      setActiveIndex(-1);
    } else if (event.key === "ArrowDown" && matches.length) {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((current) => (current + 1) % matches.length);
    } else if (event.key === "ArrowUp" && matches.length) {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((current) => (current <= 0 ? matches.length - 1 : current - 1));
    } else if (event.key === "Enter" && isOpen && value.trim() && matches.length) {
      event.preventDefault();
      onSelect(matches[activeIndex] ?? matches[0]);
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  return (
    <div className="searchable-book-picker">
      <input
        id={id}
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={`${id}-listbox`}
        aria-activedescendant={activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
        autoComplete="off"
        disabled={!books.length}
        placeholder={books.length
          ? "Type a book title to search"
          : selectionComplete
            ? "No books match this selection"
            : "Choose publication, subject and class first"}
        value={value}
        onFocus={() => setIsOpen(true)}
        onBlur={() => setIsOpen(false)}
        onChange={(event) => {
          onChange(event.target.value);
          setActiveIndex(-1);
          setIsOpen(true);
        }}
        onKeyDown={handleKeyDown}
      />
      {isOpen && books.length > 0 && (
        <div className="searchable-book-picker__list" id={`${id}-listbox`} role="listbox" aria-label="Matching books">
          {matches.map((book, index) => (
            <button
              id={`${id}-option-${index}`}
              key={book.id}
              type="button"
              role="option"
              aria-selected={activeIndex === index}
              className={activeIndex === index ? "active" : ""}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onSelect(book);
                setIsOpen(false);
                setActiveIndex(-1);
              }}
            >
              <span>{book.title}</span>
              <strong>{book.price === null ? "Price pending" : `GHS ${book.price.toFixed(2)}`}</strong>
            </button>
          ))}
          {!matches.length && <p>No matching books. Try another title.</p>}
        </div>
      )}
    </div>
  );
}

export function OrderForm({ books }: { books: OrderBook[] }) {
  const publications = useMemo(
    () => Array.from(new Set(books.map((book) => book.series))).sort((a, b) => a.localeCompare(b)),
    [books],
  );
  const classes = useMemo(
    () => Array.from(new Set(books.map((book) => book.level)))
      .sort((a, b) => {
        const aIndex = levelOrder.indexOf(a);
        const bIndex = levelOrder.indexOf(b);
        if (aIndex >= 0 && bIndex >= 0) return aIndex - bIndex;
        if (aIndex >= 0) return -1;
        if (bIndex >= 0) return 1;
        return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
      }),
    [books],
  );
  const [lines, setLines] = useState<OrderLine[]>([emptyOrderLine()]);
  const [focusClassLineIndex, setFocusClassLineIndex] = useState<number | null>(null);
  const [classAddedForLineIndex, setClassAddedForLineIndex] = useState<number | null>(null);
  const [customer, setCustomer] = useState<CustomerDetails>({
    name: "",
    contactPerson: "",
    email: "",
    phone: "",
    school: "",
    location: "",
    notes: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [submittedOrder, setSubmittedOrder] = useState<SubmittedOrder | null>(null);
  const [schools, setSchools] = useState<string[]>([]);
  const [schoolDirectoryError, setSchoolDirectoryError] = useState("");

  useEffect(() => {
    let active = true;
    const loadSchools = async () => {
      try {
        const response = await fetch("/api/customer/schools", { cache: "no-store" });
        if (!response.ok) throw new Error(await readError(response));
        const data = (await response.json()) as { schools?: unknown };
        if (!Array.isArray(data.schools) || !data.schools.every((school) => typeof school === "string")) {
          throw new Error("The school directory response was invalid.");
        }
        if (active) setSchools(data.schools);
      } catch (loadError) {
        if (active) {
          setSchoolDirectoryError(loadError instanceof Error ? loadError.message : "The school directory could not be loaded.");
        }
      }
    };
    void loadSchools();
    return () => {
      active = false;
    };
  }, []);

  const orderLines = lines.map((line) => ({
    ...line,
    book: books.find((book) => book.id === line.bookId),
  }));
  const selectedOrderLines = orderLines.filter((line) => line.book);
  const hasIncompleteLine = lines.some(
    (line) => Boolean(line.publication || line.subject || line.level || line.search) && !line.bookId,
  );
  const isTextOnlyRequest = selectedOrderLines.length === 0 && Boolean(customer.notes.trim()) && !hasIncompleteLine;
  const canSubmitOrder = !hasIncompleteLine && (selectedOrderLines.length > 0 || isTextOnlyRequest);
  const hasPendingPrice = isTextOnlyRequest || selectedOrderLines.some((line) => line.book?.price === null);
  const total = selectedOrderLines.reduce(
    (sum, line) => sum + (line.book?.price ?? 0) * line.quantity,
    0,
  );
  const totalQuantity = selectedOrderLines.reduce((sum, line) => sum + line.quantity, 0);

  const updateCustomer = (field: keyof CustomerDetails, value: string) => {
    setCustomer((current) => ({ ...current, [field]: value }));
  };

  const updateCustomerName = (value: string) => {
    setCustomer((current) => ({
      ...current,
      name: value,
      school: schools.some((school) => school.toLocaleLowerCase() === value.trim().toLocaleLowerCase())
        ? value
        : current.school === current.name ? "" : current.school,
    }));
  };

  const updateLine = (index: number, changes: Partial<OrderLine>) => {
    setClassAddedForLineIndex(null);
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...changes } : line));
  };

  const addClassForSubject = (index: number, line: OrderLine) => {
    if (!line.publication || !line.subject || !line.level) return;
    setFocusClassLineIndex(index + 1);
    setClassAddedForLineIndex(index);
    setLines((current) => current.length >= 25
      ? current
      : [
          ...current.slice(0, index + 1),
          { ...emptyOrderLine(), publication: line.publication, subject: line.subject },
          ...current.slice(index + 1),
        ]);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    setSubmittedOrder(null);
    setSubmitting(true);
    const formData = new FormData(event.currentTarget);

    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...customer,
          items: lines
            .filter((line) => line.bookId)
            .map((line) => ({ bookId: line.bookId, quantity: line.quantity })),
          website: String(formData.get("website") ?? ""),
        }),
      });
      if (!response.ok) throw new Error(await readError(response));

      const result = (await response.json()) as {
        orderId: string;
        totalAmount: number;
        requestType: "catalogue" | "typed";
        pricingStatus: "pending" | "confirmed";
        items: SubmittedOrder["items"];
      };
      setSubmittedOrder({
        id: result.orderId,
        requestType: result.requestType,
        pricingStatus: result.pricingStatus,
        totalAmount: result.totalAmount,
        items: result.items,
        requestText: result.requestType === "typed" ? customer.notes.trim() : "",
      });
      setSuccess(
        result.requestType === "typed"
          ? `Quote request ${result.orderId.slice(0, 8).toUpperCase()} was received. Our team will itemize the books and confirm prices before payment.`
          : result.pricingStatus === "pending"
          ? `Order ${result.orderId.slice(0, 8).toUpperCase()} was received as a quote request. We’ll confirm prices before processing it.`
          : `Order ${result.orderId.slice(0, 8).toUpperCase()} was received. We’ll email you when the books are supplied and ask you to confirm receipt.`,
      );
      setCustomer({ name: "", contactPerson: "", email: "", phone: "", school: "", location: "", notes: "" });
      setLines([emptyOrderLine()]);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "The order could not be submitted.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!books.length) {
    return (
      <p className="panel">
        No books are currently available to order. Please contact our team for assistance.
      </p>
    );
  }

  return (
    <form className="order-layout" onSubmit={handleSubmit}>
      <section className="panel">
        <h3>Customer details</h3>
        <p>Your email identifies your customer profile and keeps your order history together.</p>
        <div className="field-group">
          <label htmlFor="customer-name">Customer / School / Business Name</label>
          <input id="customer-name" list="customer-school-options" autoComplete="organization" maxLength={180} value={customer.name} onChange={(event) => updateCustomerName(event.target.value)} required />
          <datalist id="customer-school-options">
            {schools.map((school) => <option key={school} value={school} />)}
          </datalist>
          <small>Search for a registered school or organization, or enter a new customer or business name.</small>
        </div>
        <div className="field-group">
          <label htmlFor="contact-person">Contact Person</label>
          <input id="contact-person" autoComplete="name" maxLength={180} value={customer.contactPerson} onChange={(event) => updateCustomer("contactPerson", event.target.value)} required />
        </div>
        <div className="field-row">
          <div className="field-group">
            <label htmlFor="customer-email">Email</label>
            <input id="customer-email" type="email" autoComplete="email" maxLength={254} value={customer.email} onChange={(event) => updateCustomer("email", event.target.value)} required />
          </div>
          <div className="field-group">
            <label htmlFor="customer-phone">Phone</label>
            <input id="customer-phone" type="tel" autoComplete="tel" maxLength={40} value={customer.phone} onChange={(event) => updateCustomer("phone", event.target.value)} required />
          </div>
        </div>
        <div className="field-row">
          <div className="field-group">
            <label htmlFor="customer-school">Associated school / organization (optional)</label>
            <input
              id="customer-school"
              maxLength={180}
              value={customer.school}
              onChange={(event) => updateCustomer("school", event.target.value)}
            />
            <small>Only fill this when the associated school or organization differs from the customer name above.</small>
            {schoolDirectoryError && <small className="admin-error">{schoolDirectoryError} You can still enter the name manually.</small>}
          </div>
          <div className="field-group">
            <label htmlFor="customer-location">Location</label>
            <input id="customer-location" autoComplete="street-address" maxLength={180} value={customer.location} onChange={(event) => updateCustomer("location", event.target.value)} required />
          </div>
        </div>
        <div className="field-group">
          <label htmlFor="order-notes">Order notes or typed book request</label>
          <textarea
            id="order-notes"
            maxLength={2000}
            placeholder="If you are not selecting books below, describe the titles, publication, subject, class, and quantities you need."
            value={customer.notes}
            onChange={(event) => updateCustomer("notes", event.target.value)}
            rows={4}
          />
          <small>If no books are selected, this note will be sent as a quote request for our team to itemize.</small>
        </div>
        <label className="order-consent">
          <input type="checkbox" required />
          <span>I agree that Modern Ideas Enterprise may store these details for order processing and history, and email me order updates.</span>
        </label>

        <h3 className="order-items-heading">Books</h3>
        <p>Select a publication first, then choose a subject and class in either order. After choosing a class, use “Add another class” to add another class for the same subject.</p>
        {lines.map((line, index) => {
          const lineStarted = Boolean(line.publication || line.subject || line.level || line.search || line.bookId);
          const availableClasses = classes.filter((level) => books.some(
            (book) => book.series === line.publication &&
              book.level === level &&
              (!line.subject || book.subject === line.subject),
          ));
          return (
          <div className="order-line" key={index}>
            <div className="field-group">
              <label htmlFor={`order-publication-${index}`}>Publication {index + 1}</label>
              <select
                id={`order-publication-${index}`}
                value={line.publication}
                onChange={(event) => updateLine(index, { publication: event.target.value, subject: "", level: "", bookId: "", search: "" })}
                required={lineStarted}
              >
                <option value="">Select publication</option>
                {publications.map((publication) => <option key={publication} value={publication}>{publication}</option>)}
              </select>
            </div>

            <div className="field-group">
              <label htmlFor={`order-subject-${index}`}>Subject</label>
              <select
                id={`order-subject-${index}`}
                value={line.subject}
                disabled={!line.publication}
                onChange={(event) => updateLine(index, { subject: event.target.value, bookId: "", search: "" })}
                required={lineStarted}
              >
                <option value="">Select subject</option>
                {Array.from(new Set(books
                  .filter((book) => book.series === line.publication && (!line.level || book.level === line.level))
                  .map((book) => book.subject)))
                  .sort((a, b) => a.localeCompare(b))
                  .map((subject) => <option key={subject} value={subject}>{subject}</option>)}
              </select>
              {line.level && <small>Subjects are filtered for {line.level}.</small>}
            </div>

            <div className="field-group">
              <label htmlFor={`order-level-${index}`}>Class</label>
              <select
                id={`order-level-${index}`}
                value={line.level}
                disabled={!line.publication}
                autoFocus={focusClassLineIndex === index}
                onFocus={() => setFocusClassLineIndex(null)}
                onChange={(event) => {
                  const level = event.target.value;
                  const subjectAvailable = books.some(
                    (book) => book.series === line.publication &&
                      book.subject === line.subject &&
                      book.level === level,
                  );
                  updateLine(index, {
                    level,
                    subject: level && !subjectAvailable ? "" : line.subject,
                    bookId: "",
                    search: "",
                  });
                }}
                required={lineStarted}
              >
                <option value="">Select class</option>
                {availableClasses.map((level) => <option key={level} value={level}>{level}</option>)}
              </select>
              {!line.publication && <small>Choose a publication to enable class selection.</small>}
              <button
                className="inline-link order-line__add-class"
                type="button"
                disabled={!line.publication || !line.subject || !line.level || lines.length >= 25}
                onClick={() => addClassForSubject(index, line)}
                aria-label={line.subject ? `Add another class for ${line.subject}` : "Choose a publication, subject, and class first"}
                title={!line.level ? "Choose a publication, subject, and class first" : undefined}
              >
                Add another class
              </button>
              {classAddedForLineIndex === index && (
                <small role="status">Added a row below for {line.subject}. Choose its class and book, then set its quantity.</small>
              )}
            </div>

            <div className="field-group order-line__book">
              <label htmlFor={`order-book-search-${index}`}>Book</label>
              <SearchableBookPicker
                id={`order-book-search-${index}`}
                books={books.filter((book) => book.series === line.publication && book.subject === line.subject && book.level === line.level)}
                value={line.search}
                onChange={(search) => updateLine(index, { search, bookId: "" })}
                onSelect={(book) => updateLine(index, { bookId: book.id, search: book.title })}
                selectionComplete={Boolean(line.publication && line.subject && line.level)}
              />
              {line.level && !line.bookId && (
                <small className="order-book-hint">
                  {books.some((book) => book.series === line.publication && book.subject === line.subject && book.level === line.level)
                    ? "Choose a book from the search suggestions."
                    : "No books are listed for this publication, subject and class. Choose another option."}
                </small>
              )}
            </div>

            <div className="field-group order-line__quantity">
              <label htmlFor={`order-quantity-${index}`}>Quantity</label>
              <input
                id={`order-quantity-${index}`}
                type="number"
                min={1}
                max={1000}
                value={line.quantity}
                onChange={(event) => updateLine(index, { quantity: Math.max(1, Number(event.target.value) || 1) })}
                required
              />
            </div>
            <button
              className="inline-link order-line__remove"
              type="button"
              onClick={() => setLines((current) => current.length === 1 ? [emptyOrderLine()] : current.filter((_, itemIndex) => itemIndex !== index))}
              aria-label={`Remove book ${index + 1}`}
            >
              Remove
            </button>
          </div>
          );
        })}
        <button
          className="inline-button"
          type="button"
          disabled={lines.length >= 25}
          onClick={() => setLines((current) => [...current, emptyOrderLine()])}
        >
          Add another book
        </button>
      </section>

      <aside className="panel panel--accent">
        <h3>Order summary</h3>
        {submittedOrder && (
          <div className="order-submitted-details" role="status">
            <p><strong>Order details · {submittedOrder.id.slice(0, 8).toUpperCase()}</strong></p>
            {submittedOrder.requestType === "typed" ? (
              <p>Typed request: {submittedOrder.requestText}</p>
            ) : submittedOrder.items.map((item, index) => (
              <p key={`${item.title}-${index}`}>
                {item.quantity} × {item.title} — {item.unitPrice === 0 ? "Price pending" : `GHS ${item.unitPrice.toFixed(2)}`}
              </p>
            ))}
            <p>
              {submittedOrder.pricingStatus === "pending"
                ? "We’ll contact you to confirm the final price."
                : `Order total: GHS ${submittedOrder.totalAmount.toFixed(2)}`}
            </p>
            <a className="inline-link" href="/orders/account">View order history or request changes</a>
          </div>
        )}
        {isTextOnlyRequest ? (
          <div className="summary-line">
            <span>Typed book request</span>
            <strong>Price pending</strong>
          </div>
        ) : selectedOrderLines.map((line, index) => (
          <div className="summary-line" key={`${line.bookId || "unselected"}-${index}`}>
            <span>{line.book ? `${line.quantity} × ${line.book.title}` : `Book ${index + 1}: not selected`}</span>
            <strong>{line.book?.price === null ? "Price pending" : `GHS ${((line.book?.price ?? 0) * line.quantity).toFixed(2)}`}</strong>
          </div>
        ))}
        {!selectedOrderLines.length && !isTextOnlyRequest && <p>Select books or describe a request in the order notes.</p>}
        {!isTextOnlyRequest && (
          <>
            <div className="summary-line">
              <span>Total books</span>
              <strong>{totalQuantity}</strong>
            </div>
            <div className="summary-total">
              <span>{hasPendingPrice ? "Current subtotal" : "Total payable"}</span>
              <strong>{hasPendingPrice ? `GHS ${total.toFixed(2)} + price pending` : `GHS ${total.toFixed(2)}`}</strong>
            </div>
          </>
        )}
        {isTextOnlyRequest && <div className="summary-total"><span>Quote request</span><strong>Price pending</strong></div>}
        {hasPendingPrice && <p className="order-confirmation-note">The final total will be confirmed by our team before payment is due.</p>}
        {error && <p className="admin-error" role="alert">{error}</p>}
        {success && <p className="admin-success" role="status">{success}</p>}
        {!canSubmitOrder && (
          <p className="order-confirmation-note" role="status">
            {hasIncompleteLine
              ? "Complete or remove every started class row. Select a book from its search suggestions for each class."
              : "Select at least one book, or describe your request in the order notes, to place an order."}
          </p>
        )}
        <button className="primary-button" type="submit" disabled={submitting || !canSubmitOrder}>
          {submitting ? "Submitting order..." : "Place order"}
        </button>
        <p className="order-confirmation-note">After we mark your order as supplied, we’ll email you a secure link to confirm you received it.</p>
      </aside>
      <label className="sr-only" aria-hidden="true">
        Leave this field empty
        <input name="website" tabIndex={-1} autoComplete="off" value="" readOnly />
      </label>
    </form>
  );
}
