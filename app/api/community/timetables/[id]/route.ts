import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/mongodb";
import {
  CommunityTimeTable,
  CommunityTimeTableVote,
} from "@/lib/models/communityTimetable";
import User from "@/lib/models/user";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await connectDB();
    const { id } = await params;

    const doc: any = await CommunityTimeTable.findOne({
      _id: id,
      status: "published",
    }).lean();

    if (!doc) {
      return NextResponse.json(
        { success: false, message: "Timetable not found" },
        { status: 404 },
      );
    }

    // Older rows were published without dates; show the publisher's current ones.
    if (!doc.courseStart || !doc.courseEnd) {
      const publisher: any = await User.findOne({
        email: doc.publishedByEmail,
      })
        .select("courseStart courseEnd")
        .lean();
      doc.courseStart = doc.courseStart || publisher?.courseStart || null;
      doc.courseEnd = doc.courseEnd || publisher?.courseEnd || null;
    }

    const userEmail = new URL(req.url).searchParams.get("userEmail");
    let myVote = 0;

    if (userEmail) {
      const vote: any = await CommunityTimeTableVote.findOne({
        timetableId: id,
        userEmail,
      }).lean();
      myVote = vote?.vote ?? 0;
    }

    return NextResponse.json({
      success: true,
      data: {
        ...doc,
        myVote,
      },
    });
  } catch (error) {
    console.error("Error fetching community timetable detail:", error);
    return NextResponse.json(
      {
        success: false,
        message: "Failed to fetch timetable",
      },
      { status: 500 },
    );
  }
}
