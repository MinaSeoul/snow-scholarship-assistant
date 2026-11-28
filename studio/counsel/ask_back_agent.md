# 상담 챗봇 · 빠진 정보 되묻기 (사용 안 함)

> 담당: ③ SNOWCHAT

v1부터 되묻기는 판정 설명 Agent([explain_agent.md](explain_agent.md))가 함께 맡는다. 되묻기는 판정 설명과 같은 맥락 블록([되물을 정보])을 쓰고, 학생이 값을 답한 다음 턴에도 같은 Agent가 조건부로 답해야 해서 나누지 않았다. 분류 노드는 학생이 값만 답한 메시지를 「자격·판정」으로 보낸다([classify.md](classify.md) 분류 지침 2번).
