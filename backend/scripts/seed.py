"""승인된(approved) 공고 JSON → PostgreSQL

발급처·이력·가상 학생도 같은 스크립트가 넣어요. 테이블을 비우고 전부 다시 넣어요.
사용: DATABASE_URL을 설정한 뒤 backend 폴더에서 `python scripts/seed.py`
(서버도 DATABASE_URL이 있으면 시작할 때 같은 일을 해요.)

담당: ① 백엔드·판정
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db.seed import seed_from_files  # noqa: E402


def main() -> None:
    counts = seed_from_files()
    for name, count in counts.items():
        print(f"{name}: {count}")


if __name__ == "__main__":
    main()
