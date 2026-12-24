import { google, type drive_v3 } from "googleapis";
import { FOLDER_MIME, type TreeNode } from "@/lib/library";

const SHORTCUT_MIME = "application/vnd.google-apps.shortcut";
/** Custom property on elective group folders, visible in this app only. */
const CHOOSE = "chooseOne";

// Validate required environment variables
if (!process.env.GOOGLE_CLIENT_ID) {
  throw new Error("GOOGLE_CLIENT_ID is not set in environment variables");
}
if (!process.env.GOOGLE_CLIENT_SECRET) {
  throw new Error("GOOGLE_CLIENT_SECRET is not set in environment variables");
}
if (!process.env.GOOGLE_REFRESH_TOKEN) {
  throw new Error("GOOGLE_REFRESH_TOKEN is not set in environment variables");
}
if (!process.env.GOOGLE_ROOT_FOLDER_ID) {
  throw new Error("GOOGLE_ROOT_FOLDER_ID is not set in environment variables");
}

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const GOOGLE_REFRESH_TOKEN = process.env.GOOGLE_REFRESH_TOKEN;
const GOOGLE_ROOT_FOLDER_ID = process.env.GOOGLE_ROOT_FOLDER_ID;

const oauth2Client = new google.auth.OAuth2(
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
);
oauth2Client.setCredentials({ refresh_token: GOOGLE_REFRESH_TOKEN });

export const drive = google.drive({ version: "v3", auth: oauth2Client });

export async function listFiles(folderId: string = GOOGLE_ROOT_FOLDER_ID) {
  try {
    const response = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields:
        "files(id, name, mimeType, size, createdTime, modifiedTime, webViewLink, webContentLink, description, parents)",
      orderBy: "name",
    });

    return response.data.files || [];
  } catch (error) {
    console.error("Error listing files:", error);
    throw error;
  }
}

/**
 * Lists files and folders at the root level of Google Drive (My Drive)
 * @returns Array of files and folders at root level
 */
export async function listRootFiles() {
  try {
    const response = await drive.files.list({
      q: "'root' in parents and trashed = false",
      fields:
        "files(id, name, mimeType, size, createdTime, modifiedTime, webViewLink, webContentLink, description, parents)",
      orderBy: "name",
    });

    return response.data.files || [];
  } catch (error) {
    console.error("Error listing root files:", error);
    throw error;
  }
}

export async function deleteFile(fileId: string) {
  try {
    await drive.files.delete({
      fileId: fileId,
    });
    return { success: true };
  } catch (error) {
    console.error("Error deleting file:", error);
    throw error;
  }
}

export async function getFileMetadata(fileId: string) {
  try {
    const response = await drive.files.get({
      fileId: fileId,
      fields:
        "id, name, mimeType, size, createdTime, modifiedTime, webViewLink, webContentLink, description, parents",
    });

    return response.data;
  } catch (error) {
    console.error("Error getting file metadata:", error);
    throw error;
  }
}

export async function searchFiles(searchTerm: string) {
  try {
    // Try to fetch by ID first
    let fileById = null;
    try {
      fileById = await getFileMetadata(searchTerm);
    } catch (e) {
      // Ignore if not found or invalid
    }

    // Search by name
    const q = `(name contains '${searchTerm.replace(
      /'/g,
      "\\'",
    )}' and trashed = false)`;
    const response = await drive.files.list({
      q,
      fields:
        "files(id, name, mimeType, size, createdTime, modifiedTime, webViewLink, webContentLink, description, parents)",
      orderBy: "name",
    });

    let files = response.data.files || [];
    // If fileById is found and not already in the list, add it
    if (fileById && !files.some((f) => f.id === fileById.id)) {
      files = [fileById, ...files];
    }
    return files;
  } catch (error) {
    console.error("Error searching files:", error);
    throw error;
  }
}

/**
 * Normalizes webViewLink by replacing /view?usp=drivesdk with /preview
 * @param link - Original webViewLink from Google Drive
 * @returns Normalized link with /preview
 */
function normalizeWebViewLink(
  link: string | null | undefined,
): string | undefined {
  if (!link) return undefined;
  return link.replace(/\/view\?usp=drivesdk$/i, "/preview");
}

