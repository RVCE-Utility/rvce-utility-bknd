// Pure helpers for the published resource tree (folderHierarchy.json).
// No server imports: used by both API routes and the admin UI.

export const FOLDER_MIME = "application/vnd.google-apps.folder";
export const TREE_PATH = "folderHierarchy.json";

export interface TreeNode {
  id: string;
  name: string;
  mimeType: string;
  children: TreeNode[];
  webViewLink?: string;
  webContentLink?: string;
  choose?: true; // students pick one of the folders inside
  link?: string; // shortcut: id of the folder it points to
}

export interface FolderOption {
  id: string;
  path: string[];
  choose?: true;
}

const isFolder = (n: TreeNode) => n.mimeType === FOLDER_MIME;

export function listFolders(
  nodes: TreeNode[],
  parent: string[] = [],
): FolderOption[] {
  return nodes.filter((n) => isFolder(n) && !n.link).flatMap((n) => {
    const path = [...parent, n.name];
    return [{ id: n.id, path, choose: n.choose }, ...listFolders(n.children, path)];
  });
}

/** Returns a new tree with `files` in `folderId`, removed from anywhere else. */
export function placeFiles(
  nodes: TreeNode[],
  folderId: string,
  files: TreeNode[],
): TreeNode[] {
  const ids = new Set(files.map((f) => f.id));
  let found = false;
  const walk = (list: TreeNode[]): TreeNode[] =>
    list
      .filter((n) => !ids.has(n.id))
      .map((n) => {
        const children = walk(n.children);
        if (n.id !== folderId) return { ...n, children };
        found = true;
        return {
          ...n,
          children: [...children, ...files].sort((a, b) =>
            a.name.localeCompare(b.name),
          ),
        };
      });
  const next = walk(nodes);
  if (!found) throw new Error("Destination folder is not in the published tree");
  return next;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const DOC_FOLDERS: Record<string, RegExp> = {
  Notes: /notes/i,
  QP: /^\s*(qps?|question ?papers?|papers)\b/i,
  Lab: /\blab/i,
  Textbook: /text ?book/i,
};

/** Folders in a contribution's semester; `own` are those of its branch. */
export function semestersFor(
  folders: FolderOption[],
  c: { semester: string; branch: string },
) {
  const all = folders.filter((f) => {
    const name = f.path[1] || "";
    if (c.semester === "1") return /^c\b.*cycle/i.test(name);
    if (c.semester === "2") return /^p\b.*cycle/i.test(name);
    return name.startsWith(`${c.semester}-Sem`);
  });
  const cycle = c.semester === "1" || c.semester === "2";
  const own = all.filter(
    (f) =>
      f.path.length === 2 &&
      (cycle ||
        f.path[1].toUpperCase().split("-").includes(c.branch.toUpperCase())),
  );
  return { all, own };
}

const last = (f: FolderOption) => f.path[f.path.length - 1];

const childrenOf = (folders: FolderOption[], parent: FolderOption) => {
  const prefix = parent.path.join("\0") + "\0";
  return folders.filter(
    (f) =>
      f.path.length === parent.path.length + 1 &&
      f.path.join("\0").startsWith(prefix),
  );
};

/** The Notes/QP/Lab folder inside a subject, or the subject itself. */
export function docFolder(
  folders: FolderOption[],
  subject: FolderOption,
  docType: string,
): FolderOption {
  const children = childrenOf(folders, subject);
  const pattern = DOC_FOLDERS[docType];
  return (
    children.find((f) => norm(last(f)) === norm(docType)) ||
    (pattern && children.find((f) => pattern.test(last(f)))) ||
    subject
  );
}

const FILLER = new Set(
  "a an and for in of the to with basic engineering engineers fundamentals introduction principles".split(
    " ",
  ),
);
const words = (s: string) =>
  s
    .replace(/\(.*?\)/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !FILLER.has(w));

/** "dbms" fits "database management systems": same start, letters in order. */
const isShortFor = (short: string[], long: string[]) => {
  if (short.length !== 1 || long.length < 2) return false;
  const [acronym] = short;
  if (acronym.length < long.length || acronym.length > 6) return false;
  let at = 0;
  for (const ch of long.join("")) {
    if (ch === acronym[at]) at++;
    else if (at === 0) return false;
  }
  return at === acronym.length;
};

/** Subjects in the same semester that may be the one being created. */
export function similarSubjects(
  folders: FolderOption[],
  parent: FolderOption,
  name: string,
  code: string,
): FolderOption[] {
  const semester = folders.find(
    (f) =>
      f.path.length === 2 &&
      f.path[0] === parent.path[0] &&
      f.path[1] === parent.path[1],
  );
  if (!semester) return [];
  const mine = words(name);
  return childrenOf(folders, semester)
    .flatMap((f) => (f.choose ? childrenOf(folders, f) : [f]))
    .filter((f) => {
      const theirs = words(last(f));
      return (
        (norm(code).length >= 5 && norm(last(f)).includes(norm(code))) ||
        mine.join("") === theirs.join("") ||
        mine.some((w) => w.length >= 4 && theirs.includes(w)) ||
        isShortFor(mine, theirs) ||
        isShortFor(theirs, mine)
      );
    });
}

/** Best guess for where an upload belongs, or null when unsure. */
export function suggestFolder(
  folders: FolderOption[],
  c: {
    semester: string;
    branch: string;
    subject: string;
    subjectCode: string;
    docType: string;
  },
): FolderOption | null {
  // path = [year, semester, subject, ...]
  const { all, own } = semestersFor(folders, c);
  const semester = all.filter((f) => f.path.length > 2);
  const mine = semester.filter((f) => own.some((o) => o.path[1] === f.path[1]));
  const scope = mine.length ? mine : semester;
  const shallowest = (list: FolderOption[]) =>
    [...list].sort((a, b) => a.path.length - b.path.length)[0];

  const code = norm(c.subjectCode);
  const name = norm(c.subject);
  const hasCode = (f: FolderOption) => norm(last(f)).includes(code);
  const bareName = (f: FolderOption) => norm(last(f).replace(/\(.*?\)/g, ""));

  const named = scope.filter((f) => name && bareName(f) === name);
  const coded = (list: FolderOption[]) =>
    code.length >= 5 ? shallowest(list.filter(hasCode)) : undefined;

  const subject =
    coded(scope) ||
    // a same-named folder without its own code beats another branch's folder
    shallowest(named.filter((f) => !last(f).includes("("))) ||
    // electives are shared, e.g. ESC lives under C - Cycle only
    coded(folders.filter((f) => f.path.length > 2)) ||
    shallowest(named) ||
    (name.length >= 4 &&
      shallowest(
        scope.filter((f) => f.path.length === 3 && bareName(f).includes(name)),
      ));
  if (!subject) return null;

  return docFolder(folders, subject, c.docType);
}

export interface TreeChange {
  kind: "added" | "removed" | "moved" | "renamed" | "changed";
  folder: boolean;
  path: string;
  from?: string;
}

/** Compares two trees by Drive id, so a move is a move and not remove + add. */
export function diffTrees(before: TreeNode[], after: TreeNode[]): TreeChange[] {
  type Entry = { node: TreeNode; parent: string; path: string };
  const index = (nodes: TreeNode[]) => {
    const map = new Map<string, Entry>();
    const walk = (list: TreeNode[], parent: string, prefix: string) => {
      for (const node of list) {
        const path = prefix + node.name;
        map.set(node.id, { node, parent, path });
        walk(node.children, node.id, `${path} / `);
      }
    };
    walk(nodes, "", "");
    return map;
  };
  const old = index(before);
  const now = index(after);
  const changes: TreeChange[] = [];
  for (const [id, a] of now) {
    const b = old.get(id);
    const base = { folder: isFolder(a.node), path: a.path };
    if (!b) changes.push({ kind: "added", ...base });
    else if (b.parent !== a.parent)
      changes.push({ kind: "moved", ...base, from: b.path });
    else if (b.node.name !== a.node.name)
      changes.push({ kind: "renamed", ...base, from: b.path });
    // elective setting or shortcut target
    if (b && (b.node.choose !== a.node.choose || b.node.link !== a.node.link))
      changes.push({ kind: "changed", ...base });
  }
  for (const [id, b] of old)
    if (!now.has(id))
      changes.push({ kind: "removed", folder: isFolder(b.node), path: b.path });
  return changes;
}

/** Ids of pending uploads the same student already sent, by name and subject. */
export function repeatedUploads(contributions: any[]): Set<string> {
  const seen = new Set<string>();
  const repeats = new Set<string>();
  const time = (c: any) => new Date(c.uploadedAt || c.contributedAt || 0).getTime();
  // approved first, so a pending copy of a published file counts as the repeat
  const order = contributions
    .filter((c) => c.status !== "rejected")
    .sort(
      (a, b) =>
        Number(b.status === "approved") - Number(a.status === "approved") ||
        time(a) - time(b),
    );
  for (const c of order) {
    // subjects without a code are all sent as "NA"
    const subject = c.subjectCode === "NA" ? c.subject : c.subjectCode;
    const key = [c.contributorEmail, subject, c.docType, c.fileName]
      .map((v) => String(v).trim().toLowerCase())
      .join("\0");
    if (seen.has(key) && c.status !== "approved") repeats.add(c._id);
    seen.add(key);
  }
  return repeats;
}
