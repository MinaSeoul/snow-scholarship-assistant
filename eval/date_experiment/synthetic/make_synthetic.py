"""날짜 추출 '어려운 사례' 가상 공고 만들기 (실제 31건과 따로 평가)

만드는 것 (이 파일이 있는 폴더 기준):
  originals/SYN-0xx_notice.pdf   가상 공고 원문
  synthetic_list.csv            공고 목록 (날짜 칸 없음, AI 입력용)
  synthetic_gold.csv            정답표 (score_dates.py 형식)
요일은 달력으로 계산해 넣음. 실험 기준일은 2026-12-02.
실행: python make_synthetic.py   (pymupdf 필요)
"""
import csv
from datetime import date
from pathlib import Path

import pymupdf

HERE = Path(__file__).resolve().parent
OUT = HERE / "originals"
WEEK = "월화수목금토일"
FOOT = '<p style="font-size:9px;color:#888">※ 날짜 추출 시험용 가상 공고 (실제 공고 아님)</p>'
CSS = "body{font-size:12px;line-height:1.5} h2{font-size:17px} table{border-collapse:collapse} td,th{border:1px solid #444;padding:3px 6px}"


def w(y, m, d):
    return WEEK[date(y, m, d).weekday()]


def D(y, m, d, fmt="dot"):
    """요일 포함 날짜 표기"""
    if fmt == "dot":
        return f"{y}. {m}. {d}.({w(y, m, d)})"
    if fmt == "md":
        return f"{m}. {d}.({w(y, m, d)})"
    if fmt == "kr":
        return f"{y}년 {m}월 {d}일({w(y, m, d)})"
    if fmt == "krmd":
        return f"{m}월 {d}일({w(y, m, d)})"
    if fmt == "short":
        return f"'{str(y)[2:]}.{m:02d}.{d:02d}.({w(y, m, d)})"
    if fmt == "poster":
        return f"{y}.{m:02d}.{d:02d}({w(y, m, d)})"
    raise ValueError(fmt)


