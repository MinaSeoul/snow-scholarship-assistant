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
    assert [student["student_id"] for student in students] == ["VS-0001", "VS-0002", "VS-0003"]
    assert students[1]["gpa_prev"] is None
    assert all("income_bracket" not in student for student in students)


def test_get_virtual_student() -> None:
    response = client.get("/mock-portal/students/VS-0001")
    assert response.status_code == 200
    student = response.json()
    assert student["display_name"] == "가상 학생 A"
    assert student["special_status"] == []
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
