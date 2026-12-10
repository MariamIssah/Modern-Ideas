import { createHash, randomBytes } from "node:crypto";
import nodemailer from "nodemailer";

export function isEmailConfigured() {
  return Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
}

async function sendEmail({
  email,
  subject,
  text,
  html,
  replyTo,
}: {
  email: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
}) {
  const user = process.env.GMAIL_USER;
  const appPassword = process.env.GMAIL_APP_PASSWORD;
  if (!user || !appPassword) {
    throw new Error("Email is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.");
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass: appPassword },
  });

  await transporter.sendMail({
    from: user,
    ...(replyTo || process.env.EMAIL_REPLY_TO ? { replyTo: replyTo || process.env.EMAIL_REPLY_TO } : {}),
    to: email,
    subject,
    text,
    html,
  });
}

export async function sendSupportTicketEmail({
  ticketId,
  name,
  email,
  phone,
  subject,
  message,
}: {
  ticketId: string;
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
}) {
  const reference = ticketId.slice(0, 8).toUpperCase();
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safePhone = escapeHtml(phone || "Not provided");
  const safeSubject = escapeHtml(subject);
  const safeMessage = escapeHtml(message).replaceAll("\n", "<br>");
  await sendEmail({
    email: process.env.SUPPORT_EMAIL || "modernideasenterprise@gmail.com",
    replyTo: email,
    subject: `Support ticket ${reference}: ${subject}`,
    text: `Support ticket ${reference}\n\nName: ${name}\nEmail: ${email}\nPhone: ${phone || "Not provided"}\n\nSubject: ${subject}\n\n${message}`,
    html: `<h2>Support ticket ${reference}</h2><p><strong>Name:</strong> ${safeName}<br><strong>Email:</strong> ${safeEmail}<br><strong>Phone:</strong> ${safePhone}</p><p><strong>Subject:</strong> ${safeSubject}</p><p>${safeMessage}</p>`,
  });
}

export function createReceiptConfirmationToken() {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    tokenHash: createHash("sha256").update(token).digest("hex"),
  };
}

export function hashReceiptConfirmationToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createCustomerAccessToken() {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    tokenHash: createHash("sha256").update(token).digest("hex"),
  };
}

export function hashCustomerAccessToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function sendReceiptConfirmationEmail({
  email,
  customerName,
  orderId,
  baseUrl,
  token,
}: {
  email: string;
  customerName: string;
  orderId: string;
  baseUrl: string;
  token: string;
}) {
  if (!baseUrl) throw new Error("Set APP_BASE_URL before sending customer confirmation emails.");

  const confirmationUrl = escapeHtml(new URL(`/orders/confirm/${token}`, baseUrl).toString());
  const safeName = escapeHtml(customerName);
  const reference = orderId.slice(0, 8).toUpperCase();
  await sendEmail({
    email,
    subject: `Please confirm receipt of order ${reference}`,
    text: `Hello ${customerName},\n\nOur records show that your order ${reference} has been supplied. Please confirm that you received it:\n${new URL(`/orders/confirm/${token}`, baseUrl).toString()}\n\nIf you have not received it, please contact Modern Ideas Enterprise.`,
    html: `<p>Hello ${safeName},</p><p>Our records show that your order <strong>${reference}</strong> has been supplied. Please confirm that you received it:</p><p><a href="${confirmationUrl}">Confirm receipt of my books</a></p><p>If you have not received it, please contact Modern Ideas Enterprise.</p>`,
  });
}

export async function sendCustomerAccessEmail({
  email,
  customerName,
  baseUrl,
  token,
}: {
  email: string;
  customerName: string;
  baseUrl: string;
  token: string;
}) {
  if (!baseUrl) throw new Error("Set APP_BASE_URL before sending customer access emails.");

  const accessUrl = new URL(`/orders/access/${token}`, baseUrl).toString();
  const safeUrl = escapeHtml(accessUrl);
  const safeName = escapeHtml(customerName);
  await sendEmail({
    email,
    subject: "Secure access to your Modern Ideas orders",
    text: `Hello ${customerName},\n\nUse this secure, one-time link to view your orders and documents. It expires in 15 minutes:\n${accessUrl}\n\nIf you did not request this link, you can ignore this email.`,
    html: `<p>Hello ${safeName},</p><p>Use this secure, one-time link to view your orders and documents. It expires in 15 minutes:</p><p><a href="${safeUrl}">Access my orders</a></p><p>If you did not request this link, you can ignore this email.</p>`,
  });
}

