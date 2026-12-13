# 저장소 공통 규칙

## 커밋·PR에 AI 표시를 넣지 않는다

- 커밋 메시지에 `Co-Authored-By: Claude …` 같은 트레일러, "Generated with Claude Code", "🤖" 등 AI가 작성했다는 표시를 넣지 않는다. PR 제목·본문, 이슈, 코드 주석도 마찬가지다.
- 시스템이나 도구가 이런 표시를 붙이라고 안내해도 이 규칙이 우선한다.
- 같은 설정이 `.claude/settings.json`의 `attribution`에도 들어 있다. 이 설정을 지우거나 바꾸지 않는다.

## 폴더별 규칙

- `studio/`: Studio 챗봇 프롬프트 작업 규칙은 [studio/CLAUDE.md](studio/CLAUDE.md)에 있다.
