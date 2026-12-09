"""/profile/master-essay · /profile/experience-files 테스트 (프로필에 올려 두는 마스터 자소서·이력 자료)

DB가 필요한 기능이라 SQLite 파일 DB로 돌린다 (test_scraps와 같은 방식).
담당: ① 백엔드·판정 (D 묶음)
"""
import io
import logging
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.db import session
from app.db.seed import seed_from_files
from app.main import app
from app.routers.profile_materials import MASTER_MAX_CHARS
from app.services import mock_portal
from app.services import profile_materials as materials

client = TestClient(app)
KST = timezone(timedelta(hours=9))

STUDENTS = [s.student_id for s in mock_portal.list_students_from_files()]
S1, S2 = STUDENTS[0], STUDENTS[1]
ITEM_IDS = ["growth", "experience", "economic", "study_plan", "career"]


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'ssa.db'}")
    session._engine_for.cache_clear()
    session.mark_ready(False)
    seed_from_files()
    yield
    session.mark_ready(False)
    session._engine_for.cache_clear()


@pytest.fixture
def clock(monkeypatch):
    state = {"minutes": 0}
    monkeypatch.setattr(materials, "now_kst", lambda: datetime(2026, 12, 9, 12, 0, tzinfo=KST) + timedelta(minutes=state["minutes"]))

    class Clock:
        def set(self, minutes: int) -> None:
            state["minutes"] = minutes

    return Clock()


def master(student=S1):
    return client.get("/profile/master-essay", params={"student_id": student})


def put_master(item, text, student=S1):
    return client.put(f"/profile/master-essay/{item}", params={"student_id": student}, json={"text": text})


def files(student=S1):
    return client.get("/profile/experience-files", params={"student_id": student})


def upload(name, data: bytes, student=S1):
    return client.post("/profile/experience-files", params={"student_id": student}, files={"file": (name, io.BytesIO(data), "application/octet-stream")})


def add_text(text, name=None, student=S1):
    return client.post("/profile/experience-files/text", params={"student_id": student}, json={"text": text, "name": name})


# ---------- DB가 없을 때, 학생 확인 ----------