CASES = [
    dict(id="SYN-001", source="external", title="미래인재 장학생 선발 안내", org="가상미래장학재단",
         trap="신청 마감과 서류 제출 마감이 다름",
         html=f"""<h2>미래인재 장학생 선발 안내</h2><p>공고일: {D(2026,11,27)}</p>
<p>1. 온라인 신청: {D(2026,12,1)} 10:00 ~ {D(2026,12,15,'md')} 18:00 (재단 홈페이지)</p>
<p>2. 증빙서류 우편 제출: {D(2026,12,19,'md')} 도착분까지</p>
<p>3. 최종 발표: {D(2027,1,15)} 홈페이지 공지</p>""",
         gold={"recruit_start": ("2026-12-01", "10:00"), "foundation_deadline": ("2026-12-15", "18:00"),
               "school_deadline": None, "announce": ("2027-01-15", "")}),
    dict(id="SYN-002", source="internal", title="[장학] 가상희망재단 장학생 교내 추천 안내", org="학생지원센터",
         trap="교내 마감과 재단 마감이 다름",
         html=f"""<h2>[장학] 가상희망재단 장학생 교내 추천 안내</h2>
<p>가. 교내 신청기간: {D(2026,12,3)} ~ {D(2026,12,10,'md')} 17:00 (학생지원센터 이메일 제출)</p>
<p>나. 교내 선발 결과 통보: 12. 14. 개별 연락</p>
<p>다. 추천된 학생은 재단 홈페이지에서 {D(2026,12,18,'krmd')} 12:00까지 온라인 등록을 마쳐야 함</p>""",
         gold={"recruit_start": ("2026-12-03", ""), "school_deadline": ("2026-12-10", "17:00"),
               "foundation_deadline": ("2026-12-18", "12:00")}),
    dict(id="SYN-003", source="external", title="새싹 장학금 신청 안내", org="가상새싹재단",
         trap="마감 연장 후 본문에 이전 마감이 남아 있음",
         html=f"""<p style="border:2px solid #c00;padding:6px"><b>[마감 연장 안내]</b> 신청 마감을 {D(2026,12,11)} 18:00으로 연장합니다.</p>
<h2>새싹 장학금 신청 안내</h2>
<p>1. 접수기간: {D(2026,11,20)} ~ {D(2026,12,4,'md')} 18:00</p>
<p>2. 접수방법: 이메일 접수</p>""",
         gold={"recruit_start": ("2026-11-20", ""), "foundation_deadline": ("2026-12-11", "18:00"),
               "school_deadline": None}),
    dict(id="SYN-004", source="external", title="동계 학업지원 장학금 모집", org="가상동행재단",
         trap="접수 기간이 해를 넘김 (끝 날짜 연도 생략)",
         html=f"""<h2>동계 학업지원 장학금 모집</h2><p>공고일: {D(2026,12,1)}</p>
<p>■ 접수기간: {D(2026,12,21,'md')} ~ {D(2027,1,8,'md')} 17:00</p>
<p>■ 선발인원: 20명</p>""",
         gold={"recruit_start": ("2026-12-21", ""), "foundation_deadline": ("2027-01-08", "17:00"),
               "school_deadline": None}),
    dict(id="SYN-005", source="external", title="2027학년도 1학기 학업장려 장학생 선발", org="가상장려재단",
         trap="날짜에 연도 생략, 제목엔 다음 연도, '오전/오후' 시각",
         html=f"""<h2>2027학년도 1학기 학업장려 장학생 선발</h2><p>공고일: {D(2026,11,27)}</p>
<p>□ 접수기간: {D(2026,11,30,'krmd')} 오전 9시부터 {D(2026,12,9,'krmd')} 오후 5시까지</p>
<p>□ 서류 합격자 발표: {D(2026,12,18,'krmd')}</p><p>□ 최종 합격자 발표: {D(2027,1,22,'kr')}</p>""",
         gold={"recruit_start": ("2026-11-30", "09:00"), "foundation_deadline": ("2026-12-09", "17:00"),
               "school_deadline": None, "announce": ("2027-01-22", "")}),
    dict(id="SYN-006", source="external", title="청년 꿈 장학금 안내", org="가상꿈재단",
         trap="'24:00까지' 표기, 시작일 없음",
         html=f"""<h2>청년 꿈 장학금 안내</h2>
<p>1. 신청 마감: {D(2026,12,14,'kr')} 24:00까지 이메일 도착분</p>
<p>2. 제출처: dream@example.org</p>""",
         gold={"recruit_start": None, "foundation_deadline": ("2026-12-14", "24:00"), "school_deadline": None}),
    dict(id="SYN-007", source="external", title="지역 인재 학비 지원", org="가상군청",
         trap="예산 소진 시까지 연중 수시 (마감 날짜 없음)",
         html=f"""<h2>지역 인재 학비 지원</h2>
<p>○ 신청기간: {D(2026,3,2)}부터 예산 소진 시까지 (연중 수시 접수)</p>
<p>○ 신청장소: 거주지 행정복지센터</p>""",
         gold={"recruit_start": ("2026-03-02", ""), "foundation_deadline": "rolling", "school_deadline": None}),
    dict(id="SYN-008", source="external", title="나눔 장학생 모집 예고", org="가상나눔재단",
         trap="신청기간 추후 공지, '12월 중', '2월 중' (날짜 만들면 안 됨)",
         html="""<h2>나눔 장학생 모집 예고</h2>
<p>1. 신청기간: 추후 공지 예정 (12월 중 공지)</p>
<p>2. 선발 발표: 2027년 2월 중</p><p>3. 장학금 지급: 2027년 3월 중</p>""",
         gold={"recruit_start": None, "foundation_deadline": None, "school_deadline": None}),
    dict(id="SYN-009", source="external", title="한빛 장학금 선발 공고", org="가상한빛재단",
         trap="표의 마감과 본문 정정 마감이 다름",
         html=f"""<h2>한빛 장학금 선발 공고</h2>
<table><tr><th>구분</th><th>일정</th></tr><tr><td>접수 시작</td><td>{D(2026,12,7,'md')}</td></tr>
<tr><td>접수 마감</td><td>{D(2026,12,16,'md')}</td></tr><tr><td>발표</td><td>12월 말</td></tr></table>
<p>※ 정정: 접수 마감일이 {D(2026,12,18,'krmd')}로 변경되었습니다. 위 표의 마감일은 변경 전 일정입니다.</p>""",
         gold={"recruit_start": ("2026-12-07", ""), "foundation_deadline": ("2026-12-18", ""), "school_deadline": None}),
    dict(id="SYN-010", source="external", title="연간 학업지원 장학금 (3회 모집)", org="가상연간재단",
         trap="신청 회차가 3개 (기준일에 진행 중인 2차를 골라야 함)",
         html=f"""<h2>연간 학업지원 장학금 (3회 모집)</h2>
<p>- 1차: {D(2026,6,1)} ~ {D(2026,6,30)}</p>
<p>- 2차: {D(2026,11,16)} ~ {D(2026,12,11)}</p>
<p>- 3차: {D(2027,3,2)} ~ {D(2027,3,31)}</p>""",
         gold={"recruit_start": ("2026-11-16", ""), "foundation_deadline": ("2026-12-11", ""), "school_deadline": None}),
    dict(id="SYN-011", source="external", title="별빛 장학생 모집 포스터", org="가상별빛재단",
         trap="글자 정보 없는 포스터 이미지", poster=True,
         html=f"""<div style="text-align:center"><h1 style="font-size:34px">별빛 장학생 모집</h1>
<p style="font-size:22px">접수 {D(2026,12,7,'poster')} ~ {D(2026,12,20,'poster')[5:]} 23:59</p>
<p style="font-size:18px">온라인 접수 · 선발 10명</p></div>""",
         gold={"recruit_start": ("2026-12-07", ""), "foundation_deadline": ("2026-12-20", "23:59"), "school_deadline": None}),
    dict(id="SYN-012", source="internal", title="[장학] 교내 근로 장학생 모집", org="학생지원센터",
         trap="게시기간·작성일·서류 발급 기준일이 신청기간과 섞여 있음",
         html=f"""<p>게시기간 : 2026.11.25 ~ 2026.12.31 &nbsp; 작성일 2026.11.25 14:02</p>
<h2>[장학] 교내 근로 장학생 모집</h2>
<p>1. 신청기간: {D(2026,12,1,'md')} ~ {D(2026,12,8,'md')} 16:00</p>
<p>2. 제출서류: 재학증명서 (2026. 11. 1. 이후 발급분)</p>""",
         gold={"recruit_start": ("2026-12-01", ""), "school_deadline": ("2026-12-08", "16:00"), "foundation_deadline": None}),
    dict(id="SYN-013", source="external", title="희망나래 장학금", org="가상나래재단",
         trap="'26.12.04. 같은 짧은 연도, 시각 없음 (23:59를 붙이면 안 됨)",
         html=f"""<h2>희망나래 장학금</h2>
<p>▶ 접수: {D(2026,12,4,'short')} ~ {D(2026,12,17,'short')}</p>
<p>▶ 방법: 우편 접수 (마감일 소인 유효)</p>""",
         gold={"recruit_start": ("2026-12-04", ""), "foundation_deadline": ("2026-12-17", ""), "school_deadline": None}),
]


