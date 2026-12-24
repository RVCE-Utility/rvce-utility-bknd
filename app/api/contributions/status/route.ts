import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/mongodb";
import {
  ContributionRef,
  LoadedContribution,
  creditContributor,
  loadContribution,
  sendDecisionEmail,
} from "@/lib/contributions";
import { readTree, updateGitHubFile } from "@/lib/github";
import { buildTree, getFileMetadata, moveFile } from "@/lib/google-drive";
import { listFolders, placeFiles, TREE_PATH, TreeNode } from "@/lib/library";

export const maxDuration = 60;

interface Body {
  items: (ContributionRef & { fileName?: string })[];
  status: "approved" | "rejected";
  folderId?: string;
  rejectionComment?: string;
  sendEmail?: boolean;
  adminComment?: string;
}

const fail = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

/**
 * Approve: move in Drive -> publish tree -> credit -> mark approved -> email.
 * The status is written last and every earlier step is repeatable, so a failed
 * approval stays in the queue and can simply be retried.
 */
export async function POST(request: NextRequest) {
  try {
    const body: Body = await request.json();
    const { items, status, folderId, rejectionComment } = body;

    if (!Array.isArray(items) || items.length === 0)
      return fail("No files selected", 400);
    if (status !== "approved" && status !== "rejected")
      return fail("Invalid status", 400);
    if (status === "approved" && !folderId)
      return fail("Choose a destination folder", 400);
    if (status === "rejected" && !rejectionComment?.trim())
      return fail("A rejection reason is required", 400);

    await connectDB();

    const names = new Map<string, string>();
    const files: { id: string; name: string }[] = [];
    for (const item of items) {
      const c = await loadContribution(item);
      if (!c) return fail("Contribution not found", 404);
      if (["approved", "rejected"].includes(c.record.status))
        return fail(`"${c.record.fileName}" was already ${c.record.status}`, 409);
      const name = (item.fileName ?? c.record.fileName).trim();
      if (!name) return fail("File name cannot be empty", 400);
      names.set(item.contributionId, name);
      files.push({ id: c.record.fileId, name });
    }

    if (status === "approved") await publish(files, folderId!);

    // Reload each one: items often share the same user document.
    const done: LoadedContribution[] = [];
    for (const item of items) {
      const c = await loadContribution(item);
      if (!c) return fail("Contribution not found", 404);
      c.record.status = status;
      if (status === "approved") {
        c.record.fileName = names.get(item.contributionId);
        await creditContributor(c);
      } else {
        c.record.rejectionComment = rejectionComment;
      }
      await c.save();
      done.push(c);
    }

    let emailFailed = false;
    if (body.sendEmail) {
      for (const email of new Set(done.map((c) => c.email))) {
        const mine = done.filter((c) => c.email === email);
        const result = await sendDecisionEmail(
          mine[0],
          mine.map((c) => c.record),
          status,
          [
            { label: "Reason", text: rejectionComment },
            { label: "Admin comment", text: body.adminComment },
          ],
        );
        if (!result.success) emailFailed = true;
      }
    }

    return NextResponse.json({ success: true, emailFailed });
  } catch (error) {
    console.error("Error updating contribution status:", error);
    return fail(
      error instanceof Error ? error.message : "Failed to update contribution",
      500,
    );
  }
}

/**
 * A folder created in Drive but not published yet: the unpublished subject
 * around it, and the published semester or elective group it goes in.
 */
async function unpublishedSubject(content: TreeNode[], folderId: string) {
  const published = new Map(listFolders(content).map((f) => [f.id, f.path]));
  let id = folderId;
  for (let depth = 0; depth < 3; depth++) {
    const parentId = (await getFileMetadata(id)).parents?.[0];
    if (!parentId) break;
    const path = published.get(parentId);
    if (path) {
      if (path.length < 2) break; // subjects only, not whole semesters
      const [node] = await buildTree([id]);
      const inside = node ? listFolders([node]) : [];
      if (!inside.some((f) => f.id === folderId)) break;
      if (inside.some((f) => published.has(f.id)))
        throw new Error("Folders were moved in Drive. Run Sync from Drive first");
      return { node, parentId };
    }
    id = parentId;
  }
  throw new Error("That folder is not in the published resources");
}

async function publish(files: { id: string; name: string }[], folderId: string) {
  let { content, sha } = await readTree();
  const isPublished = (id: string) =>
    listFolders(content).some((f) => f.id === id);
  const created = isPublished(folderId)
    ? null
    : await unpublishedSubject(content, folderId);

  const nodes: TreeNode[] = [];
  for (const f of files) nodes.push(await moveFile(f.id, folderId, f.name));

  for (let attempt = 1; ; attempt++) {
    // Checked on every attempt: another approval may have just published it.
    const base =
      created && !isPublished(created.node.id)
        ? placeFiles(content, created.parentId, [created.node])
        : content;
    const next = placeFiles(base, folderId, nodes);
    if (JSON.stringify(next) === JSON.stringify(content)) return;
    const path = listFolders(next).find((f) => f.id === folderId)!.path;
    try {
      await updateGitHubFile(
        TREE_PATH,
        next,
        `Add ${nodes.length} file(s) to ${path.join(" / ")}`,
        sha,
      );
      return;
    } catch (error) {
      // 409: someone else committed since we read the file
      if (attempt === 3 || !String(error).includes("error: 409")) throw error;
      ({ content, sha } = await readTree());
    }
  }
}
