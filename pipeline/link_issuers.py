"""공고 documents[].issuer_id 연결 (발급처 DB 2단계).

서류 이름을 RULES로 (한 줄에 여러 서류가 있으면 가장 앞에 나오는 서류 기준) data/issuers.json의 발급처 ID에 연결한다.
신청서·자기소개서·추천서·수상 증빙처럼 발급처가 없거나 사람마다 다른 서류는 null로 둔다.

사용법 (레포 루트에서)
  python pipeline/link_issuers.py           # 미리보기만 (파일 안 바꿈)
  python pipeline/link_issuers.py --write   # 공고 JSON에 반영 (줄 나누기 + issuer_id 연결)
"""
import glob
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# 서류 이름 → issuer_id. 한 줄에 서류가 여러 개면 이름에서 가장 앞에 나오는 서류(대표) 하나로 연결
RULES = [
    (r"보호종료확인서", "care-leaver-cert"),
    (r"시설재원|가정위탁", "care-facility-cert"),
    (r"위탁아동", "foster-child-cert"),
    (r"수능 ?성적", "csat-report"),
    (r"건강기록부", "hs-health-record"),
    (r"장애인등록증", "disability-registration-card"),
    (r"구직등록", "disability-job-registration"),
    (r"농업경영체", "farm-registration-cert"),
    (r"자격득실|건강보험 자격|건강보험 자격확인", "nhis-qualification"),
    (r"건강보험.*납부|건강보험료(?! ?자격)", "nhis-payment"),
    (r"세목별 과세", "local-tax-cert"),
    (r"소득금액증명", "income-cert"),
    (r"원천징수", "withholding-receipt"),
    (r"재직증명", "employment-cert"),
    (r"지원구간|소득분위|소득구간|(?<!백)분위", "kosaf-income-bracket"),
    (r"한부모", "single-parent-cert"),
    (r"수급자|기초생활", "welfare-recipient-cert"),
    (r"차상위", "near-poverty-cert"),
    (r"장애인증명", "disability-cert"),
    (r"봉사활동 (증명|확인)|VMS|1365", "volunteer-cert"),
    (r"고등학교 (학교)?생활기록부|생활기록부", "school-record-hs"),
    (r"졸업증명서", "graduation-cert-k12"),
    (r"통장 ?사본|예금통장", "bank-account-copy"),
    (r"어학 성적", "language-score"),
    (r"수혜(확인|증명)서|장학금수혜", "school-scholarship-cert"),
    (r"등록금.*(납입|납부)|납부필증|등록금 고지", "school-tuition-receipt"),
    (r"휴학증명|재학\(휴학\)", "school-enrollment-record"),
    (r"합격증명서", "school-admission-cert"),
    (r"재학증명|재학 증빙|입학/재학", "school-cert"),
    (r"성적 ?증명", "school-transcript"),
    (r"기본증명서", "basic-cert"),
    (r"가족관계", "family-relation-cert"),
    (r"초본", "resident-abstract"),
    (r"등본", "resident-register"),
]
SKIP = r"신청서|지원서|자기소개|추천서|계획서|동의서|서약서|답변서|체크리스트|영상|동영상|포트폴리오|상장|수상|활동 내역|활동자료|증빙자료|주보|양식"
CERT_WORDS = r"증명서|등본|초본|통지서|확인서|사본"


