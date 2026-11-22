"""시연 스모크 점검: 배포된 서버와 화면에서 시연 흐름이 끝까지 되는지 한 번에 확인

시연·리허설 직전에 돌려요. 서버가 잠들어 있으면 먼저 깨워요.
  기본(챗봇 제외, 크레딧 0):  python scripts/smoke_demo.py
  챗봇까지(크레딧 약 5):      python scripts/smoke_demo.py --chat
  다른 주소:                  python scripts/smoke_demo.py --api http://localhost:8000 --front http://localhost:5173

기대 판정은 eval/gold/demo_scholarship_expectations.json에서 읽어요. 시연 공고나 학생이 바뀌면 그 파일을 고쳐요.
실패가 하나라도 있으면 종료 코드 1, 경고는 시연 전에 확인할 것이에요.

담당: ① 백엔드·판정
"""
import argparse
import json
import os
import re
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

import httpx

DEFAULT_API = "https://snow-scholarship-assistant.onrender.com"
DEFAULT_FRONT = "https://snow-scholarship-assistant.vercel.app"
GOLD = Path(__file__).resolve().parents[2] / "eval" / "gold" / "demo_scholarship_expectations.json"
LABEL_TO_STATUS = {"지원 가능": "eligible", "확인 필요": "needs_check", "미충족": "ineligible"}
COLD_START_SECONDS = 5      # 이보다 오래 걸린 첫 응답은 잠들어 있던 것으로 본다
SLOW_SECONDS = 3            # 시연 중 이보다 느리면 경고
DEADLINE_WARN_DAYS = 3      # 시연 공고 마감이 이만큼 남았으면 경고


@dataclass
class Report:
    passed: int = 0
    failed: int = 0
    warned: int = 0
    lines: list[str] = field(default_factory=list)

    def _add(self, mark: str, text: str) -> None:
        print(f"  {mark} {text}")
        self.lines.append(f"{mark} {text}")

    def ok(self, text: str) -> None:
        self.passed += 1
        self._add("✓", text)

    def fail(self, text: str) -> None:
        self.failed += 1
        self._add("✗", text)

    def warn(self, text: str) -> None:
        self.warned += 1
        self._add("!", text)

    def check(self, condition: bool, ok_text: str, fail_text: str) -> bool:
        (self.ok if condition else self.fail)(ok_text if condition else fail_text)
        return condition


def section(title: str) -> None:
    print(f"\n[{title}]")


def get(client: httpx.Client, url: str, **kwargs) -> tuple[httpx.Response | None, float, str]:
    """(응답, 걸린 초, 오류 문구). 연결 실패는 응답 None."""
    start = time.monotonic()
    try:
        return client.get(url, **kwargs), time.monotonic() - start, ""
    except httpx.HTTPError as exc:
        return None, time.monotonic() - start, f"{type(exc).__name__}"


def load_expectations() -> tuple[str, dict[str, str]]:
    data = json.loads(GOLD.read_text(encoding="utf-8"))
    return data["scholarship"]["id"], data["expected_results"]


def check_server(r: Report, client: httpx.Client, api: str) -> bool:
    section("서버")
    resp, took, err = get(client, f"{api}/health", timeout=120)
    if resp is None or resp.status_code != 200:
        r.fail(f"/health 실패 ({err or resp.status_code}). Render가 꺼져 있거나 배포 중일 수 있어요")
        return False
    r.ok(f"/health 정상 ({took:.1f}초)")
    if took > COLD_START_SECONDS:
        r.warn(f"첫 응답이 {took:.0f}초 걸렸어요. 서버가 잠들어 있었어요. 시연 직전에 한 번 더 열어 두세요")
    return True


def check_front(r: Report, client: httpx.Client, front: str, api: str) -> None:
    section("프론트")
    resp, _, err = get(client, f"{front}/", timeout=30)
    if resp is None or resp.status_code != 200:
        r.fail(f"프론트 / 실패 ({err or resp.status_code})")
        return
    r.ok("프론트 / 열림")
    resp2, _, _ = get(client, f"{front}/scholarships", timeout=30)
    r.check(resp2 is not None and resp2.status_code == 200, "새로고침 주소(/scholarships)도 열림", "/scholarships가 열리지 않음 (vercel.json 확인)")
    match = re.search(r'assets/index-[^"\']+\.js', resp.text)
    if not match:
        r.warn("프론트 번들 파일을 찾지 못해 API 주소 확인을 건너뛰었어요")
        return
    bundle, _, _ = get(client, f"{front}/{match.group(0)}", timeout=30)
    if bundle is None or bundle.status_code != 200:
        r.warn("프론트 번들을 읽지 못해 API 주소 확인을 건너뛰었어요")
        return
    host = api.split("://", 1)[-1].rstrip("/")
    if "localhost:8000" in bundle.text and host not in bundle.text:
        r.fail("프론트가 localhost:8000을 가리켜요. VITE_API_BASE_URL을 넣고 다시 배포해야 해요")
    else:
        r.check(host in bundle.text, "프론트가 이 서버를 가리킴", f"프론트 번들에 {host}가 없어요")


