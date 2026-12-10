import Image from "next/image";
import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="topbar">
      <div className="brand-wrap">
        <div className="brand-mark">
          <Image
            src="/modern-ideas-logo.png"
            alt="Modern Ideas Enterprise logo"
            width={48}
            height={48}
          />
        </div>
        <div>
          <h1>MODERN IDEAS ENTERPRISE</h1>
          <p className="brand-location">Takoradi, Ghana</p>
        </div>
      </div>

      <nav className="nav" aria-label="Main navigation">
        <Link href="/">Home</Link>
        <Link href="/series">Series</Link>
        <Link href="/classes">Classes</Link>
        <Link href="/stock">Books</Link>
        <Link href="/orders">Orders</Link>
        <Link href="/orders/account">My orders</Link>
        <Link href="/contact">Contact</Link>
      </nav>
    </header>
  );
}
