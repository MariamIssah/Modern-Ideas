import Link from "next/link";
import { SupportTicketForm } from "./SupportTicketForm";

const frequentlyAskedQuestions = [
  {
    question: "How do I place an order?",
    answer: "Open Orders, enter your contact details, choose the books and quantities you need, then submit. You can also send a quote request if you are not sure which books to choose.",
  },
  {
    question: "What if my school or organization is not listed?",
    answer: "Type its name into the School field. You can still submit your order when it is not in the suggestions.",
  },
  {
    question: "How do I check an order or payment?",
    answer: "Use My orders to request secure access to your order history. Payments remain pending until the Modern Ideas team verifies them.",
  },
  {
    question: "Can I change or cancel an order?",
    answer: "You can request changes or cancellation from your order details before the order is supplied. Contact our team if you need help.",
  },
  {
    question: "How do I get a printed invoice or receipt?",
    answer: "Open the saved order from your customer account. An invoice is available after the order details and prices are confirmed; a receipt is available after payment is confirmed.",
  },
  {
    question: "How can I get help with the website?",
    answer: "Call one of the numbers below, email us, or send a support ticket using the form on this page.",
  },
];

export default function ContactPage() {
  return (
    <main className="page-shell">
      <div className="page-intro">
        <p className="eyebrow">Contact and support</p>
        <h2>Speak with the Modern Ideas Enterprise team</h2>
        <p>Connect with the sales and admin team for school supply orders, bulk book lists and regular delivery schedules.</p>
      </div>

      <div className="contact-grid">
        <div className="panel">
          <h3>Company details</h3>
          <ul className="contact-list">
            <li><strong>Company:</strong> Modern Ideas Enterprise</li>
            <li><strong>Focus:</strong> School books for nursery to senior high</li>
            <li><strong>Email:</strong> <a href="mailto:modernideasenterprise@gmail.com">modernideasenterprise@gmail.com</a></li>
            <li><strong>Call:</strong> <a href="tel:+233256125886">0256125886</a>, <a href="tel:+233256125887">0256125887</a>, <a href="tel:+233246897911">0246897911</a></li>
            <li><strong>Location:</strong> Takoradi, Ghana</li>
          </ul>
        </div>

        <div className="panel panel--accent">
          <h3>Need a quick quote?</h3>
          <p>Share the school, class level and quantity and our team will recommend the right book pack and discount.</p>
          <Link href="/orders" className="primary-button">
            Request a quote
          </Link>
        </div>
      </div>

      <section className="panel contact-faq">
        <h3>Frequently asked questions</h3>
        <p>Quick answers to common questions about ordering and using your account.</p>
        <div className="contact-faq__list">
          {frequentlyAskedQuestions.map(({ question, answer }) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="panel contact-ticket">
        <div>
          <p className="eyebrow">Customer support</p>
          <h3>Send us a support ticket</h3>
          <p>Tell us what happened and include an email or phone number so our team can get back to you.</p>
        </div>
        <SupportTicketForm />
      </section>
    </main>
  );
}
