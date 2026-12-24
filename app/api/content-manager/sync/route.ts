import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { readTree, updateGitHubFile } from "@/lib/github";
import { buildTree, GOOGLE_ROOT_FOLDER_ID } from "@/lib/google-drive";
import { diffTrees, TREE_PATH, TreeChange } from "@/lib/library";

export const maxDuration = 60;

const LARGE_REMOVAL = 20;
const SHOWN = 300;

interface Body {
  addRoots?: string[]; // new top-level folders, e.g. "4 Year"
  publish?: string; // token of the preview being published
  confirmRemovals?: boolean;
}

/**
 * Without `publish`: compare Drive with the live site and return the changes.
 * With it: compare again and commit only if the changes are the ones reviewed.
 */
export async function POST(request: NextRequest) {
  try {
    const { addRoots = [], publish, confirmRemovals }: Body =
      await request.json();
    if (addRoots.includes(GOOGLE_ROOT_FOLDER_ID!))
      return NextResponse.json(
        { error: "The uploads folder holds unreviewed files and can't be published" },
        { status: 400 },
      );

    const { content, sha } = await readTree();
    const roots = [...new Set([...content.map((n) => n.id), ...addRoots])];
    const tree = await buildTree(roots);
    if (tree.length === 0) throw new Error("Drive returned no folders");

    const changes = diffTrees(content, tree);
    const count = (kind: TreeChange["kind"]) =>
      changes.filter((c) => c.kind === kind).length;
    const counts = {
      added: count("added"),
      removed: count("removed"),
      moved: count("moved"),
      renamed: count("renamed"),
      changed: count("changed"),
    };
    const token = createHash("sha256")
      .update(sha + JSON.stringify(changes))
      .digest("hex");
    const preview = {
      token,
      counts,
      changes: changes.slice(0, SHOWN),
      total: changes.length,
      largeRemoval: counts.removed > LARGE_REMOVAL,
    };

    if (!publish) return NextResponse.json(preview);

    if (publish !== token)
      return NextResponse.json(
        { ...preview, error: "Drive or the site changed since you checked. Review the new list." },
        { status: 409 },
      );
    if (preview.largeRemoval && !confirmRemovals)
      return NextResponse.json(
        { error: "Confirm the removals before publishing" },
        { status: 400 },
      );
    if (changes.length)
      await updateGitHubFile(
        TREE_PATH,
        tree,
        `Sync from Drive: ${counts.added} added, ${counts.removed} removed, ${counts.moved} moved, ${counts.renamed} renamed, ${counts.changed} changed`,
        sha,
      );
    return NextResponse.json({ success: true, counts });
  } catch (error) {
    console.error("Error syncing from Drive:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Sync failed" },
      { status: 500 },
    );
  }
}
