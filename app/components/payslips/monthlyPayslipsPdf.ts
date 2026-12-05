import { getPayslipReferenceId, type PayslipCompanyDetails, type PayslipRecord } from "./payslipPdf";

export interface MonthlyPayslipRow {
  name: string;
  role: string;
  department: string;
  basicSalary: number;
  allowances: number;
  bonus: number;
  tax: number;
  taxMode?: "deduct" | "add";
  netPay: number;
  paymentMethod: string;
  reference: string;
}

function money(amount: number): string {
  const formatted = new Intl.NumberFormat("en-PK", {
    style: "currency",
    currency: "PKR",
    currencyDisplay: "symbol",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })
    .format(Math.abs(amount))
    .replace(/\u0024/g, "")
    .trim();
  return amount < 0 ? `-${formatted}` : formatted;
}

function taxLabel(row: MonthlyPayslipRow): string {
  if (!row.tax) return "—";
  return row.taxMode === "add" ? `+${money(row.tax)}` : `-${money(row.tax)}`;
}

export function monthlyPayslipRows(
  slips: PayslipRecord[],
  departmentOf: (employeeId: string) => string
): MonthlyPayslipRow[] {
  return slips
    .map((slip) => {
      const employee = slip.employeeId && typeof slip.employeeId === "object" ? slip.employeeId : null;
      const employeeId = employee?._id ? String(employee._id) : typeof slip.employeeId === "string" ? slip.employeeId : "";
      return {
        name: employee?.name || slip.employeeName || "Unknown",
        role: employee?.jobTitle || slip.employeeRole || "",
        department: departmentOf(employeeId),
        basicSalary: slip.basicSalary || 0,
        allowances: slip.allowances || 0,
        bonus: slip.bonus || 0,
        tax: slip.tax || 0,
        taxMode: slip.taxMode,
        netPay: slip.netPay || 0,
        paymentMethod: slip.paymentMethod || "",
        reference: getPayslipReferenceId(slip._id),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.reference.localeCompare(b.reference));
}

export async function downloadMonthlyPayslipsPdf(input: {
  periodLabel: string;
  companyDetails?: PayslipCompanyDetails | null;
  rows: MonthlyPayslipRow[];
}) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const company = input.companyDetails?.companyName?.trim() || "SyncUp HR";
  const columns = ["#", "Employee", "Role", "Department", "Basic", "Allowance", "Bonus", "Tax", "Net", "Method", "Reference"];
  const widths = [8, 42, 32, 26, 22, 22, 20, 22, 24, 24, 30];
  const tableWidth = widths.reduce((sum, width) => sum + width, 0);

  const totals = input.rows.reduce(
    (sum, row) => {
      const tax = row.taxMode === "add" ? row.tax : -row.tax;
      return {
        basic: sum.basic + row.basicSalary,
        allowance: sum.allowance + row.allowances,
        bonus: sum.bonus + row.bonus,
        tax: sum.tax + tax,
        net: sum.net + row.netPay,
      };
    },
    { basic: 0, allowance: 0, bonus: 0, tax: 0, net: 0 }
  );

  const header = () => {
    doc.setFillColor(29, 78, 216);
    doc.rect(0, 0, pageWidth, 22, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text("Monthly Paid Payslips", 12, 10);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(`${company}  ·  ${input.rows.length} paid ${input.rows.length === 1 ? "slip" : "slips"}`, 12, 16);
    doc.text(input.periodLabel, pageWidth - 12, 16, { align: "right" });
  };

  let y = 30;
  const drawHead = () => {
    doc.setFillColor(241, 245, 249);
    doc.rect(12, y, tableWidth, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    let x = 12;
    columns.forEach((label, index) => {
      doc.text(label, x + 1.5, y + 4.6);
      x += widths[index];
    });
    y += 7;
  };

  header();
  drawHead();
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);

  input.rows.forEach((row, index) => {
    const values = [
      String(index + 1),
      row.name,
      row.role || "—",
      row.department || "—",
      money(row.basicSalary),
      row.allowances ? money(row.allowances) : "—",
      row.bonus ? money(row.bonus) : "—",
      taxLabel(row),
      money(row.netPay),
      row.paymentMethod || "—",
      row.reference,
    ];
    const lineHeight = 3.5;
    const referenceColumn = values.length - 1;
    const wrapped = values.map((value, column) =>
      column === referenceColumn
        ? [String(value)]
        : (doc.splitTextToSize(String(value), widths[column] - 3.5) as string[])
    );
    const lineCount = Math.max(1, ...wrapped.map((lines) => lines.length));
    const rowHeight = Math.max(7, lineCount * lineHeight + 2.6);
    if (y + rowHeight > 190) {
      doc.addPage();
      header();
      y = 30;
      drawHead();
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
    }
    if (index % 2 === 0) {
      doc.setFillColor(248, 250, 252);
      doc.rect(12, y, tableWidth, rowHeight, "F");
    }
    let x = 12;
    wrapped.forEach((lines, column) => {
      const reference = column === referenceColumn;
      if (reference) doc.setFontSize(7);
      lines.forEach((line, lineIndex) => {
        doc.text(line, x + 1.5, y + 4.4 + lineIndex * lineHeight);
      });
      if (reference) doc.setFontSize(8);
      x += widths[column];
    });
    y += rowHeight;
  });

  if (y + 10 > 190) {
    doc.addPage();
    header();
    y = 30;
  }
  doc.setFillColor(219, 234, 254);
  doc.rect(12, y, tableWidth, 8, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  const totalValues = [
    "",
    "Total",
    "",
    "",
    money(totals.basic),
    totals.allowance ? money(totals.allowance) : "—",
    totals.bonus ? money(totals.bonus) : "—",
    totals.tax ? money(totals.tax) : "—",
    money(totals.net),
    "",
    "",
  ];
  let x = 12;
  totalValues.forEach((value, column) => {
    if (value) doc.text(value, x + 1.5, y + 5.2, { maxWidth: widths[column] - 3 });
    x += widths[column];
  });

  const safePeriod = input.periodLabel.replace(/[^\w.-]+/g, "-");
  doc.save(`Payroll-${safePeriod}.pdf`);
}
