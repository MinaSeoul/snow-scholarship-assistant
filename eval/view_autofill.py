import csv
import html
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GOLD = ROOT / "eval" / "gold" / "autofill"

SECTIONS = [
    ("공고 내용", [("name", "공고명"), ("notice_text", "공고 본문")]),
    ("기본 정보", [("source", "구분(교내·교외)"), ("category", "유형"), ("organization", "기관"), ("quota", "선발 규모"), ("amount", "지원 금액"), ("recommendation", "추천서 필요"), ("recommendation_from", "추천인"), ("source_url", "공고 원문 링크")]),
    ("일정", [("recruit_start", "모집 시작"), ("announce_at", "발표일"), ("deadline_school", "교내 마감"), ("deadline_foundation", "재단 마감"), ("rolling", "연중 수시 모집")]),
    ("제출처·문의처", [("method", "제출 방법"), ("submit_url", "제출처 링크"), ("contact_email", "문의 이메일"), ("contact_phone", "문의 전화")]),
    ("자격 조건", None),
    ("제출 서류", None),
    ("받은 뒤 지킬 것", None),
    ("기타 확인 사항", [("submit_address", "제출처 주소")]),
]
CODES = {
    "internal": "교내", "external": "교외", "online": "온라인", "email": "이메일", "visit": "방문", "foundation_site": "재단 사이트",
    "yes": "필요", "no": "필요 없음",
}
GOOD = {"맞음", "종류 다름", "다른 줄에 있음", "정답 밖 맞음"}
COVERED = ["맞음", "종류 다름", "다른 줄에 있음"]
AI_OK = ["맞음", "종류 다름", "정답 밖 맞음", "놓침"]

STYLE = """
body{margin:0;font-family:-apple-system,"Apple SD Gothic Neo",sans-serif;color:#1e293b;background:#f8fafc;font-size:14px}
.wrap{display:flex;height:100vh}
nav{width:300px;overflow:auto;border-right:1px solid #e2e8f0;background:#fff}
nav .top{padding:14px;border-bottom:1px solid #e2e8f0}
nav .top pre{font-size:12px;white-space:pre-wrap;margin:8px 0 0}
nav a{display:flex;justify-content:space-between;gap:8px;padding:9px 14px;color:inherit;text-decoration:none;border-bottom:1px solid #f1f5f9}
nav a:hover,nav a.on{background:#eef2ff}
nav a .bad{color:#b91c1c;font-weight:600;white-space:nowrap}
nav a .ok{color:#15803d;white-space:nowrap}
main{flex:1;overflow:auto;padding:20px 28px}
h1{font-size:18px;margin:0 0 4px}
.meta{color:#64748b;font-size:12px;margin-bottom:14px}
section{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:14px}
section h2{font-size:15px;margin:0 0 10px}
.box{display:grid;grid-template-columns:130px 1fr 1fr 110px;gap:10px;padding:8px 0;border-top:1px solid #f1f5f9;align-items:start}
.box:first-of-type{border-top:0}
.head{font-size:11px;color:#94a3b8;font-weight:600}
.label{font-weight:600}
.val{white-space:pre-wrap;word-break:break-all}
.empty{color:#94a3b8}
.badge{display:inline-block;border-radius:999px;padding:2px 8px;font-size:12px;font-weight:600}
.g{background:#dcfce7;color:#166534}.b{background:#fee2e2;color:#991b1b}.n{background:#f1f5f9;color:#64748b}
.memo{color:#64748b;font-size:12px;margin-top:4px}
.code{color:#94a3b8;font-size:11px;margin-top:2px}
pre.body{white-space:pre-wrap;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;max-height:420px;overflow:auto;font-family:inherit}
label.only{display:block;margin-top:10px;font-size:13px}
body.only-bad .box.okrow{display:none}
.notes li{margin:2px 0}
table.sum{border-collapse:collapse;width:100%;font-size:13px}
table.sum th,table.sum td{border-top:1px solid #f1f5f9;padding:7px 8px;text-align:left;vertical-align:top}
table.sum th{color:#94a3b8;font-size:11px}
.pct{font-weight:700}
.score{font-size:12px;color:#64748b;font-weight:400;margin-left:8px}
a.jump{color:#4338ca;cursor:pointer;margin-right:8px;text-decoration:none}
nav a.all{font-weight:700}
"""

