import type { ActionSpec, FormSpec } from "../types";

const RECEIVE_METHODS = ["BANK_TRANSFER", "CASH", "CHEQUE", "CARD", "ONLINE_GATEWAY", "CASH_ON_DELIVERY"];

export const financeForms = {
  paymentReceive: {
    method: "POST",
    path: "/finance/payments",
    redirect: "/finance",
    submit: "recordPayment",
    fields: [
      { name: "direction", type: "const", value: "RECEIVED" },
      { name: "customerId", type: "select", optionsFrom: "customers", required: true },
      { name: "amount", type: "money", required: true },
      { name: "method", type: "select", required: true, options: RECEIVE_METHODS },
      { name: "bankAccountId", type: "select", optionsFrom: "bankAccounts", help: "bankUnlessCash" },
      { name: "date", type: "date" },
      { name: "currencyCode", type: "text", ltr: true, placeholder: "AED" },
      { name: "exchangeRate", type: "decimal" },
      { name: "reference", type: "text", ltr: true },
      { name: "autoAllocate", type: "checkbox", help: "autoAllocate" },
      { name: "notes", type: "textarea" },
    ],
  },
  paymentMake: {
    method: "POST",
    path: "/finance/payments",
    redirect: "/finance",
    submit: "recordPayment",
    fields: [
      { name: "direction", type: "const", value: "MADE" },
      { name: "supplierId", type: "select", optionsFrom: "suppliers", required: true },
      { name: "amount", type: "money", required: true },
      { name: "method", type: "select", required: true, options: ["BANK_TRANSFER", "CASH", "CHEQUE", "CARD"] },
      { name: "bankAccountId", type: "select", optionsFrom: "bankAccounts", help: "bankUnlessCash" },
      { name: "date", type: "date" },
      { name: "currencyCode", type: "text", ltr: true, placeholder: "AED" },
      { name: "exchangeRate", type: "decimal" },
      { name: "reference", type: "text", ltr: true },
      { name: "allocations", type: "lines", fields: [{ name: "supplierBillId", type: "select", optionsFrom: "openBills", required: true }, { name: "amount", type: "money", required: true }] },
    ],
  },
  pdcCreate: {
    method: "POST",
    path: "/finance/pdcs",
    submit: "create",
    fields: [
      { name: "customerId", type: "select", optionsFrom: "customers", required: true },
      { name: "chequeNo", type: "text", required: true, ltr: true },
      { name: "bankName", type: "text", required: true },
      { name: "chequeDate", type: "date", required: true },
      { name: "amount", type: "money", required: true },
      { name: "notes", type: "text" },
    ],
  },
  expenseCreate: {
    method: "POST",
    path: "/finance/expenses",
    redirect: "/finance/expenses",
    submit: "create",
    fields: [
      { name: "date", type: "date", required: true },
      { name: "accountCode", type: "select", optionsFrom: "expenseAccounts", required: true },
      { name: "description", type: "text", required: true, wide: true },
      { name: "vendor", type: "text" },
      { name: "vendorTrn", type: "text", ltr: true },
      { name: "amount", type: "money", required: true, help: "netAmount" },
      { name: "vatAmount", type: "money" },
      { name: "paidVia", type: "select", required: true, options: ["BANK_TRANSFER", "CASH", "CARD", "CHEQUE"] },
      { name: "bankAccountId", type: "select", optionsFrom: "bankAccounts", help: "bankUnlessCash" },
      { name: "receiptUrl", type: "url", ltr: true, help: "fileLink" },
    ],
  },
  journalCreate: {
    method: "POST",
    path: "/finance/journals",
    redirect: "/finance/journals",
    submit: "post",
    fields: [
      { name: "date", type: "date", required: true },
      { name: "memo", type: "text", required: true, wide: true },
      { name: "lines", type: "lines", required: true, minRows: 2, fields: [{ name: "account", type: "select", optionsFrom: "accounts", required: true }, { name: "debit", type: "money" }, { name: "credit", type: "money" }, { name: "description", type: "text" }] },
    ],
  },
  accountCreate: {
    method: "POST",
    path: "/finance/accounts",
    submit: "create",
    fields: [
      { name: "code", type: "text", required: true, ltr: true, placeholder: "6200" },
      { name: "name", type: "text", required: true },
      { name: "type", type: "select", required: true, options: ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"] },
    ],
  },
  bankAccountCreate: {
    method: "POST",
    path: "/finance/bank-accounts",
    submit: "create",
    fields: [
      { name: "code", type: "text", required: true, ltr: true, placeholder: "1011", help: "bankCode" },
      { name: "bankName", type: "text", required: true },
      { name: "accountName", type: "text", required: true },
      { name: "accountNo", type: "text", ltr: true },
      { name: "iban", type: "text", ltr: true, placeholder: "AE070331234567890123456" },
      { name: "swift", type: "text", ltr: true },
      { name: "currencyCode", type: "text", ltr: true, placeholder: "AED" },
    ],
  },
  vatReturnCreate: { method: "POST", path: "/finance/vat/returns", submit: "prepareReturn", fields: [{ name: "from", type: "date", required: true }, { name: "to", type: "date", required: true }] },
} satisfies Record<string, FormSpec>;

export const financeActions = {
  pdcDeposit: { method: "POST", path: "/finance/pdcs/:id/deposit", label: "deposit", fields: [{ name: "bankAccountId", type: "select", optionsFrom: "bankAccounts", required: true }] },
  pdcClear: { method: "POST", path: "/finance/pdcs/:id/clear", label: "markCleared", tone: "primary", confirm: "clearCheque" },
  pdcBounce: { method: "POST", path: "/finance/pdcs/:id/bounce", label: "markBounced", tone: "danger", fields: [{ name: "notes", type: "text" }] },
  journalReverse: { method: "POST", path: "/finance/journals/:id/reverse", label: "reverse", tone: "danger", confirm: "reverseJournal" },
  vatReturnFiled: { method: "POST", path: "/finance/vat/returns/:id/filed", label: "markFiled", tone: "primary", fields: [{ name: "ftaReference", type: "text", required: true, ltr: true }] },
} satisfies Record<string, ActionSpec>;
