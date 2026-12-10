import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db import repository  # noqa: E402
from app.db.session import get_engine  # noqa: E402
from app.db.tables import Base  # noqa: E402
from app.services import notice_files  # noqa: E402
from app.services.admin import _now  # noqa: E402
from app.services.scholarships import load_scholarships_from_files  # noqa: E402


def main() -> None:
    apply, internal = "--apply" in sys.argv, "--include-internal" in sys.argv
    engine = get_engine()
    if engine is None:
        sys.exit("DATABASE_URL을 설정해 주세요")
    if apply:
        Base.metadata.create_all(engine)
    count = 0
    for s in load_scholarships_from_files().items:
        uploaded = {f["name"] for f in repository.list_files(engine, s.id)} if apply else set()
        for name in notice_files._original_names(s):
            path = notice_files.ORIGINALS_DIR / name
            if name in uploaded or not path.is_file():
                continue
            if not internal and (s.source == "internal" or "snowe.sookmyung" in (s.source_url or "") or "internal" in name):
                print(f"건너뜀(학내 공고): {name}")
                continue
            if apply:
                repository.add_files(engine, s.id, notice_files.validate([(name, path.read_bytes())], set()), _now())
            count += 1
            print(f"{'넣음' if apply else '넣을 파일'}: {name}")
    print(f"{count}개" + ("" if apply else " (보기만 했어요. 넣으려면 --apply)"))


if __name__ == "__main__":
    main()