SCRIPT = """
const data = JSON.parse(document.getElementById('data').textContent);
const esc = s => (s ?? '').toString().replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const val = s => s === null ? '<div></div>' : s ? `<div class="val">${esc(s)}</div>` : '<div class="val empty">빈칸</div>';
const badge = (v, code) => {
  if (!v) return '<span class="badge n">비교 안 함</span>';
  const cls = data.good.includes(v) ? 'g' : 'b';
  const extra = code && code !== v ? `<div class="code">코드 판정: ${esc(code)}</div>` : '';
  return `<span class="badge ${cls}">${esc(v)}</span>${extra}`;
};
const row = (label, ai, gold, r) => {
  const ok = !r || data.good.includes(r['최종 판정']);
  const memo = r && r['검토 메모'] ? `<div class="memo">${esc(r['검토 메모'])}</div>` : '';
  return `<div class="box ${ok ? 'okrow' : ''}"><div class="label">${esc(label)}</div>${val(ai)}${val(gold)}<div>${badge(r && r['최종 판정'], r && r['판정'])}${memo}</div></div>`;
};
const pct = (a, b) => b ? `${(a / b * 100).toFixed(1)}%` : '-';
const bodyOk = n => n.rows.filter(r => r['구분'] === '공고 본문').every(r => r['판정'] === '맞음');
function listScore(rs) {
  const gold = rs.filter(r => r['정답'] !== ''), ai = rs.filter(r => r['AI 값'] !== '');
  const found = gold.filter(r => data.covered.includes(r['최종 판정'])).length, ok = ai.filter(r => data.ai_ok.includes(r['최종 판정'])).length;
  const rc = gold.length ? found / gold.length : 0, pr = ai.length ? ok / ai.length : 0;
  return {found, gold: gold.length, ok, ai: ai.length, f1: rc + pr ? 2 * rc * pr / (rc + pr) : 0};
}
function boxScore(title, boxes, notices) {
  if (!boxes) {
    const s = listScore(notices.flatMap(n => n.rows.filter(r => r['구분'] === title)));
    return {text: `찾음 ${s.found}/${s.gold} · 맞게 넣음 ${s.ok}/${s.ai} · F1 ${(s.f1 * 100).toFixed(1)}%`, s};
  }
  let good = 0, all = 0;
  for (const [key, label] of boxes) for (const n of notices) {
    if (key === 'notice_text') { all++; good += bodyOk(n) ? 1 : 0; continue; }
    const r = n.rows.find(x => x['구분'] === '단일 항목' && x['항목'] === label);
    if (r) { all++; good += r['최종 판정'] === '맞음' ? 1 : 0; }
  }
  return {text: `${good}/${all} 맞음 (${pct(good, all)})`, good, all};
}
function overview() {
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.id === 'all'));
  const ns = data.notices;
  let out = `<h1>전체 요약</h1><div class="meta">공고 ${ns.length}건 · 다시 판정 반영 · 단일 칸은 정답이나 AI 값 중 하나라도 있는 공고만 셈 · 공고 이름을 누르면 그 공고로 가요</div>`;
  out += '<section><h2>등록 화면 박스별</h2><table class="sum"><tr><th>박스</th><th>점수</th></tr>';
  for (const [title, boxes] of data.sections) out += `<tr><td class="label">${esc(title)}</td><td class="pct">${esc(boxScore(title, boxes, ns).text)}</td></tr>`;
  out += '</table></section>';
  for (const [title, boxes] of data.sections) {
    out += `<section><h2>${esc(title)}<span class="score">${esc(boxScore(title, boxes, ns).text)}</span></h2><table class="sum"><tr><th>칸</th><th>맞음</th><th>틀리거나 빠진 공고</th></tr>`;
    if (boxes) {
      for (const [key, label] of boxes) {
        let good = 0, all = 0; const bad = [];
        for (const n of ns) {
          if (key === 'notice_text') { all++; if (bodyOk(n)) good++; else bad.push([n, '본문 점검 실패']); continue; }
          const r = n.rows.find(x => x['구분'] === '단일 항목' && x['항목'] === label);
          if (!r) continue;
          all++;
          if (r['최종 판정'] === '맞음') good++; else bad.push([n, `${r['최종 판정']}: ${r['AI 값'] || '빈칸'}`]);
        }
        out += `<tr><td class="label">${esc(label)}</td><td>${good}/${all}</td><td>${bad.map(([n, why]) => `<a class="jump" data-go="${n.id}">${esc(n.gold_name.slice(0, 18))}</a><span class="memo">${esc(why)}</span><br>`).join('') || ''}</td></tr>`;
      }
    } else {
      const bad = ns.map(n => [n, n.rows.filter(r => r['구분'] === title && !data.good.includes(r['최종 판정']))]).filter(([, rs]) => rs.length);
      out += `<tr><td class="label">항목</td><td>${esc(boxScore(title, boxes, ns).text)}</td><td>${bad.map(([n, rs]) => `<a class="jump" data-go="${n.id}">${esc(n.gold_name.slice(0, 18))}</a><span class="memo">${rs.map(r => `${r['최종 판정']}: ${(r['정답'] || r['AI 값']).slice(0, 40)}`).map(esc).join(' / ')}</span><br>`).join('')}</td></tr>`;
    }
    out += '</table></section>';
  }
  document.querySelector('main').innerHTML = out;
  document.querySelectorAll('a.jump').forEach(a => a.addEventListener('click', () => show(a.dataset.go)));
  location.hash = 'all';
}
const header = '<div class="box"><div class="head">칸</div><div class="head">자동 채우기 결과</div><div class="head">정답</div><div class="head">판정</div></div>';
function show(id) {
  const n = data.notices.find(x => x.id === id);
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.id === id));
  let out = `<h1>${esc(n.gold_name)}</h1><div class="meta">${esc(id)} · 고른 장학금: ${esc(n.picked || '없음')} · ${n.seconds ?? '-'}초 · 문제 ${n.bad}칸</div>`;
  if (n.error) out += `<section><h2>오류</h2>${val(n.error)}</section>`;
  for (const [title, boxes] of data.sections) {
    out += `<section><h2>${esc(title)}<span class="score">${esc(boxScore(title, boxes, [n]).text)}</span></h2>${header}`;
    if (boxes) {
      for (const [key, label] of boxes) {
        if (key === 'notice_text') {
          const checks = n.rows.filter(r => r['구분'] === '공고 본문');
          out += `<div class="box okrow"><div class="label">${esc(label)}</div><div style="grid-column:span 3"><pre class="body">${esc(n.fields.notice_text || '빈칸')}</pre></div></div>`;
          for (const r of checks) out += row('본문 점검', r['항목'] + (r['AI 값'] ? ` (${r['AI 값']})` : ''), null, r);
          continue;
        }
        const r = n.rows.find(x => x['구분'] === '단일 항목' && x['항목'] === label);
        out += row(label, r ? r['AI 값'] : n.fields[key], r ? r['정답'] : '', r);
      }
      if (title === '기타 확인 사항' && n.extra.length) {
        out += `<div class="box okrow"><div class="label">추가 안내</div><div style="grid-column:span 3"><ul class="notes">${n.extra.map(e => `<li>[${esc(e.kind)}] ${esc(e.text)}</li>`).join('')}</ul></div></div>`;
      }
    } else {
      const rs = n.rows.filter(r => r['구분'] === title);
      if (!rs.length) out += '<div class="box okrow"><div class="label"></div><div class="val empty">빈칸</div><div class="val empty">빈칸</div><div></div></div>';
      for (const r of rs) out += row('', r['AI 값'], r['정답'], r);
    }
    out += '</section>';
  }
  if (n.notes.length) out += `<section><h2>관리자에게 뜬 알림</h2><ul class="notes">${n.notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></section>`;
  document.querySelector('main').innerHTML = out;
  location.hash = id;
}
document.getElementById('only').addEventListener('change', e => document.body.classList.toggle('only-bad', e.target.checked));
document.querySelectorAll('nav a').forEach(a => a.addEventListener('click', e => { e.preventDefault(); a.dataset.id === 'all' ? overview() : show(a.dataset.id); }));
const start = location.hash.slice(1);
data.notices.some(n => n.id === start) ? show(start) : overview();
"""


