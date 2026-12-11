"""글자 수·바이트 수 테스트

담당: ① 백엔드·판정
"""
import pytest

from app.services.text_count import Limit, count_text, limit_status, parse_limit


def test_count_with_and_without_spaces():
    c = count_text("  저는 숙명여대\r\n학생이에요.  ")
    assert c.chars_with_spaces == len("저는 숙명여대\n학생이에요.")
    assert c.chars_without_spaces == len("저는숙명여대학생이에요.")


@pytest.mark.parametrize(
    "text, expected",
    [
        ("1,000자 이내", Limit(max_chars=1000)),
        ("1000자 이하", Limit(max_chars=1000)),
        ("최대 1,500자", Limit(max_chars=1500)),
        ("500자 이상", Limit(min_chars=500)),
        ("총 1,500자 이상", Limit(min_chars=1500)),
        ("800자 내외", None),
        ("A4 1장", None),
        ("장학금 지원서, 자기소개서, 추천서 등은 제공된 서식파일을 사용", None),
        ("2,000byte 이내", Limit(max_chars=2000, unit="bytes")),
        (None, None),
        # 범위와 이상·이내 조합: 한쪽만 읽으면 분량 안의 글이 넘침·모자람으로 보였다
        ("200자~300자", Limit(min_chars=200, max_chars=300)),
        ("800~1,000자", Limit(min_chars=800, max_chars=1000)),
        ("500 ~ 1,000 글자", Limit(min_chars=500, max_chars=1000)),
        ("1,000자 이상 2,000자 이내", Limit(min_chars=1000, max_chars=2000)),
        ("500자 이상 1,000자 이하", Limit(min_chars=500, max_chars=1000)),
        ("최소 500자, 최대 1,000자", Limit(min_chars=500, max_chars=1000)),
        ("1,000 글자 이내", Limit(max_chars=1000)),
        ("공백 제외 1,000자 이내", Limit(max_chars=1000, count_spaces=False)),
        ("글자 수 1,000자 (공백을 제외한 글자 수)", Limit(max_chars=1000, count_spaces=False)),
        ("공백 포함 1,000자 이내", Limit(max_chars=1000)),
        ("2024-12-01까지 제출", None),
    ],
)
def test_parse_limit(text, expected):
    assert parse_limit(text) == expected


def test_limit_status():
    c = count_text("가" * 11)
    assert limit_status(c, Limit(max_chars=10)) == "over"
    assert limit_status(c, Limit(min_chars=12)) == "under"
    assert limit_status(c, Limit(max_chars=11)) == "ok"
    assert limit_status(c, None) is None


def test_nfd_hangul_counts_as_composed():
    import unicodedata
    nfd = unicodedata.normalize("NFD", "한글 지원서")
    assert len(nfd) > len("한글 지원서")  # 분리된 자모로 들어오면 부풀어 있다
    c = count_text(nfd)
    assert c.chars_with_spaces == 6 and c.chars_without_spaces == 5


def test_cp949_bytes_and_byte_limit():
    from app.services.text_count import parse_limit as pl
    c = count_text("가a 나")
    assert c.bytes_cp949 == 2 + 1 + 1 + 2
    lim = pl("2,000byte 이내")
    assert lim == Limit(max_chars=2000, unit="bytes")
    assert limit_status(count_text("가" * 1001), lim) == "over"  # 2002바이트
    assert limit_status(count_text("가" * 1001), pl("1,001자 이내")) == "ok"


def test_split_sentences_and_length_after_removing():
    from app.services.text_count import length_after_removing, split_sentences
    t = "저는 총무였습니다. 수련회를 두 번 기획했어요!\n다음 학기에는 봉사할 계획입니다."
    s = split_sentences(t)
    assert s == ["저는 총무였습니다.", "수련회를 두 번 기획했어요!", "다음 학기에는 봉사할 계획입니다."]
    assert length_after_removing(t, s, {2}, None) == len("저는 총무였습니다.\n다음 학기에는 봉사할 계획입니다.")


def test_range_limit_judges_text_inside_the_range_as_ok():
    c = count_text("가" * 250)
    assert limit_status(c, parse_limit("200자~300자")) == "ok"
    assert limit_status(count_text("가" * 5000), parse_limit("1,000자 이상 2,000자 이내")) == "over"
    assert limit_status(count_text("가" * 500), parse_limit("1,000자 이상 2,000자 이내")) == "under"


def test_limit_without_spaces_counts_only_characters():
    text = "가나 다라 " * 100  # 공백 포함 499자(앞뒤 공백 제거), 공백 제외 400자
    c = count_text(text)
    assert c.chars_with_spaces > 400 and c.chars_without_spaces == 400
    assert limit_status(c, parse_limit("공백 제외 450자 이내")) == "ok"
    assert limit_status(c, parse_limit("공백 포함 450자 이내")) == "over"