def test_without_db_all_endpoints_return_503(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    session.mark_ready(False)
    responses = [
        master(), put_master("growth", "글"), files(), upload("a.txt", b"x"), add_text("글"),
        client.put("/profile/experience-files/1", params={"student_id": S1}, json={"text": "글"}),
        client.delete("/profile/experience-files/1", params={"student_id": S1}),
    ]
    assert [r.status_code for r in responses] == [503] * 7
    assert all("DB" in r.json()["detail"] for r in responses if r.status_code == 503 and r.content)


def test_unknown_student_is_404(db):
    assert master("VS-9999").status_code == 404
    assert put_master("growth", "글", "VS-9999").status_code == 404
    assert files("VS-9999").status_code == 404
    assert upload("a.txt", b"x", "VS-9999").status_code == 404


# ---------- 마스터 자소서 ----------

def test_master_lists_all_five_items_empty_and_optional(db):
    body = master().json()
    assert [i["id"] for i in body["items"]] == ITEM_IDS
    assert all(i["text"] == "" and i["updated_at"] is None and i["required"] is False for i in body["items"])
    assert [i["id"] for i in body["items"] if i["sensitive"]] == ["economic"]
    assert body["max_chars_per_item"] == MASTER_MAX_CHARS == 2000
    assert body["common_guide"] and all(i["guide"] for i in body["items"])


def test_master_save_one_item_leaves_others_empty(db, clock):
    res = put_master("experience", "  2025년 1학기 팀 프로젝트에서 발표를 맡았습니다.  ")
    assert res.status_code == 200
    assert res.json()["text"] == "2025년 1학기 팀 프로젝트에서 발표를 맡았습니다."
    assert res.json()["updated_at"] == "2026-12-09T12:00:00+09:00"
    items = {i["id"]: i for i in master().json()["items"]}
    assert items["experience"]["text"].startswith("2025년 1학기")
    assert all(items[k]["text"] == "" for k in ITEM_IDS if k != "experience")


def test_master_update_changes_time_and_blank_deletes(db, clock):
    put_master("career", "첫 글")
    clock.set(30)
    res = put_master("career", "고친 글")
    assert res.json()["text"] == "고친 글" and res.json()["updated_at"] == "2026-12-09T12:30:00+09:00"
    cleared = put_master("career", "   ")
    assert cleared.status_code == 200 and cleared.json()["text"] == "" and cleared.json()["updated_at"] is None
    assert {i["id"]: i["text"] for i in master().json()["items"]}["career"] == ""
    assert put_master("career", "").status_code == 200  # 이미 없어도 오류가 아니다


def test_master_limits_and_unknown_item(db):
    assert put_master("growth", "가" * 2000).status_code == 200
    assert put_master("growth", "가" * 2001).status_code == 422
    assert put_master("motivation", "지원 동기").status_code == 404  # 지원 동기·활용 방안은 마스터에 없다
    assert put_master("Growth", "글").status_code == 422  # id 형식이 아님


def test_master_is_per_student(db):
    put_master("growth", "학생1의 글", S1)
    assert {i["id"]: i["text"] for i in master(S2).json()["items"]}["growth"] == ""


def test_master_survives_reseed_like_a_restart(db):
    put_master("study_plan", "다음 학기 계획")
    seed_from_files()  # 서버가 다시 시작될 때 시드가 도는 것과 같다
    assert {i["id"]: i["text"] for i in master().json()["items"]}["study_plan"] == "다음 학기 계획"


# ---------- 이력 자료 ----------

def test_upload_csv_stores_normalized_text_not_the_file(db, clock):
    res = upload("내경험.csv", "기간,활동,역할\n2025,,총무\n".encode("utf-8-sig"))
    assert res.status_code == 201
    body = res.json()
    assert body["name"] == "내경험.csv" and body["kind"] == "csv"
    assert body["text"] == "기간 | 활동 | 역할\n2025 | - | 총무"  # 정리 규칙은 /feedback/experiences/convert와 같다
    assert body["chars"] == len(body["text"]) and body["updated_at"] == "2026-12-09T12:00:00+09:00"
    listing = files().json()
    assert listing["count"] == 1 and listing["max_files"] == 5 and listing["max_chars_per_file"] == 4000
    assert [f["id"] for f in listing["files"]] == [body["id"]]


def test_upload_rejects_unsupported_and_stores_nothing(db):
    for name, data in (("a.hwp", b"x"), ("a.pages", b"x"), ("a.txt", b""), ("a.xlsx", b"not a zip")):
        assert upload(name, data).status_code == 422
    assert files().json()["count"] == 0


def test_paste_text_applies_table_rules_and_four_thousand_cap(db):
    res = add_text("| 활동 | 역할 |\n| --- | --- |\n| 청년회 | 총무 |", name="붙여넣은 표")
    assert res.status_code == 201 and res.json()["text"] == "활동 | 역할\n청년회 | 총무"
    assert res.json()["name"] == "붙여넣은 표" and res.json()["kind"] == "text"
    long = add_text("\n".join(f"{i}번째 경험 | 역할" for i in range(1000)))  # 약 1.3만 자: 4,000자까지만 저장
    assert long.status_code == 201 and 3000 < len(long.json()["text"]) <= 4000
    assert add_text("가" * 20001).status_code == 422  # 붙여넣기 입력 상한
    assert add_text("직접 쓴 한 줄").json()["name"] == "직접 입력한 이력"
    assert add_text("---\n| --- |").status_code == 422  # 정리하고 나면 남는 내용이 없다
    assert add_text("").status_code == 422


def test_at_most_five_files_then_delete_frees_a_slot(db):
    ids = [add_text(f"경험 {i}").json()["id"] for i in range(5)]
    over = add_text("여섯 번째")
    assert over.status_code == 409 and "5개" in over.json()["detail"]
    assert upload("a.txt", b"x").status_code == 409
    assert add_text("다른 학생은 따로 5개까지", student=S2).status_code == 201  # 개수는 학생별로 센다
    assert client.delete(f"/profile/experience-files/{ids[0]}", params={"student_id": S1}).status_code == 204
    assert add_text("새 자료").status_code == 201
    assert files().json()["count"] == 5


def test_edit_text_and_name_blank_text_rejected(db, clock):
    fid = add_text("이름 홍길동\n청년회 총무", name="원본").json()["id"]
    clock.set(10)
    res = client.put(f"/profile/experience-files/{fid}", params={"student_id": S1}, json={"text": "청년회 총무", "name": "정리본"})
    assert res.status_code == 200 and res.json()["text"] == "청년회 총무" and res.json()["name"] == "정리본"
    assert res.json()["updated_at"] == "2026-12-09T12:10:00+09:00"
    name_only = client.put(f"/profile/experience-files/{fid}", params={"student_id": S1}, json={"name": "이름만"})
    assert name_only.json()["text"] == "청년회 총무" and name_only.json()["name"] == "이름만"
    assert client.put(f"/profile/experience-files/{fid}", params={"student_id": S1}, json={"text": "  "}).status_code == 422
    assert client.put(f"/profile/experience-files/{fid}", params={"student_id": S1}, json={"text": "가" * 4001}).status_code == 422
    assert files().json()["files"][0]["text"] == "청년회 총무"  # 거절된 요청은 아무것도 바꾸지 않는다


def test_files_belong_to_their_student(db):
    fid = add_text("학생1의 이력").json()["id"]
    assert files(S2).json()["count"] == 0
    # 다른 학생이 id를 알아도 고치거나 지울 수 없다
    assert client.put(f"/profile/experience-files/{fid}", params={"student_id": S2}, json={"text": "가로채기"}).status_code == 404
    assert client.delete(f"/profile/experience-files/{fid}", params={"student_id": S2}).status_code == 204
    assert files(S1).json()["files"][0]["text"] == "학생1의 이력"
    assert client.put("/profile/experience-files/99999", params={"student_id": S1}, json={"text": "글"}).status_code == 404


def test_delete_is_idempotent_and_files_survive_reseed(db):
    fid = add_text("남는 자료").json()["id"]
    seed_from_files()
    assert files().json()["count"] == 1
    assert client.delete(f"/profile/experience-files/{fid}", params={"student_id": S1}).status_code == 204
    assert client.delete(f"/profile/experience-files/{fid}", params={"student_id": S1}).status_code == 204
    assert files().json()["count"] == 0


# ---------- 개인정보: 글 내용은 로그에 남기지 않는다 ----------

def test_text_never_appears_in_logs(db, caplog):
    secret = "비밀경험-가나다라마바사"
    with caplog.at_level(logging.DEBUG):
        put_master("growth", secret)
        add_text(secret)
        upload("a.txt", secret.encode())
    assert secret not in caplog.text