/**
 * Reads whole folder trees level by level, many folders per request.
 * Any failed request throws, so a partial tree is never returned.
 * Roots that were deleted or binned are left out.
 */
export async function buildTree(rootIds: string[]): Promise<TreeNode[]> {
  const roots: TreeNode[] = [];
  for (const id of rootIds) {
    try {
      const { data } = await drive.files.get({
        fileId: id,
        fields: "id, name, mimeType, trashed",
      });
      if (data.trashed) continue;
      roots.push({
        id: data.id!,
        name: data.name!,
        mimeType: data.mimeType!,
        children: [],
      });
    } catch (error: any) {
      if (Number(error?.code ?? error?.status) !== 404) throw error;
    }
  }

  let level = roots.filter((r) => r.mimeType === FOLDER_MIME);
  while (level.length) {
    const batches: TreeNode[][] = [];
    for (let i = 0; i < level.length; i += 40)
      batches.push(level.slice(i, i + 40));

    const next: TreeNode[] = [];
    for (const batch of batches) {
      const byId = new Map(batch.map((f) => [f.id, f]));
      const parents = batch.map((f) => `'${f.id}' in parents`).join(" or ");
      let pageToken: string | undefined;
      do {
        const { data }: { data: drive_v3.Schema$FileList } =
          await drive.files.list({
            q: `(${parents}) and trashed = false`,
            fields:
              "nextPageToken, files(id, name, mimeType, parents, webViewLink, webContentLink, properties, shortcutDetails)",
            orderBy: "name",
            pageSize: 1000,
            pageToken,
          });
        for (const f of data.files || []) {
          const item: TreeNode = {
            id: f.id!,
            name: f.name!,
            mimeType: f.mimeType!,
            children: [],
          };
          if (f.mimeType === FOLDER_MIME) {
            if (f.properties?.[CHOOSE] === "1") item.choose = true;
            next.push(item);
          } else if (
            f.mimeType === SHORTCUT_MIME &&
            f.shortcutDetails?.targetMimeType === FOLDER_MIME
          ) {
            // Published as a pointer; the site fills it from the target.
            item.mimeType = FOLDER_MIME;
            item.link = f.shortcutDetails.targetId!;
          } else {
            item.webViewLink = normalizeWebViewLink(f.webViewLink);
            item.webContentLink = f.webContentLink || undefined;
          }
          byId.get(f.parents?.[0] ?? "")?.children.push(item);
        }
        pageToken = data.nextPageToken || undefined;
      } while (pageToken);
    }
    level = next;
  }
  return roots;
}

/**
 * Moves a file into a folder and renames it. Safe to repeat.
 */
export async function moveFile(
  fileId: string,
  folderId: string,
  name: string,
): Promise<TreeNode> {
  const { data: current } = await drive.files.get({
    fileId,
    fields: "name, parents, trashed",
  });
  if (current.trashed) throw new Error(`"${current.name}" is in the Drive bin`);

  const parents = current.parents || [];
  const { data } = await drive.files.update({
    fileId,
    ...(parents.includes(folderId)
      ? {}
      : { addParents: folderId, removeParents: parents.join(",") }),
    requestBody: { name },
    fields: "id, name, mimeType, webViewLink, webContentLink",
  });

  return {
    id: data.id!,
    name: data.name!,
    mimeType: data.mimeType!,
    children: [],
    webViewLink: normalizeWebViewLink(data.webViewLink),
    webContentLink: data.webContentLink || undefined,
  };
}

export async function listSubfolders(parentId: string) {
  const { data } = await drive.files.list({
    q: `'${parentId}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`,
    fields: "files(id, name, properties)",
    orderBy: "name",
    pageSize: 1000,
  });
  return (data.files || []).map((f) => ({
    id: f.id!,
    name: f.name!,
    choose: f.properties?.[CHOOSE] === "1",
  }));
}

export async function createFolder(name: string, parentId: string) {
  const { data } = await drive.files.create({
    requestBody: { name, mimeType: FOLDER_MIME, parents: [parentId] },
    fields: "id",
  });
  return data.id!;
}

export async function setChooseOne(folderId: string, on: boolean) {
  await drive.files.update({
    fileId: folderId,
    // null deletes the property
    requestBody: { properties: { [CHOOSE]: on ? "1" : null } as any },
  });
}

export { GOOGLE_ROOT_FOLDER_ID };
