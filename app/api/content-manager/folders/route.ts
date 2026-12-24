import { NextRequest, NextResponse } from "next/server";
import { readTree } from "@/lib/github";
import {
  createFolder,
  listSubfolders,
  setChooseOne,
} from "@/lib/google-drive";
import { listFolders } from "@/lib/library";

const SUBJECT_FOLDERS = ["Notes", "QP", "Lab"];

const fail = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

const serverError = (error: unknown) => {
  console.error("Error managing folders:", error);
  return fail(error instanceof Error ? error.message : "Drive request failed", 500);
};

/** Only folders already on the site can be listed or added to. */
async function publishedFolder(id: string | null | undefined) {
  if (!id) return undefined;
  const { content } = await readTree();
  return listFolders(content).find((f) => f.id === id);
}

export async function GET(request: NextRequest) {
  try {
    const parent = await publishedFolder(
      request.nextUrl.searchParams.get("parentId"),
    );
    if (!parent) return fail("Folder is not published", 404);
    return NextResponse.json({ folders: await listSubfolders(parent.id) });
  } catch (error) {
    return serverError(error);
  }
}

/** Adds a semester to a year, or a subject to a semester or elective group. */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const name = String(body.name ?? "").trim();
    if (!name || name.length > 100) return fail("Enter a name", 400);
    // The site uses "/" to separate folders in links.
    if (name.includes("/")) return fail('Names can\'t contain "/"', 400);

    const parent = await publishedFolder(body.parentId);
    if (!parent) return fail("Folder is not published", 404);

    const existing = await listSubfolders(parent.id);
    const same = existing.find(
      (f) => f.name.trim().toLowerCase() === name.toLowerCase(),
    );
    if (same)
      return NextResponse.json(
        {
          error: `"${name}" already exists there`,
          existing: { ...same, children: await listSubfolders(same.id) },
        },
        { status: 409 },
      );

    const id = await createFolder(name, parent.id);
    const children: { id: string; name: string }[] = [];
    let warning: string | undefined;
    if (parent.path.length > 1) {
      try {
        for (const sub of SUBJECT_FOLDERS)
          children.push({ id: await createFolder(sub, id), name: sub });
      } catch (error) {
        console.error("Error creating subfolders:", error);
        warning = "Created, but some of its subfolders are missing";
      }
    }
    return NextResponse.json({ id, name, children, warning });
  } catch (error) {
    return serverError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { parentId, folderId, choose } = await request.json();
    const parent = await publishedFolder(parentId);
    if (!parent) return fail("Folder is not published", 404);
    if (!(await listSubfolders(parent.id)).some((f) => f.id === folderId))
      return fail("Folder not found", 404);
    await setChooseOne(folderId, choose === true);
    return NextResponse.json({ success: true });
  } catch (error) {
    return serverError(error);
  }
}
