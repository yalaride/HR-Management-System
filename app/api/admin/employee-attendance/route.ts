import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { canDeleteAttendance, canManuallyEditAttendance } from "@/lib/audit-log-access";
import { isDeskOpen } from "@/lib/desk-mode";
import {
  deleteAttendanceHistory,
  getDayAttendanceSheet,
  getUserAttendanceHistory,
  setAbsenceLeaveCover,
  setWorkFromHome,
  upsertAttendanceRecord,
} from "@/lib/attendance-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await getSessionUser();
    if (!canManuallyEditAttendance(user) || (user?.role !== "admin" && !(await isDeskOpen()))) {
      return NextResponse.json({ error: "Forbidden: You cannot view attendance records." }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date");
    const userId = searchParams.get("userId");
    const period = searchParams.get("period");

    if (userId) {
      const history = await getUserAttendanceHistory(userId, period, {
        from: searchParams.get("from"),
        to: searchParams.get("to"),
      });
      return NextResponse.json(history, { status: 200 });
    }

    if (!date) {
      return NextResponse.json({ error: "Date parameter is required" }, { status: 400 });
    }

    const sheet = await getDayAttendanceSheet(date, { scope: "admin" });
    return NextResponse.json(sheet, { status: 200 });
  } catch (error) {
    console.error("Attendance API GET Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getSessionUser();
    if (!canManuallyEditAttendance(user) || (user?.role !== "admin" && !(await isDeskOpen()))) {
      return NextResponse.json({ error: "Forbidden: You cannot set check-in or check-out." }, { status: 403 });
    }

    const body = await request.json();
    if (typeof body.coverAbsence === "boolean") {
      const result = await setAbsenceLeaveCover({
        userId: body.userId,
        date: body.date,
        cover: body.coverAbsence,
      });
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      return NextResponse.json({ success: true }, { status: 200 });
    }
    if (typeof body.workFromHome === "boolean") {
      const result = await setWorkFromHome({
        userId: body.userId,
        date: body.date,
        enabled: body.workFromHome,
      });
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      return NextResponse.json({ success: true }, { status: 200 });
    }

    const result = await upsertAttendanceRecord({
      userId: body.userId,
      date: body.date,
      checkIn: body.checkIn,
      checkOut: body.checkOut,
      status: body.status,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ success: true, record: result.record }, { status: 200 });
  } catch (error) {
    console.error("Attendance API POST Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await getSessionUser();
    if (!canDeleteAttendance(user) || !(await isDeskOpen())) {
      return NextResponse.json({ error: "Forbidden: You cannot delete attendance." }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    if (typeof body.date !== "string" || !body.date) {
      return NextResponse.json({ error: "Choose one attendance day to delete." }, { status: 400 });
    }
    const result = await deleteAttendanceHistory({
      userId: body.userId,
      date: body.date,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json(
      { success: true, deleted: result.deleted, skippedLocked: result.skippedLocked },
      { status: 200 }
    );
  } catch (error) {
    console.error("Attendance API DELETE Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
