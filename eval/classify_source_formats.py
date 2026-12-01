"""공고 원문 형식 분류: 날짜 정확도를 형식별로 나눠 보기 위한 표를 만든다.

원문은 모두 PDF라 확장자로는 나눌 수 없어서, 쪽마다 글자가 있는지 본다.
기준은 추출 파이프라인(pipeline/extract_internal.py)과 같다.
- 이미지 쪽: 공백 뺀 글자가 50자 미만이거나, 쪽 면적의 30% 넘게 이미지
- 텍스트: 이미지 쪽 없음 / 이미지: 모든 쪽이 이미지 / 텍스트+이미지: 섞임

PyMuPDF가 필요하다 (pip install pymupdf). 결과는 eval/gold/source_formats.json에 저장하고,
날짜 채점(eval_extraction.py)은 이 파일만 읽는다.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCHOLARSHIPS = ROOT / "data" / "scholarships"
OUTPUT = ROOT / "eval" / "gold" / "source_formats.json"

IMAGE_PAGE_MIN_CHARS = 50
IMAGE_AREA_RATIO = 0.3


def page_kinds(path: Path) -> list[bool]:
    import pymupdf

    kinds = []
    with pymupdf.open(path) as doc:
        for page in doc:
            text = "".join(page.get_text().split())
            area = page.rect.width * page.rect.height or 1
            image_area = sum(max(0, b[2] - b[0]) * max(0, b[3] - b[1]) for b in (i["bbox"] for i in page.get_image_info()))
            kinds.append(len(text) < IMAGE_PAGE_MIN_CHARS or image_area / area > IMAGE_AREA_RATIO)
    return kinds


def classify(image_pages: int, pages: int) -> str:
    if pages == 0:
        return "unknown"
    if image_pages == 0:
        return "text"
    if image_pages == pages:
        return "image"
    return "mixed"


def main() -> None:
    result = {}
    for path in sorted(SCHOLARSHIPS.rglob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        files = [f for f in data.get("raw_files") or [] if (ROOT / f).exists()]
        kinds = [kind for f in files for kind in page_kinds(ROOT / f)]
        result[data["id"]] = {
            "format": classify(sum(kinds), len(kinds)),
            "pages": len(kinds),
            "image_pages": sum(kinds),
            "files": [Path(f).name for f in files],
        }
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    counts: dict[str, int] = {}
    for item in result.values():
        counts[item["format"]] = counts.get(item["format"], 0) + 1
    print(f"written {OUTPUT.relative_to(ROOT)}: {counts}")


if __name__ == "__main__":
    main()
