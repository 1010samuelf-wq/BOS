import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NavLink, Navigate, Outlet, Route, Routes, useNavigate } from "react-router-dom";
import { useEffect, useState, type ReactNode } from "react";

import { clockIn, clockOut, myHours, unreadCount } from "./api/endpoints";
import { useAuth } from "./auth/AuthContext";
import { useRealtime } from "./realtime/RealtimeProvider";
import Login from "./pages/Login";
import Orders from "./pages/Orders";
import NewOrder from "./pages/NewOrder";
import OrderDetail from "./pages/OrderDetail";
import Reports from "./pages/Reports";
import Production from "./pages/Production";
import Deliveries from "./pages/Deliveries";
import Inquiries from "./pages/Inquiries";
import Time from "./pages/Time";
import Tasks from "./pages/Tasks";
import Notifications from "./pages/Notifications";
import Settings from "./pages/Settings";
import Bookkeeping from "./pages/Bookkeeping";
import Customers from "./pages/Customers";
import FeedbackPage from "./pages/FeedbackPage";
import CompanyDetail from "./pages/CompanyDetail";
import EmployeePay from "./pages/EmployeePay";
import CompanyStatement from "./pages/CompanyStatement";
import EmailProducts from "./pages/EmailProducts";
import Flyers from "./pages/Flyers";
import Scan from "./pages/Scan";
import NewOrderV2 from "./pages/NewOrderV2";
import { useOrderFormView } from "./order/useFormView";
import Trash from "./pages/Trash";
import FeedbackWidget from "./components/FeedbackWidget";
import AssistantPanel from "./components/AssistantPanel";

// Each nav item maps to a section; the sidebar and route guards show/allow only
// the sections in the logged-in employee's effective set (per-employee override
// of role defaults — configured on the Employees screen, enforced server-side).
const NAV = [
  { to: "/orders", label: "Orders", icon: "🧾", section: "orders" },
  { to: "/inquiries", label: "Inquiries", icon: "📥", section: "orders" },
  { to: "/customers", label: "Customers", icon: "🧑‍🍳", section: "orders" },
  { to: "/email", label: "Email products", icon: "✉️", section: "orders" },
  { to: "/flyers", label: "Flyers", icon: "🗞", section: "orders" },
  // Shown with either section: orders scan order forms, bookkeeping scans
  // vendor invoices. `anyOf` widens the gate; `section` stays the primary.
  { to: "/scan", label: "Scan a document", icon: "📷", section: "orders", anyOf: ["orders", "bookkeeping"] },
  { to: "/production", label: "Production", icon: "🥐", section: "production" },
  { to: "/deliveries", label: "Deliveries", icon: "🚚", section: "deliveries" },
  { to: "/reports", label: "Reports", icon: "📊", section: "reports" },
  // Employees & hours is a tab under Admin / Settings, not a nav item: it's
  // admin work rather than a daily screen, and the shop asked for it there.
  // "My time" stays — that's every employee's own clock, not staff management.
  { to: "/time", label: "My time", icon: "⏱", section: "time" },
  { to: "/tasks", label: "Tasks", icon: "✅", section: "tasks" },
  { to: "/notifications", label: "Notifications", icon: "🔔", section: "notifications" },
  { to: "/bookkeeping", label: "Bookkeeping", icon: "📒", section: "bookkeeping" },
  { to: "/settings", label: "Admin / Settings", icon: "⚙️", section: "settings" },
  // Reading feedback is admin-only rather than section-gated — see the note on
  // GET /feedback. `adminOnly` is honoured by the sidebar and by RequireAdmin.
  { to: "/feedback", label: "Feedback", icon: "💬", section: "settings", adminOnly: true },
  { to: "/trash", label: "Deleted", icon: "🗑", section: "settings", adminOnly: true },
];

function canSee(n: { section: string; anyOf?: string[] }, sections: string[]): boolean {
  return (n.anyOf ?? [n.section]).some((s) => sections.includes(s));
}

function firstAllowed(sections: string[]): string {
  // Primary section only: a page several sections can open (Scan) is never
  // anyone's landing page.
  const item = NAV.find((n) => sections.includes(n.section) && !n.adminOnly);
  return item ? item.to : "/no-access";
}

function Toasts() {
  const { toasts, dismiss } = useRealtime();
  if (!toasts.length) return null;
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className="toast" onClick={() => dismiss(t.id)}>{t.message}</div>
      ))}
    </div>
  );
}

