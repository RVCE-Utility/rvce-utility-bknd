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
}

const isFolder = (n: TreeNode) => n.mimeType === FOLDER_MIME;

export function listFolders(
  nodes: TreeNode[],
  parent: string[] = [],
): FolderOption[] {
  return nodes.filter((n) => isFolder(n) && !n.link).flatMap((n) => {
    const path = [...parent, n.name];
    return [{ id: n.id, path }, ...listFolders(n.children, path)];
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
  const inSemester = (f: FolderOption) => {
    const name = f.path[1] || "";
    if (c.semester === "1") return /^c\b.*cycle/i.test(name);
    if (c.semester === "2") return /^p\b.*cycle/i.test(name);
    return name.startsWith(`${c.semester}-Sem`);
  };
  const inBranch = (f: FolderOption) =>
    f.path[1].toUpperCase().split("-").includes(c.branch.toUpperCase());

  // path = [year, semester, subject, ...]
  const semester = folders.filter((f) => f.path.length > 2 && inSemester(f));
  const own = semester.filter(inBranch);
  const scope = own.length ? own : semester;
  const last = (f: FolderOption) => f.path[f.path.length - 1];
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

  const prefix = subject.path.join("\0") + "\0";
  const children = folders.filter(
    (f) =>
      f.path.length === subject.path.length + 1 &&
      f.path.join("\0").startsWith(prefix),
  );
  const pattern = DOC_FOLDERS[c.docType];
  return (
    children.find((f) => norm(last(f)) === norm(c.docType)) ||
    (pattern && children.find((f) => pattern.test(last(f)))) ||
    subject
  );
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
