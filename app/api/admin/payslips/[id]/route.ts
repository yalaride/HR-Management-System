import { NextResponse } from "next/server";
import connectDB from "@/lib/mongodb";
import CompanyDetails from "@/modals/CompanyDetails";
import { Payslip } from "@/modals/Payslip";
import { Employee } from "@/modals/Employee";
import { getSessionUser } from "@/lib/auth";
import { isDeskUser } from "@/lib/desk-mode";
import { payslipBranding } from "@/lib/payslip-branding";

// Returns fresh payslip + company details for PDF generation.

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await connectDB();

    const { id } = await params;

    // Lean payslip doc; only employeeId is inspected directly, the rest is returned as-is
    interface LeanPayslip extends Record<string, unknown> {
      employeeId?: { _id?: { toString(): string } } | null;
    }
    const payslip = (await Payslip.findById(id)
      .populate("employeeId", "name jobTitle profilePhotoUrl")
      .lean()) as unknown as LeanPayslip | null;

    if (!payslip) {
      return NextResponse.json(
        { error: "Payslip record not found" },
        { status: 404 }
      );
    }

    // Ownership check: employees may only fetch their own payslips
    if (!(sessionUser.role === "admin" || (await isDeskUser(sessionUser)))) {
      const ownEmployee = (await Employee.findOne({ userId: sessionUser.id })
        .select("_id")
        .lean()) as { _id: { toString(): string } } | null;
      const ownEmployeeId = ownEmployee?._id?.toString() || "";
      const payslipEmployeeId =
        payslip.employeeId?._id?.toString() || payslip.employeeId?.toString() || "";
      if (!ownEmployeeId || payslipEmployeeId !== ownEmployeeId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    const companyDetails = payslipBranding(await CompanyDetails.findOne().lean());

    return NextResponse.json({ payslip, companyDetails }, { status: 200 });
  } catch (error) {
    console.error("Failed to fetch payslip by id:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 }
    );
  }
}

// DELETE: permanently remove a payslip record (admin only) — used to clean up
// duplicate generations for the same employee/period.
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || !(sessionUser.role === "admin" || (await isDeskUser(sessionUser)))) {
      return NextResponse.json({ error: "Forbidden: Admin access required." }, { status: 403 });
    }

    await connectDB();
    const { id } = await params;

    const deleted = await Payslip.findByIdAndDelete(id);
    if (!deleted) {
      return NextResponse.json({ error: "Payslip record not found" }, { status: 404 });
    }

    return NextResponse.json({ message: "Payslip deleted successfully" }, { status: 200 });
  } catch (error) {
    console.error("Failed to delete payslip:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || !(sessionUser.role === "admin" || (await isDeskUser(sessionUser)))) {
      return NextResponse.json({ error: "Forbidden: Admin access required." }, { status: 403 });
    }

    await connectDB();
    const { id } = await params;
    const existing = await Payslip.findById(id);
    if (!existing) {
      return NextResponse.json({ error: "Payslip record not found" }, { status: 404 });
    }

    const body = await request.json();
    const parsedBasicSalary = Number(body.basicSalary);
    const parsedAllowances = Number(body.allowances || 0);
    const parsedBonus = Number(body.bonus || 0);
    const parsedDeductions = Number(body.deductions || 0);
    const parsedTax = Math.max(0, Number(body.tax || 0));
    const parsedTaxMode = body.taxMode === "add" ? "add" : "deduct";
    const taxEffect = parsedTaxMode === "add" ? parsedTax : -parsedTax;
    const parsedNetPay =
      parsedBasicSalary + parsedAllowances + parsedBonus - parsedDeductions + taxEffect;
    const period = String(body.period || "").trim();

    if (!body.employeeId || !period || Number.isNaN(parsedBasicSalary) || parsedBasicSalary <= 0) {
      return NextResponse.json(
        { error: "Missing required fields or invalid salary value" },
        { status: 400 }
      );
    }
    if (
      [parsedAllowances, parsedBonus, parsedDeductions, parsedTax, parsedNetPay].some((value) =>
        Number.isNaN(value)
      )
    ) {
      return NextResponse.json({ error: "Salary figures must be valid numbers." }, { status: 400 });
    }
    if (parsedNetPay < 0) {
      return NextResponse.json(
        { error: "Tax and deductions cannot be more than the total earnings." },
        { status: 400 }
      );
    }

    const employee = await Employee.findById(body.employeeId)
      .select("name firstName lastName designation jobTitle role")
      .lean<{
        name?: string;
        firstName?: string;
        lastName?: string;
        designation?: string;
        jobTitle?: string;
        role?: string;
      } | null>();
    if (!employee) {
      return NextResponse.json({ error: "Employee record not found" }, { status: 400 });
    }
    const employeeName =
      employee.name || `${employee.firstName || ""} ${employee.lastName || ""}`.trim() || existing.employeeName;
    const employeeRole = employee.designation || employee.jobTitle || employee.role || existing.employeeRole;

    existing.employeeId = body.employeeId;
    existing.employeeName = employeeName;
    existing.employeeRole = employeeRole;
    existing.period = period;
    existing.basicSalary = parsedBasicSalary;
    existing.allowances = parsedAllowances;
    existing.bonus = parsedBonus;
    existing.deductions = parsedDeductions;
    existing.tax = parsedTax;
    existing.taxMode = parsedTaxMode;
    existing.netPay = parsedNetPay;
    existing.paymentMethod = body.paymentMethod || existing.paymentMethod;
    if (body.paymentDate) existing.paymentDate = new Date(body.paymentDate);
    await existing.save();

    const populated = await Payslip.findById(existing._id)
      .populate("employeeId", "name jobTitle designation")
      .lean();

    return NextResponse.json(populated, { status: 200 });
  } catch (error) {
    console.error("Failed to update payslip:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
