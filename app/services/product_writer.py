"""The ✨ in a product's name and description boxes: Claude polishes one of
them (or writes a description from the name) and the screen puts the result
straight into the box, where the person can still change it or undo it.

Nothing is saved here; it only returns text. The person saves the product as
usual, so a bad suggestion costs one tap on Undo.
"""

from __future__ import annotations

import json
import logging

from app.config import get_settings
from app.core.errors import APIError

logger = logging.getLogger("bos.product_writer")

NAME_MAX = 200
DESCRIPTION_MAX = 1000

_SCHEMA = {
    "type": "object",
    "properties": {
        "name": {"type": "string"},
        "description": {"type": "string"},
    },
    "required": ["name", "description"],
    "additionalProperties": False,
}

_SYSTEM = """\
You write product names and descriptions for Just Cake, a kosher bakery in \
Montreal. They appear on the shop's order screen, its website and printed \
flyers for customers.

You get one product: its current name, its current description (maybe empty), \
its category, and sometimes the baker's own shorthand for it. You are asked to \
polish either the name or the description. Return both fields: the one you \
were asked for, improved, and the other exactly as given.

A good name:
- Is what a customer would call it: clear, appetising, 2 to 5 words, Title Case.
- Keeps sizes and counts that matter (8" Round, 15 per Tray) and drops codes, \
typos, abbreviations and shorthand ("choc." -> Chocolate, "straw." -> Strawberry).
- Has no prices, no emojis and no exclamation marks.

A good description:
- Is one sentence, at most about 20 words, warm and tempting but plain-spoken.
- Says what it is: the main flavours and textures, and how it's served if the \
name says (per tray, in a cup, by the piece).
- Is true to the product: only mention ingredients the name, description or \
shorthand point to. Never add claims about kosher status, dairy or pareve, \
allergens, health or "homemade" unless the text given already says so.

If the field is already good, change it only a little. Keep the same language \
as the text given (most are English)."""


def _client():
    settings = get_settings()
    if not settings.anthropic_api_key:
        raise APIError(503, "ai_unavailable", "The AI helper isn't set up on this server.")
    import anthropic  # lazily, so the API boots without the package

    return anthropic.Anthropic(api_key=settings.anthropic_api_key)


def _upstream_error(exc: Exception) -> APIError:
    import anthropic

    if isinstance(exc, anthropic.AuthenticationError):
        logger.error("writer_bad_key")
        return APIError(503, "ai_unavailable", "The AI key is missing or invalid.")
    if isinstance(exc, anthropic.RateLimitError):
        return APIError(429, "ai_busy", "The AI is busy right now. Try again in a minute.")
    if isinstance(exc, (anthropic.APIConnectionError, anthropic.APIStatusError)):
        logger.warning("writer_upstream_error", extra={"writer_error": str(exc)[:200]})
        return APIError(502, "ai_unavailable", "The AI is unreachable right now. Try again shortly.")
    logger.exception("writer_failed")
    return APIError(502, "ai_unavailable", "The AI couldn't help this time. Try again.")


def _clean(text: object, limit: int) -> str:
    """One line, trimmed, no wrapping quotes, within the column's length."""
    value = " ".join(str(text or "").split()).strip().strip('"').strip()
    return value[:limit].rstrip()


def polish(
    *,
    field: str,
    name: str,
    description: str = "",
    category: str | None = None,
    baker_name: str = "",
    client=None,
) -> dict[str, str]:
    """`field` is "name" or "description". Returns {"name", "description"};
    the field not asked for comes back as it was sent."""
    settings = get_settings()
    client = client or _client()
    ask = (
        "Polish the name." if field == "name"
        else "Polish the description." if description.strip()
        else "Write the description."
    )
    product = "\n".join([
        f"Name: {name.strip() or '(none yet)'}",
        f"Description: {description.strip() or '(empty)'}",
        f"Category: {(category or '').strip() or '(none)'}",
        *([f"Baker's shorthand: {baker_name.strip()}"] if baker_name.strip() else []),
    ])
    try:
        response = client.beta.messages.create(
            model=settings.scan_model,
            max_tokens=2000,
            system=_SYSTEM,
            messages=[{"role": "user", "content": f"{product}\n\n{ask}"}],
            output_config={
                "effort": "low",
                "format": {"type": "json_schema", "schema": _SCHEMA},
            },
            # If a safety classifier declines, retry on another model rather
            # than leave the person with a dead button.
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
    except APIError:
        raise
    except Exception as exc:  # noqa: BLE001 - mapped to something staff can act on
        raise _upstream_error(exc) from exc

    if response.stop_reason in ("refusal", "max_tokens"):
        raise APIError(422, "ai_declined", "The AI couldn't help with this one. Type it in yourself.")
    text = next((b.text for b in response.content if b.type == "text"), "")
    try:
        raw = json.loads(text)
    except (json.JSONDecodeError, TypeError):
        logger.warning("writer_bad_json")
        raise APIError(502, "ai_unavailable", "The AI's answer couldn't be understood. Try again.")

    out = {"name": name, "description": description}
    if field == "name":
        out["name"] = _clean(raw.get("name"), NAME_MAX) or name
    else:
        out["description"] = _clean(raw.get("description"), DESCRIPTION_MAX) or description
    return out
