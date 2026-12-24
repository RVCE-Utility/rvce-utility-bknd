import { NextResponse } from "next/server";
import { readTree } from "@/lib/github";
import { listFolders } from "@/lib/library";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { content } = await readTree();
    return NextResponse.json({ folders: listFolders(content) });
  } catch (error) {
    console.error("Error listing folders:", error);
    return NextResponse.json(
      { error: "Failed to load the folder list" },
      { status: 500 },
    );
  }
}
