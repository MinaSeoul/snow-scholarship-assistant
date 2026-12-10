from __future__ import annotations

import csv
import io

from pydantic import BaseModel

from app.models import Scholarship
from app.services.listing import normalize_query
from app.services.mock_portal import list_students
from app.services.scholarships import load_base_scholarships


class Recipient(BaseModel):
    name: str
    student_id: str
    amount: int | None


def list_recipients(base: Scholarship) -> list[Recipient]:
    name = normalize_query(base.name)
    unique = sum(normalize_query(s.name) == name for s in load_base_scholarships()) == 1
    return [
        Recipient(name=student.display_name, student_id=student.student_id, amount=item.amount)
        for student in list_students()
        for item in student.scholarship_history or []
        if (item.scholarship_id == base.id if item.scholarship_id else unique and normalize_query(item.scholarship_name) == name)
    ]


def _cell(value: str) -> str:
    return f"'{value}" if value.startswith(("=", "+", "-", "@", "\t", "\r")) else value


def to_csv(recipients: list[Recipient]) -> bytes:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["이름", "학번", "금액"])
    writer.writerows([_cell(r.name), _cell(r.student_id), "" if r.amount is None else r.amount] for r in recipients)
    return out.getvalue().encode("utf-8-sig")
