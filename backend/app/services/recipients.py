from __future__ import annotations

import csv
import io

from pydantic import BaseModel

from app.models import Scholarship
from app.services.applications import awarded_students
from app.services.listing import normalize_query
from app.services.mock_portal import get_student, list_students
from app.services.scholarships import load_base_scholarships


SOURCE_PORTAL = "포털"
SOURCE_STUDENT = "학생 입력"
SOURCE_PORTAL_AMOUNT_BY_STUDENT = "포털 (금액은 학생 입력)"


class Recipient(BaseModel):
    name: str
    student_id: str
    amount: int | None
    student_number: str | None = None  # 화면·CSV에 보이는 학번. 없으면 student_id를 쓴다
    # 장학팀이 공식 기록(포털 장학 이력)과 학생 자기 신고(나의 장학금의 수혜 확정)를 구분하게 한다.
    # 학생 API는 인증 없이 student_id만 받으므로(가상 포털), 학생 입력은 확인 전 자료로 본다.
    source: str = SOURCE_PORTAL


def list_recipients(base: Scholarship) -> list[Recipient]:
    """수혜 학생: 포털 장학 이력 + 학생이 '나의 장학금'에서 수혜 확정을 입력한 것.

    같은 학생이 양쪽에 있으면 한 줄로 합친다. 금액은 포털 값을 먼저 쓰고, 없으면 학생이 적은 값을 쓴다.
    출처(source)는 포털 / 학생 입력 / 포털 (금액은 학생 입력) 중 하나다.
    """
    name = normalize_query(base.name)
    unique = sum(normalize_query(s.name) == name for s in load_base_scholarships()) == 1
    rows = [
        Recipient(name=student.display_name, student_id=student.student_id, amount=item.amount,
                  student_number=student.student_number)
        for student in list_students()
        for item in student.scholarship_history or []
        if (item.scholarship_id == base.id if item.scholarship_id else unique and normalize_query(item.scholarship_name) == name)
    ]
    index = {r.student_id: i for i, r in enumerate(rows)}
    for student_id, amount in awarded_students(base.id):
        if student_id in index:
            row = rows[index[student_id]]
            if row.amount is None and amount is not None:
                rows[index[student_id]] = row.model_copy(update={"amount": amount, "source": SOURCE_PORTAL_AMOUNT_BY_STUDENT})
            continue
        student = get_student(student_id)
        if student is None:  # 가상 학생 목록에서 빠진 학생
            continue
        index[student_id] = len(rows)
        rows.append(Recipient(name=student.display_name, student_id=student_id, amount=amount, source=SOURCE_STUDENT,
                              student_number=student.student_number))
    return rows


def _cell(value: str) -> str:
    return f"'{value}" if value.startswith(("=", "+", "-", "@", "\t", "\r")) else value


def to_csv(recipients: list[Recipient]) -> bytes:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["이름", "학번", "금액", "출처"])
    writer.writerows(
        [_cell(r.name), _cell(r.student_number or r.student_id), "" if r.amount is None else r.amount, r.source] for r in recipients
    )
    return out.getvalue().encode("utf-8-sig")
