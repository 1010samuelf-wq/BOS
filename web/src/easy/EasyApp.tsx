// Just Cake Easy — every screen. Few words, big pictures, big buttons, one
// thing per screen. Anything that hands money over or closes an order asks for
// a second tap, so a brushed button can't do it by accident.
//
// What it deliberately leaves out: reports, settings, bookkeeping, and the
// problem checker (the owner's call — those live on the dashboard). The
// assistant is here, with the same confirm-before-anything-changes rule as on
// the dashboard.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { ApiRequestError } from "../api/client";
import * as api from "../api/endpoints";
import type {
  AssistantProposal,
  Company,
  EmployeeDetail,
  InboxPhoto,
  Order,
  Product,
  ProductFlag,
  ProductList,
  ProductListRow,
  ScannedOrder,
  ScannedVendorInvoice,
  ScanResult,
} from "../api/types";
import { stablePrefix } from "../assistant/partial";
import { byNameAndSize, matchesSearch } from "../settings/catalogView";
import { listLabel, loadDraft, oneSaved, rowProblem, saveDraft, startingRows } from "../settings/productListDraft";
import { brochurePages } from "../flyer/flyer";
import FlyerPage from "../flyer/FlyerPage";
import AiField from "../components/AiField";
import { streamChat } from "../assistant/stream";
import { useAuth } from "../auth/AuthContext";
import {
  add,
  count,
  dayOf,
  dollars,
  emojiFor,
  missing,
  takeOne,
  toPayload,
  totalCents,
  type Cart,
  type Customer,
} from "./cart";
import { customersByOwed, openOf, parseAmount, partlyPaid, recentEntries, recentPayments, unpaidBills, vendorsByOwed } from "./books";
import { blankForm, changes, formOf, formProblem, toCreate, type ProductForm } from "./products";
import { ALL, NO_PHOTO, isFull, matchList, nextPhoto, withoutPhoto } from "./photos";
import { orderFromScan, type OrderStart } from "./scanned";
import { hoursLabel, owedLabel, parseHours } from "./pay";
import { uploadBatch, type BatchResult } from "../settings/photoInbox";
import { dayLabel, groupByDay, timeOf } from "./upcoming";

type Screen = "home" | "order" | "today" | "books" | "scan" | "products" | "ask";

/** A PIN this long signs in without pressing ✓ (admin and manager PINs are 6). */
const AUTO_PIN = 6;

/** The Products filter for flagged names; can't clash with a real category. */
const TO_CHECK = "\u0000to-check";

const PEOPLE_COLORS = ["#ff7a59", "#4f8cff", "#2bb673", "#a35cff", "#ffb020", "#ff5c8a", "#14b8c4", "#8a6b4f"];

const errorText = (e: unknown) => (e instanceof ApiRequestError ? e.message : "Can't reach the shop's computer. Check the wifi.");

export default function EasyApp() {
  const { user } = useAuth();
  const [screen, setScreen] = useState<Screen>("home");
  // A scanned order form, handed to New order to check and save.
  const [start, setStart] = useState<OrderStart | null>(null);
  // A new person starts at home, not on whatever the last one left open.
  useEffect(() => {
    setScreen("home");
    setStart(null);
  }, [user?.id]);

  if (!user) return <SignIn />;
  const back = () => { setStart(null); setScreen("home"); };
  return (
    <div className="easy">
      {screen === "home" && <Home go={setScreen} />}
      {screen === "order" && <NewOrder onDone={back} start={start} />}
      {screen === "today" && <Today onBack={back} />}
      {screen === "books" && <Books onBack={back} />}
      {screen === "products" && <Products onBack={back} />}
      {screen === "scan" && <Scan onBack={back} onOrder={(st) => { setStart(st); setScreen("order"); }} />}
      {screen === "ask" && <Ask onBack={back} />}
    </div>
  );
}

/** `sub` for a screen inside a screen: its button goes back a step, not home. */
function TopBar({ title, onBack, sub = false }: { title: string; onBack: () => void; sub?: boolean }) {
  return (
    <div className="easy-top">
      <button className="easy-back" onClick={onBack}>{sub ? "← Back" : "← Home"}</button>
      <h1>{title}</h1>
    </div>
  );
}

