"""API 테스트

담당: ① 백엔드·판정
"""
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
    assert [student["student_id"] for student in students] == [f"VS-{index:04d}" for index in range(1, 13)]
    assert len(students) == 12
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


def test_scholarship_original_pdf() -> None:
    response = client.get("/scholarships/EX-2026-017/files/EX-2026-017_notice.pdf")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.content.startswith(b"%PDF")


def test_scholarship_application_form_download() -> None:
    response = client.get("/scholarships/IN-2026-004/files/IN-2026-004_application_form.pdf?download=true")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert "attachment" in response.headers["content-disposition"]


def test_unregistered_scholarship_file_is_404() -> None:
    response = client.get("/scholarships/EX-2026-017/files/other.pdf")
    assert response.status_code == 404
