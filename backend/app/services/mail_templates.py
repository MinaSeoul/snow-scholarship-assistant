"""마감 알림 메일 문구

문구는 🐰(SNOWCHAT·학생에게 나가는 문구)가 다듬을 수 있게 이 파일 한 곳에 모았다. 형식은 (제목, 본문 글, 본문 HTML).
- 공고 원문 확인 안내를 반드시 넣는다 (계획서: 메일 문구에 원문 확인 안내, "AI에게 묻기"로 연결).
- 지원 가능 여부를 단정하지 않는다. 저장된 공고 정보로 만든 안내이고 공고가 바뀌었을 수 있다고 알린다.

담당: ① 백엔드·판정 (문구는 🐰)
"""
from __future__ import annotations

import os
from html import escape

DEFAULT_APP_URL = "https://snow-scholarship-assistant.vercel.app"
KIND_LABELS = {"school": "교내 마감", "foundation": "재단 마감"}


def app_url() -> str:
    return (os.environ.get("PUBLIC_APP_URL") or DEFAULT_APP_URL).rstrip("/")


def when_text(deadline: str) -> str:
    """마감 원본 표기를 사람이 읽는 모양으로 (YYYY-MM-DD 또는 YYYY-MM-DD HH:mm)."""
    return deadline.replace("T", " ")[:16].rstrip()


def days_text(days_left: int) -> str:
    return "오늘 마감" if days_left <= 0 else "내일 마감" if days_left == 1 else f"D-{days_left}"


def notification_text(name: str, stage: str, kind: str, deadline: str, days_left: int) -> tuple[str, str]:
    """알림함에 보이는 (제목, 본문)."""
    when = when_text(deadline)
    label = KIND_LABELS.get(kind, "마감")
    if stage == "d1":
        title = f"{'오늘 마감' if days_left <= 0 else '내일 마감'} · {name}"
        body = f"{label} {when}이에요. 제출 서류와 공고 원문을 다시 확인해 주세요."
    else:
        title = f"{days_text(days_left)} 마감이 다가와요 · {name}"
        body = f"{label} {when}이에요. 미리 서류를 준비해 두세요. 공고 원문도 다시 확인해 주세요."
    return title, body


def render_deadline_mail(
    *, student_name: str, scholarship_id: str, name: str, stage: str, kind: str, deadline: str, days_left: int,
    source_url: str | None,
) -> tuple[str, str, str]:
    """(제목, 본문 글, 본문 HTML)"""
    when = when_text(deadline)
    label = KIND_LABELS.get(kind, "마감")
    app = app_url()
    detail_url = f"{app}/scholarships/{scholarship_id}"
    chat_url = f"{app}/chat"
    subject = f"[SSA] {days_text(days_left)} · {name}"
    lines = [
        f"{student_name}님, 안녕하세요.",
        "관심 공고로 저장하고 알림을 켜 둔 장학금의 마감이 다가왔어요.",
        "",
        f"장학금: {name}",
        f"{label}: {when} ({days_text(days_left)})",
        f"서비스에서 보기: {detail_url}",
    ]
    if source_url:
        lines.append(f"공고 원문: {source_url}")
    lines += [
        f"AI에게 물어보기: {chat_url}",
        "",
        "공고 원문에서 지원 조건과 제출 서류를 다시 확인해 주세요. 이 안내는 서비스에 저장된 공고 정보로 만든 것이라, "
        "공고가 수정되었을 수 있고 지원 가능 여부를 알려 주는 것은 아니에요.",
        "",
        "알림을 끄려면 서비스의 관심 공고 화면에서 이 장학금의 알림을 꺼 주세요.",
    ]
    text = "\n".join(lines)
    source_html = f'<p><a href="{escape(source_url, quote=True)}">공고 원문 보기</a></p>' if source_url else ""
    html = (
        f"<p>{escape(student_name)}님, 안녕하세요.</p>"
        "<p>관심 공고로 저장하고 알림을 켜 둔 장학금의 마감이 다가왔어요.</p>"
        f"<p><strong>{escape(name)}</strong><br>{escape(label)}: {escape(when)} ({escape(days_text(days_left))})</p>"
        f'<p><a href="{escape(detail_url, quote=True)}">서비스에서 보기</a> · '
        f'<a href="{escape(chat_url, quote=True)}">AI에게 물어보기</a></p>'
        f"{source_html}"
        "<p>공고 원문에서 지원 조건과 제출 서류를 다시 확인해 주세요. 이 안내는 서비스에 저장된 공고 정보로 만든 것이라, "
        "공고가 수정되었을 수 있고 지원 가능 여부를 알려 주는 것은 아니에요.</p>"
        "<p>알림을 끄려면 서비스의 관심 공고 화면에서 이 장학금의 알림을 꺼 주세요.</p>"
    )
    return subject, text, html