def check_cors(r: Report, client: httpx.Client, api: str, front: str) -> None:
    section("CORS")
    origin = front.rstrip("/")
    resp, _, _ = get(client, f"{api}/health", headers={"Origin": origin}, timeout=30)
    allowed = resp.headers.get("access-control-allow-origin") if resp is not None else None
    r.check(allowed == origin, "프론트 주소를 서버가 허용함", f"서버가 프론트 주소를 허용하지 않아요 (Render의 CORS_ORIGINS 확인, 받은 값: {allowed})")
    resp, _, _ = get(client, f"{api}/health", headers={"Origin": "https://not-allowed.example"}, timeout=30)
    other = resp.headers.get("access-control-allow-origin") if resp is not None else None
    r.check(other is None, "다른 주소는 허용하지 않음", f"다른 주소까지 허용하고 있어요 ({other})")


def check_students(r: Report, client: httpx.Client, api: str, ids: list[str]) -> None:
    section("가상 학생")
    resp, _, err = get(client, f"{api}/mock-portal/students", timeout=30)
    if resp is None or resp.status_code != 200:
        r.fail(f"학생 목록 실패 ({err or resp.status_code})")
        return
    have = {s["student_id"] for s in resp.json()}
    missing = [i for i in ids if i not in have]
    r.check(not missing, f"학생 {len(ids)}명 모두 있음 ({', '.join(ids)})", f"없는 학생: {', '.join(missing)}")


def check_student_flow(r: Report, client: httpx.Client, api: str, sid: str, sch_id: str, expected_label: str) -> None:
    section(f"{sid} 리스트 → 상세 (기대: {expected_label})")
    expected = LABEL_TO_STATUS[expected_label]
    resp, took, err = get(client, f"{api}/list", params={"student_id": sid}, timeout=60)
    if resp is None or resp.status_code != 200:
        r.fail(f"/list 실패 ({err or resp.status_code})")
        return
    data = resp.json()
    item = next((i for i in data["items"] if i["scholarship_id"] == sch_id), None)
    if item is None:
        r.fail(f"리스트에 {sch_id}가 없어요 (공고 건너뜀 경고: {data.get('warnings')})")
        return
    r.check(item["status"] == expected, f"리스트 판정 {item['label']} ({sch_id})", f"리스트 판정이 {item['label']}예요. 기대는 {expected_label}")
    if took > SLOW_SECONDS:
        r.warn(f"/list가 {took:.1f}초 걸렸어요")
    if data.get("warnings"):
        r.warn(f"읽지 못한 공고가 있어요: {data['warnings']}")
    if item["closed"]:
        r.fail(f"{sch_id} 마감이 지났어요. 시연 공고의 마감일을 바꿔야 해요")

    resp, _, err = get(client, f"{api}/judge", params={"student_id": sid, "scholarship_id": sch_id}, timeout=60)
    if resp is None or resp.status_code != 200:
        r.fail(f"/judge 실패 ({err or resp.status_code})")
        return
    judge = resp.json()
    r.check(judge["label"] == expected_label, f"상세 판정 {judge['label']}", f"상세 판정이 {judge['label']}예요. 기대는 {expected_label}")
    reasons = judge.get("reasons", [])
    r.check(bool(reasons), f"조건별 판정 {len(reasons)}개", "조건별 판정이 비어 있어요")
    no_quote = [x["label"] for x in reasons if not (x.get("evidence") or {}).get("quote")]
    if no_quote:
        r.warn(f"원문 근거가 없는 조건: {', '.join(no_quote)}")
    if judge["status"] == "needs_check" and expected == "needs_check":
        r.check(bool(judge.get("missing_fields")), f"되묻기용 빠진 정보: {', '.join(judge['missing_fields'])}", "확인 필요인데 빠진 정보 목록이 비어 있어요")


def check_deadline_and_documents(r: Report, client: httpx.Client, api: str, sch_id: str) -> None:
    section(f"{sch_id} 마감·서류")
    resp, _, err = get(client, f"{api}/dday", params={"scholarship_id": sch_id}, timeout=30)
    if resp is None or resp.status_code != 200:
        r.fail(f"/dday 실패 ({err or resp.status_code})")
    else:
        d = resp.json()
        nearest = [x for x in (d.get("school"), d.get("foundation")) if x and not x["closed"]]
        if not nearest:
            r.fail("남은 마감이 없어요 (모두 지났거나 마감 정보가 없어요)")
        else:
            days = min(x["days_left"] for x in nearest)
            r.ok(f"가장 가까운 마감 D-{days}")
            if days <= DEADLINE_WARN_DAYS:
                r.warn(f"시연 공고 마감이 {days}일 남았어요. 시연 전에 마감일을 늦추세요")
    resp, _, err = get(client, f"{api}/documents", params={"scholarship_id": sch_id}, timeout=30)
    if resp is None:
        r.fail(f"/documents 연결 실패 ({err})")
    elif resp.status_code == 404 and "Not Found" in resp.text and "장학금" not in resp.text:
        r.warn("서버에 /documents가 없어요 (제출 서류 기능이 아직 배포되지 않음)")
    elif resp.status_code != 200:
        r.fail(f"/documents 실패 ({resp.status_code})")
    else:
        body = resp.json()
        kinds = [x["kind"] for x in body["documents"]]
        if not kinds:
            r.warn("시연 공고에 제출 서류가 없어요")
        else:
            r.ok(f"제출 서류 {len(kinds)}건 (직접 {kinds.count('self')}, 발급처 {kinds.count('issuer')}, 발급처 미등록 {kinds.count('unknown_issuer')})")
            if kinds.count("unknown_issuer"):
                r.warn("발급처 DB에 없는 서류가 있어요. 화면에 '발급처 정보를 준비 중이에요'로 보여요")
        if body.get("warnings"):
            r.warn(f"발급처 DB 경고: {body['warnings']}")


