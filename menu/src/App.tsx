// Just Cake's public menu: a browse-only shop window in the shop's own colours
// (cocoa and caramel, from the logo). Category buttons, one toolbar for
// search / price / sort, products grouped by category, and a product that
// opens up larger. No basket and no online ordering on purpose: to order,
// customers call the shop. The phone number is deliberately not printed.

import { useEffect, useMemo, useRef, useState } from "react";

import { listCategories, listProducts, type PublicProduct } from "./api";
import { applyFilters, money, PRICE_BANDS, SORTS, type SortKey } from "./catalog";
import logo from "./logo.png";

const CALL = "To place an order, please call us.";

/** A small picture for each category button. */
function iconFor(category: string): string {
  const c = category.toLowerCase();
  if (c.includes("cake")) return "🎂";
  if (c.includes("cookie")) return "🍪";
  if (c.includes("bread") || c.includes("challah") || c.includes("babka")) return "🍞";
  if (c.includes("platter") || c.includes("mini")) return "🧁";
  if (c.includes("dessert") || c.includes("individual")) return "🍮";
  if (c.includes("tart") || c.includes("pie")) return "🥧";
  if (c.includes("season") || c.includes("holiday")) return "✨";
  return "🍰";
}

function categoryFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get("category");
}

function ProductCard({ p, onOpen }: { p: PublicProduct; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <button className="card" onClick={onOpen} aria-label={`View ${p.name}`}>
      <span className="card-photo">
        {p.photo_url && !broken
          ? <img src={p.photo_url} alt="" loading="lazy" onError={() => setBroken(true)} />
          : <span className="card-empty" aria-hidden="true">{iconFor(p.category ?? "")}</span>}
      </span>
      <span className="card-body">
        <span className="card-name">{p.name}</span>
        {p.description && <span className="card-desc">{p.description}</span>}
        <span className="card-foot">
          <span className="card-price">{money(p.price)}</span>
          <span className="card-more">{p.photos.length > 1 ? `${p.photos.length} photos` : "Look closer"} →</span>
        </span>
      </span>
    </button>
  );
}

