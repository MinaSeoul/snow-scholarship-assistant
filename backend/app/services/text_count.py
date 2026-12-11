"""글자 수(공백 포함·제외·바이트) 계산, 분량 제한 해석, 문장 나누기

- 지원서 피드백에서 글자 수는 AI가 아니라 코드가 센다 (README "판정은 코드" 원칙). AI는 한글 글자 수를 정확히 세지 못한다.
- 세기 전에 NFC로 정규화한다. 맥·일부 한글 파일에서 복사하면 '한'이 ㅎ+ㅏ+ㄴ(NFD)으로 들어와 글자 수가 부풀기 때문.
- 분량 제한은 공고 원문 문자열(Essay.limit, 예: "1,000자 이내", "2,000byte 이내")을 읽어 최소·최대로 바꾼다.
- 바이트는 국내 지원서 양식이 흔히 쓰는 CP949(한글 2바이트) 기준이다.
- 분량 맞추기(C)에서 챗봇은 문장 번호만 고르고, 줄인 뒤 글자 수는 이 모듈이 다시 계산한다.

담당: ① 백엔드·판정 (지원서 피드백 연결은 ③)
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Literal

# "1,000자 이내", "1000자 이하", "500자 이상", "800 자 내외", "최대 1,500자", "2,000byte 이내", "2000 바이트", "1,000 글자 이내"
# 숫자로 시작해야 하고, "자기소개서"의 "자"는 분량 단위로 읽지 않는다 (예: "지원서, 자기소개서"를 ", 자"로 잘못 읽던 문제)
_UNIT = r"(?:글자|자(?!기)|bytes?|바이트)"
_LIMIT = re.compile(r"(최대|최소)?\s*(\d[\d,]*)\s*(" + _UNIT + r")\s*(이내|이하|이상|내외|미만|초과)?", re.IGNORECASE)
# 범위: "200자~300자", "800~1,000자", "500 ~ 1,000 글자"
_RANGE = re.compile(r"(\d[\d,]*)\s*" + _UNIT + r"?\s*[~∼～\-–—]\s*(\d[\d,]*)\s*(" + _UNIT + r")", re.IGNORECASE)
# "공백 제외", "공백을 제외한", "공백 미포함"처럼 공백을 세지 않는 표현
_NO_SPACES = re.compile(r"공백\s*(?:을\s*)?(?:제외|미포함|불포함|없이)")

Unit = Literal["chars", "bytes"]


@dataclass(frozen=True)
class TextCount:
    chars_with_spaces: int
    chars_without_spaces: int
    bytes_cp949: int = 0


@dataclass(frozen=True)
class Limit:
    min_chars: int | None = None
    max_chars: int | None = None
    unit: Unit = "chars"  # "bytes"면 min_chars/max_chars는 CP949 바이트 수
    count_spaces: bool = True  # False면 공백을 뺀 글자 수로 센다 ("공백 제외 1,000자")


def normalize(text: str) -> str:
    """NFC 정규화, 줄바꿈을 \\n 하나로 통일, 앞뒤 공백 제거 (붙여 넣을 때 생기는 차이 제거)."""
    t = unicodedata.normalize("NFC", text)
    return t.replace("\r\n", "\n").replace("\r", "\n").strip()


def cp949_bytes(text: str) -> int:
    """CP949로 바꿀 수 없는 글자(이모지 등)는 2바이트로 센다."""
    return sum(len(ch.encode("cp949")) if _encodable(ch) else 2 for ch in text)


def _encodable(ch: str) -> bool:
    try:
        ch.encode("cp949")
        return True
    except UnicodeEncodeError:
        return False


def count_text(text: str) -> TextCount:
    t = normalize(text)
    return TextCount(
        chars_with_spaces=len(t),
        chars_without_spaces=len(re.sub(r"\s", "", t)),
        bytes_cp949=cp949_bytes(t),
    )


def _unit_of(word: str) -> Unit:
    return "bytes" if word.lower().startswith("byte") or word == "바이트" else "chars"


def parse_limit(limit: str | None) -> Limit | None:
    """공고의 분량 표현을 최소·최대로. 숫자+'자'나 숫자+'byte/바이트'가 없으면 None.

    "200자~300자"는 최소 200·최대 300, "1,000자 이상 2,000자 이내"는 최소 1,000·최대 2,000으로 읽는다.
    "공백 제외"가 있으면 공백을 뺀 글자 수 기준(count_spaces=False)이다.
    """
    if not limit:
        return None
    count_spaces = not _NO_SPACES.search(limit)
    ranged = _RANGE.search(limit)
    if ranged:
        low, high = int(ranged.group(1).replace(",", "")), int(ranged.group(2).replace(",", ""))
        if low <= high:
            return Limit(min_chars=low, max_chars=high, unit=_unit_of(ranged.group(3)), count_spaces=count_spaces)
    low = high = unit = None
    for m in _LIMIT.finditer(limit):
        prefix, number, suffix = m.group(1), int(m.group(2).replace(",", "")), m.group(4)
        unit = unit or _unit_of(m.group(3))
        if suffix == "내외":
            continue  # 대략이라는 뜻이라 넘침·모자람을 단정하지 않는다
        if prefix == "최소" or suffix == "이상":
            low = low if low is not None else number
        elif suffix == "초과":
            low = low if low is not None else number + 1
        elif suffix == "미만":
            high = high if high is not None else number - 1
        else:  # 이내·이하·최대·접미사 없음
            high = high if high is not None else number
    if low is None and high is None:
        return None
    return Limit(min_chars=low, max_chars=high, unit=unit or "chars", count_spaces=count_spaces)


def measure(count: TextCount, limit: Limit | None) -> int:
    """제한 단위에 맞는 길이. 글자 제한은 공백 포함 글자 수 기준(공고가 공백 제외라고 하면 공백을 뺀 수)."""
    if limit is not None and limit.unit == "bytes":
        return count.bytes_cp949
    if limit is not None and not limit.count_spaces:
        return count.chars_without_spaces
    return count.chars_with_spaces


def limit_status(count: TextCount, limit: Limit | None) -> str | None:
    """'over'(넘침) / 'under'(모자람) / 'ok' / None(제한 없음)."""
    if limit is None:
        return None
    n = measure(count, limit)
    if limit.max_chars is not None and n > limit.max_chars:
        return "over"
    if limit.min_chars is not None and n < limit.min_chars:
        return "under"
    return "ok"


# ---------- 문장 나누기 (구체화 질문 B, 분량 맞추기 C) ----------

# 한국어 문장 끝: 마침표·물음표·느낌표(닫는 따옴표·괄호 포함) 뒤 공백, 또는 줄바꿈
_SENTENCE_END = re.compile(r"(?<=[.!?。])[\"'”’)\]]*\s+|\n+")


def split_sentences(text: str) -> list[str]:
    """초안을 문장 목록으로. 각 문장은 초안에 있는 그대로(앞뒤 공백만 제거). 빈 문장은 버린다."""
    t = normalize(text)
    return [s.strip() for s in _SENTENCE_END.split(t) if s and s.strip()]


def length_after_removing(text: str, sentences: list[str], remove: set[int], limit: Limit | None) -> int:
    """문장 번호(1부터) 집합을 뺀 뒤의 길이. 문단 구분은 유지하고, 문장 사이 공백 하나는 함께 빠진다고 본다."""
    t = normalize(text)
    for no in sorted(remove, reverse=True):
        if 1 <= no <= len(sentences):
            s = sentences[no - 1]
            t = re.sub(r"[ \t]?" + re.escape(s), "", t, count=1)
    t = re.sub(r"[ \t]+\n", "\n", t).strip()
    return measure(count_text(t), limit)