export async function sendPaymentConfirmationEmail({
  email,
  customerName,
  orderId,
  amount,
  paymentMethod,
  baseUrl,
}: {
  email: string;
  customerName: string;
  orderId: string;
  amount: number;
  paymentMethod: string;
  baseUrl: string;
}) {
  if (!baseUrl) throw new Error("Set APP_BASE_URL before sending payment confirmation emails.");

  const reference = orderId.slice(0, 8).toUpperCase();
  const accountUrl = escapeHtml(new URL("/orders/account", baseUrl).toString());
  const safeName = escapeHtml(customerName);
  const safeMethod = escapeHtml(paymentMethod);
  const amountText = `GHS ${amount.toFixed(2)}`;
  await sendEmail({
    email,
    subject: `Payment receipt for order ${reference}`,
    text: `Hello ${customerName},\n\nWe have confirmed your payment of ${amountText} by ${paymentMethod} for order ${reference}. Open your account to view and download the receipt:\n${new URL("/orders/account", baseUrl).toString()}`,
    html: `<p>Hello ${safeName},</p><p>We have confirmed your payment of <strong>${amountText}</strong> by ${safeMethod} for order <strong>${reference}</strong>.</p><p><a href="${accountUrl}">Open your orders to view and download the receipt</a></p>`,
  });
}

export async function sendOrderDiscountEmail({
  email,
  customerName,
  orderId,
  items,
  discountPercent,
  subtotal,
  discountAmount,
  totalAmount,
  amountPaid,
  balanceDue,
  baseUrl,
}: {
  email: string;
  customerName: string;
  orderId: string;
  items: Array<{ title: string; quantity: number; lineTotal: number }>;
  discountPercent: number;
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  baseUrl: string;
}) {
  if (!baseUrl) throw new Error("Set APP_BASE_URL before sending customer discount emails.");

  const reference = orderId.slice(0, 8).toUpperCase();
  const accountUrl = new URL("/orders/account", baseUrl).toString();
  const safeName = escapeHtml(customerName);
  const safeAccountUrl = escapeHtml(accountUrl);
  const itemText = items
    .map((item) => `${item.title} × ${item.quantity} — GHS ${item.lineTotal.toFixed(2)}`)
    .join("\n");
  const itemRows = items
    .map((item) => `<li>${escapeHtml(item.title)} × ${item.quantity} — GHS ${item.lineTotal.toFixed(2)}</li>`)
    .join("");
  const updateSummary = discountPercent > 0
    ? `A ${discountPercent}% discount has been applied to order ${reference}.`
    : `The previous discount has been removed from order ${reference}.`;

  await sendEmail({
    email,
    subject: `Order total updated for ${reference}`,
    text: `Hello ${customerName},\n\n${updateSummary}\n\n${itemText}\n\nSubtotal before discount: GHS ${subtotal.toFixed(2)}\nDiscount (${discountPercent}%): -GHS ${discountAmount.toFixed(2)}\nTotal after discount: GHS ${totalAmount.toFixed(2)}\nPaid and confirmed: GHS ${amountPaid.toFixed(2)}\nBalance due: GHS ${balanceDue.toFixed(2)}\n\nView your order details: ${accountUrl}`,
    html: `<p>Hello ${safeName},</p><p>${escapeHtml(updateSummary)}</p><ul>${itemRows}</ul><p>Subtotal before discount: <strong>GHS ${subtotal.toFixed(2)}</strong><br>Discount (${discountPercent}%): <strong>-GHS ${discountAmount.toFixed(2)}</strong><br>Total after discount: <strong>GHS ${totalAmount.toFixed(2)}</strong><br>Paid and confirmed: <strong>GHS ${amountPaid.toFixed(2)}</strong><br>Balance due: <strong>GHS ${balanceDue.toFixed(2)}</strong></p><p><a href="${safeAccountUrl}">View your order details</a></p>`,
  });
}
