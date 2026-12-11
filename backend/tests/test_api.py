"""API 테스트

담당: ① 백엔드·판정
"""
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}
from fastapi.testclient import TestClient

from app.main import app


client = TestClient(app)


def test_health() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_list_virtual_students() -> None:
    response = client.get("/mock-portal/students")
    assert response.status_code == 200
    students = response.json()
    assert [student["student_id"] for student in students] == [f"VS-{index:04d}" for index in range(1, 14)]
    assert len(students) == 13
    assert all("income_bracket" not in student for student in students)


def test_get_virtual_student() -> None:
    response = client.get("/mock-portal/students/VS-0001")
    assert response.status_code == 200
    student = response.json()
    assert student["display_name"] == "가상 학생 01"
    assert isinstance(student["special_status"], list)
    assert student["demo_only"] is True


def test_unknown_virtual_student_is_404() -> None:
    response = client.get("/mock-portal/students/VS-9999")
    assert response.status_code == 404


def test_mock_portal_login() -> None:
    ok = client.post("/mock-portal/login", json={"student_id": "VS-0001", "password": "snow"})
    assert ok.status_code == 200
    assert ok.json() == {"student_id": "VS-0001", "authenticated": True}

    wrong = client.post("/mock-portal/login", json={"student_id": "VS-0001", "password": "wrong"})
    assert wrong.status_code == 401


def test_scholarship_detail() -> None:
    response = client.get("/scholarships/IN-2026-004")
    assert response.status_code == 200
    scholarship = response.json()
    assert scholarship["category"]
    assert "application" in scholarship


# 원문 PDF는 배포 서버에 없다 (교내 공고는 로그인해야 보이는 학내 게시물이라 저장소에 두지 않음).
# 파일이 있는 환경(로컬)에서만 내려받기를 확인하고, 없는 환경에서는 건너뛴다. 없을 때의 동작은 아래 리다이렉트 테스트가 확인한다.
ORIGINALS_DIR = Path(__file__).resolve().parents[2] / "data" / "raw" / "originals"
needs_pdf = pytest.mark.skipif(
    not (ORIGINALS_DIR / "EX-2026-017_notice.pdf").is_file(), reason="원문 PDF가 없는 환경 (배포 서버 등)"
)
needs_form = pytest.mark.skipif(
    not (ORIGINALS_DIR / "IN-2026-004_application_form.hwp").is_file(), reason="신청 양식 파일이 없는 환경 (배포 서버 등)"
)


@needs_pdf
def test_scholarship_original_pdf() -> None:
    response = client.get("/scholarships/EX-2026-017/files/EX-2026-017_notice.pdf")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.content.startswith(b"%PDF")


@needs_form
def test_scholarship_application_form_download() -> None:
    # 신청 양식은 PDF가 아니라 한글(.hwp) 원본 그대로다. 공고 데이터의 파일 이름도 실제 확장자를 따른다.
    response = client.get("/scholarships/IN-2026-004/files/IN-2026-004_application_form.hwp?download=true")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/x-hwp"
    assert "attachment" in response.headers["content-disposition"]


def test_missing_original_pdf_is_404_not_source_page(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr("app.services.notice_files.ORIGINALS_DIR", tmp_path)
    response = client.get("/scholarships/EX-2026-017/files/EX-2026-017_notice.pdf", follow_redirects=False)
    assert response.status_code == 404
    attachments = client.get("/scholarships/EX-2026-017").json()["attachments"]
    assert [(a["name"], a["label"], a["available"]) for a in attachments] == [("EX-2026-017_notice.pdf", "공고문", False)]


def test_unregistered_scholarship_file_is_404() -> None:
    response = client.get("/scholarships/EX-2026-017/files/other.pdf")
    assert response.status_code == 404


def test_form_opens_as_pdf_when_only_the_pdf_exists(monkeypatch, tmp_path):
    monkeypatch.setattr("app.services.notice_files.ORIGINALS_DIR", tmp_path)
    (tmp_path / "EX-2026-019_recommendation_form.pdf").write_bytes(b"%PDF-1.4")
    (tmp_path / "EX-2026-019_secret.pdf").write_bytes(b"%PDF-1.4")
    name = "EX-2026-019_recommendation_form.docx"
    item = next(a for a in client.get("/scholarships/EX-2026-019").json()["attachments"] if a["name"] == name)
    assert item["available"] and item["inline"]
    opened = client.get(f"/scholarships/EX-2026-019/files/{name}")
    assert opened.status_code == 200 and opened.headers["content-type"] == "application/pdf"
    assert client.get("/scholarships/EX-2026-019/files/EX-2026-019_secret.pdf").status_code == 404
