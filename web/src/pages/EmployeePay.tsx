// Bookkeeping -> one employee: hours earn (hours x rate), payments of any
// amount count off, and the balance is the difference. Two separate forms on
// purpose: a payment rarely matches a week's hours to the cent. The server
// does the arithmetic (app/services/payroll.py).

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { ApiRequestError } from "../api/client";
import * as api from "../api/endpoints";
import type { EmployeeDetail } from "../api/types";
import { LoadFailed, Loading, isStalled } from "../components/ui";
import { hoursLabel, owedLabel, parseHours } from "../easy/pay";
import { formatDate } from "../order/dates";

const today = () => new Date().toISOString().slice(0, 10);
const validAmount = (v: string) => /^\$?\d+(\.\d{1,2})?$/.test(v.trim()) && Number(v.replace("$", "")) > 0;
const day = (iso: string) => formatDate(new Date(`${iso}T00:00:00`));

export default function EmployeePay() {
  const { id } = useParams<{ id: string }>();
  const userId = Number(id);
  const navigate = useNavigate();
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["employee-pay", userId], queryFn: () => api.getEmployeeAccount(userId) });
  const [error, setError] = useState<string | null>(null);
  const [hoursDay, setHoursDay] = useState(today());
  const [hours, setHours] = useState("");
  const [payDay, setPayDay] = useState(today());
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [rate, setRate] = useState<string | null>(null);

  const done = (d: EmployeeDetail) => {
    client.setQueryData(["employee-pay", userId], d);
    client.invalidateQueries({ queryKey: ["employee-accounts"] });
    setError(null);
  };
  const onErr = (e: unknown) => setError(e instanceof ApiRequestError ? e.message : "Action failed.");
  const addHours = useMutation({
    mutationFn: (h: string) => api.addEmployeeHours(userId, hoursDay, h),
    onSuccess: (d) => { done(d); setHours(""); },
    onError: onErr,
  });
  const pay = useMutation({
    mutationFn: () => api.payEmployee(userId, payDay, amount.trim().replace("$", ""), note.trim() || null),
    onSuccess: (d) => { done(d); setAmount(""); setNote(""); },
    onError: onErr,
  });
  const saveRate = useMutation({
    mutationFn: (r: string) => api.setEmployeeRate(userId, r),
    onSuccess: (d) => { done(d); setRate(null); },
    onError: onErr,
  });
  const dropHours = useMutation({ mutationFn: api.removeEmployeeHours, onSuccess: done, onError: onErr });
  const dropPay = useMutation({ mutationFn: api.removeEmployeePayment, onSuccess: done, onError: onErr });

  if (q.isLoading) return <div className="page"><Loading /></div>;
  if (isStalled(q)) return <div className="page"><LoadFailed what="this employee" onRetry={() => void q.refetch()} /></div>;
  const a = q.data!;
  const owes = Number(a.balance);
  const typed = parseHours(hours);

  return (
    <div className="page">
      <button className="btn neutral sm" onClick={() => navigate("/bookkeeping")}>← Bookkeeping</button>
      <div className="row" style={{ margin: "16px 0", alignItems: "flex-start" }}>
        <div>
          <h1 style={{ margin: 0 }}>{a.name}</h1>
          <div className="muted">
            Earned ${a.earned} for {hoursLabel(a.hours)} · Paid ${a.paid}{a.clocked_in && " · clocked in now"}
          </div>
          <div className="muted" style={{ marginTop: 4 }}>
            {rate === null ? (
              <>
                {Number(a.hourly_rate) > 0 ? `$${a.hourly_rate} an hour` : <span className="error">No pay rate yet: hours count once it's set.</span>}
                <button className="btn neutral sm" style={{ marginLeft: 8 }} onClick={() => setRate(Number(a.hourly_rate) > 0 ? a.hourly_rate : "")}>
                  {Number(a.hourly_rate) > 0 ? "Change rate" : "Set rate"}
                </button>
              </>
            ) : (
              <span className="row" style={{ gap: 6, display: "inline-flex" }}>
                $<input className="input" value={rate} onChange={(e) => setRate(e.target.value)} style={{ width: 90 }} aria-label="Hourly rate" />
                an hour
                <button className="btn primary sm" disabled={!validAmount(rate) || saveRate.isPending}
                  onClick={() => saveRate.mutate(rate.trim().replace("$", ""))}>Save</button>
                <button className="btn neutral sm" onClick={() => setRate(null)}>Cancel</button>
              </span>
            )}
          </div>
        </div>
        <div style={{ marginLeft: "auto", textAlign: "right" }}>
          <div className={owes > 0 ? "tone-neg" : "tone-ok"} style={{ fontSize: 26, fontWeight: 800 }}>{owedLabel(a)}</div>
        </div>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="row" style={{ gap: 16, alignItems: "stretch", flexWrap: "wrap" }}>
        <div className="card" style={{ flex: 1, minWidth: 320 }}>
          <h2>Add hours</h2>
          <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            <input className="input" type="date" value={hoursDay} onChange={(e) => setHoursDay(e.target.value || today())} style={{ maxWidth: 160 }} />
            <input className="input" placeholder="Hours (7.5 or 7:30)" value={hours} onChange={(e) => setHours(e.target.value)} style={{ maxWidth: 170 }} />
            <button className="btn primary" disabled={!typed || addHours.isPending} onClick={() => typed && addHours.mutate(typed)}>Add</button>
          </div>
          <table style={{ marginTop: 12 }}>
            <thead><tr><th>Day</th><th>Hours</th><th className="num">Earned</th><th /></tr></thead>
            <tbody>
              {a.shifts.length === 0 && <tr><td colSpan={4} className="muted">No hours yet.</td></tr>}
              {a.shifts.map((s) => (
                <tr key={s.id}>
                  <td>{day(s.day)}</td>
                  <td>{s.hours ? hoursLabel(s.hours) : "clocked in"}{s.paid && <span className="muted"> · paid in Settings</span>}</td>
                  <td className="num">{s.earned ? `$${s.earned}` : ""}</td>
                  <td>{s.hours && !s.paid && (
                    <button className="btn neutral sm" disabled={dropHours.isPending}
                      onClick={() => window.confirm("Remove these hours?") && dropHours.mutate(s.id)}>Remove</button>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card" style={{ flex: 1, minWidth: 320 }}>
          <h2>Payments</h2>
          <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            <input className="input" type="date" value={payDay} onChange={(e) => setPayDay(e.target.value || today())} style={{ maxWidth: 160 }} />
            <input className="input" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ maxWidth: 120 }} />
            <input className="input" placeholder="Note (cash, cheque #)" value={note} onChange={(e) => setNote(e.target.value)} style={{ flex: 1, minWidth: 140 }} />
            <button className="btn primary" disabled={!validAmount(amount) || pay.isPending} onClick={() => pay.mutate()}>Pay</button>
          </div>
          <p className="muted" style={{ fontSize: 13 }}>Any amount: it comes off the balance and shows in Reports as labor on its date.</p>
          <table>
            <thead><tr><th>Day</th><th>Note</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>
              {a.payments.length === 0 && <tr><td colSpan={4} className="muted">No payments yet.</td></tr>}
              {a.payments.map((p) => (
                <tr key={p.id}>
                  <td>{day(p.paid_on)}</td>
                  <td className="muted">{p.note ?? "—"}</td>
                  <td className="num tone-ok">${p.amount}</td>
                  <td>
                    <button className="btn neutral sm" disabled={dropPay.isPending}
                      onClick={() => window.confirm("Remove this payment? It goes to the Deleted page.") && dropPay.mutate(p.id)}>Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
