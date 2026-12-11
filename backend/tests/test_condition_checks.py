"""학생이 "직접 확인" 조건을 원문을 보고 확인한 결과(PUT /judge/checks)가 판정에 반영되는지

DB가 없을 때(서버 메모리)와 있을 때(SQLite 파일 DB) 모두 확인한다.
담당: ③ SNOWCHAT · 판정 반영은 ① 백엔드·판정과 공유
"""
import pytest
from fastapi.testclient import TestClient

from app.db import session
from app.db.seed import seed_from_files
from app.main import app
from app.services import condition_checks
from app.services.judge import check_keys, judge
from app.services.mock_portal import get_student
from app.services.scholarships import get_scholarship

client = TestClient(app)

# 문우림(EX-2026-025) × VS-0001: 필수 직접 확인 1개만 남은 확인 전
PROGRAM = "2년간 재단 연수 프로그램 대면 참여 가능자"
# IN-2026-004 × VS-0007: 학자금 지원구간 정보 없음 + 제외 조건 직접 확인
INCOME_MISSING = "학자금 지원구간 정보 없음"
EXPEL = "제외 대상: 2026학년도 2학기(~2027.02.28)까지 제적"


@pytest.fixture(autouse=True)
def clean_memory():
    condition_checks.clear_memory()
    yield
    condition_checks.clear_memory()


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'ssa.db'}")
    session._engine_for.cache_clear()
    session.mark_ready(False)
    seed_from_files()
    yield
    session.mark_ready(False)
    session._engine_for.cache_clear()


def put(student_id, scholarship_id, key, value):
    return client.put("/judge/checks", json={"student_id": student_id, "scholarship_id": scholarship_id, "key": key, "value": value})


def reason(body, key):
    return next(r for r in body["reasons"] if r["check_key"] == key)


def test_check_keys_number_repeated_items():
    assert check_keys(["a", "b", "a", "a"]) == ["a", "b", "a#2", "a#3"]


def test_met_makes_eligible_and_revert_restores():
    before = client.get("/judge", params={"student_id": "VS-0001", "scholarship_id": "EX-2026-025"}).json()
    assert before["status"] == "needs_check" and reason(before, PROGRAM)["result"] == "manual"

    body = put("VS-0001", "EX-2026-025", PROGRAM, "met").json()
    assert body["status"] == "eligible" and body["label"] == "지원 가능"
    r = reason(body, PROGRAM)
    assert r["result"] == "met" and r["checked_by_student"] is True and "충족한다고 확인" in r["message"]
    assert body["check_items"] == []
    # /judge와 /list도 같은 값을 본다
    assert client.get("/judge", params={"student_id": "VS-0001", "scholarship_id": "EX-2026-025"}).json()["status"] == "eligible"
    items = client.get("/list", params={"student_id": "VS-0001"}).json()["items"]
    assert next(i for i in items if i["scholarship_id"] == "EX-2026-025")["status"] == "eligible"

    body = put("VS-0001", "EX-2026-025", PROGRAM, None).json()
    assert body["status"] == "needs_check" and reason(body, PROGRAM)["checked_by_student"] is False


def test_unmet_makes_ineligible():
    body = put("VS-0001", "EX-2026-025", PROGRAM, "unmet").json()
    assert body["status"] == "ineligible" and body["label"] == "지원 불가"
    assert "충족하지 않는다고 확인" in reason(body, PROGRAM)["message"]


def test_exclude_condition_met_means_not_excluded():
    body = put("VS-0007", "IN-2026-004", EXPEL, "met").json()
    r = reason(body, EXPEL)
    assert r["type"] == "exclude" and r["result"] == "met" and "제외 대상이 아니라고" in r["message"]
    assert body["status"] == "needs_check"  # 학자금 지원구간 정보 없음은 그대로
    assert body["check_items"] == [INCOME_MISSING]
    body = put("VS-0007", "IN-2026-004", EXPEL, "unmet").json()
    assert body["status"] == "ineligible"


@pytest.mark.parametrize("key", [INCOME_MISSING, "없는 조건", PROGRAM])
def test_only_manual_conditions_can_be_checked(key):
    # 정보 없음은 프로필·포털로만 채운다. PROGRAM은 이 공고(IN-2026-004)의 조건이 아니다
    res = put("VS-0007", "IN-2026-004", key, "met")
    assert res.status_code == 422
    assert condition_checks.read_all("VS-0007") == {}


def test_judge_ignores_checks_on_missing_conditions():
    student, sch = get_student("VS-0007"), get_scholarship("IN-2026-004")
    result = judge(student, sch, student_id="VS-0007", checks={INCOME_MISSING: "met"})
    assert next(r for r in result.reasons if r.check_key == INCOME_MISSING).result == "missing"


def test_keys_stay_the_same_after_checking():
    body = put("VS-0007", "IN-2026-004", EXPEL, "met").json()
    assert {r["check_key"] for r in body["reasons"] if r["check_key"]} == {INCOME_MISSING, EXPEL}


def test_unknown_student_or_scholarship_is_404():
    assert put("VS-9999", "EX-2026-025", PROGRAM, "met").status_code == 404
    assert put("VS-0001", "XX-0000-000", PROGRAM, "met").status_code == 404


def test_checks_are_saved_in_db(db):
    put("VS-0001", "EX-2026-025", PROGRAM, "met")
    condition_checks.clear_memory()  # 메모리가 아니라 DB에서 읽는지
    assert condition_checks.read_all("VS-0001") == {"EX-2026-025": {PROGRAM: "met"}}
    seed_from_files()  # 시드가 지우지 않는다
    assert condition_checks.checks_for("VS-0001", "EX-2026-025") == {PROGRAM: "met"}


def test_counsel_context_marks_student_checks():
    from app.snowchat.messages import build_context

    student, sch = get_student("VS-0001"), get_scholarship("EX-2026-025")
    met = build_context(judge(student, sch, student_id="VS-0001", checks={PROGRAM: "met"}))
    assert "[확인할 조건] 없음" in met and f"{PROGRAM}(학생 확인)" in met
    unmet = build_context(judge(student, sch, student_id="VS-0001", checks={PROGRAM: "unmet"}))
    line = next(l for l in unmet.splitlines() if l.startswith(f"- {PROGRAM}"))
    assert "| 미충족 |" in line and "| 설명 학생이 공고 원문을 보고 충족하지 않는다고 확인했어요." in line
