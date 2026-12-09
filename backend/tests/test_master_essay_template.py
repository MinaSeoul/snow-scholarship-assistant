"""마스터 자소서 틀(data/master_essay_template.json) 구조 확인.

팀 확정(12/9): 항목 5개, 모든 항목은 선택 작성, 지원 동기·장학금 활용 방안은 마스터 자소서에 넣지 않는다.
"""
import json
from pathlib import Path

PATH = Path(__file__).resolve().parents[2] / "data" / "master_essay_template.json"
TEMPLATE = json.loads(PATH.read_text(encoding="utf-8"))
ITEMS = TEMPLATE["items"]


def test_five_items_in_confirmed_order():
    assert [i["id"] for i in ITEMS] == ["growth", "experience", "economic", "study_plan", "career"]


def test_every_item_is_optional():
    assert all(i["required"] is False for i in ITEMS)


def test_ids_unique_and_fields_present():
    assert len({i["id"] for i in ITEMS}) == len(ITEMS)
    for item in ITEMS:
        assert item["title"].strip() and item["guide"].strip() and item["used_for"]
        assert isinstance(item["sensitive"], bool)


def test_only_economic_item_is_sensitive():
    assert [i["id"] for i in ITEMS if i["sensitive"]] == ["economic"]


def test_scholarship_specific_items_are_not_in_master():
    titles = " ".join(i["title"] for i in ITEMS)
    assert "지원 동기" not in titles and "활용 방안" not in titles


def test_max_chars_is_2000():
    assert TEMPLATE["max_chars_per_item"] == 2000
