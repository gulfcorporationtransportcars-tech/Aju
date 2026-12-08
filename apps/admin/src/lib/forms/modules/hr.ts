import type { ActionSpec, Field, FormSpec } from "../types";

const employeeFields: Field[] = [
  { name: "fullName", type: "text", required: true },
  { name: "position", type: "text", required: true },
  { name: "department", type: "text" },
  { name: "nationality", type: "text" },
  { name: "joinDate", type: "date", required: true },
  { name: "status", type: "select", options: ["ACTIVE", "ON_LEAVE", "TERMINATED"] },
  { name: "userId", type: "select", optionsFrom: "staffUsers", help: "employeeLogin" },
  { name: "basicSalaryAed", type: "money", required: true },
  { name: "allowancesAed", type: "money" },
  { name: "commissionPct", type: "percent" },
  { name: "bankName", type: "text" },
  { name: "iban", type: "text", ltr: true, placeholder: "AE070331234567890123456", help: "iban" },
  { name: "molPersonalId", type: "text", ltr: true, help: "molPersonalId" },
  { name: "emiratesIdNo", type: "text", ltr: true, placeholder: "784-1990-1234567-1" },
  { name: "emiratesIdExpiry", type: "date" },
  { name: "visaExpiry", type: "date" },
  { name: "passportNo", type: "text", ltr: true },
  { name: "passportExpiry", type: "date" },
];

const leaveFields: Field[] = [
  { name: "type", type: "select", required: true, options: ["ANNUAL", "SICK", "UNPAID", "OTHER"] },
  { name: "startDate", type: "date", required: true },
  { name: "endDate", type: "date", required: true },
  { name: "reason", type: "text", wide: true },
];

export const hrForms = {
  hrEmployeeCreate: { method: "POST", path: "/hr/employees", fields: employeeFields, redirect: "/hr/:rid", submit: "create" },
  hrEmployeeEdit: { method: "PATCH", path: "/hr/employees/:id", fields: employeeFields, redirect: "/hr/:id" },
  hrLeaveForSomeone: { method: "POST", path: "/hr/leave", fields: [{ name: "employeeId", type: "select", optionsFrom: "employees", required: true }, ...leaveFields], submit: "requestLeave" },
  hrLeaveMine: { method: "POST", path: "/hr/leave", fields: leaveFields, submit: "requestLeave" },
  hrPayrollRun: { method: "POST", path: "/hr/payroll/run", fields: [{ name: "period", type: "text", required: true, placeholder: "2026-11", ltr: true, help: "period" }], submit: "runPayroll" },
} satisfies Record<string, FormSpec>;

export const hrActions = {
  hrLeaveApprove: { method: "POST", path: "/hr/leave/:id/approve", label: "approve", tone: "primary" },
  hrLeaveReject: { method: "POST", path: "/hr/leave/:id/reject", label: "reject", tone: "danger", confirm: "rejectLeave" },
  // ":id" is the month here, e.g. 2026-11
  hrPayrollPay: { method: "POST", path: "/hr/payroll/:id/pay", label: "paySalaries", tone: "primary", fields: [{ name: "bankAccountId", type: "select", optionsFrom: "bankAccounts", required: true }], confirm: "paySalaries" },
} satisfies Record<string, ActionSpec>;

