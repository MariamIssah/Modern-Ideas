export const ORDER_DISCOUNT_RATES = [0, 10, 15, 20, 25] as const;

export function isOrderDiscountRate(value: unknown): value is (typeof ORDER_DISCOUNT_RATES)[number] {
  return typeof value === "number" && ORDER_DISCOUNT_RATES.some((rate) => rate === value);
}

export function calculateDiscountedLineAmounts(
  quantity: number,
  unitPrice: number,
  discountPercent: number,
) {
  const subtotalCents = Math.round(quantity * unitPrice * 100);
  const totalCents = Math.round(subtotalCents * (100 - discountPercent) / 100);
  return {
    subtotal: subtotalCents / 100,
    discount: (subtotalCents - totalCents) / 100,
    total: totalCents / 100,
  };
}

export function calculateOrderTotals(
  items: Array<{ quantity: number; unitPrice: number; discountPercent?: number }>,
  discountOverride?: number,
) {
  const totals = items.reduce(
    (result, item) => {
      const line = calculateDiscountedLineAmounts(
        item.quantity,
        item.unitPrice,
        discountOverride ?? item.discountPercent ?? 0,
      );
      return {
        subtotalCents: result.subtotalCents + Math.round(line.subtotal * 100),
        discountCents: result.discountCents + Math.round(line.discount * 100),
        totalCents: result.totalCents + Math.round(line.total * 100),
      };
    },
    { subtotalCents: 0, discountCents: 0, totalCents: 0 },
  );
  return {
    subtotal: totals.subtotalCents / 100,
    discount: totals.discountCents / 100,
    total: totals.totalCents / 100,
  };
}

export function calculateOrderPaymentSummary(
  totalAmount: number,
  amountPaid: number,
  pendingPaymentAmounts: readonly number[] = [],
) {
  const toCents = (amount: number) => Number.isFinite(amount) ? Math.round(amount * 100) : 0;
  const totalCents = Math.max(0, toCents(totalAmount));
  const paidCents = Math.max(0, toCents(amountPaid));
  const pendingCents = pendingPaymentAmounts.reduce(
    (sum, amount) => sum + Math.max(0, toCents(amount)),
    0,
  );

  return {
    total: totalCents / 100,
    paid: paidCents / 100,
    pending: pendingCents / 100,
    balance: Math.max(0, totalCents - paidCents - pendingCents) / 100,
  };
}