function ProductViewer({ product, onClose }: { product: PublicProduct; onClose: () => void }) {
  const photos = product.photos.length ? product.photos : product.photo_url ? [product.photo_url] : [];
  const [index, setIndex] = useState(0);
  const step = (by: number) => setIndex((i) => (i + by + photos.length) % photos.length);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (photos.length > 1 && e.key === "ArrowRight") step(1);
      if (photos.length > 1 && e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={product.name} onClick={(e) => e.stopPropagation()}>
        <button className="sheet-close" onClick={onClose} aria-label="Close">✕</button>
        <div className="sheet-photo">
          {photos[index] ? <img src={photos[index]} alt={product.name} />
            : <div className="sheet-empty">{iconFor(product.category ?? "")}</div>}
          {photos.length > 1 && (
            <>
              <button className="sheet-arrow left" onClick={() => step(-1)} aria-label="Previous photo">‹</button>
              <button className="sheet-arrow right" onClick={() => step(1)} aria-label="Next photo">›</button>
              <div className="sheet-dots">
                {photos.map((u, i) => (
                  <button key={u} className={i === index ? "is-on" : ""} onClick={() => setIndex(i)} aria-label={`Photo ${i + 1}`} />
                ))}
              </div>
            </>
          )}
        </div>
        <div className="sheet-info">
          {product.category && <span className="sheet-tag">{iconFor(product.category)} {product.category}</span>}
          <h2 className="sheet-name">{product.name}</h2>
          {product.description && <p className="sheet-desc">{product.description}</p>}
          <div className="sheet-price">{money(product.price)}</div>
          <div className="sheet-call">📞 {CALL}</div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [products, setProducts] = useState<PublicProduct[] | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [category, setCategory] = useState<string | null>(categoryFromUrl);
  const [band, setBand] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("featured");
  const [viewing, setViewing] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listProducts().then(setProducts).catch(() => setLoadError(true));
    listCategories().then(setCategories).catch(() => setCategories([]));
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (category) url.searchParams.set("category", category);
    else url.searchParams.delete("category");
    window.history.replaceState(null, "", url);
  }, [category]);

  const all = products ?? [];
  const shown = useMemo(() => categories.filter((c) => all.some((p) => p.category === c)), [categories, all]);
  const visible = useMemo(
    () => applyFilters(all, { categories: category ? [category] : [], bands: band ? [band] : [], search, sort }),
    [all, category, band, search, sort],
  );
  // "All" with nothing else picked reads like a printed menu: a section per
  // category. Anything narrower is one grid.
  const grouped = !category && !band && !search.trim() && sort === "featured";
  const sections = grouped
    ? [...shown, null].map((c) => ({ title: c, items: visible.filter((p) => (c === null ? !p.category || !shown.includes(p.category) : p.category === c)) }))
        .filter((s) => s.items.length > 0)
    : [{ title: null as string | null, items: visible }];
  const pick = (c: string | null) => {
    setCategory(c);
    menuRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const reset = () => { setCategory(null); setBand(null); setSearch(""); setSort("featured"); };

  return (
    <div className="site">
      <header className="hero">
        <div className="hero-inner">
          <div className="hero-logo"><img src={logo} alt="Just Cake" /></div>
          <div className="hero-text">
            <h1>Baked for your table</h1>
            <p>Browse our cakes, platters and pastries.</p>
            <span className="hero-call">📞 {CALL}</span>
          </div>
        </div>
      </header>

      <div className="rail" ref={menuRef}>
        <div className="rail-inner">
          <button className={`pill${category === null ? " is-on" : ""}`} onClick={() => pick(null)}>
            <span>🍰</span> Everything
          </button>
          {shown.map((c) => (
            <button key={c} className={`pill${category === c ? " is-on" : ""}`} onClick={() => pick(c)}>
              <span>{iconFor(c)}</span> {c}
            </button>
          ))}
        </div>
      </div>

      <main className="menu">
        <div className="tools">
          <label className="find">
            <span aria-hidden="true">🔎</span>
            <input type="search" placeholder="Find a cake, a cookie…" value={search}
              onChange={(e) => setSearch(e.target.value)} aria-label="Search the menu" />
          </label>
          <div className="prices" role="group" aria-label="Price">
            {PRICE_BANDS.map((b) => (
              <button key={b.key} className={`chip${band === b.key ? " is-on" : ""}`}
                onClick={() => setBand(band === b.key ? null : b.key)}>{b.label}</button>
            ))}
          </div>
          <label className="order">
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort">
              {SORTS.map((s) => <option key={s.key} value={s.key}>{s.key === "featured" ? "Our order" : s.label}</option>)}
            </select>
          </label>
        </div>

        {loadError ? (
          <p className="state">We couldn't load the menu. Please try again shortly.</p>
        ) : !products ? (
          <p className="state">Loading the menu…</p>
        ) : visible.length === 0 ? (
          <p className="state">Nothing matches that. <button className="link" onClick={reset}>See everything</button></p>
        ) : (
          <>
            {!grouped && (
              <div className="found">
                <span>{category ? <>{iconFor(category)} <b>{category}</b> · </> : null}{visible.length} {visible.length === 1 ? "item" : "items"}</span>
                <button className="link" onClick={reset}>Clear</button>
              </div>
            )}
            {sections.map((s) => (
              <section key={s.title ?? "all"} className="group">
                {grouped && (
                  <h2 className="group-title">
                    <span>{iconFor(s.title ?? "")}</span> {s.title ?? "More"}
                    <small>{s.items.length}</small>
                  </h2>
                )}
                <div className="cards">
                  {s.items.map((p) => <ProductCard key={p.id} p={p} onOpen={() => setViewing(p.id)} />)}
                </div>
              </section>
            ))}
          </>
        )}
      </main>

      <footer className="foot">
        <div className="foot-logo"><img src={logo} alt="Just Cake" /></div>
        <p>{CALL}</p>
      </footer>

      {viewing !== null && products?.some((p) => p.id === viewing) && (
        <ProductViewer product={products.find((p) => p.id === viewing)!} onClose={() => setViewing(null)} />
      )}
    </div>
  );
}
