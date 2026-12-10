import { getCatalogueBooks, supabaseRequest } from "./supabase";
import {
  calculateDiscountedLineAmounts,
  calculateOrderTotals,
  isOrderDiscountRate,
} from "./order-pricing";

type OrderLineInput = {
  bookId: string;
  quantity: number;
};

type CreateCustomerOrderInput = {
  name: string;
  contactPerson: string;
  email: string;
  phone: string;
  school: string;
  location: string;
  notes: string;
  items: OrderLineInput[];
  amountPaid?: number;
  allowUnpriced?: boolean;
  orderSource: "customer" | "admin";
  existingCustomerId?: string;
  paymentMethod?: "momo" | "bank" | "cash";
  discountPercent?: number;
};

type CreatedOrder = {
  order_id: string;
  customer_id: string;
  total_amount: number;
};

type CustomerContactInput = Pick<CreateCustomerOrderInput, "name" | "contactPerson" | "email" | "phone" | "school" | "location">;

export class OrderValidationError extends Error {}

function clean(value: string, key: string, maxLength: number) {
  const cleaned = value.trim();
  if (cleaned.length > maxLength) {
    throw new OrderValidationError(`${key} must be ${maxLength} characters or fewer.`);
  }
  return cleaned;
}

function cleanCustomerContact(input: CustomerContactInput) {
  const name = clean(input.name, "Customer name", 180);
  const contactPerson = clean(input.contactPerson, "Contact person", 180);
  const email = clean(input.email, "Email address", 254).toLowerCase();
  const phone = clean(input.phone, "Phone number", 40);
  const school = clean(input.school, "School", 180);
  const location = clean(input.location, "Location", 180);

  if (!name || !contactPerson || !phone || !location || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new OrderValidationError("Customer name, contact person, phone number, valid email address, and location are required.");
  }

  return { name, contactPerson, email, phone, school, location };
}

export async function createCustomerOrder(input: CreateCustomerOrderInput) {
  const { name, contactPerson, email, phone, school, location } = cleanCustomerContact(input);
  const notes = clean(input.notes, "Order notes", 2000);
  const discountPercent = input.discountPercent ?? 0;
  if (input.existingCustomerId && input.orderSource !== "admin") {
    throw new OrderValidationError("Only admin-recorded orders can be linked to an existing customer.");
  }
  if (!isOrderDiscountRate(discountPercent) || (input.orderSource !== "admin" && discountPercent !== 0)) {
    throw new OrderValidationError("Choose a valid order discount.");
  }

  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 25) {
    throw new OrderValidationError("Choose between 1 and 25 book lines.");
  }

  const books = await getCatalogueBooks();
  const booksById = new Map(books.map((book) => [book.id, book]));
  const lines = input.items.map((item) => {
    const book = booksById.get(item.bookId);
    if (!book) throw new OrderValidationError("One or more selected books are no longer available.");
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000) {
      throw new OrderValidationError("Each book quantity must be between 1 and 1,000.");
    }
    if (book.price === null && !input.allowUnpriced) {
      throw new OrderValidationError(`The price for "${book.title}" must be confirmed before it can be ordered.`);
    }

    return {
      book_id: book.id,
      book_title: book.title,
      quantity: item.quantity,
      unit_price: book.price ?? 0,
      discount_percent: discountPercent,
      pricePending: book.price === null,
    };
  });
  const pricingStatus = lines.some((line) => line.pricePending) ? "pending" : "confirmed";
  const totalAmount = calculateOrderTotals(lines.map((line) => ({
    quantity: line.quantity,
    unitPrice: line.unit_price,
    discountPercent: line.discount_percent,
  }))).total;
  const amountPaid = input.amountPaid ?? 0;
  if (!Number.isFinite(amountPaid) || amountPaid < 0 || amountPaid > totalAmount) {
    throw new OrderValidationError("Amount paid cannot exceed the current order total.");
  }
  if (amountPaid > 0 && input.orderSource === "admin" && !input.paymentMethod) {
    throw new OrderValidationError("Select the payment method for the amount received.");
  }

  const created = await supabaseRequest<CreatedOrder[]>(
    input.existingCustomerId
      ? "/rest/v1/rpc/create_customer_order_for_existing_customer_with_contact"
      : "/rest/v1/rpc/create_customer_order_with_contact",
    {
      method: "POST",
      body: JSON.stringify({
        ...(input.existingCustomerId ? { p_customer_id: input.existingCustomerId } : {}),
        p_name: name,
        p_contact_person: contactPerson,
        p_email: email,
        p_phone: phone,
        p_school: school,
        p_location: location,
        p_notes: notes,
        p_items: lines.map((line) => ({
          book_id: line.book_id,
          book_title: line.book_title,
          quantity: line.quantity,
          unit_price: line.unit_price,
          discount_percent: line.discount_percent,
        })),
        p_amount_paid: amountPaid,
        p_order_source: input.orderSource,
        p_pricing_status: pricingStatus,
        p_payment_method: input.paymentMethod ?? "legacy",
      }),
    },
  );
  const order = created[0];
  if (!order?.order_id || !order.customer_id) {
    throw new Error("The order was not saved. Please try again.");
  }

  return {
    id: order.order_id,
    customerId: order.customer_id,
    totalAmount: Number(order.total_amount),
    requestType: "catalogue" as const,
    pricingStatus,
    items: lines.map((line) => ({
      bookId: line.book_id,
      title: line.book_title,
      quantity: line.quantity,
      unitPrice: line.unit_price,
      lineTotal: calculateDiscountedLineAmounts(
        line.quantity,
        line.unit_price,
        line.discount_percent,
      ).total,
    })),
  };
}

export async function createCustomerTextRequest(
  input: CustomerContactInput & { request: string },
) {
  const { name, contactPerson, email, phone, school, location } = cleanCustomerContact(input);
  const request = clean(input.request, "Book request", 2000);
  if (!request) throw new OrderValidationError("Describe the books you need in the order notes.");

  const created = await supabaseRequest<CreatedOrder[]>(
    "/rest/v1/rpc/create_customer_text_request_with_contact",
    {
      method: "POST",
      body: JSON.stringify({
        p_name: name,
        p_contact_person: contactPerson,
        p_email: email,
        p_phone: phone,
        p_school: school,
        p_location: location,
        p_request: request,
      }),
    },
  );
  const order = created[0];
  if (!order?.order_id || !order.customer_id) {
    throw new Error("The request was not saved. Please try again.");
  }

  return {
    id: order.order_id,
    customerId: order.customer_id,
    totalAmount: Number(order.total_amount),
    requestType: "typed" as const,
    pricingStatus: "pending" as const,
    items: [],
  };
}