def shown(key, value):
    return CODES.get(value, value) if key in ("source", "method", "recommendation") else value


def main():
    run = Path(sys.argv[1])
    rows = list(csv.DictReader(open(run / "채점.csv", encoding="utf-8-sig")))
    for r in rows:
        r.setdefault("최종 판정", r["판정"])
        r.setdefault("검토 메모", "")
        if r["항목"] in ("구분(교내·교외)", "제출 방법", "추천서 필요"):
            r["AI 값"], r["정답"] = CODES.get(r["AI 값"], r["AI 값"]), CODES.get(r["정답"], r["정답"])
    notices = []
    for path in sorted(GOLD.glob("*.json")):
        gold = json.loads(path.read_text(encoding="utf-8"))
        rec_path = run / f"{gold['id']}.json"
        if not rec_path.exists():
            continue
        rec = json.loads(rec_path.read_text(encoding="utf-8"))
        result = rec.get("result") or {}
        mine = [r for r in rows if r.get("공고 ID") == gold["id"]]
        notices.append({
            "id": gold["id"], "gold_name": gold["name"], "picked": rec.get("picked", ""), "seconds": rec.get("seconds"), "error": rec.get("error", ""),
            "fields": {**{k: shown(k, v) for k, v in (result.get("fields") or {}).items()}, "rolling": "예" if result.get("rolling") else ""},
            "extra": result.get("extra_notes") or [], "notes": result.get("notes") or [], "rows": mine,
            "bad": sum(r["최종 판정"] not in GOOD for r in mine),
        })
    summary = (run / "요약.txt").read_text(encoding="utf-8") if (run / "요약.txt").exists() else ""
    data = {"sections": SECTIONS, "notices": notices, "good": sorted(GOOD), "covered": COVERED, "ai_ok": AI_OK}
    links = '<a href="#all" data-id="all" class="all"><span>전체 요약</span><span></span></a>' + "".join(
        f'<a href="#{n["id"]}" data-id="{n["id"]}"><span>{html.escape(n["id"])}<br><small>{html.escape(n["gold_name"][:40])}</small></span>'
        f'<span class="{"bad" if n["bad"] else "ok"}">{"문제 " + str(n["bad"]) if n["bad"] else "모두 맞음"}</span></a>'
        for n in notices
    )
    page = f"""<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>자동 채우기 결과 {html.escape(run.name)}</title><style>{STYLE}</style></head>
<body><div class="wrap"><nav><div class="top"><b>자동 채우기 결과</b> · {html.escape(run.name)}<pre>{html.escape(summary)}</pre>
<label class="only"><input type="checkbox" id="only"> 문제 있는 칸만 보기</label></div>{links}</nav><main></main></div>
<script id="data" type="application/json">{json.dumps(data, ensure_ascii=False).replace("</", "<\\/")}</script><script>{SCRIPT}</script></body></html>"""
    out = run / "보기.html"
    out.write_text(page, encoding="utf-8")
    print(out)


if __name__ == "__main__":
    main()
