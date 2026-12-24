import { NextRequest, NextResponse } from "next/server";
import Request from "@/lib/models/requests";
import User from "@/lib/models/user";
import { denyUnlessOwner } from "@/lib/auth";
import connectDB from "@/lib/mongodb";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ reqId: string }> }
) {
  try {
    const { reqId } = await params;
    await connectDB();

    const request = await Request.findById(reqId);
    if (!request) {
      return NextResponse.json(
        { success: false, message: "Request not found" },
        { status: 404 }
      );
    }

    const denied = await denyUnlessOwner(req, request.user);
    if (denied) return denied;

    // Check if request can be deleted
    if (
      request.documents.some(
        (file: any) =>
          file.fileId != null ||
          file.status === "approved" ||
          file.status === "rejected"
      )
    ) {
      return NextResponse.json(
        { success: false, message: "Deleting not permitted" },
        { status: 403 }
      );
    }

    // Delete request and update user
    await Promise.all([
      Request.findByIdAndDelete(reqId),
      User.updateOne({ email: request.user }, { $pull: { requests: reqId } }),
    ]);

    return NextResponse.json(
      { success: true, message: "Request deleted successfully" },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error in DELETE request:", error);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  }
}