function ClockControl() {
  const client = useQueryClient();
  const hours = useQuery({ queryKey: ["hours", "me"], queryFn: myHours });
  const openEntry = hours.data?.open_entry ?? null;
  const open = !!openEntry;
  const [elapsed, setElapsed] = useState("");

  // Live-ticking timer of the current shift while clocked in.
  useEffect(() => {
    if (!openEntry) { setElapsed(""); return; }
    const start = new Date(openEntry.clock_in).getTime();
    const tick = () => {
      const s = Math.max(0, Math.floor((Date.now() - start) / 1000));
      const p = (n: number) => String(n).padStart(2, "0");
      setElapsed(`${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [openEntry?.clock_in]);

  const punch = useMutation({
    mutationFn: () => (open ? clockOut() : clockIn()),
    onSuccess: () => client.invalidateQueries({ queryKey: ["hours"] }),
  });
  return (
    <>
      {open && <div className="clock-timer" title="Time on this shift">⏱ {elapsed}</div>}
      <button className={`btn ${open ? "danger" : "success"} sm clock-btn`} disabled={punch.isPending} onClick={() => punch.mutate()}>
        {open ? "● Clock out" : "Clock in"}
      </button>
    </>
  );
}

/** Redirect to the first allowed section if the employee lacks this one. */
/** Like RequireSection, for a page more than one section may use. */
function RequireAnySection({ sections, children }: { sections: string[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!sections.some((s) => user?.sections.includes(s))) {
    return <Navigate to={firstAllowed(user?.sections ?? [])} replace />;
  }
  return <>{children}</>;
}

function RequireSection({ section, children }: { section: string; children: ReactNode }) {
  const { user } = useAuth();
  if (!user?.sections.includes(section)) return <Navigate to={firstAllowed(user?.sections ?? [])} replace />;
  return <>{children}</>;
}

/** Admin-only pages. Non-admins are bounced to their first allowed section. */
/** Which order form this device asked for. Classic unless someone switched.
 *  Both are always routable — flipping the switch re-renders straight into
 *  the other one, so a person can go back mid-order if it doesn't suit. */
function NewOrderRoute() {
  const [view] = useOrderFormView();
  return view === "new" ? <NewOrderV2 /> : <NewOrder />;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== "admin") return <Navigate to={firstAllowed(user?.sections ?? [])} replace />;
  return <>{children}</>;
}

function Shell() {
  const { user, logout } = useAuth();
  const { online } = useRealtime();
  const navigate = useNavigate();
  const sections = user?.sections ?? [];
  const unread = useQuery({ queryKey: ["notifications", "unread-count"], queryFn: unreadCount, refetchInterval: 60_000, enabled: sections.includes("notifications") });

  return (
    <div className="app">
      <nav className="sidebar">
        <img src="/logo.png" alt="Just Cake" className="brand-logo" />
        {NAV.filter((n) => canSee(n, sections) && (!n.adminOnly || user?.role === "admin")).map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => `nav-item${isActive ? " active" : ""}`}>
            <span>{n.icon}</span>
            <span>{n.label}</span>
            {n.section === "notifications" && (unread.data?.unread ?? 0) > 0 && (
              <span className="nav-badge">{unread.data!.unread}</span>
            )}
          </NavLink>
        ))}
        <div className="user-chip">
          <div className="name">{user?.name}</div>
          <div className="muted" style={{ fontSize: 12 }}>{user?.role}</div>
          {sections.includes("time") && <ClockControl />}
          <button onClick={() => { logout(); navigate("/login"); }} style={{ marginTop: 6 }}>log out</button>
        </div>
      </nav>
      <div className="main">
        {!online && <div className="offline-banner">Offline — reconnecting to the server…</div>}
        <Outlet />
      </div>
      <AssistantPanel />
      <FeedbackWidget />
      <Toasts />
    </div>
  );
}

function NoAccess() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="login">
      <div className="box">
        <p>Your account has no sections enabled. Ask an admin to grant access.</p>
        <button className="btn neutral" onClick={() => { logout(); navigate("/login"); }}>Log out</button>
      </div>
    </div>
  );
}

export default function App() {
  const { user, ready } = useAuth();
  if (!ready) return null;
  const home = user ? firstAllowed(user.sections) : "/login";
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to={home} replace /> : <Login />} />
      <Route path="/no-access" element={user ? <NoAccess /> : <Navigate to="/login" replace />} />
      <Route element={user ? <Shell /> : <Navigate to="/login" replace />}>
        <Route path="/orders" element={<RequireSection section="orders"><Orders /></RequireSection>} />
        <Route path="/orders/new" element={<RequireSection section="orders"><NewOrderRoute /></RequireSection>} />
        <Route path="/orders/:id" element={<RequireSection section="orders"><OrderDetail /></RequireSection>} />
        <Route path="/customers" element={<RequireSection section="orders"><Customers /></RequireSection>} />
        <Route path="/production" element={<RequireSection section="production"><Production /></RequireSection>} />
        <Route path="/inquiries" element={<RequireSection section="orders"><Inquiries /></RequireSection>} />
        <Route path="/deliveries" element={<RequireSection section="deliveries"><Deliveries /></RequireSection>} />
        <Route path="/reports" element={<RequireSection section="reports"><Reports /></RequireSection>} />
        {/* Moved under Settings. Kept so old links and bookmarks still land
            in the right place rather than on a blank route. */}
        <Route
          path="/employees"
          element={
            <RequireSection section="employees">
              <Navigate to="/settings?tab=employees" replace />
            </RequireSection>
          }
        />
        <Route path="/time" element={<RequireSection section="time"><Time /></RequireSection>} />
        <Route path="/tasks" element={<RequireSection section="tasks"><Tasks /></RequireSection>} />
        <Route path="/notifications" element={<RequireSection section="notifications"><Notifications /></RequireSection>} />
        <Route path="/bookkeeping" element={<RequireSection section="bookkeeping"><Bookkeeping /></RequireSection>} />
        <Route path="/bookkeeping/employees/:id" element={<RequireSection section="bookkeeping"><EmployeePay /></RequireSection>} />
        <Route path="/bookkeeping/:id" element={<RequireSection section="bookkeeping"><CompanyDetail /></RequireSection>} />
        <Route path="/bookkeeping/:id/statement" element={<RequireSection section="bookkeeping"><CompanyStatement /></RequireSection>} />
        <Route path="/settings" element={<RequireSection section="settings"><Settings /></RequireSection>} />
        <Route path="/feedback" element={<RequireAdmin><FeedbackPage /></RequireAdmin>} />
        <Route path="/email" element={<RequireSection section="orders"><EmailProducts /></RequireSection>} />

        <Route path="/flyers" element={<RequireSection section="orders"><Flyers /></RequireSection>} />
        <Route path="/scan" element={<RequireAnySection sections={["orders", "bookkeeping"]}><Scan /></RequireAnySection>} />
        <Route path="/trash" element={<RequireAdmin><Trash /></RequireAdmin>} />
        <Route path="*" element={<Navigate to={home} replace />} />
      </Route>
    </Routes>
  );
}
