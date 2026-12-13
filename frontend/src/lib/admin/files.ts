export const FILE_ACCEPT = ".pdf,.png,.jpg,.jpeg,.hwp,.hwpx,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.zip";
export const FILE_HINT = "PDF·이미지·한글·워드·엑셀·파워포인트·텍스트·CSV·ZIP, 파일당 10MB, 공고당 10개까지";
export const FILE_ACCEPT_EXPERIENCES = ".xlsx,.xls,.csv,.tsv,.md,.txt,.docx,.pdf,.hwp,.hwpx";
export const NOTICE_ACCEPT = ".pdf,.png,.jpg,.jpeg,.hwp,.hwpx";
export const NOTICE_HINT = "PDF·이미지, 파일당 10MB";
export const MAX_FILES = 10;
export const MAX_BYTES = 10 * 1024 * 1024;

export function fileProblem(file: File, accept = FILE_ACCEPT, maxBytes = MAX_BYTES): string | null {
  const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (!accept.split(",").includes(ext)) return `${file.name}: 올릴 수 없는 형식이에요.`;
  if (file.size > maxBytes) return `${file.name}: ${formatSize(maxBytes).replace(".0", "")}보다 커요.`;
  return file.size === 0 ? `${file.name}: 빈 파일이에요.` : null;
}

export function formatSize(bytes: number | null | undefined): string {
  if (!bytes) return "";
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))}KB` : `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}
