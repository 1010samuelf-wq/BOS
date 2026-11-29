// Settings → Products → the baker's price lists.
//
// The newest list opens first: one row per item with a suggested name and
// description, both editable, and a Save on each row (or Preview / Save for
// all of them). Older lists sit underneath in their own "Old lists" section,
// exactly as they were, notes and all. Typing is remembered in this browser,
// so names can be worked on over several sittings. The server only sends rows
// still to do, so saved ones drop off.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { ApiRequestError } from "../api/client";
import * as api from "../api/endpoints";
import AiField from "../components/AiField";
import type { ProductList, ProductListImport as ImportResult, ProductListRow } from "../api/types";
import {
  clearDraft,
  editedCount,
  leftAfterSave,
  listLabel,
  loadDraft,
  oneSaved,
  rowProblem,
  saveDraft,
  startingRows,
  summarize,
} from "./productListDraft";

const STATUS: Record<string, string> = {
  add: "New",
  update: "Rename / re-price",
  unchanged: "Already saved",
  skip: "Can't save",
  excluded: "Left out",
};

const errorText = (e: unknown) => (e instanceof ApiRequestError ? e.message : "Couldn't reach the server.");

export default function ProductListImport() {
  const lists = useQuery({ queryKey: ["product-lists"], queryFn: api.listProductLists });
  const [showOld, setShowOld] = useState(false);
  const all = lists.data ?? [];
  const current = all.find((l) => l.current) ?? all[0];
  const old = all.filter((l) => l !== current && l.rows > 0);
  if (!current) return null;
  return (
    <>
      <ListCard list={current} title={`New price list · ${listLabel(current.name)}`} startOpen />
      {old.length > 0 && (
        <div className="card">
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <h2 style={{ margin: 0 }}>Old lists</h2>
            <button className="btn neutral" onClick={() => setShowOld((o) => !o)}>
              {showOld ? "Hide" : `Show (${old.map((l) => listLabel(l.name)).join(", ")})`}
            </button>
          </div>
          <p className="muted" style={{ fontSize: 13, marginBottom: showOld ? 12 : 0 }}>
            The earlier lists, kept as they were with their notes. Anything saved from the new list
            drops off here too.
          </p>
          {showOld && old.map((l) => <ListCard key={l.name} list={l} title={`Old list · ${listLabel(l.name)}`} nested />)}
        </div>
      )}
    </>
  );
}

