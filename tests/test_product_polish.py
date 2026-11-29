"""✨ in the name / description boxes.

The AI is faked: these pin what the code is responsible for — what it asks
for, that only the asked-for field changes, that the answer is cleaned up,
and that every failure reaches the screen as something a person can act on.
"""

import json
from types import SimpleNamespace

from app.config import get_settings
from app.services import product_writer

URL = "/api/v1/products/polish"


class FakeAI:
    def __init__(self, reply: dict | None, stop_reason: str = "end_turn"):
        self.reply, self.stop_reason, self.calls = reply, stop_reason, []
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))

    def _create(self, **kw):
        self.calls.append(kw)
        content = [] if self.reply is None else [SimpleNamespace(type="text", text=json.dumps(self.reply))]
        return SimpleNamespace(stop_reason=self.stop_reason, content=content)


def _ai(monkeypatch, reply=None, stop_reason="end_turn"):
    fake = FakeAI(reply, stop_reason)
    monkeypatch.setattr(product_writer, "_client", lambda: fake)
    return fake


def test_polishing_the_name_changes_only_the_name(client, monkeypatch):
    fake = _ai(monkeypatch, {"name": '  "Chocolate Brittle Log"  ', "description": "Something else entirely."})
    r = client.post(URL, json={"field": "name", "name": "brittle choc. log", "description": "Rich.",
                               "category": "Cakes", "baker_name": "Brittle choc. log"})
    assert r.status_code == 200, r.text
    assert r.json() == {"name": "Chocolate Brittle Log", "description": "Rich."}

    sent = fake.calls[0]
    assert sent["model"] == get_settings().scan_model
    assert sent["output_config"]["format"]["type"] == "json_schema"
    prompt = sent["messages"][0]["content"]
    assert "brittle choc. log" in prompt and "Cakes" in prompt and "Polish the name." in prompt


def test_an_empty_description_is_written_from_the_name(client, monkeypatch):
    fake = _ai(monkeypatch, {"name": "Ignored", "description": "Soft braided bread, baked fresh every Friday."})
    r = client.post(URL, json={"field": "description", "name": "Challah", "description": ""})
    assert r.json() == {"name": "Challah", "description": "Soft braided bread, baked fresh every Friday."}
    assert "Write the description." in fake.calls[0]["messages"][0]["content"]


def test_an_empty_answer_keeps_what_was_there(client, monkeypatch):
    _ai(monkeypatch, {"name": "   ", "description": ""})
    r = client.post(URL, json={"field": "name", "name": "Challah"})
    assert r.json()["name"] == "Challah"


def test_a_long_answer_is_cut_to_fit_the_column(client, monkeypatch):
    _ai(monkeypatch, {"name": "Cake " * 100, "description": ""})
    r = client.post(URL, json={"field": "name", "name": "Cake"})
    assert len(r.json()["name"]) <= product_writer.NAME_MAX


def test_nothing_to_work_from_is_refused_without_calling_the_ai(client, monkeypatch):
    fake = _ai(monkeypatch, {"name": "x", "description": "y"})
    assert client.post(URL, json={"field": "name", "name": "  "}).status_code == 400
    assert client.post(URL, json={"field": "description", "name": "", "description": ""}).status_code == 400
    assert fake.calls == []


def test_a_refusal_says_to_type_it_in(client, monkeypatch):
    _ai(monkeypatch, None, stop_reason="refusal")
    r = client.post(URL, json={"field": "name", "name": "Challah"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "ai_declined"


def test_without_an_api_key_it_says_so(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "")
    r = client.post(URL, json={"field": "name", "name": "Challah"})
    assert r.status_code == 503 and r.json()["error"]["code"] == "ai_unavailable"


def test_it_needs_the_settings_section(make_user, monkeypatch):
    _ai(monkeypatch, {"name": "x", "description": "y"})
    _, _, cashier = make_user("Cashier Cass", "cashier")
    assert cashier.post(URL, json={"field": "name", "name": "Challah"}).status_code == 403
