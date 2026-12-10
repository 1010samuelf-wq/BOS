// Just Cake's public menu: a browse-only shop window. Categories along the
// top, filters on the side, search, sort, and a grid of products that open up
// larger. There is no basket and no online ordering on purpose: to order,
// customers call the shop. The phone number is deliberately not printed here.

import { useEffect, useMemo, useRef, useState } from "react";

import { listCategories, listProducts, type PublicProduct } from "./api";
import { applyFilters, money, PRICE_BANDS, SORTS, type SortKey } from "./catalog";
import logo from "./logo.png";

const CALL = "To place an order, please call us.";

/** The category in the address (?category=…), so a link can open on one. */
function categoryFromUrl(): string[] {
  const c = new URLSearchParams(window.location.search).get("category");
  return c ? [c] : [];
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

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="filter-group">
      <button className="filter-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="filter-caret">{open ? "⌃" : "⌄"}</span> {title}
      </button>
      {open && <div className="filter-body">{children}</div>}
    </div>
  );
}

export default function App() {
  const [products, setProducts] = useState<PublicProduct[] | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [picked, setPicked] = useState<string[]>(categoryFromUrl);
  const [bands, setBands] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("featured");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    listProducts().then(setProducts).catch(() => setLoadError(true));
    listCategories().then(setCategories).catch(() => setCategories([]));
  }, []);

  // Keep the address in step with a single picked category, so it can be shared.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (picked.length === 1) url.searchParams.set("category", picked[0]);
    else url.searchParams.delete("category");
    window.history.replaceState(null, "", url);
  }, [picked]);

  const all = products ?? [];
  // Only categories that have something in them, in the shop's own order.
  const shown = useMemo(() => categories.filter((c) => all.some((p) => p.category === c)), [categories, all]);
  const count = (c: string) => all.filter((p) => p.category === c).length;
  const visible = useMemo(
    () => applyFilters(all, { categories: picked, bands, search, sort }),
    [all, picked, bands, search, sort],
  );
  const toggle = (list: string[], set: (v: string[]) => void, key: string) =>
    set(list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);
  const only = (c: string | null) => {
    setPicked(c ? [c] : []);
    setFiltersOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const title = picked.length === 1 ? picked[0] : "Our Menu";
  const filtering = picked.length > 0 || bands.length > 0 || search.trim() !== "";

  return (
    <div className="site">
      <div className="announce">{CALL}</div>

      <header className="topbar">
        <div className="topbar-inner">
          <button className="brand" onClick={() => only(null)} aria-label="Just Cake — all products">
            <img src={logo} alt="Just Cake" />
          </button>
          <nav className="nav" aria-label="Categories">
            <button className={`nav-link${picked.length === 0 ? " is-active" : ""}`} onClick={() => only(null)}>Shop all</button>
            {shown.map((c) => (
              <button key={c} className={`nav-link${picked.length === 1 && picked[0] === c ? " is-active" : ""}`} onClick={() => only(c)}>
                {c}
              </button>
            ))}
          </nav>
          <button className="icon-btn" aria-label="Search" onClick={() => searchRef.current?.focus()}>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" />
            </svg>
          </button>
        </div>
      </header>

      <main className="shop">
        <h1 className="shop-title">{title}</h1>

        <div className="shop-body">
          <aside className={`filters${filtersOpen ? " is-open" : ""}`} aria-label="Filters">
            <div className="filters-mobile-head">
              <strong>Filters</strong>
              <button className="link" onClick={() => setFiltersOpen(false)}>Done</button>
            </div>
            <FilterGroup title="Category">
              {shown.map((c) => (
                <label key={c} className="check">
                  <input type="checkbox" checked={picked.includes(c)} onChange={() => toggle(picked, setPicked, c)} />
                  <span>{c}</span><span className="check-count">({count(c)})</span>
                </label>
              ))}
            </FilterGroup>
            <FilterGroup title="Price">
              {PRICE_BANDS.map((b) => (
                <label key={b.key} className="check">
                  <input type="checkbox" checked={bands.includes(b.key)} onChange={() => toggle(bands, setBands, b.key)} />
                  <span>{b.label}</span>
                </label>
              ))}
            </FilterGroup>
            {filtering && (
              <button className="link clear" onClick={() => { setPicked([]); setBands([]); setSearch(""); }}>Clear all</button>
            )}
          </aside>

          <section className="results">
            <label className="search">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" />
              </svg>
              <input ref={searchRef} type="search" placeholder="Search products" value={search}
                onChange={(e) => setSearch(e.target.value)} aria-label="Search products" />
            </label>

            <div className="toolbar">
              <button className="filters-toggle" onClick={() => setFiltersOpen(true)}>
                Filters{picked.length + bands.length > 0 ? ` (${picked.length + bands.length})` : ""}
              </button>
              <span className="result-count"><b>{visible.length}</b> {visible.length === 1 ? "Product" : "Products"}</span>
              <label className="sort">
                <span>Sort</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
                  {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              </label>
            </div>

            {loadError ? (
              <p className="state">We couldn't load the menu. Please try again shortly.</p>
            ) : !products ? (
              <p className="state">Loading the menu…</p>
            ) : visible.length === 0 ? (
              <p className="state">Nothing matches.{" "}
                <button className="link" onClick={() => { setPicked([]); setBands([]); setSearch(""); }}>Show everything</button>
              </p>
            ) : (
              <div className="grid">
                {visible.map((p) => <ProductCard key={p.id} p={p} onOpen={() => setViewing(p.id)} />)}
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="footer">
        <img src={logo} alt="Just Cake" className="footer-logo" />
        <p className="footer-call">{CALL}</p>
      </footer>

      {filtersOpen && <div className="filters-scrim" onClick={() => setFiltersOpen(false)} />}
      {viewing !== null && products?.some((p) => p.id === viewing) && (
        <ProductViewer product={products.find((p) => p.id === viewing)!} onClose={() => setViewing(null)} />
      )}
    </div>
  );
}
