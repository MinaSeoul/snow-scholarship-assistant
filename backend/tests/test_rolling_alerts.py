from app.services import scholarships
from app.services.admin_edits import EditableFields, apply_fields, diff_fields, fields_from_scholarship
from tests.test_notifications import (  # noqa: F401
    BASE, S1, _fixed_now, auth, client, db, edit_and_approve, fields_of, inbox,
)

SID = "EX-2026-007"


def scrap_with_alert(student_id):
    response = client.put(f"/scraps/{SID}", params={"student_id": student_id}, json={"alert_enabled": True})
    assert response.status_code == 200


def test_old_saved_fields_keep_the_base_value():
    data = fields_from_scholarship(BASE[SID]).model_dump()
    del data["rolling"]
    old = EditableFields.model_validate(data)
    assert apply_fields(BASE[SID], old).rolling is True
    assert diff_fields(old, fields_from_scholarship(BASE[SID]), BASE[SID]) == []


def test_ending_rolling_notifies_and_starts_deadline_alerts(auth):
    scrap_with_alert(S1)
    assert inbox(S1)["items"] == []
    edit_and_approve(auth, fields_of(SID, rolling=False, deadline_foundation="2026-12-05T17:00"), SID)
    assert scholarships.get_scholarship(SID).rolling is False
    items = {item["kind"]: item for item in inbox(S1)["items"]}
    assert set(items) == {"deadline_set", "deadline_d7"}
    assert items["deadline_set"]["title"].startswith("마감일이 생겼어요")
    assert "재단 마감: 상시 → 2026-12-05 17:00" in items["deadline_set"]["body"]
    assert "연중 수시" not in items["deadline_set"]["body"]


def test_ending_rolling_without_changing_the_date_shows_the_date(auth):
    scrap_with_alert(S1)
    edit_and_approve(auth, fields_of(SID, rolling=False), SID)
    [item] = inbox(S1)["items"]
    assert item["kind"] == "deadline_set" and "재단 마감: 상시 → 2026-12-31 23:59" in item["body"]


def test_rolling_notice_gets_no_dday_alert(auth):
    scrap_with_alert(S1)
    edit_and_approve(auth, fields_of(SID, deadline_foundation="2026-12-05T17:00"), SID)
    assert [item["kind"] for item in inbox(S1)["items"]] == ["deadline_shortened"]
