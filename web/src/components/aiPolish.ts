// The ✨ in a product's name and description boxes: what to ask for, and what
// the button says. Plain functions, tested without a screen.

import type { PolishRequest } from "../api/types";

export interface ProductText {
  name: string;
  description: string;
  category?: string | null;
  bakerName?: string;
}

/** Why ✨ can't run yet, in words for the person, or null when it can. */
export function polishProblem(field: "name" | "description", t: ProductText): string | null {
  if (field === "name" && !t.name.trim() && !(t.bakerName ?? "").trim()) return "Type a name first.";
  if (field === "description" && !t.name.trim() && !t.description.trim()) return "Type the name first.";
  return null;
}

export function polishRequest(field: "name" | "description", t: ProductText): PolishRequest {
  return {
    field,
    name: t.name,
    description: t.description,
    category: t.category ?? null,
    baker_name: t.bakerName ?? "",
  };
}

/** An empty description gets written; anything else gets polished. */
export function polishLabel(field: "name" | "description", t: ProductText): string {
  return field === "description" && !t.description.trim() ? "✨ Write" : "✨ Polish";
}
