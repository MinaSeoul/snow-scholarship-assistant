"""맞춤 목록 위 추천 (GET /list/recommended, services/recommend.py) 테스트

날짜가 바뀌면 공고의 마감이 지나서 결과가 달라지므로, 서비스는 now를 고정해서 부른다.
담당: ① 백엔드·판정
"""
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import mock_portal
from app.services.judge import judge
from app.services.recommend import REGION_FIELDS, rank_key, recommend
from app.services.scholarships import get_scholarship, load_scholarships

KST = timezone(timedelta(hours=9))
NOW = datetime(2026, 12, 10, 12, tzinfo=KST)
client = TestClient(app)
STUDENTS = {s.student_id: s for s in mock_portal.list_students_from_files()}
SCHOLARSHIPS = load_scholarships().items


def rec(student_id="VS-0001", **kw):
    return recommend(STUDENTS[student_id], student_id, SCHOLARSHIPS, now=NOW, **kw)


def test_only_open_not_ineligible_and_auto_cleared():
    for student_id, student in STUDENTS.items():
        for item in rec(student_id, limit=5).items:
            result = judge(student, get_scholarship(item.scholarship_id), student_id=student_id)
            assert result.status != "ineligible" and result.summary.auto_cleared, (student_id, item.scholarship_id)
            assert item.dday != "마감"


def test_personal_matches_come_first_then_fewer_things_to_check():
    items = rec(limit=5).items
    assert items and items[0].personal_match and items[0].scholarship_id == "EX-2026-025"
    flags = [i.personal_match for i in items]
    assert flags == sorted(flags, reverse=True)  # 개인 조건이 맞은 공고가 모두 앞
    same = [i for i in items if not i.personal_match]
    checks = [len(i.to_check) for i in same]
    assert checks == sorted(checks)


def test_rank_key_orders_personal_matches_before_everything_else():
    rows = [
        ("generic-few-checks", rank_key(0, 1, 1, "A")),
        ("personal-many-checks", rank_key(1, 6, 20, "B")),
        ("personal-two", rank_key(2, 9, 30, "C")),
        ("generic-same-checks-sooner", rank_key(0, 1, 0, "D")),
        ("no-deadline", rank_key(0, 1, None, "E")),
    ]
    order = [name for name, key in sorted(rows, key=lambda r: r[1])]
    assert order == ["personal-two", "personal-many-checks", "generic-same-checks-sooner", "generic-few-checks", "no-deadline"]


def test_reasons_are_the_judge_messages_and_to_check_is_capped():
    for item in rec(limit=5).items:
        assert 1 <= len(item.matched) <= 3 and all("충족" in m for m in item.matched)
        assert len(item.to_check) <= 3


def test_notices_with_unresolved_region_condition_are_not_recommended():
    """VS-0001은 서울 거주라서, 다른 지역 거주를 사람이 확인해야 하는 공고(고성군·제천시·통영시 등)를 추천하면 안 된다."""
    ids = {i.scholarship_id for i in rec(limit=5).items}
    for blocked in ("EX-2026-007", "EX-2026-008", "EX-2026-011"):
        assert blocked not in ids
        result = judge(STUDENTS["VS-0001"], get_scholarship(blocked), student_id="VS-0001")
        assert any(r.field in REGION_FIELDS and r.result == "manual" for r in result.reasons)  # 이 공고들이 정말 지역 조건을 가진 것을 확인


def test_nothing_is_recommended_when_nothing_is_confirmed_or_all_closed():
    assert rec("VS-0002", limit=5).items == []  # 자동 판정을 모두 통과한 공고가 없다
    late = recommend(STUDENTS["VS-0001"], "VS-0001", SCHOLARSHIPS, now=datetime(2030, 1, 1, tzinfo=KST), limit=5)
    assert late.items == []


def test_limit_is_respected():
    assert len(rec(limit=1).items) == 1
    assert len(rec(limit=2).items) <= 2


def test_endpoint_shape_and_errors():
    r = client.get("/list/recommended", params={"student_id": "VS-0001"})
    assert r.status_code == 200
    body = r.json()
    assert body["student_id"] == "VS-0001" and isinstance(body["items"], list) and len(body["items"]) <= 3
    assert client.get("/list/recommended", params={"student_id": "NOPE"}).status_code == 404
    assert client.get("/list/recommended", params={"student_id": "VS-0001", "limit": 0}).status_code == 422
    assert client.get("/list/recommended", params={"student_id": "VS-0001", "limit": 6}).status_code == 422
    assert client.get("/list/recommended").status_code == 422
    # 기존 /list는 그대로
    assert client.get("/list", params={"student_id": "VS-0001"}).status_code == 200
