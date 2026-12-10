import Link from "next/link";

const services = [
  {
    number: "01",
    title: "Publishing and book distribution",
    description: "Connecting learners, schools and communities with books and knowledge.",
  },
  {
    number: "02",
    title: "Educational materials",
    description: "Supplying learning resources that support teaching and everyday study.",
  },
  {
    number: "03",
    title: "Commercial printing",
    description: "Helping people and organizations turn ideas into quality printed materials.",
  },
  {
    number: "04",
    title: "Stationery",
    description: "Making essential stationery easier for schools, businesses and individuals to find.",
  },
  {
    number: "05",
    title: "Imports and exports",
    description: "Building connections to products and opportunities beyond local supply gaps.",
  },
  {
    number: "06",
    title: "General merchandise",
    description: "Bringing useful, dependable products within reach of customers and communities.",
  },
];

const values = [
  {
    number: "01",
    title: "Quality",
    description: "Providing dependable, high-quality products.",
  },
  {
    number: "02",
    title: "Innovation",
    description: "Promoting creativity and modern ideas.",
  },
  {
    number: "03",
    title: "Integrity",
    description: "Building trust through honesty and transparency.",
  },
  {
    number: "04",
    title: "Accessibility",
    description: "Making educational resources available to more people.",
  },
  {
    number: "05",
    title: "Customer satisfaction",
    description: "Putting our customers first.",
  },
  {
    number: "06",
    title: "Excellence",
    description: "Maintaining high standards in everything we do.",
  },
];

export default function Home() {
  return (
    <main className="page-shell home-page">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero__content">
          <p className="home-hero__eyebrow">Modern Ideas Enterprise · Takoradi, Ghana</p>
          <h2 id="home-title">Where Ideas Meet the Future.</h2>
          <p className="home-hero__summary">
            Books, learning resources and quality products that help education, business and
            communities move forward.
          </p>
          <div className="hero-actions">
            <Link href="/series" className="primary-btn">
              Explore our books
            </Link>
            <a href="#about" className="home-hero__text-link">
              Get to know us <span aria-hidden="true">↓</span>
            </a>
          </div>
          <div className="home-hero__trust">
            <span>Publishing</span>
            <span>Distribution</span>
            <span>Printing</span>
            <span>Merchandise</span>
          </div>
        </div>
        <div className="home-hero__caption">
          <span>Ideas grow when knowledge is within reach.</span>
        </div>
      </section>

      <section className="home-about home-section" id="about">
        <div className="home-section__heading">
          <p className="mini-label">About Modern Ideas Enterprise</p>
          <h2>Knowledge, ideas and quality products-connected.</h2>
        </div>
        <div className="home-about__copy">
          <p>
            Modern Ideas Enterprise is based in Takoradi, Ghana, and is engaged in publishing, book
            distribution, commercial printing, stationery, imports and exports, and general
            merchandise.
          </p>
          <p>
            We connect people with knowledge, ideas and dependable products that support education,
            business and everyday life.
          </p>
          <Link href="/contact" className="inline-link">
            Connect with our team <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>

      <section className="home-challenge home-section" aria-labelledby="challenge-title">
        <div className="home-challenge__intro">
          <p className="mini-label">The challenge we address</p>
          <h2 id="challenge-title">Essential resources should be easier to find.</h2>
          <p>
            Students, schools and communities can struggle to access quality, affordable learning
            materials. Businesses and individuals can also have difficulty finding reliable
            suppliers.
          </p>
        </div>
        <div className="home-challenge__answer">
          <span className="home-challenge__mark" aria-hidden="true">MI</span>
          <div>
            <p className="home-challenge__label">Our response</p>
            <h3>Bridging supply gaps with access and dependable service.</h3>
            <p>
              Through our publishing, import, export and distribution services, we work to make
              books, educational materials, printing, stationery and other essential products more
              readily available.
            </p>
            <Link href="/stock" className="inline-link">
              Browse the book catalogue <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>

      <section className="home-services home-section" aria-labelledby="services-title">
        <div className="home-section__heading home-section__heading--center">
          <p className="mini-label">What we do</p>
          <h2 id="services-title">Ideas into products and possibilities.</h2>
          <p>
            A connected range of services for schools, businesses, individuals and communities.
          </p>
        </div>
        <div className="home-card-grid home-card-grid--services">
          {services.map((service) => (
            <article className="home-info-card" key={service.number}>
              <span className="home-info-card__number">{service.number}</span>
              <h3>{service.title}</h3>
              <p>{service.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="home-values home-section" aria-labelledby="values-title">
        <div className="home-section__heading home-section__heading--center">
          <p className="mini-label">Our core values</p>
          <h2 id="values-title">The principles behind every idea.</h2>
        </div>
        <div className="home-card-grid home-card-grid--values">
          {values.map((value) => (
            <article className="home-value-card" key={value.number}>
              <span className="home-value-card__number">{value.number}</span>
              <div>
                <h3>{value.title}</h3>
                <p>{value.description}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="home-closing" aria-labelledby="closing-title">
        <p className="mini-label">Modern Ideas Enterprise</p>
        <h2 id="closing-title">Where Ideas Meet the Future.</h2>
        <p>Let’s make quality resources easier to access.</p>
        <div className="hero-actions">
          <Link href="/contact" className="primary-btn">
            Contact us
          </Link>
          <Link href="/series" className="secondary-btn">
            Explore the book series
          </Link>
        </div>
      </section>
    </main>
  );
}
