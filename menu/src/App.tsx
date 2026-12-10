// Just Cake's public menu: a browse-only shop window. The logo centred at the
// top, categories under it, then search, sort and a grid of products that
// open up larger. There is no basket and no online ordering on purpose: to
// order, customers call the shop. The phone number is deliberately not printed.

import { useEffect, useMemo, useRef, useState } from "react";

import { listCategories, listProducts, type PublicProduct } from "./api";
import { applyFilters, money, SORTS, type SortKey } from "./catalog";
import logo from "./logo.png";

const CALL = "To place an order, please call us.";

/** The category in the address (?category=…), so a link can open on one. */
function categoryFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get("category");
}

function ProductCard({ p, onOpen }: { p: PublicProduct; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <button className="product" onClick={onOpen} aria-label={`View ${p.name}`}>
      <span className="product-photo">
        {p.photo_url && !broken
          ? <img src={p.photo_url} alt="" loading="lazy" onError={() => setBroken(true)} />
          : <span className="product-empty" aria-hidden="true">🍰</span>}
        {p.photos.length > 1 && <span className="product-more">{p.photos.length} photos</span>}
      </span>
      <span className="product-name">{p.name}</span>
      <span className="product-price">{money(p.price)}</span>
    </button>
  );
}

/** One product, opened up: big photos, the description, and how to order. */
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
      <div className="viewer" role="dialog" aria-label={product.name} onClick={(e) => e.stopPropagation()}>
        <button className="viewer-close" onClick={onClose} aria-label="Close">✕</button>
        <div className="viewer-stage">
          {photos[index] ? <img src={photos[index]} alt={product.name} /> : <div className="viewer-empty">🍰</div>}
          {photos.length > 1 && (
            <>
              <button className="viewer-arrow left" onClick={() => step(-1)} aria-label="Previous photo">‹</button>
              <button className="viewer-arrow right" onClick={() => step(1)} aria-label="Next photo">›</button>
            </>
          )}
        </div>
        {photos.length > 1 && (
          <div className="viewer-thumbs">
            {photos.map((url, i) => (
              <button key={url} className={`viewer-thumb${i === index ? " is-active" : ""}`} onClick={() => setIndex(i)}>
                <img src={url} alt="" />
              </button>
            ))}
          </div>
        )}
        <div className="viewer-info">
          {product.category && <div className="viewer-category">{product.category}</div>}
          <h2 className="viewer-name">{product.name}</h2>
          <div className="viewer-price">{money(product.price)}</div>
          {product.description && <p className="viewer-description">{product.description}</p>}
          <p className="viewer-call">📞 {CALL}</p>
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
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("featured");
  const [viewing, setViewing] = useState<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    listProducts().then(setProducts).catch(() => setLoadError(true));
    listCategories().then(setCategories).catch(() => setCategories([]));
  }, []);

  // Keep the address in step with the category, so it can be shared.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (category) url.searchParams.set("category", category);
    else url.searchParams.delete("category");
    window.history.replaceState(null, "", url);
  }, [category]);

  const all = products ?? [];
  // Only categories that have something in them, in the shop's own order.
  const shown = useMemo(() => categories.filter((c) => all.some((p) => p.category === c)), [categories, all]);
  const visible = useMemo(
    () => applyFilters(all, { categories: category ? [category] : [], bands: [], search, sort }),
    [all, category, search, sort],
  );
  const pick = (c: string | null) => {
    setCategory(c);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="site">
      <div className="announce">{CALL}</div>

      <header className="topbar">
        <div className="topbar-row">
          <span className="topbar-side" />
          <button className="brand" onClick={() => pick(null)} aria-label="Just Cake — all products">
            <img src={logo} alt="Just Cake" />
          </button>
          <span className="topbar-side right">
            <button className="icon-btn" aria-label="Search" onClick={() => searchRef.current?.focus()}>
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" />
              </svg>
            </button>
          </span>
        </div>
        <nav className="nav" aria-label="Categories">
          <button className={`nav-link${category === null ? " is-active" : ""}`} onClick={() => pick(null)}>Shop all</button>
          {shown.map((c) => (
            <button key={c} className={`nav-link${category === c ? " is-active" : ""}`} onClick={() => pick(c)}>
              {c}
            </button>
          ))}
        </nav>
      </header>

      <main className="shop">
        <h1 className="shop-title">{category ?? "Our Products"}</h1>

        <label className="search">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" />
          </svg>
          <input ref={searchRef} type="search" placeholder="Search products" value={search}
            onChange={(e) => setSearch(e.target.value)} aria-label="Search products" />
        </label>

        <div className="toolbar">
          <span className="result-count"><b>{visible.length}</b> {visible.length === 1 ? "Product" : "Products"}</span>
          <label className="sort">
            <span>Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
        </div>

        {loadError ? (
          <p className="state">We couldn't load our products. Please try again shortly.</p>
        ) : !products ? (
          <p className="state">Loading our products…</p>
        ) : visible.length === 0 ? (
          <p className="state">Nothing matches.{" "}
            <button className="link" onClick={() => { setCategory(null); setSearch(""); }}>Show everything</button>
          </p>
        ) : (
          <div className="grid">
            {visible.map((p) => <ProductCard key={p.id} p={p} onOpen={() => setViewing(p.id)} />)}
          </div>
        )}
      </main>

      <footer className="footer">
        <img src={logo} alt="Just Cake" className="footer-logo" />
        <p className="footer-call">{CALL}</p>
      </footer>

      {viewing !== null && products?.some((p) => p.id === viewing) && (
        <ProductViewer product={products.find((p) => p.id === viewing)!} onClose={() => setViewing(null)} />
      )}
    </div>
  );
}
