"""공고 로더 테스트: 읽지 못한 공고가 조용히 사라지지 않는지

담당: ① 백엔드·판정
"""
import json

import pytest
from fastapi.testclient import TestClient
from scholarship_factory import cond, make

from app.main import app
from app.services import scholarships as svc


@pytest.fixture
def folder(tmp_path, monkeypatch):
    (tmp_path / "internal").mkdir()
    (tmp_path / "external").mkdir()
    monkeypatch.setattr(svc, "SCHOLARSHIPS_DIR", tmp_path)
    return tmp_path


def put(folder, source, name, data):
    text = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False)
    (folder / source / f"{name}.json").write_text(text, encoding="utf-8")


def valid(sid="ok", **kw):
    return make([cond("enrollment_status", "==", "재학")], sid=sid, **kw).model_dump(mode="json", by_alias=True)


def test_valid_files_are_loaded_from_both_folders(folder):
    put(folder, "internal", "DEMO-ok", valid("ok"))
    put(folder, "external", "DEMO-ex", valid("ex", source="external"))
    result = svc.load_scholarships()
    assert [s.id for s in result.items] == ["DEMO-ok", "DEMO-ex"]
    assert result.warnings == []


def test_old_flat_format_is_reported_not_silently_dropped(folder):
    put(folder, "internal", "DEMO-OLD", {"id": "DEMO-OLD", "name": "옛 형식", "conditions": {"gpa_prev_min": 3.5}})
    result = svc.load_scholarships()
    assert result.items == []
    assert len(result.warnings) == 1 and "DEMO-OLD.json" in result.warnings[0]
    assert "Scholarship" in result.warnings[0]


def test_draft_is_reported_and_excluded(folder):
    put(folder, "internal", "DEMO-d", valid("d", status="draft"))
    result = svc.load_scholarships()
    assert result.items == [] and "검수 전" in result.warnings[0]


def test_broken_json_is_reported(folder):
    put(folder, "internal", "DEMO-bad", "{ 이건 json이 아니에요")
    result = svc.load_scholarships()
    assert result.items == [] and "읽지 못했어요" in result.warnings[0]


def test_other_files_are_ignored(folder):
    (folder / "internal" / ".gitkeep").write_text("", encoding="utf-8")
    (folder / "internal" / "memo.txt").write_text("x", encoding="utf-8")
    result = svc.load_scholarships()
    assert result.items == [] and result.warnings == []


def test_one_bad_file_does_not_hide_the_good_ones(folder):
    put(folder, "internal", "DEMO-ok", valid("ok"))
    put(folder, "internal", "DEMO-bad", {"id": "DEMO-bad"})
    result = svc.load_scholarships()
    assert [s.id for s in result.items] == ["DEMO-ok"] and len(result.warnings) == 1


def test_get_scholarship(folder):
    put(folder, "internal", "DEMO-ok", valid("ok"))
    put(folder, "internal", "DEMO-OLD", {"id": "DEMO-OLD", "conditions": {}})
    assert svc.get_scholarship("DEMO-ok").name == "공고 ok"
    assert svc.get_scholarship("DEMO-OLD") is None   # 읽을 수 없으면 None
    assert svc.get_scholarship("DEMO-none") is None
    assert svc.get_scholarship("../etc/passwd") is None  # 경로 문자는 거부


def test_list_api_shows_warnings(folder):
    put(folder, "internal", "DEMO-ok", valid("ok"))
    put(folder, "external", "EX-old", {"id": "EX-old", "name": "옛 형식", "conditions": {}})
    body = TestClient(app).get("/list", params={"student_id": "VS-0001"}).json()
    assert [i["scholarship_id"] for i in body["items"]] == ["DEMO-ok"]
    assert len(body["warnings"]) == 1 and "EX-old.json" in body["warnings"][0]


def test_old_format_file_returns_404_for_judge(folder):
    put(folder, "internal", "DEMO-OLD", {"id": "DEMO-OLD", "conditions": {"gpa_prev_min": 3.5}})
    res = TestClient(app).get("/judge", params={"student_id": "VS-0001", "scholarship_id": "DEMO-OLD"})
    assert res.status_code == 404  # 500이 아니다


def test_file_name_must_match_id(folder):
    # 리스트에는 보이는데 상세(/judge)에서 404가 나는 상황을 막는다
    put(folder, "internal", "DEMO-other-name", valid("ok"))
    result = svc.load_scholarships()
    assert result.items == []
    assert "파일 이름과 id(DEMO-ok)가 달라" in result.warnings[0]


def test_folder_must_match_source(folder):
    put(folder, "internal", "DEMO-ex", valid("ex", source="external"))
    result = svc.load_scholarships()
    assert result.items == [] and "source(external)와 폴더(internal)가 달라" in result.warnings[0]


def test_get_scholarship_rejects_mismatched_file(folder):
    put(folder, "internal", "DEMO-ex", valid("ex", source="external"))
    assert svc.get_scholarship("DEMO-ex") is None