def check_errors(r: Report, client: httpx.Client, api: str, sch_id: str) -> None:
    section("없는 값 처리")
    resp, _, _ = get(client, f"{api}/judge", params={"student_id": "VS-9999", "scholarship_id": sch_id}, timeout=30)
    r.check(resp is not None and resp.status_code == 404, "없는 학생은 404", "없는 학생인데 404가 아니에요")
    resp, _, _ = get(client, f"{api}/judge", params={"student_id": "VS-0001", "scholarship_id": "NOPE"}, timeout=30)
    r.check(resp is not None and resp.status_code == 404, "없는 장학금은 404", "없는 장학금인데 404가 아니에요")


def check_chat(r: Report, client: httpx.Client, api: str, front: str, sid: str, sch_id: str, expected_label: str) -> None:
    section(f"챗봇 ({sid}, 크레딧 약 5)")
    body = {"student_id": sid, "scholarship_id": sch_id, "question": "지원할 수 있나요?", "history": []}
    start = time.monotonic()
    try:
        resp = client.post(f"{api}/chat/counsel", json=body, headers={"Origin": front.rstrip("/")}, timeout=120)
    except httpx.HTTPError as exc:
        r.fail(f"/chat/counsel 연결 실패 ({type(exc).__name__})")
        return
    took = time.monotonic() - start
    if resp.status_code == 429:
        r.fail(f"분당 한도(429). {resp.headers.get('Retry-After', '?')}초 뒤 다시 시도하세요")
    elif resp.status_code == 503:
        r.fail("챗봇 사용 불가(503): SNOWCHAT_API_KEY 없음, 크레딧 소진, 또는 점검 중. ssa-main 크레딧 잔액을 확인하세요")
    elif resp.status_code != 200:
        r.fail(f"/chat/counsel 실패 ({resp.status_code}) {resp.text[:120]}")
    else:
        data = resp.json()
        r.check(bool(data.get("answer", "").strip()), f"답변 받음 ({took:.1f}초, 크레딧 {data.get('credits')})", "답변이 비어 있어요")
        r.check(data.get("label") == expected_label, f"챗봇 응답의 판정 {data.get('label')}", f"챗봇 응답의 판정이 {data.get('label')}예요. 기대는 {expected_label}")
        if took > 10:
            r.warn(f"답변에 {took:.0f}초 걸렸어요")
        print(f"      답변: {data['answer'][:100].replace(chr(10), ' ')}…")


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="시연 스모크 점검")
    parser.add_argument("--api", default=os.environ.get("SSA_API", DEFAULT_API))
    parser.add_argument("--front", default=os.environ.get("SSA_FRONT", DEFAULT_FRONT))
    parser.add_argument("--chat", action="store_true", help="챗봇도 한 번 호출 (크레딧 약 5)")
    parser.add_argument("--no-front", action="store_true", help="프론트 점검 건너뛰기 (서버만 확인)")
    args = parser.parse_args()
    api, front = args.api.rstrip("/"), args.front.rstrip("/")

    sch_id, expectations = load_expectations()
    print(f"서버: {api}\n프론트: {front}\n시연 공고: {sch_id}, 학생 {', '.join(expectations)}")
    report = Report()
    with httpx.Client(follow_redirects=True) as client:
        if check_server(report, client, api):
            if not args.no_front:
                check_front(report, client, front, api)
                check_cors(report, client, api, front)
            check_students(report, client, api, list(expectations))
            for sid, label in expectations.items():
                check_student_flow(report, client, api, sid, sch_id, label)
            check_deadline_and_documents(report, client, api, sch_id)
            check_errors(report, client, api, sch_id)
            if args.chat:
                needs = next((s for s, label in expectations.items() if label == "확인 필요"), next(iter(expectations)))
                check_chat(report, client, api, front, needs, sch_id, expectations[needs])
            else:
                print("\n(챗봇은 크레딧을 써서 건너뛰었어요. 확인하려면 --chat)")

    print(f"\n결과: 통과 {report.passed} · 실패 {report.failed} · 경고 {report.warned}")
    print("시연 가능" if report.failed == 0 else "시연 전에 실패 항목을 고쳐야 해요")
    return 1 if report.failed else 0


if __name__ == "__main__":
    sys.exit(main())
