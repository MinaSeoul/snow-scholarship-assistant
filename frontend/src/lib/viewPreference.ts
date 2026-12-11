export type ViewMode = "list" | "calendar";
export type ViewGroup = "scholarships" | "saved" | "timing" | "admin";

const storageKey = (group: ViewGroup) => `ssa.view.${group}`;

export function readViewMode(group: ViewGroup): ViewMode {
  try {
    return localStorage.getItem(storageKey(group)) === "calendar" ? "calendar" : "list";
  } catch {
    return "list";
  }
}

export function saveViewMode(group: ViewGroup, mode: ViewMode) {
  try {
    localStorage.setItem(storageKey(group), mode);
  } catch {
    return;
  }
}

const HREFS: Record<ViewGroup, Record<ViewMode, string>> = {
  scholarships: { list: "/scholarships", calendar: "/calendar" },
  saved: { list: "/saved", calendar: "/calendar?scope=saved" },
  timing: { list: "/timing", calendar: "/timing?view=calendar" },
  admin: { list: "/admin/preview", calendar: "/admin/preview/calendar" },
};

export function viewHref(group: ViewGroup, mode: ViewMode = readViewMode(group)): string {
  return HREFS[group][mode];
}
