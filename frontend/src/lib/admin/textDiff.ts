export interface DiffHunk {
  before: string[];
  after: string[];
}

function lines(text: string): string[] {
  return text.split("\n").map((line) => line.trim()).filter(Boolean);
}

export function changedParts(before: string, after: string): DiffHunk[] {
  const a = lines(before);
  const b = lines(after);
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  const hunks: DiffHunk[] = [];
  let open: DiffHunk | null = null;
  const current = () => {
    if (!open) hunks.push((open = { before: [], after: [] }));
    return open;
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      open = null;
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && common[i + 1][j] >= common[i][j + 1])) {
      current().before.push(a[i++]);
    } else {
      current().after.push(b[j++]);
    }
  }
  return hunks;
}
