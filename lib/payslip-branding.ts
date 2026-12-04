/** Fields an employee needs to draw their own payslip. Internal shift and payroll settings stay out. */
export function payslipBranding(source: object | null | undefined) {
  if (!source) return null;
  const details = source as Record<string, unknown>;
  const text = (key: string) => (typeof details[key] === "string" ? details[key] : "");
  const number = (key: string, fallback: number) =>
    typeof details[key] === "number" ? details[key] : fallback;

  return {
    companyName: text("companyName"),
    location: text("location"),
    phone: text("phone"),
    email: text("email"),
    payslipHeadName: text("payslipHeadName"),
    payslipHeadTitle: text("payslipHeadTitle"),
    companyLogoUrl: text("companyLogoUrl"),
    companyLogoScale: number("companyLogoScale", 1),
    companyLogoOffsetX: number("companyLogoOffsetX", 0),
    companyLogoOffsetY: number("companyLogoOffsetY", 0),
    brandAccent: text("brandAccent"),
  };
}