function ListCard({ list, title, startOpen = false, nested = false }: {
  list: ProductList;
  title: string;
  startOpen?: boolean;
  nested?: boolean;
}) {
  const client = useQueryClient();
  const listName = list.name;
  const base = useQuery({
    queryKey: ["product-list", listName],
    queryFn: () => api.getProductList(listName),
  });

  const [open, setOpen] = useState(startOpen);
  const [rows, setRows] = useState<ProductListRow[] | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [stale, setStale] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  // Per-row Save: which row is in flight, and any reason one couldn't be saved.
  const [savingRow, setSavingRow] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (base.data && rows === null) setRows(startingRows(base.data, loadDraft(listName)));
  }, [base.data, listName, rows]);

  const afterSave = () => {
    client.invalidateQueries({ queryKey: ["product-lists"] });
    client.invalidateQueries({ queryKey: ["product-list"] });
    client.invalidateQueries({ queryKey: ["products"] });
    client.invalidateQueries({ queryKey: ["product-categories"] });
    client.invalidateQueries({ queryKey: ["product-flags"] });
  };

  const run = useMutation({
    mutationFn: (apply: boolean) => api.importProductList(rows ?? [], apply, listName),
    onMutate: () => setError(null),
    onSuccess: (r) => {
      setResult(r);
      setStale(false);
      if (r.applied) {
        setSaved(summarize(r.changes).writes);
        // What's now in the catalog leaves the list straight away (the server
        // agrees on the next read); the typing on the rest is kept.
        const left = leftAfterSave(rows ?? [], r.changes);
        saveDraft(listName, left);
        setRows(left);
        setResult(null);
        setStale(true);
        afterSave();
      }
    },
    onError: (e) => setError(errorText(e)),
  });

  const one = useMutation({
    mutationFn: (row: ProductListRow) => api.importProductList([{ ...row, include: true }], true, listName),
    onMutate: (row) => {
      setSavingRow(row.baker_name);
      setRowErrors((e) => ({ ...e, [row.baker_name]: "" }));
    },
    onSuccess: (r, row) => {
      const outcome = oneSaved(r.changes[0]);
      if (!outcome.ok) {
        setRowErrors((e) => ({ ...e, [row.baker_name]: outcome.reason }));
        return;
      }
      const left = (rows ?? []).filter((x) => x.baker_name !== row.baker_name);
      saveDraft(listName, left);
      setRows(left);
      setSaved(1);
      setResult(null);
      setStale(true);
      afterSave();
    },
    onError: (e, row) => setRowErrors((x) => ({ ...x, [row.baker_name]: errorText(e) })),
    onSettled: () => setSavingRow(null),
  });

  // A plain div either way (a component defined here would remount the inputs
  // on every keystroke): a card of its own, or a section inside "Old lists".
  const box = nested
    ? { style: { borderTop: "1px solid var(--border, #e5e5e5)", paddingTop: 12, marginTop: 12 } }
    : { className: "card" };

  // Optional card: nothing shipped, or the list didn't load — stay out of the way.
  if (!base.data || !rows) return null;
  // Everything on the list is done. Say so once, right after the save that
  // finished it; after that the card has nothing left to offer.
  if (rows.length === 0) {
    if (saved === null) return null;
    return (
      <div {...box}>
        <h2 style={{ marginTop: 0 }}>{title}</h2>
        <p style={{ marginBottom: 0 }}>
          <strong>Saved.</strong> Everything on this list is in the catalog now.
        </p>
      </div>
    );
  }

  const edit = (i: number, patch: Partial<ProductListRow>) => {
    const next = rows.map((r, j) => (j === i ? { ...r, ...patch } : r));
    setRows(next);
    saveDraft(listName, next);
    setStale(true);
    setSaved(null);
  };
  const summary = result ? summarize(result.changes) : null;
  const edited = editedCount(base.data, rows);
  const busy = run.isPending || one.isPending;

  return (
    <div {...box}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ margin: 0 }}>{title}</h2>
        <button className="btn neutral" onClick={() => setOpen((o) => !o)}>
          {open ? "Hide" : `Open list (${rows.length} items)`}
        </button>
      </div>
      {!open ? (
        <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>
          Check each item's name, description and price, then save it as a product.
          {edited > 0 && <> You've edited {edited} so far — it's remembered on this device.</>}
        </p>
      ) : (
        <>
          <p className="muted" style={{ fontSize: 13 }}>
            Each item has a suggested name and description. Change anything you like, then press
            <b> Save</b> on the item — or Preview and save them all at once. Items with no price need one
            first. New products go straight into the order screen but stay <b>off the website</b> until
            you switch them on.
          </p>

          <div style={{ overflowX: "auto" }}>
            <table className="list-import">
              <thead>
                <tr>
                  <th></th><th>On the list</th><th>Name and description</th><th className="num">Price</th>
                  <th>Category</th><th>Notes</th><th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const c = !stale ? result?.changes[i] : undefined;
                  const rowError = rowErrors[r.baker_name];
                  return (
                    <tr key={r.baker_name || i} style={{ opacity: r.include ? 1 : 0.45, verticalAlign: "top" }}>
                      <td>
                        <input
                          type="checkbox"
                          checked={r.include}
                          onChange={(e) => edit(i, { include: e.target.checked })}
                          aria-label={`Include ${r.baker_name}`}
                        />
                      </td>
                      <td className="muted">{r.baker_name}</td>
                      <td>
                        <AiField field="name" value={r.name} onFill={(v) => edit(i, { name: v })}
                          text={{ name: r.name, description: r.description ?? "", category: r.category, bakerName: r.baker_name }}>
                          <input
                            className="input"
                            value={r.name}
                            onChange={(e) => edit(i, { name: e.target.value })}
                            disabled={!r.include}
                            aria-label={`New name for ${r.baker_name}`}
                            style={{ minWidth: 260 }}
                          />
                        </AiField>
                        <div style={{ marginTop: 4 }}>
                          <AiField field="description" value={r.description ?? ""} onFill={(v) => edit(i, { description: v })}
                            text={{ name: r.name, description: r.description ?? "", category: r.category, bakerName: r.baker_name }}>
                            <textarea
                              className="input"
                              value={r.description ?? ""}
                              placeholder="Description (optional)"
                              rows={2}
                              onChange={(e) => edit(i, { description: e.target.value })}
                              disabled={!r.include}
                              aria-label={`Description for ${r.baker_name}`}
                              style={{ minWidth: 260, fontSize: 13, resize: "vertical" }}
                            />
                          </AiField>
                        </div>
                        {r.current_name && (
                          <div className="muted" style={{ fontSize: 12 }}>
                            Sold now as "{r.current_name}" ${r.current_price} — saving updates it.
                          </div>
                        )}
                      </td>
                      <td className="num">
                        <input
                          className="input"
                          value={r.price}
                          inputMode="decimal"
                          placeholder="$"
                          onChange={(e) => edit(i, { price: e.target.value })}
                          disabled={!r.include}
                          aria-label={`Price for ${r.baker_name}`}
                          style={{ width: 80, textAlign: "right" }}
                        />
                      </td>
                      <td className="muted">{r.category}</td>
                      <td style={{ fontSize: 12, maxWidth: 220 }}>
                        {c ? (
                          <>
                            <span className={c.action === "skip" ? "error" : undefined}>{STATUS[c.action]}</span>
                            {c.action === "update" && c.old_name && (
                              <div className="muted">was "{c.old_name}" ${c.old_price}</div>
                            )}
                            {c.reason && <div className="muted">{c.reason}</div>}
                          </>
                        ) : (
                          r.note && <span className="muted">{r.note}</span>
                        )}
                        {rowError && <div className="error">{rowError}</div>}
                      </td>
                      <td>
                        <button
                          className="btn primary sm"
                          disabled={!r.include || busy}
                          onClick={() => {
                            const why = rowProblem(r);
                            if (why) setRowErrors((e) => ({ ...e, [r.baker_name]: why }));
                            else one.mutate(r);
                          }}
                        >
                          {savingRow === r.baker_name ? "Saving…" : "Save"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {error && <p className="error">{error}</p>}
          {saved !== null && (
            <p>
              <strong>Saved {saved} product{saved === 1 ? "" : "s"}.</strong> They're in the catalog below
              and off this list; {rows.length} left to do.
            </p>
          )}
          {summary && !stale && saved === null && (
            <p style={{ margin: "10px 0 6px" }}>
              {summary.add} new · {summary.update} rename/re-price · {summary.unchanged} already saved
              {summary.skip > 0 && <> · <span className="error">{summary.skip} can't be saved (see Notes)</span></>}
              {summary.excluded > 0 && <> · {summary.excluded} left out</>}
            </p>
          )}

          <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <button className="btn neutral" disabled={busy} onClick={() => run.mutate(false)}>
              {stale ? "Preview all" : "Preview again"}
            </button>
            {summary && !stale && summary.writes > 0 && saved === null && (
              <button className="btn primary" disabled={busy} onClick={() => run.mutate(true)}>
                Save {summary.writes} product{summary.writes === 1 ? "" : "s"}
              </button>
            )}
            {edited > 0 && (
              <button
                className="btn neutral"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Undo all your edits and go back to the suggested names?")) {
                    clearDraft(listName);
                    setRows(base.data);
                    setStale(true);
                  }
                }}
              >
                Reset to suggestions
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