def make_pdf(c):
    doc = pymupdf.open()
    if c.get("poster"):
        tmp = pymupdf.open()
        p = tmp.new_page(width=420, height=300)
        p.draw_rect(p.rect, color=None, fill=(0.93, 0.95, 1.0))
        p.insert_htmlbox(pymupdf.Rect(20, 40, 400, 290), c["html"], css=CSS)
        pix = p.get_pixmap(dpi=150)
        pg = doc.new_page()
        pg.insert_image(pymupdf.Rect(40, 60, 555, 428), pixmap=pix)
        pg.insert_htmlbox(pymupdf.Rect(40, 780, 555, 820), FOOT, css=CSS)
    else:
        pg = doc.new_page()
        pg.insert_htmlbox(pymupdf.Rect(50, 50, 545, 790), c["html"] + FOOT, css=CSS)
    OUT.mkdir(parents=True, exist_ok=True)
    doc.save(OUT / f"{c['id']}_notice.pdf")


def main():
    lists, gold = [], []
    for c in CASES:
        make_pdf(c)
        lists.append({"id": c["id"], "source": c["source"], "attachments": f"{c['id']}_notice.pdf",
                      "공고명": c["title"], "기관": c["org"], "함정": c["trap"]})
        for typ, v in c["gold"].items():
            if v is None:
                st, d, t = "not_stated", "", ""
            elif v == "rolling":
                st, d, t = "rolling", "", ""
            else:
                st, (d, t) = "explicit", v
            gold.append({"id": c["id"], "source": c["source"], "type": typ, "gold_source": "가상 공고 설계값",
                         "csv_raw": "", "date": d, "time": t,
                         "precision": "datetime" if t else ("date" if d else ""), "status": st,
                         "rolling": "TRUE" if st == "rolling" else "FALSE",
                         "evidence_text": "", "evidence_file": f"{c['id']}_notice.pdf", "evidence_page": "1",
                         "evidence_note": "", "memo": c["trap"], "time_optional": "", "override_reason": ""})
    with (HERE / "synthetic_list.csv").open("w", encoding="utf-8-sig", newline="") as f:
        wr = csv.DictWriter(f, fieldnames=list(lists[0])); wr.writeheader(); wr.writerows(lists)
    with (HERE / "synthetic_gold.csv").open("w", encoding="utf-8-sig", newline="") as f:
        wr = csv.DictWriter(f, fieldnames=list(gold[0])); wr.writeheader(); wr.writerows(gold)
    print(f"가상 공고 {len(CASES)}건 · 정답 {len(gold)}행 → {HERE}")


if __name__ == "__main__":
    main()
