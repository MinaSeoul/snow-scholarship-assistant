"""시연용 관리자 수정 내역 만들기 → data/demo/admin_history.json

수정 내역의 내용은 실제 검수 기록이다: 검수 전 추출 초안(커밋 c3d1c6a의 data/staging)과 승인본(data/scholarships)의
차이를 그대로 쓴다. 자격 조건은 평가 보고서(eval/reports/extraction_report.json)의 condition_diffs를 쓴다.
시각은 정하지 않고 '시연 기준일 며칠 전'만 적는다. 실제 시각은 시연 초기화(/internal/demo/reset)가 기준일에 맞춰 정한다.

실행: backend 폴더에서 python scripts/build_demo_admin_history.py (git 저장소 안에서)

담당: ① 백엔드·판정
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROOT = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.models import Scholarship  # noqa: E402
from app.services.admin_edits import diff_fields, fields_from_scholarship  # noqa: E402
from app.services.judge import FIELD_LABELS  # noqa: E402
from app.services.scholarships import load_scholarships_from_files  # noqa: E402

DRAFT_COMMIT = "c3d1c6a"
REPORT_PATH = ROOT / "eval" / "reports" / "extraction_report.json"
OUTPUT_PATH = ROOT / "data" / "demo" / "admin_history.json"
SKIP_KEYS = {"notice_text"}  # 공고 본문 전체는 내역에서 너무 길어 뺀다


def draft_of(scholarship_id: str) -> Scholarship | None:
    try:
        raw = subprocess.check_output(
            ["git", "show", f"{DRAFT_COMMIT}:data/staging/{scholarship_id}.json"], cwd=ROOT, stderr=subprocess.DEVNULL,
        )
    except subprocess.CalledProcessError:
        return None
    return Scholarship.model_validate_json(raw)


def _readable(line: str) -> str:
    """'[필수·자동] current_year >= 2 — “…”' → '[필수·자동] 현재 학년 >= 2 — “…”'"""
    head, sep, rest = line.partition("] ")
    if not sep:
        return line
    field, space, tail = rest.partition(" ")
    if field in FIELD_LABELS:
        rest = FIELD_LABELS[field] + space + tail
        if field == "other":
            rest = rest.replace("직접 확인 manual ", "직접 확인: ", 1)
    return head + sep + rest


def condition_change(diff: dict) -> dict | None:
    before = [_readable(line) for line in diff.get("draft_only") or []]
    after = [_readable(line) for line in diff.get("approved_only") or []]
    if not before and not after:
        return None
    return {"key": "conditions", "label": "자격 조건", "before": "\n".join(before), "after": "\n".join(after)}


# 승인 뒤 한 번 더 손본 공고 (너무 많지 않게). edit: 수정 반영, recheck: 바뀐 것 없이 확인 완료
FOLLOWUP = {
    "EX-2026-004": "edit",
    "EX-2026-019": "edit",
    "IN-2026-002": "edit",
    "EX-2026-006": "recheck",
    "IN-2026-003": "recheck",
}


def main() -> None:
    report = json.loads(REPORT_PATH.read_text(encoding="utf-8"))
    condition_diffs = report.get("condition_diffs", {})
    records = []
    for index, base in enumerate(sorted(load_scholarships_from_files().items, key=lambda s: s.id)):
        draft = draft_of(base.id)
        changes = []
        if draft is not None:
            changes = [
                c.model_dump() for c in diff_fields(fields_from_scholarship(draft), fields_from_scholarship(base), base)
                if c.key not in SKIP_KEYS and not c.key.startswith("conditions.")
            ]
        if base.id in condition_diffs and (item := condition_change(condition_diffs[base.id])):
            changes.append(item)
        # 날짜는 demo_admin.py가 게시일·마감일·기준일에 맞춰 정한다. 여기 값은 공고마다 날짜·시각을 다르게 하는 값
        records.append({
            "scholarship_id": base.id,
            "days_before": 2 + (index * 5) % 12,
            "register_at": f"{9 + index % 3:02d}:{(index * 17) % 60:02d}",
            "edit_minutes": 25 + (index * 7) % 50,
            "approve_next_day": index % 3 == 0,
            "approve_at": f"{14 + index % 4:02d}:{(index * 23) % 60:02d}",
            "followup": FOLLOWUP.get(base.id),
            "changes": changes,
        })
    payload = {
        "description": "시연용 관리자 수정 내역. 내용은 검수 전 추출 초안(커밋 c3d1c6a data/staging)과 승인본의 실제 차이. "
                       "날짜는 시연 초기화가 공고 게시일·마감일과 시연 기준일(DEMO_TODAY)에 맞춰 정한다(규칙은 backend/app/services/demo_admin.py). "
                       "days_before·register_at 등은 공고마다 날짜·시각을 다르게 하는 값이다. followup: edit(승인 뒤 수정 반영)·recheck(승인 뒤 확인 완료). "
                       "작업자는 모두 장학팀 관리자.",
        "by": "장학팀 관리자",
        "records": records,
    }
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{OUTPUT_PATH.relative_to(ROOT)}: {len(records)}건, 변경 {sum(len(r['changes']) for r in records)}개")


if __name__ == "__main__":
    main()
