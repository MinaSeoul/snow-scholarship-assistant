import { Search, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { cn } from "@/lib/utils";

interface SearchBoxProps {
  /** 지금 적용된 검색어 (보통 주소의 ?q=) */
  value: string;
  /** 앞뒤 공백을 지운 검색어. 빈 문자열이면 검색 해제 */
  onSearch: (query: string) => void;
  placeholder?: string;
  label?: string;
  className?: string;
  /** 입력이 멈춘 뒤 검색할 때까지 기다리는 시간(ms). Enter를 누르면 바로 검색한다 */
  delay?: number;
}

/**
 * 공고 검색창 (학생 목록·관리자 대기열 공통). 서버 검색(?q=)과 함께 쓴다. 비교 규칙(공고명·기관명 부분 일치,
 * 띄어쓰기·대소문자 무시, (재) = 재단, 교내 공고는 학교 이름으로도 찾음)은 서버(services/listing.py)가 정한다.
 * 입력이 멈추면 delay 뒤에 검색하고, 지우기 버튼·Esc로 검색어를 비운다.
 */
export function SearchBox({ value, onSearch, placeholder = "공고명 검색", label = "공고 검색", className, delay = 300 }: SearchBoxProps) {
  const [text, setText] = useState(value);
  const latest = useRef(onSearch);
  latest.current = onSearch;

  // 주소가 바뀌면(필터 초기화, 뒤로 가기) 입력칸도 맞춘다. 같은 검색어면 입력 중인 띄어쓰기는 그대로 둔다
  useEffect(() => setText((current) => (current.trim() === value.trim() ? current : value)), [value]);

  useEffect(() => {
    if (text.trim() === value.trim()) return;
    const timer = window.setTimeout(() => latest.current(text.trim()), delay);
    return () => window.clearTimeout(timer);
  }, [text, value, delay]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (text.trim() !== value.trim()) onSearch(text.trim());
  }

  function clear() {
    setText("");
    if (value.trim()) onSearch("");
  }

  return (
    <form role="search" onSubmit={submit} className={cn("flex h-9 w-full items-center gap-2 rounded-full border bg-white px-3 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand-soft sm:w-72", className)}>
      <Search aria-hidden className="h-4 w-4 shrink-0 text-slate-400" />
      <input
        type="search"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Escape" && text) { event.preventDefault(); clear(); } }}
        placeholder={placeholder}
        aria-label={label}
        maxLength={100}
        className="w-full bg-transparent text-sm outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {text && (
        <button type="button" onClick={clear} aria-label="검색어 지우기" className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-purple-100 hover:text-slate-600">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </form>
  );
}
