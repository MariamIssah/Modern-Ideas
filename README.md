# Modern Ideas Enterprise website

The website catalogue includes the supplied book covers and supports admin-managed publications,
book details, prices and cover images.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Configure the catalogue admin

The admin uses Supabase for persistent publication/book records, customer profiles, order history
and image storage.

1. Create a Supabase project.
2. Run all SQL migrations in `supabase/migrations` in filename order, including
   `20261207110000_catalog_book_overrides.sql`,
   `20261207120000_order_discount_notifications_and_agents.sql`, and
   `20261208190000_customer_directory.sql`,
   `20261209100000_delivery_confirmation_payment_gate.sql`,
   `20261209110000_required_customer_contact_details.sql`, and
   `20261210110000_customer_access_request_cooldown.sql`, and
   `20261210120000_order_payment_balance_guard.sql`.
3. Copy `.env.example` to `.env.local`.
4. Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD`, and `ADMIN_SESSION_SECRET`.
   Use an admin password with at least 16 characters and a session secret with at least 32 characters.
5. Keep the service role key and admin settings server-side. Do not prefix them with `NEXT_PUBLIC_`
   or commit `.env.local`.
6. Restart the site and open [http://localhost:3000/admin](http://localhost:3000/admin).
In the Catalogue tab, admins can add books and edit existing titles, publications, subjects, levels,
prices, and cover images.
The Stock tab tracks catalogue inventory by publication and class. Admins can enter quantities
for multiple classes in one save; supplied orders deduct stock, confirmed returns add it back, and
manual count adjustments are recorded in the movement history. Run all SQL migrations in filename
order before using stock tracking.

Customer sign-in uses a secure, single-use link sent through the app's Gmail sender. The link expires
after 15 minutes, and a new link can be requested once per hour. Returning customers can re-enter
their email to reopen an active verified session without requesting another link; access is locked
when they leave the My Orders area or sign out. This flow does not use Supabase Auth email templates
or require its custom SMTP settings.

Supply confirmations and payment receipts are sent through Gmail. Set `GMAIL_USER` to the sending
Gmail account and `GMAIL_APP_PASSWORD` to an App Password created for that account (Google 2-Step
Verification must be enabled). Set `APP_BASE_URL` to the public website URL used in email links,
and optionally set `EMAIL_REPLY_TO`. Keep the App Password private and in `.env.local`; never commit
it. Customers use a secure one-time link to access only their own orders and documents.
The Contact page includes FAQs, tap-to-call company numbers, and a support ticket form. Apply
`20261208200000_support_tickets.sql` in filename order before accepting tickets. Admins can review and
update ticket status in the Support tab. Tickets are saved
privately in Supabase; email notifications use the Gmail settings above and go to
`modernideasenterprise@gmail.com` by default. Set `SUPPORT_EMAIL` to override the notification
recipient. If email notification fails, the ticket remains saved and the customer is asked to call
for urgent help.

The ordering form lists priced and unpriced catalogue books. Unpriced entries can be submitted as
quote requests; an admin must confirm every price before payment or supply. Configure
`PAYMENT_MOBILE_MONEY_INSTRUCTIONS` and `PAYMENT_CASH_INSTRUCTIONS` with the instructions customers
should see. GCB transfer instructions show Johnson Afuugu Azure, account `4011011176610`; GTBank details
remain unchanged. Payments are submitted as MoMo, bank transfer, or cash and remain pending until an
admin verifies them. A receipt is available to download/print after confirmation. Customers can also submit a typed request in the
order notes without selecting books; an admin must add the catalogue lines and confirm their prices
before an invoice or payment is available. No payment gateway is connected.

The migrations seed publication names, create catalogue and operations tables, and configure the public-read
cover bucket. The customer order-history migration adds customer profiles and order line items, preserves
existing orders, and installs transactional order, price-update, payment-history, customer-access, and
return records. The typed-order-request migration stores text-only requests for admin itemization.
Catalogue and order writes are performed only by authenticated server routes (public order submissions
are validated server-side). Customers can review and change/cancel an order before it is supplied,
submit payment details for verification, and request a partial or full return after confirming receipt.
Admins have separate customer-order and manual-order views, can confirm supply/payment/returns, and both
parties can print/save invoices, confirmed payment receipts, and return credit notes from saved records.
Order fulfillment follows New → Confirmed → Preparing → Supplied → Receipt Confirmed. Customers can
submit payment only after confirming receipt; delivery issues can be reported for admin review instead.
Credit requests require admin approval and remain outstanding rather than counting as payments.
Admin-recorded payments are for money already received, such as walk-in cash. The delivery workflow and
payment gate are enforced by the `20261209100000_delivery_confirmation_payment_gate.sql` migration,
which must be applied before using these features. A database trigger also prevents multiple concurrent
payment submissions from exceeding an order's outstanding balance.
Customer and order forms require the customer/school/business name, contact person, phone, email, and
one location field. The latest contact-details migration stores the contact person on both customer
profiles and orders; existing records remain readable with blank contact-person values until updated.
When recording a manual order, admins can select an existing customer to reuse saved contact details;
new customers still require their contact information. Existing customers need an email on file for
order notifications.
The admin Customer directory lets staff add and edit school/organization, agent, and individual
profiles, search customers by name, email, phone, school, or ID, and expand a profile to review its
order history. Profile edits update the customer record used for future orders; existing order records
remain unchanged as historical snapshots. The
public order form offers search suggestions for registered school/organization names only; personal
customer details and order history are not exposed. Customers can type an organization name that is not
listed. Existing customer spreadsheets can be imported after their columns are reviewed and mapped.
Before the customer-directory migration is applied, legacy customer records remain readable, but
admins cannot add typed directory entries.
Customer profiles summarize linked orders and provide invoice search plus order-type and payment-status
filters. Agent type is summarized from the per-order Agent flag; account status reflects whether the
customer has open orders.
Admins manually choose a whole-order discount of 10%, 15%, 20%, or 25% and can mark Agent status
per order. When a customer order's discount is confirmed or changed, the customer receives an email
with the books and updated subtotal, discount, total, paid amount, and balance. The customer account
and invoices show the same breakdown. Order summaries also show payments awaiting admin confirmation.
Returns create a credit note; refunds/account credits are recorded separately and are not automated.
