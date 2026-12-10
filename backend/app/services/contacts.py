from __future__ import annotations

from pydantic import BaseModel

from app.db import repository
from app.services.admin import _engine


class Contact(BaseModel):
    email: str
    label: str = ""


def list_contacts() -> list[Contact]:
    engine = _engine()
    used: list[tuple[str, str]] = []
    for edit in repository.read_edits(engine).values():
        for fields in (edit["approved"], edit["draft"]):
            if fields:
                used.append((fields.get("contact_email") or "", fields.get("organization") or ""))
    used += [(s.contact_email or "", s.organization) for s in repository.read_scholarships(engine)]
    items: dict[str, Contact] = {}
    for email, label in used:
        email = email.strip().lower()
        if email and email not in items:
            items[email] = Contact(email=email, label=label)
    return list(items.values())