# 한 줄에 "모두 내야 하는" 서류가 여러 개 있는 경우만 서류별로 나눈다 (11/25 결정).
# "A 또는 B", "택1", "해당자"처럼 하나만 내면 되는 줄은 나누지 않는다(나누면 전부 필수처럼 보임).
# (공고 id, 원래 이름) → 나눈 이름들. required는 원래 줄 값을 따른다.
SPLITS = {
    ("EX-2026-001", "주민등록등본·초본(이주 전 타도시 주소 포함) 각 1부(업무담당자 공용발급)"): [
        "주민등록등본(이주 전 타도시 주소 포함) 1부(업무담당자 공용발급)",
        "주민등록초본(이주 전 타도시 주소 포함) 1부(업무담당자 공용발급)",
    ],
    ("EX-2026-004", "등본 및 가족관계증명서(보호자 기준) 각 1부"): [
        "주민등록등본(보호자 기준) 1부",
        "가족관계증명서(보호자 기준) 1부",
    ],
    ("EX-2026-005", "편입생: 합격증명서, 재학증명서, 前학교 성적증명서(제출일 기준 1개월 내 발급)"): [
        "편입생: 합격증명서(제출일 기준 1개월 내 발급)",
        "편입생: 재학증명서(제출일 기준 1개월 내 발급)",
        "편입생: 前학교 성적증명서(제출일 기준 1개월 내 발급)",
    ],
    ("EX-2026-005", "신입생: 등록금 납부확인서(3월 이후 신청자는 재학증명서 추가)"): [
        "신입생: 등록금 납부확인서",
        "신입생(3월 이후 신청자): 재학증명서",
    ],
    ("EX-2026-005", "예체능 특기자: 재학증명서, 전년도 수상실적 증명서류(상장 등, 수상자명·순위·대회 규모가 모두 기재된 서류)"): [
        "예체능 특기자: 재학증명서",
        "예체능 특기자: 전년도 수상실적 증명서류(상장 등, 수상자명·순위·대회 규모가 모두 기재된 서류)",
    ],
    ("EX-2026-018", "재학증명서 및 전학년 성적증명서(대학원 이상 지원자는 대학교 전학년 성적증명서 추가)"): [
        "재학증명서",
        "전학년 성적증명서(대학원 이상 지원자는 대학교 전학년 성적증명서 추가)",
    ],
}


def split_documents(sid: str, docs: list) -> list:
    out = []
    for doc in docs:
        names = SPLITS.get((sid, doc["name"]))
        if names:
            out += [{"name": n, "required": doc["required"], "issuer_id": None} for n in names]
        else:
            out.append(doc)
    return out


def match(name: str):
    head = name.split("(")[0]
    if re.search(SKIP, head) and not re.search(CERT_WORDS, head):
        return None
    best = None  # (이름에서의 위치, 규칙 순서, id)
    for order, (pat, iid) in enumerate(RULES):
        m = re.search(pat, name)
        if m and (best is None or (m.start(), order) < best[:2]):
            best = (m.start(), order, iid)
    return best[2] if best else None


def dump(data) -> bytes:
    # 기존 파일과 같은 형식(들여쓰기 2칸, 한글 그대로)
    return (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def main(write: bool) -> None:
    ids = {x["id"] for x in json.loads((ROOT / "data" / "issuers.json").read_text(encoding="utf-8"))}
    linked = unlinked = changed_files = 0
    for p in sorted(glob.glob(str(ROOT / "data/scholarships/*/*-2026-*.json"))):
        path = Path(p)
        raw = path.read_bytes()
        crlf = b"\r\n" in raw
        data = json.loads(raw)
        docs = data.get("documents", [])
        split = split_documents(data["id"], docs)
        changed = len(split) != len(docs)
        data["documents"] = split
        for doc in data["documents"]:
            iid = match(doc["name"])
            assert iid is None or iid in ids, f"issuers.json에 없는 ID: {iid}"
            linked += iid is not None
            unlinked += iid is None
            print(data["id"], iid or "-", doc["name"][:70], sep=" | ")
            if doc.get("issuer_id") != iid:
                doc["issuer_id"] = iid
                changed = True
        if write and changed:
            out = dump(data)
            if crlf:
                out = out.replace(b"\n", b"\r\n")
            path.write_bytes(out)
            changed_files += 1
    print(f"\n서류 {linked + unlinked}개 중 연결 {linked} / 연결 안 함 {unlinked}")
    if write:
        print(f"공고 JSON {changed_files}개 수정")


if __name__ == "__main__":
    main("--write" in sys.argv)