// ---------------------------------------------------------------------------
// sign in
// ---------------------------------------------------------------------------
function SignIn() {
  const roster = useQuery({ queryKey: ["roster"], queryFn: api.fetchRoster });
  const { login } = useAuth();
  const [who, setWho] = useState<{ id: number; name: string; color: string } | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const enter = async (full: string) => {
    if (!who) return;
    setBusy(true);
    setError(null);
    try {
      await login({ user_id: who.id }, full);
    } catch (e) {
      setError(
        e instanceof ApiRequestError && e.code === "pin_not_set"
          ? "You don't have a PIN yet. Ask the manager to set one up."
          : errorText(e),
      );
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  if (!who) {
    return (
      <div className="easy easy-signin">
        <h1 className="easy-hello">👋 Who are you?</h1>
        {roster.isError && <p className="easy-error">{errorText(roster.error)}</p>}
        <div className="easy-people">
          {(roster.data ?? []).map((p, i) => {
            const color = PEOPLE_COLORS[i % PEOPLE_COLORS.length];
            return (
              <button key={p.id} className="easy-person" style={{ background: color }}
                onClick={() => setWho({ id: p.id, name: p.name, color })}>
                <span className="easy-initial">{p.name.trim().charAt(0).toUpperCase()}</span>
                <span>{p.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="easy easy-signin">
      <h1 className="easy-hello">Hi {who.name}! Your PIN:</h1>
      <div className="easy-dots">
        {Array.from({ length: Math.max(AUTO_PIN, pin.length) }).map((_, i) => (
          <span key={i} className={i < pin.length ? "on" : ""} style={i < pin.length ? { background: who.color } : undefined} />
        ))}
      </div>
      {error && <p className="easy-error">{error}</p>}
      <div className="easy-pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "✓"].map((k) => (
          <button key={k} disabled={busy}
            className={k === "✓" ? "go" : k === "⌫" ? "erase" : ""}
            onClick={() => {
              if (k === "⌫") setPin(pin.slice(0, -1));
              else if (k === "✓") { if (pin) void enter(pin); }
              else if (pin.length < 8) {
                const next = pin + k;
                setPin(next);
                // Six digits is a whole PIN for everyone, so go straight in;
                // a shorter one (bakers can keep four) still uses ✓.
                if (next.length === AUTO_PIN) void enter(next);
              }
            }}>
            {k}
          </button>
        ))}
      </div>
      <button className="easy-link" onClick={() => { setWho(null); setPin(""); setError(null); }}>← Not me</button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// home
// ---------------------------------------------------------------------------
function Home({ go }: { go: (s: Screen) => void }) {
  const { user, logout } = useAuth();
  const sections = user?.sections ?? [];
  const ai = useQuery({ queryKey: ["assistant-status"], queryFn: api.assistantStatus });
  // Order forms need Orders, vendor bills need Bookkeeping; the server says
  // whether reading photos is switched on at all.
  const scanning = useQuery({
    queryKey: ["scan-options"],
    queryFn: api.scanOptions,
    enabled: sections.includes("orders") || sections.includes("bookkeeping"),
  });

  const today = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  const tiles: { screen: Screen; icon: string; label: string; color: string; show: boolean }[] = [
    { screen: "order", icon: "🛒", label: "New order", color: "#ff7a59", show: sections.includes("orders") },
    { screen: "today", icon: "📋", label: "Orders", color: "#4f8cff", show: sections.includes("orders") },
    { screen: "books", icon: "📒", label: "Bookkeeping", color: "#2bb673", show: sections.includes("bookkeeping") },
    { screen: "scan", icon: "📷", label: "Scan a photo", color: "#14b8c4", show: !!scanning.data?.enabled },
    { screen: "products", icon: "🧁", label: "Products", color: "#ff5c8a", show: sections.includes("settings") },
    { screen: "ask", icon: "💬", label: "Ask Claude", color: "#a35cff", show: !!ai.data?.enabled },
  ];

  return (
    <div className="easy-home">
      <div className="easy-greet">
        <div>
          <h1>Hi {user?.name}! 🎂</h1>
          <p>{today}</p>
        </div>
        <button className="easy-link" onClick={logout}>Sign out</button>
      </div>
      <div className={`easy-tiles${tiles.filter((t) => t.show).length > 4 ? " three" : ""}`}>
        {tiles.filter((t) => t.show).map((t) => (
          <button key={t.screen} className="easy-tile" style={{ background: t.color }} onClick={() => go(t.screen)}>
            <span className="easy-tile-icon">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// new order
// ---------------------------------------------------------------------------
function ProductPicture({ p, size }: { p: Product; size: number }) {
  return p.photo_url ? (
    <img src={p.photo_url} alt="" style={{ width: size, height: size }} className="easy-photo" />
  ) : (
    <span className="easy-photo easy-emoji" style={{ width: size, height: size, fontSize: size * 0.55 }}>
      {emojiFor(p.category)}
    </span>
  );
}

const blankCustomer = (): Customer => ({
  name: "", phone: "", when: "today", delivery: false, address: "", paying: "later", expect: null,
});

function NewOrder({ onDone, start }: { onDone: () => void; start?: OrderStart | null }) {
  const client = useQueryClient();
  const products = useQuery({ queryKey: ["products", true], queryFn: () => api.listProducts(true) });
  const [step, setStep] = useState<"pick" | "who" | "saved">("pick");
  const [cart, setCart] = useState<Cart>(() => start?.cart ?? []);
  const [category, setCategory] = useState<string | null>(null);
  const [customer, setCustomer] = useState<Customer>(() => start?.customer ?? blankCustomer());
  const [unmatched, setUnmatched] = useState<string[]>(() => start?.unmatched ?? []);
  const [problem, setProblem] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  // One key per order attempt: a double tap or a retry after bad wifi can't
  // make two orders.
  const key = useRef(`easy-${crypto.randomUUID()}`);

  const categories = useMemo(
    () => [...new Set((products.data ?? []).map((p) => p.category ?? "Other"))].sort(),
    [products.data],
  );
  const shown = (products.data ?? []).filter((p) => !category || (p.category ?? "Other") === category);
  const qty = (id: number) => cart.find((l) => l.product.id === id)?.quantity ?? 0;

  const place = useMutation({
    mutationFn: () => api.createOrder(toPayload(cart, customer, key.current)),
    onSuccess: (o) => {
      setSavedId(o.id);
      setStep("saved");
      client.invalidateQueries({ queryKey: ["orders"] });
    },
    onError: (e) => setProblem(errorText(e)),
  });

  const startOver = () => {
    setCart([]);
    setCustomer(blankCustomer());
    setCategory(null);
    setProblem(null);
    setSavedId(null);
    setUnmatched([]);
    key.current = `easy-${crypto.randomUUID()}`;
    setStep("pick");
  };
  const set = (patch: Partial<Customer>) => setCustomer((c) => ({ ...c, ...patch }));

  if (step === "saved") {
    return (
      <div className="easy-done">
        <div className="easy-big-icon">✅</div>
        <h1>Order #{savedId} is saved!</h1>
        <p>{customer.name} · {dollars(totalCents(cart))}</p>
        <div className="easy-row">
          <button className="easy-btn" style={{ background: "#ff7a59" }} onClick={startOver}>🛒 Another order</button>
          <button className="easy-btn" style={{ background: "#4f8cff" }} onClick={onDone}>🏠 Home</button>
        </div>
      </div>
    );
  }

  if (step === "who") {
    return (
      <div className="easy-screen">
        <TopBar title="Who is it for?" onBack={() => setStep("pick")} sub />
        <div className="easy-form">
          <label>Name<input value={customer.name} onChange={(e) => set({ name: e.target.value })} autoFocus /></label>
          <label>Phone<input value={customer.phone} inputMode="tel" onChange={(e) => set({ phone: e.target.value })} /></label>

          <div className="easy-label">When?</div>
          <div className="easy-choice">
            <Choice on={customer.when === "today"} onClick={() => set({ when: "today" })}>📅 Today</Choice>
            <Choice on={customer.when === "tomorrow"} onClick={() => set({ when: "tomorrow" })}>⏭ Tomorrow</Choice>
            <label className={`easy-choice-btn${!["today", "tomorrow"].includes(customer.when) ? " on" : ""}`}>
              🗓 Other day
              <input type="date" value={["today", "tomorrow"].includes(customer.when) ? "" : customer.when}
                onChange={(e) => set({ when: e.target.value || "today" })} />
            </label>
          </div>

          <div className="easy-label">Pickup or delivery?</div>
          <div className="easy-choice">
            <Choice on={!customer.delivery} onClick={() => set({ delivery: false })}>🏪 Pickup</Choice>
            <Choice on={customer.delivery} onClick={() => set({ delivery: true })}>🚚 Delivery</Choice>
          </div>
          {customer.delivery && (
            <label>Address<input value={customer.address} onChange={(e) => set({ address: e.target.value })} /></label>
          )}

          <div className="easy-label">Paid?</div>
          <div className="easy-choice">
            <Choice on={customer.paying === "cash"} onClick={() => set({ paying: "cash" })}>💵 Cash now</Choice>
            <Choice on={customer.paying === "card"} onClick={() => set({ paying: "card" })}>💳 Card now</Choice>
            <Choice on={customer.paying === "later"} onClick={() => set({ paying: "later" })}>⏳ Later</Choice>
          </div>
          {customer.paying === "later" && (
            <>
              <div className="easy-label">How will they pay?</div>
              <div className="easy-choice">
                <Choice on={customer.expect === "cash"} onClick={() => set({ expect: "cash" })}>💵 Cash</Choice>
                <Choice on={customer.expect === "card"} onClick={() => set({ expect: "card" })}>💳 Card</Choice>
                <Choice on={customer.expect === "etransfer"} onClick={() => set({ expect: "etransfer" })}>📲 E-transfer</Choice>
                <Choice on={customer.expect === null} onClick={() => set({ expect: null })}>🤷 Not sure</Choice>
              </div>
            </>
          )}
        </div>
        <div className="easy-bar">
          <span>🧺 {count(cart)} · <b>{dollars(totalCents(cart))}</b> · {dayOf(customer.when)}</span>
          {problem && <span className="easy-error">{problem}</span>}
          <button className="easy-btn go" disabled={place.isPending}
            onClick={() => {
              const why = missing(cart, customer);
              if (why) setProblem(why);
              else { setProblem(null); place.mutate(); }
            }}>
            {place.isPending ? "Saving…" : "✓ Save order"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="easy-screen">
      <TopBar title="What are they ordering?" onBack={onDone} />
      {start && (
        <div className="easy-note">
          📷 Read from a photo — check it, then press Next.
          {unmatched.length > 0 && <> Not found, add by hand: <b>{unmatched.join(", ")}</b></>}
        </div>
      )}
      <div className="easy-cats">
        <Choice on={category === null} onClick={() => setCategory(null)}>⭐ Everything</Choice>
        {categories.map((c) => (
          <Choice key={c} on={category === c} onClick={() => setCategory(c)}>{emojiFor(c)} {c}</Choice>
        ))}
      </div>
      {products.isError && <p className="easy-error">{errorText(products.error)}</p>}
      {products.isLoading && <p className="easy-wait">Loading…</p>}
      <div className="easy-products">
        {shown.map((p) => (
          <div key={p.id} className={`easy-product${qty(p.id) ? " picked" : ""}`}>
            <button className="easy-product-main" onClick={() => setCart((c) => add(c, p))}>
              <ProductPicture p={p} size={110} />
              <span className="easy-product-name">{p.name}</span>
              <span className="easy-price">${p.price}</span>
            </button>
            {qty(p.id) > 0 && (
              <div className="easy-qty">
                <button onClick={() => setCart((c) => takeOne(c, p.id))}>−</button>
                <b>{qty(p.id)}</b>
                <button onClick={() => setCart((c) => add(c, p))}>+</button>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="easy-bar">
        <span>🧺 {count(cart)} item{count(cart) === 1 ? "" : "s"} · <b>{dollars(totalCents(cart))}</b></span>
        <button className="easy-btn go" disabled={cart.length === 0} onClick={() => { setProblem(null); setStep("who"); }}>
          Next →
        </button>
      </div>
    </div>
  );
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button className={`easy-choice-btn${on ? " on" : ""}`} onClick={onClick}>{children}</button>
  );
}

// ---------------------------------------------------------------------------
// today's orders
// ---------------------------------------------------------------------------
/** A button that needs a second tap within a few seconds. */
function TwoTap({ label, confirm, color, onConfirm, disabled }: {
  label: string; confirm: string; color: string; onConfirm: () => void; disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button className={`easy-btn small${armed ? " armed" : ""}`} style={{ background: armed ? "#222" : color }}
      disabled={disabled}
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      {armed ? confirm : label}
    </button>
  );
}

type OrdersView = "today" | "tomorrow" | "upcoming";

function Today({ onBack }: { onBack: () => void }) {
  const client = useQueryClient();
  const [which, setWhich] = useState<OrdersView>("today");
  const today = dayOf("today");
  const orders = useQuery({
    queryKey: ["orders", "easy", which, today],
    // date_field "needed": these are orders *due* on the day, not ones taken
    // on it — the list filters on the order date unless told otherwise.
    queryFn: () =>
      which === "upcoming"
        ? api.listOrders({
            from: today, date_field: "needed", sort: "needed_asc",
            fulfillment_status: "pending", exclude_cancelled: true, limit: 200,
          })
        : api.listOrders({
            from: dayOf(which), to: dayOf(which), date_field: "needed",
            exclude_cancelled: true, limit: 200,
          }),
    refetchInterval: 30_000,
  });
  const [problem, setProblem] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => { setProblem(null); client.invalidateQueries({ queryKey: ["orders"] }); },
    onError: (e) => setProblem(errorText(e)),
  });

  const items = orders.data?.items ?? [];
  const card = (o: Order) => <OrderCard key={o.id} o={o} busy={act.isPending} act={(fn) => act.mutate(fn)} />;
  const empty = { today: "No orders today. 🎉", tomorrow: "No orders tomorrow.", upcoming: "Nothing coming up. 🎉" }[which];
  return (
    <div className="easy-screen">
      <TopBar title="Orders" onBack={onBack} />
      <div className="easy-choice" style={{ padding: "0 20px" }}>
        <Choice on={which === "today"} onClick={() => setWhich("today")}>📅 Today</Choice>
        <Choice on={which === "tomorrow"} onClick={() => setWhich("tomorrow")}>⏭ Tomorrow</Choice>
        <Choice on={which === "upcoming"} onClick={() => setWhich("upcoming")}>🗓 Coming up</Choice>
      </div>
      {problem && <p className="easy-error">{problem}</p>}
      {orders.isError && (
        <p className="easy-error">{errorText(orders.error)} <button className="easy-link" onClick={() => orders.refetch()}>Try again</button></p>
      )}
      {orders.isLoading && <p className="easy-wait">Loading…</p>}
      {orders.data && items.length === 0 && <p className="easy-wait">{empty}</p>}
      {which === "upcoming" ? (
        <div className="easy-days">
          {groupByDay(items).map((g) => (
            <section key={g.day}>
              <h2 className="easy-day">
                {g.label} <span>{g.orders.length} order{g.orders.length === 1 ? "" : "s"}</span>
              </h2>
              <div className="easy-orders">{g.orders.map(card)}</div>
            </section>
          ))}
        </div>
      ) : (
        <div className="easy-orders scroll">
          {[...items]
            .sort((a, b) => rank(a) - rank(b) || (a.needed_for_date ?? "").localeCompare(b.needed_for_date ?? ""))
            .map(card)}
        </div>
      )}
    </div>
  );
}

function OrderCard({ o, busy, act }: { o: Order; busy: boolean; act: (fn: () => Promise<unknown>) => void }) {
  const done = o.fulfillment_status === "fulfilled";
  const ready = o.status === "ready";
  const unpaid = o.paid_status === "unpaid";
  const color = done ? "#2bb673" : ready ? "#4f8cff" : "#ff7a59";
  const time = timeOf(o.needed_for_date);
  return (
    <div className="easy-order" style={{ borderColor: color }}>
      <div className="easy-order-head" style={{ background: color }}>
        <span>{time && <>🕑 {time} · </>}#{o.id} {o.client_name}</span>
        <span>{done ? "✅ Done" : ready ? "📦 Ready" : "🥣 Not ready"}</span>
      </div>
      <ul>
        {o.items.map((i) => <li key={i.id}><b>{i.quantity}×</b> {i.product_name}</li>)}
      </ul>
      <div className="easy-order-foot">
        <span>{o.fulfillment_type === "delivery" ? "🚚 Delivery" : "🏪 Pickup"}</span>
        <span className={unpaid ? "easy-owes" : "easy-paid"}>
          {unpaid ? `💰 Owes $${o.balance_due}` : "💵 Paid"}
        </span>
      </div>
      {!done && (
        <div className="easy-row">
          {!ready && (
            <button key="ready" className="easy-btn small" style={{ background: "#4f8cff" }} disabled={busy}
              onClick={() => act(() => api.updateOrderStatus(o.id, "ready"))}>
              📦 Ready
            </button>
          )}
          {unpaid && (
            <TwoTap key="paid" label={`💵 Paid $${o.balance_due}`} confirm="Tap again: paid?" color="#2bb673"
              disabled={busy}
              onConfirm={() => act(() => api.markPaid(o.id))} />
          )}
          {/* Keyed: when Ready disappears the others shift left, and an
              unkeyed TwoTap would be rebuilt and forget its first tap. */}
          <TwoTap key="done" label={o.fulfillment_type === "delivery" ? "🚚 Delivered" : "🙌 Picked up"}
            confirm="Tap again: done?" color="#a35cff" disabled={busy}
            onConfirm={() => act(() => api.fulfillOrder(o.id))} />
        </div>
      )}
    </div>
  );
}

/** Still to do first, then ready, then done. */
function rank(o: Order): number {
  if (o.fulfillment_status === "fulfilled") return 2;
  return o.status === "ready" ? 1 : 0;
}

// ---------------------------------------------------------------------------
// bookkeeping: vendor bills and expenses
// ---------------------------------------------------------------------------
type BooksView =
  | { kind: "list" }
  | { kind: "employee"; id: number }
  | { kind: "vendor"; id: number }
  | { kind: "customer"; id: number }
  | { kind: "add" }
  | { kind: "expense" };

function Books({ onBack }: { onBack: () => void }) {
  const { user } = useAuth();
  const canExpense = (user?.sections ?? []).includes("reports");
  const [view, setView] = useState<BooksView>({ kind: "list" });
  const companies = useQuery({ queryKey: ["companies"], queryFn: () => api.listCompanies() });
  const staff = useQuery({ queryKey: ["employee-accounts"], queryFn: api.listEmployeeAccounts });
  const list = () => setView({ kind: "list" });

  if (view.kind === "vendor") return <Vendor id={view.id} onBack={list} />;
  if (view.kind === "employee") return <EmployeePay id={view.id} onBack={list} />;
  if (view.kind === "customer") return <CustomerAccount id={view.id} onBack={list} />;
  if (view.kind === "add") return <AddCompany onBack={list} onAdded={(c) =>
    setView(c.type === "payable" ? { kind: "vendor", id: c.id } : { kind: "customer", id: c.id })} />;
  if (view.kind === "expense") return <AddExpense onBack={list} />;

  const vendors = vendorsByOwed(companies.data ?? []);
  const customers = customersByOwed(companies.data ?? []);
  return (
    <div className="easy-screen">
      <TopBar title="Bookkeeping" onBack={onBack} />
      <div className="easy-scroll">
        <button className="easy-btn wide" style={{ background: "#4f8cff" }} onClick={() => setView({ kind: "add" })}>
          ➕ Add a vendor or customer
        </button>
        {companies.isError && (
          <p className="easy-error">{errorText(companies.error)} <button className="easy-link" onClick={() => companies.refetch()}>Try again</button></p>
        )}
        {companies.isLoading && <p className="easy-wait">Loading…</p>}

        <h2 className="easy-day">🏭 We owe them <span>vendors — tap one to see and pay its bills</span></h2>
        {companies.data && vendors.length === 0 && <p className="easy-wait">No vendors yet.</p>}
        <div className="easy-vendors">
          {vendors.map((c) => {
            const owed = Number(c.balance) > 0;
            return (
              <button key={c.id} className="easy-vendor" onClick={() => setView({ kind: "vendor", id: c.id })}>
                <span className="easy-vendor-name">🏭 {c.name}</span>
                <span className={owed ? "easy-owes" : "easy-paid"}>{owed ? `We owe $${c.balance}` : "✅ All paid"}</span>
              </button>
            );
          })}
        </div>

        <h2 className="easy-day">🤝 They owe us <span>customers on account — tap one to record what they paid</span></h2>
        {companies.data && customers.length === 0 && <p className="easy-wait">Nobody owes us on account.</p>}
        <div className="easy-vendors">
          {customers.map((c) => {
            const owed = Number(c.balance) > 0;
            return (
              <button key={c.id} className="easy-vendor" onClick={() => setView({ kind: "customer", id: c.id })}>
                <span className="easy-vendor-name">🤝 {c.name}</span>
                <span className={owed ? "easy-owes" : "easy-paid"}>{owed ? `Owes us $${c.balance}` : "✅ Paid up"}</span>
              </button>
            );
          })}
        </div>

        <h2 className="easy-day">👩‍🍳 Employees <span>hours they worked, what we paid — tap one</span></h2>
        {staff.isError && <p className="easy-error">{errorText(staff.error)}</p>}
        <div className="easy-vendors">
          {(staff.data ?? []).map((e) => {
            const owed = Number(e.balance) > 0;
            return (
              <button key={e.id} className="easy-vendor" onClick={() => setView({ kind: "employee", id: e.id })}>
                <span className="easy-vendor-name">👩‍🍳 {e.name}</span>
                <span className={owed ? "easy-owes" : "easy-paid"}>{owed ? owedLabel(e) : `✅ ${owedLabel(e)}`}</span>
              </button>
            );
          })}
        </div>

        {canExpense && (
          <>
            <h2 className="easy-day">💸 Expenses <span>money spent — it shows in Reports on the day you pick</span></h2>
            <button className="easy-btn" style={{ background: "#ff7a59", alignSelf: "flex-start" }} onClick={() => setView({ kind: "expense" })}>
              💸 Add an expense
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// employees: hours earn (clocked in, or typed as a day and how many hours),
// payments of any amount count off. Two separate boxes; the balance is the
// difference. The server does the arithmetic (services/payroll.py).
// ---------------------------------------------------------------------------
const QUICK_HOURS = ["3", "4", "5", "6", "7", "8", "9", "10"];

function EmployeePay({ id, onBack }: { id: number; onBack: () => void }) {
  const client = useQueryClient();
  const acct = useQuery({ queryKey: ["employee-pay", id], queryFn: () => api.getEmployeeAccount(id) });
  const [form, setForm] = useState<"hours" | "pay" | "rate" | null>(null);
  const [day, setDay] = useState(dayOf("today"));
  const [hours, setHours] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [rate, setRate] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const after = (msg: (d: EmployeeDetail) => string) => (d: EmployeeDetail) => {
    client.setQueryData(["employee-pay", id], d);
    client.invalidateQueries({ queryKey: ["employee-accounts"] });
    setDone(msg(d)); setForm(null); setProblem(null);
  };
  const open = (which: "hours" | "pay" | "rate") => {
    setForm(which); setDay(dayOf("today")); setHours(""); setAmount(""); setNote("");
    setRate(acct.data && Number(acct.data.hourly_rate) > 0 ? acct.data.hourly_rate : "");
    setProblem(null); setDone(null);
  };
  const addHours = useMutation({
    mutationFn: (h: string) => api.addEmployeeHours(id, day, h),
    onSuccess: after((d) => `Hours added. ${owedLabel(d)}.`),
    onError: (e) => setProblem(errorText(e)),
  });
  const pay = useMutation({
    mutationFn: (amt: string) => api.payEmployee(id, day, amt, note.trim() || null),
    onSuccess: after((d) => `Payment saved. ${owedLabel(d)}.`),
    onError: (e) => setProblem(errorText(e)),
  });
  const saveRate = useMutation({
    mutationFn: (r: string) => api.setEmployeeRate(id, r),
    onSuccess: after((d) => `Rate saved: $${d.hourly_rate} an hour.`),
    onError: (e) => setProblem(errorText(e)),
  });
  const dropHours = useMutation({
    mutationFn: (entryId: number) => api.removeEmployeeHours(entryId),
    onSuccess: after(() => "Hours removed."),
    onError: (e) => setProblem(errorText(e)),
  });
  const dropPay = useMutation({
    mutationFn: (paymentId: number) => api.removeEmployeePayment(paymentId),
    onSuccess: after(() => "Payment removed. It's on the dashboard's Deleted page if you need it back."),
    onError: (e) => setProblem(errorText(e)),
  });

  const a = acct.data;
  const noRate = a && Number(a.hourly_rate) === 0;
  const owes = a ? Number(a.balance) : 0;
  return (
    <div className="easy-screen">
      <TopBar title={a ? `👩‍🍳 ${a.name}` : "Employee"} onBack={onBack} sub />
      <div className="easy-scroll">
        {acct.isError && <p className="easy-error">{errorText(acct.error)}</p>}
        {a && (
          <>
            <p className="easy-total">
              {owes > 0 ? <>We owe <b className="easy-owes">${a.balance}</b></>
                : owes < 0 ? <>✅ Paid <b>${(-owes).toFixed(2)}</b> ahead</> : "✅ Paid up"}
            </p>
            <p className="easy-pay-sum">
              Earned <b>${a.earned}</b> for {hoursLabel(a.hours)} · Paid <b>${a.paid}</b>
              {a.clocked_in && <> · ⏱ clocked in now</>}
            </p>
            <p className="easy-pay-sum">
              {noRate ? <span className="easy-owes">⚠️ No pay rate yet — hours count once it's set.</span>
                : <>💲 ${a.hourly_rate} an hour</>}
              {" "}<button className="easy-link" onClick={() => open("rate")}>{noRate ? "Set the rate" : "Change"}</button>
            </p>
          </>
        )}
        {done && <p className="easy-saved">✅ {done}</p>}
        {problem && <p className="easy-error">{problem}</p>}

        {form === null && (
          <div className="easy-row">
            <button className="easy-btn wide" style={{ background: "#4f8cff", flex: 1 }} onClick={() => open("hours")}>⏱ Add hours</button>
            <button className="easy-btn wide" style={{ background: "#2bb673", flex: 1 }} onClick={() => open("pay")}>💵 Pay</button>
          </div>
        )}
        {form === "hours" && (
          <div className="easy-form inline">
            <h2 style={{ margin: 0 }}>⏱ Add hours</h2>
            <label>Day<input type="date" value={day} onChange={(e) => setDay(e.target.value || dayOf("today"))} /></label>
            <div className="easy-label">How many hours?</div>
            <div className="easy-choice">
              {QUICK_HOURS.map((h) => <Choice key={h} on={hours === h} onClick={() => setHours(h)}>{h}</Choice>)}
            </div>
            <label>Or type it (7.5 or 7:30)
              <input value={QUICK_HOURS.includes(hours) ? "" : hours} inputMode="decimal" placeholder="hours"
                onChange={(e) => setHours(e.target.value)} />
            </label>
            <div className="easy-row">
              <button className="easy-btn go" disabled={addHours.isPending} onClick={() => {
                const h = parseHours(hours);
                if (!h) setProblem("Pick or type the hours, like 6 or 7:30.");
                else addHours.mutate(h);
              }}>✓ Save hours</button>
              <button className="easy-btn" style={{ background: "#8a8f98" }} onClick={() => { setForm(null); setProblem(null); }}>✖ Cancel</button>
            </div>
          </div>
        )}
        {form === "pay" && (
          <div className="easy-form inline">
            <h2 style={{ margin: 0 }}>💵 Pay {a?.name}</h2>
            <p className="easy-wait" style={{ margin: 0, textAlign: "left" }}>Any amount. It comes off what we owe them.</p>
            <label>Amount<input value={amount} inputMode="decimal" placeholder="$" onChange={(e) => setAmount(e.target.value)} autoFocus /></label>
            <label>Note (cash, cheque number…) — optional<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <label>Day paid<input type="date" value={day} onChange={(e) => setDay(e.target.value || dayOf("today"))} /></label>
            <div className="easy-row">
              <button className="easy-btn go" disabled={pay.isPending} onClick={() => {
                const amt = parseAmount(amount);
                if (!amt) setProblem("Type the amount, like 300 or 245.50.");
                else pay.mutate(amt);
              }}>✓ Save payment</button>
              <button className="easy-btn" style={{ background: "#8a8f98" }} onClick={() => { setForm(null); setProblem(null); }}>✖ Cancel</button>
            </div>
          </div>
        )}
        {form === "rate" && (
          <div className="easy-form inline">
            <h2 style={{ margin: 0 }}>💲 Pay rate</h2>
            <label>Dollars an hour<input value={rate} inputMode="decimal" placeholder="$" onChange={(e) => setRate(e.target.value)} autoFocus /></label>
            <p className="easy-wait" style={{ margin: 0, textAlign: "left" }}>It counts for all hours not paid yet.</p>
            <div className="easy-row">
              <button className="easy-btn go" disabled={saveRate.isPending} onClick={() => {
                const r = parseAmount(rate);
                if (!r) setProblem("Type the rate, like 18 or 17.50.");
                else saveRate.mutate(r);
              }}>✓ Save rate</button>
              <button className="easy-btn" style={{ background: "#8a8f98" }} onClick={() => { setForm(null); setProblem(null); }}>✖ Cancel</button>
            </div>
          </div>
        )}

        {a && (
          <div className="easy-pay-cols">
            <div>
              <h2 className="easy-day">⏱ Hours <span>{a.shifts.length === 30 ? "last 30" : a.shifts.length}</span></h2>
              {a.shifts.length === 0 && <p className="easy-wait">No hours yet.</p>}
              <div className="easy-ledger">
                {a.shifts.map((s) => (
                  <div key={s.id} className="easy-ledger-row easy-pay-row">
                    <span>🗓 {dayLabel(s.day)}</span>
                    <span>{s.hours ? hoursLabel(s.hours) : "⏱ working now"}{s.paid && <em className="easy-pay-paid"> · paid in Settings</em>}</span>
                    <b>{s.earned ? `$${s.earned}` : ""}</b>
                    {s.hours && !s.paid && (
                      <TwoTap label="🗑" confirm="Remove?" color="#b58b7a" disabled={dropHours.isPending}
                        onConfirm={() => dropHours.mutate(s.id)} />
                    )}
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h2 className="easy-day">💵 Payments <span>{a.payments.length === 30 ? "last 30" : a.payments.length}</span></h2>
              {a.payments.length === 0 && <p className="easy-wait">No payments yet.</p>}
              <div className="easy-ledger">
                {a.payments.map((p) => (
                  <div key={p.id} className="easy-ledger-row easy-pay-row">
                    <span>🗓 {dayLabel(p.paid_on)}</span>
                    <span>{p.note ?? "Payment"}</span>
                    <b style={{ color: "#1f8a55" }}>${p.amount}</b>
                    <TwoTap label="🗑" confirm="Remove?" color="#b58b7a" disabled={dropPay.isPending}
                      onConfirm={() => dropPay.mutate(p.id)} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function AddCompany({ onBack, onAdded }: { onBack: () => void; onAdded: (c: Company) => void }) {
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [type, setType] = useState<"payable" | "receivable" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => api.createCompany({ name: name.trim().replace(/\s+/g, " "), type: type! }),
    onSuccess: (c) => { client.invalidateQueries({ queryKey: ["companies"] }); onAdded(c); },
    onError: (e) => setProblem(errorText(e)),
  });
  return (
    <div className="easy-screen">
      <TopBar title="Add a vendor or customer" onBack={onBack} sub />
      <div className="easy-form">
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Flour Mill" autoFocus /></label>
        <div className="easy-label">Who pays who?</div>
        <div className="easy-choice">
          <Choice on={type === "payable"} onClick={() => setType("payable")}>🏭 We pay them (a vendor)</Choice>
          <Choice on={type === "receivable"} onClick={() => setType("receivable")}>🤝 They pay us (a customer on account)</Choice>
        </div>
        {problem && <p className="easy-error">{problem}</p>}
        <button className="easy-btn go" disabled={add.isPending}
          onClick={() => {
            if (!name.trim()) setProblem("Type the name.");
            else if (!type) setProblem("Tap who pays who.");
            else { setProblem(null); add.mutate(); }
          }}>
          ✓ Add
        </button>
      </div>
    </div>
  );
}

function CustomerAccount({ id, onBack }: { id: number; onBack: () => void }) {
  const client = useQueryClient();
  const account = useQuery({ queryKey: ["company", id], queryFn: () => api.getCompany(id) });
  const [mode, setMode] = useState<"paid" | "charge" | null>(null);
  const [amount, setAmount] = useState("");
  const [invoice, setInvoice] = useState("");
  const [day, setDay] = useState(dayOf("today"));
  const [problem, setProblem] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: (amt: string) =>
      api.addLedgerEntry(id, {
        entry_date: day,
        type: mode === "paid" ? "payment" : "charge",
        amount: amt,
        invoice_number: mode === "charge" ? invoice.trim() || null : null,
      }),
    onSuccess: () => {
      setMode(null); setAmount(""); setInvoice(""); setProblem(null);
      client.invalidateQueries({ queryKey: ["company", id] });
      client.invalidateQueries({ queryKey: ["companies"] });
    },
    onError: (e) => setProblem(errorText(e)),
  });
  const owed = Number(account.data?.balance ?? 0);
  return (
    <div className="easy-screen">
      <TopBar title={account.data?.name ?? "Customer"} onBack={onBack} sub />
      <div className="easy-scroll">
        {account.isError && <p className="easy-error">{errorText(account.error)}</p>}
        {account.data && (
          <p className="easy-total">{owed > 0 ? <>They owe us <b className="easy-owes">${account.data.balance}</b></> : "✅ Paid up"}</p>
        )}
        {!mode ? (
          <div className="easy-row" style={{ justifyContent: "center" }}>
            <button className="easy-btn" style={{ background: "#2bb673" }} onClick={() => setMode("paid")}>💵 They paid us</button>
            <button className="easy-btn" style={{ background: "#ff7a59" }} onClick={() => setMode("charge")}>➕ They owe more</button>
          </div>
        ) : (
          <div className="easy-form inline">
            <div className="easy-label">{mode === "paid" ? "💵 Money they paid us" : "➕ A new amount they owe"}</div>
            <label>Amount<input value={amount} inputMode="decimal" placeholder="$" onChange={(e) => setAmount(e.target.value)} autoFocus /></label>
            {mode === "charge" && (
              <label>Invoice number<input value={invoice} onChange={(e) => setInvoice(e.target.value)} /></label>
            )}
            <label>Date<input type="date" value={day} onChange={(e) => setDay(e.target.value || dayOf("today"))} /></label>
            {problem && <p className="easy-error">{problem}</p>}
            <div className="easy-row">
              <button className="easy-btn go" disabled={add.isPending}
                onClick={() => {
                  const amt = parseAmount(amount);
                  if (!amt) setProblem("Type the amount, like 120 or 45.50.");
                  else add.mutate(amt);
                }}>
                ✓ Save
              </button>
              <button className="easy-btn" style={{ background: "#8a8f98" }} onClick={() => { setMode(null); setProblem(null); }}>✖ Cancel</button>
            </div>
          </div>
        )}
        <h2 className="easy-day">History</h2>
        {account.data && account.data.entries.length === 0 && <p className="easy-wait">Nothing yet.</p>}
        <div className="easy-ledger">
          {recentEntries(account.data?.entries ?? []).map((e) => (
            <div key={e.id} className="easy-ledger-row">
              <span>🗓 {dayLabel(e.entry_date)}</span>
              <span>{e.type === "payment" ? "💵 Paid us" : `➕ Owed${e.invoice_number ? ` · ${e.invoice_number}` : ""}`}</span>
              <b className={e.type === "payment" ? "easy-paid" : "easy-owes"}>${e.amount}</b>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Vendor({ id, onBack }: { id: number; onBack: () => void }) {
  const client = useQueryClient();
  const vendor = useQuery({ queryKey: ["company", id], queryFn: () => api.getCompany(id) });
  // One form open at a time: a new bill, or a payment.
  const [form, setForm] = useState<"bill" | "pay" | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [day, setDay] = useState(dayOf("today"));
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const refresh = () => {
    client.invalidateQueries({ queryKey: ["company", id] });
    client.invalidateQueries({ queryKey: ["companies"] });
  };
  const open = (which: "bill" | "pay") => {
    setForm(which); setAmount(""); setNote(""); setDay(dayOf("today")); setProblem(null); setDone(null);
  };
  const markPaid = useMutation({
    mutationFn: (entryId: number) => api.markLedgerPaid(id, entryId, dayOf("today")),
    onSuccess: () => { setProblem(null); refresh(); },
    onError: (e) => setProblem(errorText(e)),
  });
  const save = useMutation({
    mutationFn: (amt: string) =>
      api.addLedgerEntry(id, { entry_date: day, type: form === "pay" ? "payment" : "charge", amount: amt, invoice_number: note.trim() || null }),
    onSuccess: (c, amt) => {
      setDone(form === "pay"
        ? `Paid $${amt}. ${Number(c.balance) > 0 ? `We still owe $${c.balance}.` : "Nothing owed now."}`
        : `Bill of $${amt} added.`);
      setForm(null); setProblem(null); refresh();
    },
    onError: (e) => setProblem(errorText(e)),
  });

  const entries = vendor.data?.entries ?? [];
  const bills = unpaidBills(entries);
  const paid = recentPayments(entries);
  const owed = Number(vendor.data?.balance ?? 0);
  return (
    <div className="easy-screen">
      <TopBar title={vendor.data?.name ?? "Vendor"} onBack={onBack} sub />
      <div className="easy-scroll">
        {vendor.isError && <p className="easy-error">{errorText(vendor.error)}</p>}
        {vendor.data && (
          <p className="easy-total">
            {owed > 0 ? <>We owe <b className="easy-owes">${vendor.data.balance}</b></>
              : owed < 0 ? <>✅ We paid <b>${(-owed).toFixed(2)}</b> ahead</> : "✅ Nothing owed"}
          </p>
        )}
        {done && <p className="easy-saved">✅ {done}</p>}
        {problem && <p className="easy-error">{problem}</p>}
        {form === null ? (
          <div className="easy-row">
            <button className="easy-btn wide" style={{ background: "#2bb673", flex: 1 }} onClick={() => open("pay")}>💵 Pay an amount</button>
            <button className="easy-btn wide" style={{ background: "#4f8cff", flex: 1 }} onClick={() => open("bill")}>➕ New bill from them</button>
          </div>
        ) : (
          <div className="easy-form inline">
            <h2 style={{ margin: 0 }}>{form === "pay" ? "💵 Pay an amount" : "➕ New bill"}</h2>
            {form === "pay" && (
              <p className="easy-wait" style={{ margin: 0, textAlign: "left" }}>
                Any amount. It comes off what we owe them, oldest bills first.
              </p>
            )}
            <label>Amount<input value={amount} inputMode="decimal" placeholder="$" onChange={(e) => setAmount(e.target.value)} autoFocus /></label>
            <label>{form === "pay" ? "Note (cheque number, cash…) — optional" : "Invoice number"}
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <label>{form === "pay" ? "Day paid" : "Date on the bill"}
              <input type="date" value={day} onChange={(e) => setDay(e.target.value || dayOf("today"))} />
            </label>
            <div className="easy-row">
              <button className="easy-btn go" disabled={save.isPending}
                onClick={() => {
                  const amt = parseAmount(amount);
                  if (!amt) setProblem("Type the amount, like 120 or 45.50.");
                  else save.mutate(amt);
                }}>
                {form === "pay" ? "✓ Save payment" : "✓ Save bill"}
              </button>
              <button className="easy-btn" style={{ background: "#8a8f98" }} onClick={() => { setForm(null); setProblem(null); }}>✖ Cancel</button>
            </div>
          </div>
        )}
        <h2 className="easy-day">Not paid yet <span>{bills.length}</span></h2>
        {vendor.data && bills.length === 0 && <p className="easy-wait">No unpaid bills. 🎉</p>}
        <div className="easy-orders">
          {bills.map((b) => {
            const left = openOf(b).toFixed(2);
            const part = partlyPaid(b);
            return (
              <div key={b.id} className="easy-order" style={{ borderColor: part ? "#ffb020" : "#ff7a59" }}>
                <div className="easy-order-head" style={{ background: part ? "#ffb020" : "#ff7a59" }}>
                  <span>{b.invoice_number ? `Invoice ${b.invoice_number}` : "Bill"}</span>
                  <span>${part ? left : b.amount}</span>
                </div>
                <div className="easy-order-foot" style={{ paddingTop: 10 }}>
                  <span>🗓 {dayLabel(b.entry_date)}</span>
                  {part && <span>${left} left of ${b.amount}</span>}
                </div>
                {!part && (
                  <div className="easy-row">
                    <TwoTap label={`💵 Paid this bill ($${b.amount})`} confirm="Tap again: paid today?" color="#2bb673"
                      disabled={markPaid.isPending} onConfirm={() => markPaid.mutate(b.id)} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {paid.length > 0 && (
          <>
            <h2 className="easy-day">Paid to them <span>{paid.length === 10 ? "last 10" : paid.length}</span></h2>
            <div className="easy-ledger">
              {paid.map((e) => (
                <div key={e.id} className="easy-ledger-row">
                  <span>🗓 {dayLabel(e.entry_date)}</span>
                  <span>{e.invoice_number ?? "Payment"}</span>
                  <b style={{ color: "#1f8a55" }}>${e.amount}</b>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function AddExpense({ onBack }: { onBack: () => void }) {
  const client = useQueryClient();
  const [what, setWhat] = useState("");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState(dayOf("today"));
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (amt: string) => api.createExpense({ description: what.trim(), amount: amt, spent_on: day }),
    onSuccess: (_, amt) => {
      setSaved(`${what.trim()} — $${amt}`);
      setWhat(""); setAmount(""); setProblem(null);
      client.invalidateQueries({ queryKey: ["expenses"] });
    },
    onError: (e) => setProblem(errorText(e)),
  });
  return (
    <div className="easy-screen">
      <TopBar title="Add an expense" onBack={onBack} sub />
      <div className="easy-form">
        {saved && <p className="easy-saved">✅ Saved: {saved}</p>}
        <label>What was it for?<input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="Eggs from the market" autoFocus /></label>
        <label>How much?<input value={amount} inputMode="decimal" placeholder="$" onChange={(e) => setAmount(e.target.value)} /></label>
        <label>When?<input type="date" value={day} onChange={(e) => setDay(e.target.value || dayOf("today"))} /></label>
        {problem && <p className="easy-error">{problem}</p>}
        <button className="easy-btn go" disabled={save.isPending}
          onClick={() => {
            const amt = parseAmount(amount);
            if (!what.trim()) setProblem("Say what it was for.");
            else if (!amt) setProblem("Type the amount, like 25 or 12.50.");
            else save.mutate(amt);
          }}>
          {save.isPending ? "Saving…" : "✓ Save expense"}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// scan a photo: an order form or a vendor bill
// ---------------------------------------------------------------------------
function Scan({ onBack, onOrder }: { onBack: () => void; onOrder: (start: OrderStart) => void }) {
  const products = useQuery({ queryKey: ["products", true], queryFn: () => api.listProducts(true) });
  const [result, setResult] = useState<ScanResult | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const read = useMutation({
    mutationFn: (file: File) => api.scanDocument(file),
    onSuccess: setResult,
  });
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // the same photo can be picked again after a retry
    if (file) { setResult(null); read.mutate(file); }
  };
  const again = () => { setResult(null); read.reset(); };

  return (
    <div className="easy-screen">
      <TopBar title="Scan a photo" onBack={onBack} />
      <div className="easy-scroll">
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
        <input ref={library} type="file" accept="image/*,application/pdf" hidden onChange={pick} />

        {!result && !read.isPending && (
          <>
            <p className="easy-total">Take a photo of an <b>order form</b> or a <b>bill from a vendor</b>.</p>
            <button className="easy-btn huge" style={{ background: "#14b8c4" }} onClick={() => camera.current?.click()}>
              📷 Take a photo
            </button>
            <button className="easy-btn wide" style={{ background: "#8a6b4f" }} onClick={() => library.current?.click()}>
              🖼 Choose a photo
            </button>
            {read.isError && <p className="easy-error">{errorText(read.error)}</p>}
          </>
        )}
        {read.isPending && <p className="easy-total">🔎 Reading the photo… this takes a few seconds.</p>}

        {result && result.warnings.length > 0 && (
          <div className="easy-note">⚠️ {result.warnings.join(" ")}</div>
        )}
        {result?.kind === "order" && result.order && (
          <ScannedOrderCard
            order={result.order}
            onUse={() => onOrder(orderFromScan(result.order!, products.data ?? []))}
            ready={!!products.data}
          />
        )}
        {result?.kind === "vendor_invoice" && result.vendor_invoice && (
          <ScannedBill bill={result.vendor_invoice} onDone={again} />
        )}
        {result && (result.kind === "unreadable" || result.kind === "timesheet") && (
          <p className="easy-total">
            {result.kind === "timesheet"
              ? "That's a timesheet — save those on the dashboard's Scan page."
              : "I couldn't read that. Try a straighter, brighter photo."}
          </p>
        )}
        {result && (
          <button className="easy-btn wide" style={{ background: "#8a8f98" }} onClick={again}>📷 Scan another</button>
        )}
      </div>
    </div>
  );
}

function ScannedOrderCard({ order, onUse, ready }: { order: ScannedOrder; onUse: () => void; ready: boolean }) {
  return (
    <div className="easy-order" style={{ borderColor: "#ff7a59" }}>
      <div className="easy-order-head" style={{ background: "#ff7a59" }}>
        <span>🛒 Order for {order.customer_name || "?"}</span>
        <span>{order.needed_for_date ? dayLabel(order.needed_for_date) : "No date"}</span>
      </div>
      <ul>
        {order.items.map((i, n) => (
          <li key={n}><b>{i.quantity}×</b> {i.product_name ?? <i>{i.written_as} (not found)</i>}</li>
        ))}
      </ul>
      <div className="easy-row" style={{ padding: "0 12px 12px" }}>
        <button className="easy-btn go" style={{ flex: 1 }} disabled={!ready} onClick={onUse}>✓ Make this order</button>
      </div>
    </div>
  );
}

function ScannedBill({ bill, onDone }: { bill: ScannedVendorInvoice; onDone: () => void }) {
  const client = useQueryClient();
  const companies = useQuery({ queryKey: ["companies"], queryFn: () => api.listCompanies() });
  const [vendorId, setVendorId] = useState<number | null>(bill.vendor_id);
  const [amount, setAmount] = useState(bill.total);
  const [invoice, setInvoice] = useState(bill.invoice_number);
  const [day, setDay] = useState(/^\d{4}-\d{2}-\d{2}$/.test(bill.date) ? bill.date : dayOf("today"));
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const vendors = vendorsByOwed(companies.data ?? []);
  const known = vendorId != null && vendors.some((v) => v.id === vendorId);

  const addVendor = useMutation({
    mutationFn: () => api.createCompany({ name: bill.vendor_name.trim(), type: "payable" }),
    onSuccess: (c) => { setVendorId(c.id); client.invalidateQueries({ queryKey: ["companies"] }); },
    onError: (e) => setProblem(errorText(e)),
  });
  const save = useMutation({
    mutationFn: (amt: string) =>
      api.addLedgerEntry(vendorId!, { entry_date: day, type: "charge", amount: amt, invoice_number: invoice.trim() || null }),
    onSuccess: () => {
      setSaved(true);
      client.invalidateQueries({ queryKey: ["companies"] });
      client.invalidateQueries({ queryKey: ["company"] });
    },
    onError: (e) => setProblem(errorText(e)),
  });

  if (saved) {
    return (
      <div className="easy-done" style={{ minHeight: 0 }}>
        <div className="easy-big-icon">✅</div>
        <h1>Bill saved</h1>
        <p>{vendors.find((v) => v.id === vendorId)?.name} · ${parseAmount(amount)}</p>
        <button className="easy-btn" style={{ background: "#14b8c4" }} onClick={onDone}>📷 Scan another</button>
      </div>
    );
  }
  return (
    <div className="easy-form inline">
      <div className="easy-label">🧾 A bill from {bill.vendor_name || "a vendor"}</div>
      <div className="easy-choice">
        {vendors.map((v) => (
          <Choice key={v.id} on={vendorId === v.id} onClick={() => setVendorId(v.id)}>🏭 {v.name}</Choice>
        ))}
        {!bill.vendor_id && bill.vendor_name.trim() && !vendors.some((v) => v.name === bill.vendor_name.trim()) && (
          <button className="easy-choice-btn" disabled={addVendor.isPending} onClick={() => addVendor.mutate()}>
            ➕ Add “{bill.vendor_name.trim()}” as a vendor
          </button>
        )}
      </div>
      <label>Amount<input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} /></label>
      <label>Invoice number<input value={invoice} onChange={(e) => setInvoice(e.target.value)} /></label>
      <label>Date on the bill<input type="date" value={day} onChange={(e) => setDay(e.target.value || dayOf("today"))} /></label>
      {problem && <p className="easy-error">{problem}</p>}
      <button className="easy-btn go" disabled={save.isPending}
        onClick={() => {
          const amt = parseAmount(amount);
          if (!known) setProblem("Tap which vendor it's from.");
          else if (!amt) setProblem("Type the amount, like 120 or 45.50.");
          else { setProblem(null); save.mutate(amt); }
        }}>
        ✓ Save bill
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// products: see, add and change what the shop sells
// ---------------------------------------------------------------------------
function Products({ onBack }: { onBack: () => void }) {
  const products = useQuery({ queryKey: ["products", true], queryFn: () => api.listProducts(true) });
  const flagged = useQuery({ queryKey: ["product-flags"], queryFn: api.listProductFlags });
  const lists = useQuery({ queryKey: ["product-lists"], queryFn: api.listProductLists });
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [showFlyer, setShowFlyer] = useState(false);
  const [showList, setShowList] = useState(false);
  const [showPhotos, setShowPhotos] = useState(false);
  const [showOld, setShowOld] = useState(false);
  const inbox = useQuery({ queryKey: ["photo-inbox"], queryFn: api.listInboxPhotos });
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string | null>(null);

  const allLists = lists.data ?? [];
  const currentList = allLists.find((l) => l.current) ?? allLists[0];
  const oldOnes = useQuery({
    // Under "products", so every product change refreshes it too.
    queryKey: ["products", "not-on-list", currentList?.name],
    queryFn: () => api.listNotOnList(currentList!.name),
    enabled: !!currentList,
  });

  const flags = new Map((flagged.data ?? []).map((f) => [f.product_id, f]));
  if (showFlyer) return <Brochure onBack={() => setShowFlyer(false)} />;
  if (showPhotos) return <PhotoInbox onBack={() => setShowPhotos(false)} />;
  if (showOld && currentList) return <OldProducts list={currentList.name} onBack={() => setShowOld(false)} />;
  if (showList && currentList) {
    return <PriceLists current={currentList} old={allLists.filter((l) => l !== currentList)} onBack={() => setShowList(false)} />;
  }
  if (editing) {
    return (
      <ProductEditor
        start={editing === "new" ? null : editing}
        flag={editing === "new" ? undefined : flags.get(editing.id)}
        onBack={() => setEditing(null)}
      />
    );
  }
  const all = products.data ?? [];
  const categories = [...new Set(all.map((p) => p.category ?? "Other"))].sort();
  const inView = (p: Product) =>
    category === TO_CHECK ? flags.has(p.id) : !category || (p.category ?? "Other") === category;
  const shown = all
    .filter((p) => inView(p) && matchesSearch(p, search))
    .sort(byNameAndSize);
  return (
    <div className="easy-screen">
      <TopBar title="Products" onBack={onBack} />
      <div className="easy-search">
        <button className="easy-btn go" onClick={() => setEditing("new")}>➕ New product</button>
        <button className="easy-btn" style={{ background: "#8a6b4f" }} onClick={() => setShowFlyer(true)}>📰 Flyer</button>
        <button className="easy-btn" style={{ background: "#14b8c4" }} onClick={() => setShowPhotos(true)}>
          🖼 Photos{inbox.data && inbox.data.length > 0 ? ` (${inbox.data.length} to match)` : ""}
        </button>
        {oldOnes.data && oldOnes.data.length > 0 && (
          <button className="easy-btn" style={{ background: "#6b5d52" }} onClick={() => setShowOld(true)}>
            🧹 Old products ({oldOnes.data.length})
          </button>
        )}
        {currentList && currentList.rows > 0 && (
          <button className="easy-btn" style={{ background: "#a35cff" }} onClick={() => setShowList(true)}>
            📋 New price list ({currentList.rows})
          </button>
        )}
        <input type="search" value={search} placeholder="🔎 Find a product" onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="easy-cats">
        {flags.size > 0 && (
          <button className={`easy-choice-btn warn${category === TO_CHECK ? " on" : ""}`} onClick={() => setCategory(TO_CHECK)}>
            ⚠️ To check ({flags.size})
          </button>
        )}
        <Choice on={category === null} onClick={() => setCategory(null)}>⭐ Everything</Choice>
        {categories.map((c) => (
          <Choice key={c} on={category === c} onClick={() => setCategory(c)}>{emojiFor(c)} {c}</Choice>
        ))}
      </div>
      {category === TO_CHECK && (
        <div className="easy-note">
          These look like a <b>double</b> of another product, or have a <b>number</b> in the name.
          Tap one to fix the name, stop selling the extra one, or mark the name fine.
        </div>
      )}
      {products.isError && <p className="easy-error">{errorText(products.error)}</p>}
      {products.isLoading && <p className="easy-wait">Loading…</p>}
      {products.data && shown.length === 0 && <p className="easy-wait">Nothing found.</p>}
      <div className="easy-products">
        {shown.map((p) => (
          <button key={p.id} className="easy-product easy-product-main" onClick={() => setEditing(p)}>
            <ProductPicture p={p} size={110} />
            <span className="easy-product-name">{p.name}</span>
            <span className="easy-price">${p.price}</span>
            <span className="easy-badge">{p.show_on_menu ? "🌐 On website" : "🏪 Shop only"}</span>
            {flags.has(p.id) && (
              <span className="easy-flag">
                {flags.get(p.id)!.reasons.includes("duplicate") ? "⚠️ Double?" : "🔢 Number in name"}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

function ProductEditor({ start, flag, onBack }: { start: Product | null; flag?: ProductFlag; onBack: () => void }) {
  const client = useQueryClient();
  const known = useQuery({ queryKey: ["product-categories"], queryFn: api.listCategories });
  const [product, setProduct] = useState<Product | null>(start);
  const [form, setForm] = useState<ProductForm>(() => (start ? formOf(start) : blankForm()));
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<ProductForm>) => { setForm((f) => ({ ...f, ...patch })); setSaved(null); };
  const refresh = () => {
    client.invalidateQueries({ queryKey: ["products"] });
    client.invalidateQueries({ queryKey: ["product-categories"] });
    client.invalidateQueries({ queryKey: ["product-flags"] });
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!product) return api.createProduct(toCreate(form));
      const diff = changes(product, form);
      return Object.keys(diff).length ? api.updateProduct(product.id, diff) : product;
    },
    onSuccess: (p) => {
      const isNew = !product;
      setProduct(p);
      setForm(formOf(p));
      // A category typed in is a normal choice now: show it as one.
      setTyping(false);
      setProblem(null);
      setSaved(isNew ? "Saved! Now add a photo 📷" : "Saved ✓");
      refresh();
    },
    onError: (e) => setProblem(errorText(e)),
  });
  const [removed, setRemoved] = useState<string | null>(null);
  const remove = useMutation({
    // Never-sold products are deleted (to the Deleted page). One that's on an
    // order can't be — the order needs it — so it's taken off sale instead.
    mutationFn: async () => {
      try {
        await api.deleteProduct(product!.id);
        return "removed";
      } catch (e) {
        if (e instanceof ApiRequestError && e.code === "product_in_use") {
          await api.updateProduct(product!.id, { active: false });
          return "retired";
        }
        throw e;
      }
    },
    onSuccess: (how) => {
      refresh();
      setRemoved(how === "removed"
        ? "Removed. It's on the dashboard's Deleted page if you need it back."
        : "It's been sold before, so it was taken off sale instead. It can be put back from the dashboard's Deleted page.");
    },
    onError: (e) => setProblem(errorText(e)),
  });
  const markOk = useMutation({
    mutationFn: () => api.updateProduct(product!.id, { name_ok: true }),
    onSuccess: (p) => { setProduct(p); setSaved("Marked fine ✓"); refresh(); },
    onError: (e) => setProblem(errorText(e)),
  });
  const photo = useMutation({
    mutationFn: (file: File) => api.uploadProductPhoto(product!.id, file),
    onSuccess: (p) => { setProduct(p); setSaved("Photo added ✓"); refresh(); },
    onError: (e) => setProblem(errorText(e)),
  });
  // A photo on the wrong product (matched by mistake) goes back to Photos,
  // to be matched again.
  const backToPhotos = useMutation({
    mutationFn: (photoId: number) => api.productPhotoToInbox(product!.id, photoId),
    onSuccess: (p) => {
      setProduct(p);
      setSaved("Sent back to 🖼 Photos — match it to the right product there.");
      refresh();
      client.invalidateQueries({ queryKey: ["photo-inbox"] });
    },
    onError: (e) => setProblem(errorText(e)),
  });
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) photo.mutate(file);
  };

  const categories = [...new Set([...(known.data ?? []), ...(form.category ? [form.category] : [])])];
  if (removed) {
    return (
      <div className="easy-done">
        <div className="easy-big-icon">🗑</div>
        <h1>{product?.name}</h1>
        <p>{removed}</p>
        <button className="easy-btn" style={{ background: "#4f8cff" }} onClick={onBack}>← Back to products</button>
      </div>
    );
  }
  return (
    <div className="easy-screen">
      <TopBar title={product ? product.name : "New product"} onBack={onBack} sub />
      <div className="easy-form">
        <div className="easy-photo-row">
          {product ? <ProductPicture p={product} size={150} /> : <span className="easy-photo easy-emoji" style={{ width: 150, height: 150, fontSize: 80 }}>🧁</span>}
          {product ? (
            <div className="easy-col">
              <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
              <input ref={library} type="file" accept="image/*" hidden onChange={pick} />
              <button className="easy-btn" style={{ background: "#14b8c4" }} disabled={photo.isPending} onClick={() => camera.current?.click()}>
                {photo.isPending ? "Uploading…" : "📷 Take a photo"}
              </button>
              <button className="easy-btn" style={{ background: "#8a6b4f" }} disabled={photo.isPending} onClick={() => library.current?.click()}>
                🖼 Choose a photo
              </button>
            </div>
          ) : (
            <p className="easy-wait" style={{ margin: 0 }}>Save it first, then add a photo.</p>
          )}
        </div>
        {product && product.photos.length > 0 && (
          <div className="easy-gallery">
            <div className="easy-label">Its photos ({product.photos.length})</div>
            <div className="easy-gallery-row">
              {product.photos.map((ph, i) => (
                <div key={ph.id} className="easy-gallery-item">
                  <img src={ph.url} alt="" />
                  {i === 0 && <span className="easy-gallery-cover">Cover</span>}
                  <TwoTap label="↩ Wrong product?" confirm="Tap again: back to Photos" color="#8a8f98"
                    disabled={backToPhotos.isPending} onConfirm={() => backToPhotos.mutate(ph.id)} />
                </div>
              ))}
            </div>
          </div>
        )}
        {saved && <p className="easy-saved">✅ {saved}</p>}
        {flag && product && !product.name_ok && product.name === flag.name && (
          <div className="easy-note" style={{ margin: 0 }}>
            <p style={{ margin: "0 0 10px" }}>
              ⚠️ {flag.reasons.includes("duplicate") && <>This looks like a double of <b>{flag.duplicate_of.map((d) => d.name).join(", ")}</b>. </>}
              {flag.reasons.includes("number") && <>The name has a number in it. </>}
              Change the name below{flag.reasons.includes("duplicate") ? ", or switch Selling off on the extra one" : ""} — or, if it's right:
            </p>
            <button className="easy-btn" style={{ background: "#2bb673" }} disabled={markOk.isPending} onClick={() => markOk.mutate()}>
              👍 The name is fine
            </button>
          </div>
        )}
        <label>Name
          <AiField field="name" big text={{ name: form.name, description: form.description, category: form.category }}
            value={form.name} onFill={(v) => set({ name: v })}>
            <input value={form.name} onChange={(e) => set({ name: e.target.value })} autoFocus={!product} />
          </AiField>
        </label>
        <label>Price<input value={form.price} inputMode="decimal" placeholder="$" onChange={(e) => set({ price: e.target.value })} /></label>
        <label>Description <span className="easy-optional">(for customers, optional)</span>
          <AiField field="description" big text={{ name: form.name, description: form.description, category: form.category }}
            value={form.description} onFill={(v) => set({ description: v })}>
            <textarea value={form.description} rows={3} onChange={(e) => set({ description: e.target.value })} />
          </AiField>
        </label>

        <div className="easy-label">Category</div>
        <div className="easy-choice">
          {categories.map((c) => (
            <Choice key={c} on={!typing && form.category === c} onClick={() => { setTyping(false); set({ category: c }); }}>
              {emojiFor(c)} {c}
            </Choice>
          ))}
          <Choice on={typing} onClick={() => { setTyping(true); set({ category: "" }); }}>➕ New category</Choice>
        </div>
        {typing && <label>New category<input value={form.category} onChange={(e) => set({ category: e.target.value })} autoFocus /></label>}

        <div className="easy-toggles">
          <Toggle on={form.onWebsite} onChange={(v) => set({ onWebsite: v })} yes="🌐 On the website" no="🏪 Shop only — not on the website" />
          <Toggle on={form.selling} onChange={(v) => set({ selling: v })} yes="✅ Selling it" no="⛔ Not selling it any more" />
        </div>
        {!form.selling && product?.active && (
          <p className="easy-note" style={{ margin: 0 }}>After saving, it leaves this list. It can be put back from the dashboard's Deleted page.</p>
        )}
        {problem && <p className="easy-error">{problem}</p>}
        <button className="easy-btn go" disabled={save.isPending}
          onClick={() => {
            const why = formProblem(form);
            if (why) setProblem(why);
            else save.mutate();
          }}>
          {save.isPending ? "Saving…" : product ? "✓ Save changes" : "✓ Save new product"}
        </button>
        {product && (
          <div className="easy-row" style={{ marginTop: 12 }}>
            <TwoTap label="🗑 Remove this product" confirm="Tap again to remove it" color="#e5484d"
              disabled={remove.isPending} onConfirm={() => remove.mutate()} />
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// the baker's price list: one card per item, a suggested name and description
// to change or keep, and a Save on each. The old list sits underneath.
// ---------------------------------------------------------------------------
function PriceLists({ current, old, onBack }: { current: ProductList; old: ProductList[]; onBack: () => void }) {
  const [showOld, setShowOld] = useState(false);
  const oldLeft = old.filter((l) => l.rows > 0);
  return (
    <div className="easy-screen">
      <TopBar title="📋 New price list" onBack={onBack} sub />
      <div className="easy-scroll">
        <div className="easy-note">
          Each item has a <b>suggested name and description</b>. Change anything you like, then press
          <b> ✓ Save</b>. Saved items go into Products — shop only, until you switch the website on.
        </div>
        <PriceListItems list={current} />
        {oldLeft.map((l) => (
          <div key={l.name} className="easy-col" style={{ gap: 12 }}>
            <button className="easy-btn" style={{ background: "#8a6b4f" }} onClick={() => setShowOld((o) => !o)}>
              {showOld ? "▲ Hide the old list" : `📁 Old list · ${listLabel(l.name)} (${l.rows})`}
            </button>
            {showOld && <PriceListItems list={l} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function PriceListItems({ list }: { list: ProductList }) {
  const client = useQueryClient();
  const base = useQuery({ queryKey: ["product-list", list.name], queryFn: () => api.getProductList(list.name) });
  const [rows, setRows] = useState<ProductListRow[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [justSaved, setJustSaved] = useState<string | null>(null);
  useEffect(() => {
    if (base.data && rows === null) setRows(startingRows(base.data, loadDraft(list.name)));
  }, [base.data, list.name, rows]);

  const save = useMutation({
    mutationFn: (row: ProductListRow) => api.importProductList([{ ...row, include: true }], true, list.name),
    onMutate: (row) => setErrors((e) => ({ ...e, [row.baker_name]: "" })),
    onSuccess: (r, row) => {
      const outcome = oneSaved(r.changes[0]);
      if (!outcome.ok) {
        setErrors((e) => ({ ...e, [row.baker_name]: outcome.reason }));
        return;
      }
      const left = (rows ?? []).filter((x) => x.baker_name !== row.baker_name);
      saveDraft(list.name, left);
      setRows(left);
      setJustSaved(row.name.trim());
      client.invalidateQueries({ queryKey: ["product-lists"] });
      client.invalidateQueries({ queryKey: ["product-list"] });
      client.invalidateQueries({ queryKey: ["products"] });
      client.invalidateQueries({ queryKey: ["product-categories"] });
      client.invalidateQueries({ queryKey: ["product-flags"] });
    },
    onError: (e, row) => setErrors((x) => ({ ...x, [row.baker_name]: errorText(e) })),
  });

  // "Don't need this one": off the list at once, with an Undo; removed ones
  // can be brought back from the list at the bottom. Nothing is deleted.
  const removedQ = useQuery({ queryKey: ["product-list-removed", list.name], queryFn: () => api.listRemovedItems(list.name) });
  const [lastRemoved, setLastRemoved] = useState<ProductListRow | null>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  const refreshLists = () => {
    client.invalidateQueries({ queryKey: ["product-list-removed", list.name] });
    client.invalidateQueries({ queryKey: ["product-lists"] });
    client.invalidateQueries({ queryKey: ["products"] });
  };
  const remove = useMutation({
    mutationFn: (row: ProductListRow) => api.removeListItem(list.name, row.baker_name),
    onSuccess: (_, row) => {
      setRows((rs) => (rs ?? []).filter((x) => x.baker_name !== row.baker_name));
      setLastRemoved(row);
      setJustSaved(null);
      refreshLists();
    },
    onError: (e, row) => setErrors((x) => ({ ...x, [row.baker_name]: errorText(e) })),
  });
  const bringBack = useMutation({
    mutationFn: (row: ProductListRow) => api.bringBackListItem(list.name, row.baker_name),
    onSuccess: async () => {
      setLastRemoved(null);
      // Back from the server, with this tablet's typing laid over it again.
      const fresh = await base.refetch();
      if (fresh.data) setRows(startingRows(fresh.data, loadDraft(list.name)));
      refreshLists();
    },
  });
  const removedRows = removedQ.data ?? [];

  if (base.isError) return <p className="easy-error">{errorText(base.error)}</p>;
  if (!rows) return <p className="easy-wait">Loading…</p>;
  const edit = (key: string, patch: Partial<ProductListRow>) => {
    const next = rows.map((r) => (r.baker_name === key ? { ...r, ...patch } : r));
    setRows(next);
    saveDraft(list.name, next);
    setJustSaved(null);
  };
  return (
    <>
      {justSaved && <p className="easy-saved">✅ Saved “{justSaved}”. It's in Products now.</p>}
      {lastRemoved && (
        <p className="easy-saved" style={{ background: "#f1ece6", color: "#4a3f37" }}>
          🗑 Took “{lastRemoved.name}” off this list.{" "}
          <button className="easy-link" disabled={bringBack.isPending} onClick={() => bringBack.mutate(lastRemoved)}>↩ Undo</button>
        </p>
      )}
      {rows.length === 0 && <p className="easy-wait">🎉 Nothing left to do on this list.</p>}
      <div className="easy-plist">
        {rows.map((r) => {
          const busy = save.isPending && save.variables?.baker_name === r.baker_name;
          return (
            <div key={r.baker_name} className="easy-plist-card">
              <div className="easy-plist-top">
                <span>{emojiFor(r.category)} {r.category ?? "Other"}</span>
                <span className="easy-plist-baker">On the list: “{r.baker_name}”</span>
              </div>
              <label>Name
                <AiField field="name" big value={r.name} onFill={(v) => edit(r.baker_name, { name: v })}
                  text={{ name: r.name, description: r.description ?? "", category: r.category, bakerName: r.baker_name }}>
                  <input value={r.name} onChange={(e) => edit(r.baker_name, { name: e.target.value })} />
                </AiField>
              </label>
              <label>Description
                <AiField field="description" big value={r.description ?? ""} onFill={(v) => edit(r.baker_name, { description: v })}
                  text={{ name: r.name, description: r.description ?? "", category: r.category, bakerName: r.baker_name }}>
                  <textarea value={r.description ?? ""} rows={2} placeholder="A line for customers (optional)"
                    onChange={(e) => edit(r.baker_name, { description: e.target.value })} />
                </AiField>
              </label>
              <label>Price<input value={r.price} inputMode="decimal" placeholder="$ — type the price"
                onChange={(e) => edit(r.baker_name, { price: e.target.value })} /></label>
              {r.note && <div className="easy-plist-note">📝 {r.note}</div>}
              {r.current_name && (
                <div className="easy-plist-note">🔁 Sold now as “{r.current_name}” for ${r.current_price}. Saving updates it.</div>
              )}
              {errors[r.baker_name] && <p className="easy-error" style={{ margin: 0 }}>{errors[r.baker_name]}</p>}
              <button className="easy-btn go" disabled={save.isPending}
                onClick={() => {
                  const why = rowProblem(r);
                  if (why) setErrors((e) => ({ ...e, [r.baker_name]: why }));
                  else save.mutate(r);
                }}>
                {busy ? "Saving…" : "✓ Save"}
              </button>
              <button className="easy-btn easy-plist-remove" disabled={remove.isPending || save.isPending}
                onClick={() => remove.mutate(r)}>
                🗑 Don't need it — take it off the list
              </button>
            </div>
          );
        })}
      </div>
      {removedRows.length > 0 && (
        <div className="easy-col" style={{ gap: 10 }}>
          <button className="easy-btn" style={{ background: "#8a8f98", alignSelf: "flex-start" }} onClick={() => setShowRemoved((o) => !o)}>
            {showRemoved ? "▲ Hide the removed ones" : `🗂 Taken off this list (${removedRows.length})`}
          </button>
          {showRemoved && (
            <div className="easy-ledger">
              {removedRows.map((r) => (
                <div key={r.baker_name} className="easy-ledger-row easy-plist-gone">
                  <span>{r.name}</span>
                  <span className="easy-plist-baker">“{r.baker_name}”</span>
                  <button className="easy-btn small" style={{ background: "#4f8cff" }} disabled={bringBack.isPending}
                    onClick={() => bringBack.mutate(r)}>↩ Bring back</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// 🧹 old products: on sale, but not from the new price list (and not waiting
// on it). Tap any still sold to keep it; the rest go off sale together. Off
// sale, not deleted: each can come back from the dashboard's Deleted page.
// ---------------------------------------------------------------------------
function OldProducts({ list, onBack }: { list: string; onBack: () => void }) {
  const client = useQueryClient();
  const old = useQuery({ queryKey: ["products", "not-on-list", list], queryFn: () => api.listNotOnList(list) });
  const [keep, setKeep] = useState<Set<number>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ off: number; failed: string[] } | null>(null);

  const all = old.data ?? [];
  const going = all.filter((p) => !keep.has(p.id));
  const toggle = (id: number) => setKeep((k) => { const n = new Set(k); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const takeOff = async () => {
    const failed: string[] = [];
    let done = 0;
    setProgress({ done, total: going.length });
    for (const p of going) {
      try { await api.updateProduct(p.id, { active: false }); } catch { failed.push(p.name); }
      done += 1;
      setProgress({ done, total: going.length });
    }
    setProgress(null);
    setResult({ off: going.length - failed.length, failed });
    client.invalidateQueries({ queryKey: ["products"] });
    client.invalidateQueries({ queryKey: ["product-flags"] });
    client.invalidateQueries({ queryKey: ["product-lists"] });
  };

  if (result) {
    return (
      <div className="easy-done">
        <div className="easy-big-icon">🧹</div>
        <h1>{result.off} taken off sale</h1>
        <p>They're on the dashboard's Deleted page, under Retired products, if you need one back.</p>
        {result.failed.length > 0 && <p className="easy-error">Couldn't change: {result.failed.join(", ")}</p>}
        <button className="easy-btn" style={{ background: "#4f8cff" }} onClick={onBack}>← Back to products</button>
      </div>
    );
  }
  return (
    <div className="easy-screen">
      <TopBar title="🧹 Old products" onBack={onBack} sub />
      <div className="easy-scroll">
        <div className="easy-note">
          These are on sale but <b>not on the new price list</b>. Tap any you <b>still sell</b> to keep it ✋.
          Then take the rest off sale. Products saved from the new list are not here — they stay.
        </div>
        {old.isError && <p className="easy-error">{errorText(old.error)}</p>}
        {old.isLoading && <p className="easy-wait">Loading…</p>}
        {old.data && all.length === 0 && <p className="easy-wait">🎉 Nothing old left. Every product is from the new list.</p>}
        <div className="easy-match-grid">
          {all.map((p) => {
            const kept = keep.has(p.id);
            return (
              <button key={p.id} className={`easy-product easy-product-main${kept ? " picked" : " going"}`}
                disabled={!!progress} onClick={() => toggle(p.id)}>
                <ProductPicture p={p} size={90} />
                <span className="easy-product-name">{p.name}</span>
                <span className="easy-price">${p.price}</span>
                <span className="easy-badge">{kept ? "✋ Keep" : "Goes off sale"}</span>
              </button>
            );
          })}
        </div>
        {all.length > 0 && (
          <div className="easy-old-bar">
            {progress ? (
              <p className="easy-wait" style={{ margin: 0 }}>⏳ Taking off {progress.done} of {progress.total}…</p>
            ) : going.length > 0 ? (
              <TwoTap label={`🧹 Take ${going.length} off sale`} confirm={`Tap again: ${going.length} go off sale`}
                color="#e5484d" onConfirm={() => void takeOff()} />
            ) : (
              <p className="easy-wait" style={{ margin: 0 }}>You're keeping them all.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// photos: upload a pile of pictures, then say which product each one is,
// one photo at a time. The same inbox as the dashboard's Settings → Photo inbox.
// ---------------------------------------------------------------------------
function PhotoInbox({ onBack }: { onBack: () => void }) {
  const client = useQueryClient();
  const inbox = useQuery({ queryKey: ["photo-inbox"], queryFn: api.listInboxPhotos });
  const products = useQuery({ queryKey: ["products", true], queryFn: () => api.listProducts(true) });
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [batch, setBatch] = useState<BatchResult | null>(null);
  const [matching, setMatching] = useState<InboxPhoto | null>(null);
  const [allDone, setAllDone] = useState(false);

  const refresh = () => {
    client.invalidateQueries({ queryKey: ["photo-inbox"] });
    client.invalidateQueries({ queryKey: ["products"] });
  };
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length) return;
    setBatch(null);
    setAllDone(false);
    const result = await uploadBatch(files, api.uploadInboxPhoto, (done, total) => {
      setProgress({ done, total });
      if (done > 0) client.invalidateQueries({ queryKey: ["photo-inbox"] });
    });
    setProgress(null);
    setBatch(result);
    refresh();
  };

  const photos = inbox.data ?? [];
  if (matching) {
    return (
      <MatchPhoto
        photo={matching}
        left={photos.length}
        products={products.data ?? []}
        onBack={() => setMatching(null)}
        onDone={(id) => {
          const next = nextPhoto(photos, id);
          // Off the list straight away, so the count is right before the refetch lands.
          client.setQueryData<InboxPhoto[]>(["photo-inbox"], (old) => old?.filter((p) => p.id !== id));
          refresh();
          setMatching(next);
          if (!next) setAllDone(true);
        }}
      />
    );
  }
  const uploading = progress !== null;
  return (
    <div className="easy-screen">
      <TopBar title="🖼 Photos" onBack={onBack} sub />
      <div className="easy-scroll">
        <input ref={camera} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={pick} />
        <input ref={library} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={pick} />
        <div className="easy-row">
          <button className="easy-btn big-photo" style={{ background: "#14b8c4" }} disabled={uploading} onClick={() => camera.current?.click()}>
            📷 Take a photo
          </button>
          <button className="easy-btn big-photo" style={{ background: "#8a6b4f" }} disabled={uploading} onClick={() => library.current?.click()}>
            🖼 Choose photos
          </button>
        </div>
        {uploading && <p className="easy-wait" style={{ margin: 0 }}>⏳ Sending {progress.done} of {progress.total}…</p>}
        {batch && batch.uploaded > 0 && (
          <p className="easy-saved">✅ {batch.uploaded} photo{batch.uploaded === 1 ? "" : "s"} added. Now tap each one to say what it is.</p>
        )}
        {batch && batch.failed.length > 0 && (
          <p className="easy-error" style={{ margin: 0 }}>
            {batch.failed.length} didn't send: {batch.failed.map((f) => f.message).join(" · ")}
          </p>
        )}
        {allDone && photos.length === 0 && <p className="easy-saved">🎉 Every photo is matched to a product.</p>}

        <h2 className="easy-h2">
          {photos.length > 0 ? `👇 ${photos.length} photo${photos.length === 1 ? "" : "s"} to match — tap one` : "Nothing waiting"}
        </h2>
        {inbox.isError && <p className="easy-error">{errorText(inbox.error)}</p>}
        {inbox.isLoading && <p className="easy-wait">Loading…</p>}
        {inbox.data && photos.length === 0 && (
          <p className="easy-wait" style={{ margin: 0 }}>Take or choose photos above. They wait here until you say which product each one is.</p>
        )}
        <div className="easy-inbox">
          {photos.map((ph) => (
            <button key={ph.id} className="easy-inbox-photo" onClick={() => setMatching(ph)}>
              <img src={ph.url} alt="" loading="lazy" />
              <span>Tap to match</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function MatchPhoto({ photo, left, products, onBack, onDone }: {
  photo: InboxPhoto;
  left: number;
  products: Product[];
  onBack: () => void;
  onDone: (id: number) => void;
}) {
  const [filter, setFilter] = useState<string>(() => (withoutPhoto(products) > 0 ? NO_PHOTO : ALL));
  const [search, setSearch] = useState("");
  // The product picked FOR THIS PHOTO. Tied to the photo's id, so when the
  // next photo opens the Yes button is gone at once: a pick (or a quick
  // double-tap on Yes) can never carry over onto the next photo.
  const [pick, setPick] = useState<{ photoId: number; product: Product } | null>(null);
  const picked = pick && pick.photoId === photo.id ? pick.product : null;
  const [problem, setProblem] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  // A new photo starts fresh: nothing typed, no old message.
  useEffect(() => { setSearch(""); setProblem(null); }, [photo.id]);

  // A second tap while the first is still saving is ignored: isPending only
  // disables the button on the next render, after both taps have landed.
  const sending = useRef(false);
  // Each save names its photo itself, never "whatever photo is showing now".
  const assign = useMutation({
    mutationFn: (v: { photoId: number; product: Product }) => api.assignInboxPhoto(v.photoId, v.product.id),
    onSuccess: (p, v) => { setAdded(p.name); onDone(v.photoId); },
    onError: (e) => setProblem(errorText(e)),
  });
  const discard = useMutation({
    mutationFn: (photoId: number) => api.discardInboxPhoto(photoId),
    onSuccess: (_, photoId) => { setAdded(null); onDone(photoId); },
    onError: (e) => setProblem(errorText(e)),
  });
  const busy = assign.isPending || discard.isPending;
  const categories = [...new Set(products.map((p) => p.category ?? "Other"))].sort();
  const shown = matchList(products, filter, search);
  const missing = withoutPhoto(products);

  return (
    <div className="easy-screen">
      <TopBar title={`Which product is this?${left > 1 ? ` · ${left} left` : ""}`} onBack={onBack} sub />
      <div className="easy-match">
        <div className="easy-match-photo">
          {added && <p className="easy-saved">✅ Added to {added}</p>}
          <a href={photo.url} target="_blank" rel="noreferrer"><img src={photo.url} alt="The photo to match" /></a>
          {picked ? (
            <button className="easy-btn go easy-match-yes" disabled={busy}
              onClick={() => {
                if (sending.current) return;
                sending.current = true;
                assign.mutate({ photoId: photo.id, product: picked }, { onSettled: () => { sending.current = false; } });
              }}>
              {assign.isPending ? "Saving…" : <>✓ Yes, it's<br /><b>{picked.name}</b></>}
            </button>
          ) : (
            <p className="easy-match-hint">👉 Tap the product in this photo</p>
          )}
          {problem && <p className="easy-error" style={{ margin: 0 }}>{problem}</p>}
          <div className="easy-row" style={{ justifyContent: "center", marginTop: "auto" }}>
            {/* Keyed by photo: a half-done "tap again" never carries onto the next photo. */}
            <TwoTap key={photo.id} label="🗑 Not a product photo? Throw away" confirm="Tap again to throw it away" color="#b58b7a"
              disabled={busy} onConfirm={() => discard.mutate(photo.id)} />
          </div>
        </div>
        <div className="easy-match-pick">
          <input type="search" className="easy-match-search" value={search} placeholder="🔎 Type the product name"
            onChange={(e) => setSearch(e.target.value)} />
          <div className="easy-cats" style={{ padding: 0, flexWrap: "wrap" }}>
            {missing > 0 && (
              <Choice on={filter === NO_PHOTO} onClick={() => setFilter(NO_PHOTO)}>📷 No photo yet ({missing})</Choice>
            )}
            <Choice on={filter === ALL} onClick={() => setFilter(ALL)}>⭐ Everything</Choice>
            {categories.map((c) => (
              <Choice key={c} on={filter === c} onClick={() => setFilter(c)}>{emojiFor(c)} {c}</Choice>
            ))}
          </div>
          {shown.length === 0 && <p className="easy-wait">Nothing found. Try ⭐ Everything.</p>}
          <div className="easy-match-grid">
            {shown.map((p) => {
              const full = isFull(p);
              return (
                <button key={p.id} disabled={full || busy}
                  className={`easy-product easy-product-main${picked?.id === p.id ? " picked" : ""}`}
                  onClick={() => setPick({ photoId: photo.id, product: p })}>
                  <ProductPicture p={p} size={90} />
                  <span className="easy-product-name">{p.name}</span>
                  <span className="easy-badge">
                    {full ? "Full (8 photos)" : p.photos.length === 0 ? "📷 No photo yet" : `${p.photos.length} photo${p.photos.length === 1 ? "" : "s"}`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/** A big on/off switch that says in words which way it is. */
function Toggle({ on, onChange, yes, no }: { on: boolean; onChange: (v: boolean) => void; yes: string; no: string }) {
  return (
    <button className={`easy-toggle${on ? " on" : ""}`} role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span className="easy-knob" />
      <span>{on ? yes : no}</span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// the flyer: every category, twelve to a page, to share with customers
// ---------------------------------------------------------------------------
function Brochure({ onBack }: { onBack: () => void }) {
  // The website's own feed: what's on sale AND switched on for the website,
  // so a shop-only item never ends up in a customer's hands. Re-read on open,
  // so the flyer is never older than the catalog.
  const products = useQuery({ queryKey: ["public-products"], queryFn: api.listPublicProducts, refetchOnMount: "always" });
  const profile = useQuery({ queryKey: ["business"], queryFn: api.getBusinessProfile });
  const pages = brochurePages(products.data ?? []);
  const date = new Date().toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="easy-screen flyers-root">
      <div className="no-print"><TopBar title="Flyer" onBack={onBack} sub /></div>
      <div className="easy-scroll easy-brochure">
        <div className="no-print easy-note" style={{ margin: 0 }}>
          📰 Made from the products switched on for the website, by category, 12 to a page. It
          updates by itself. <b>Export</b> saves it as a PDF you can send to customers.
        </div>
        {pages.length > 0 && (
          <button className="no-print easy-btn wide go" onClick={() => window.print()}>⬇️ Export / share as PDF</button>
        )}
        {products.isError && <p className="easy-error no-print">{errorText(products.error)}</p>}
        {products.isLoading && <p className="easy-wait no-print">Loading…</p>}
        {products.data && pages.length === 0 && (
          <p className="easy-wait no-print">Nothing is on the website yet — switch products on to put them on the flyer.</p>
        )}
        <div className="flyer-stack">
          {pages.map((pg) => (
            <FlyerPage key={`${pg.category}-${pg.page}`} category={pg.category} items={pg.items}
              page={pg.page} pages={pg.pages} date={date} dense
              phone={profile.data?.business_phone ?? null} address={profile.data?.business_address ?? null} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ask Claude
// ---------------------------------------------------------------------------
interface Said { who: "me" | "ai" | "done"; text: string }

const STARTERS = [
  "🥐 What do we need to bake today?",
  "💰 Who still has to pay?",
  "🚚 What deliveries are today?",
  "🛒 Help me take an order",
];

type Recognizer = {
  lang: string;
  interimResults: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
};

function speechRecognizer(): Recognizer | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognizer; webkitSpeechRecognition?: new () => Recognizer };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

function Ask({ onBack }: { onBack: () => void }) {
  const client = useQueryClient();
  const [said, setSaid] = useState<Said[]>([]);
  const [draft, setDraft] = useState("");
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [streamed, setStreamed] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [proposals, setProposals] = useState<AssistantProposal[]>([]);
  const [listening, setListening] = useState(false);
  const recognizer = useRef<Recognizer | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const canListen = useMemo(() => speechRecognizer() !== null, []);

  // Braces matter: newer Chrome returns a promise from scrollIntoView, and an
  // effect that returns anything but a cleanup function crashes React.
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [said, streamed, proposals]);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    setDraft("");
    setProposals([]);
    setSaid((s) => [...s, { who: "me", text: message }]);
    setBusy(true);
    setStreamed("");
    setStatus("Thinking…");
    try {
      let full = "";
      const out = await streamChat(message, conversationId, (event) => {
        if (event.type === "status") setStatus(event.text);
        else if (event.type === "delta") {
          full += event.text;
          setStatus(null);
          setStreamed(stablePrefix(full));
        }
      });
      setConversationId(out.conversation_id);
      setSaid((s) => [...s, { who: "ai", text: out.reply }]);
      setProposals(out.proposals);
    } catch (e) {
      setSaid((s) => [...s, { who: "ai", text: `Sorry — ${errorText(e)}` }]);
    } finally {
      setBusy(false);
      setStreamed("");
      setStatus(null);
    }
  };

  const confirm = async (p: AssistantProposal) => {
    setBusy(true);
    try {
      const out = await api.assistantAct(p.action, p.args);
      setSaid((s) => [...s, { who: "done", text: `✅ ${out.result}` }]);
      setProposals((ps) => ps.filter((x) => x !== p));
      client.invalidateQueries();
    } catch (e) {
      setSaid((s) => [...s, { who: "done", text: `❌ ${errorText(e)}` }]);
    } finally {
      setBusy(false);
    }
  };

  const listen = () => {
    if (listening) { recognizer.current?.stop(); return; }
    const r = speechRecognizer();
    if (!r) return;
    r.lang = navigator.language || "en-US";
    r.interimResults = true;
    r.onresult = (e) => {
      const text = Array.from(e.results).map((res) => res[0].transcript).join("");
      setDraft(text);
    };
    r.onend = () => setListening(false);
    recognizer.current = r;
    setListening(true);
    r.start();
  };

  return (
    <div className="easy-screen easy-ask">
      <TopBar title="Ask Claude" onBack={onBack} />
      <div className="easy-chat">
        {said.length === 0 && (
          <div className="easy-starters">
            <p>Ask me anything about the shop, or tell me what to do. I always check with you before changing anything.</p>
            {STARTERS.map((s) => (
              <button key={s} className="easy-starter" onClick={() => void send(s.replace(/^\S+\s/, ""))}>{s}</button>
            ))}
          </div>
        )}
        {said.map((m, i) => (
          <div key={i} className={`easy-msg ${m.who}`}>{m.who === "ai" ? <Markdown text={m.text} /> : m.text}</div>
        ))}
        {busy && (streamed
          ? <div className="easy-msg ai"><Markdown text={streamed} /></div>
          : <div className="easy-msg ai wait">{status ?? "…"}</div>)}
        {proposals.map((p, i) => (
          <div key={i} className="easy-proposal">
            <p>{p.summary}</p>
            <div className="easy-row">
              <button className="easy-btn go" disabled={busy} onClick={() => void confirm(p)}>✅ Yes, do it</button>
              <button className="easy-btn" style={{ background: "#8a8f98" }} disabled={busy}
                onClick={() => setProposals((ps) => ps.filter((x) => x !== p))}>✖ No</button>
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <form className="easy-say" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
        {canListen && (
          <button type="button" className={`easy-mic${listening ? " on" : ""}`} onClick={listen}
            aria-label={listening ? "Stop listening" : "Speak"}>
            {listening ? "⏺" : "🎤"}
          </button>
        )}
        <input value={draft} onChange={(e) => setDraft(e.target.value)}
          placeholder={listening ? "Listening…" : "Type or tap 🎤 and talk"} />
        <button type="submit" className="easy-btn go" disabled={busy || !draft.trim()}>Send</button>
      </form>
    </div>
  );
}

/** The assistant's markdown. No raw HTML, as on the dashboard: it's model output. */
function Markdown({ text }: { text: string }) {
  return (
    <div className="easy-md">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  );
}
