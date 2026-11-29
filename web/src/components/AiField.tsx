// A name or description box with ✨ inside it. Tapping it asks Claude to
// polish that box (or write the description when it's empty) and puts the
// answer straight into the box. ↩ Undo puts back what was there, until the
// person types over it. Nothing is saved: the screen's own Save does that.

import { useState } from "react";

import { ApiRequestError } from "../api/client";
import * as api from "../api/endpoints";
import { polishLabel, polishProblem, polishRequest, type ProductText } from "./aiPolish";
import "./ai-field.css";

export default function AiField({ field, text, value, onFill, big = false, children }: {
  field: "name" | "description";
  /** The whole product's text, so each box is polished knowing the other. */
  text: ProductText;
  /** The box's current value. */
  value: string;
  onFill: (value: string) => void;
  /** The easy app's size. */
  big?: boolean;
  children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What was there before ✨, and what ✨ put in: Undo only while it's untouched.
  const [undo, setUndo] = useState<{ before: string; after: string } | null>(null);

  const run = async () => {
    const why = polishProblem(field, text);
    if (why) { setError(why); return; }
    setBusy(true);
    setError(null);
    try {
      const out = await api.polishProduct(polishRequest(field, text));
      const after = out[field];
      if (after !== value) {
        setUndo({ before: value, after });
        onFill(after);
      }
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : "Couldn't reach the AI. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const canUndo = undo !== null && undo.after === value;

  return (
    <div className={`ai-field ai-${field}${big ? " ai-big" : ""}`}>
      {children}
      <div className="ai-actions">
        {canUndo && (
          <button type="button" className="ai-undo" onClick={() => { onFill(undo.before); setUndo(null); }}>
            ↩ Undo
          </button>
        )}
        <button type="button" className="ai-btn" disabled={busy} onClick={() => void run()}
          title={field === "name" ? "Let the AI polish this name" : "Let the AI write or polish this description"}>
          {busy ? "✨ …" : polishLabel(field, text)}
        </button>
      </div>
      {error && <div className="ai-error">{error}</div>}
    </div>
  );
}
