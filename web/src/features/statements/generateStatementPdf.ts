import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { formatCurrency } from "@/lib/format";
import {
  TRANSACTION_SOURCE_LABELS,
  TRANSACTION_TYPE_LABELS,
  isCreditType,
} from "@/features/transactions/types";
import { ACCOUNT_TYPE_LABELS, type AccountType } from "@/features/members/types";
import type { SaccoLetterhead } from "./types";
import type { AccountStatementData } from "./types";

export interface StatementMemberInfo {
  full_name: string;
  member_number: string;
}

export interface StatementAccountInfo {
  id: string;
  account_type: AccountType;
}

function formatDateLong(iso: string): string {
  return new Date(iso).toLocaleDateString("en-KE", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-KE", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Renders and downloads an account statement PDF entirely client-side
 * (same approach as InstaRatiba's report cards — no server round trip
 * or Edge Function needed once the data is in hand). Signed amounts
 * follow fn_transactions_apply()'s convention: deposit/loan_disbursement
 * are credits (money into the account), withdrawal/loan_repayment are
 * debits — mirrored here via isCreditType() rather than re-deriving it.
 */
export function generateStatementPdf(
  sacco: SaccoLetterhead,
  member: StatementMemberInfo,
  account: StatementAccountInfo,
  statement: AccountStatementData,
): void {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;

  // ---------- Letterhead ----------
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.text(sacco.name, marginX, 18);

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  if (sacco.registration_number) {
    doc.text(`Registration No: ${sacco.registration_number}`, marginX, 24);
  }

  doc.setFontSize(13);
  doc.setFont("helvetica", "bold");
  doc.text("Account Statement", pageWidth - marginX, 18, { align: "right" });
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text(
    `${formatDateLong(statement.period.startDate)} — ${formatDateLong(statement.period.endDate)}`,
    pageWidth - marginX,
    24,
    { align: "right" },
  );

  doc.setDrawColor(200);
  doc.line(marginX, 29, pageWidth - marginX, 29);

  // ---------- Member / account details ----------
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text(member.full_name, marginX, 38);
  doc.setFont("helvetica", "normal");
  doc.text(`Member No: ${member.member_number}`, marginX, 44);
  doc.text(`Account Type: ${ACCOUNT_TYPE_LABELS[account.account_type]}`, marginX, 50);

  doc.setFont("helvetica", "bold");
  doc.text("Opening Balance", pageWidth - marginX, 38, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.text(formatCurrency(statement.openingBalance), pageWidth - marginX, 44, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.text("Closing Balance", pageWidth - marginX, 50, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.text(formatCurrency(statement.closingBalance), pageWidth - marginX, 56, { align: "right" });

  // ---------- Transaction table ----------
  const body =
    statement.transactions.length > 0
      ? statement.transactions.map((tx) => {
          const credit = isCreditType(tx.type);
          return [
            formatDateTime(tx.created_at),
            TRANSACTION_TYPE_LABELS[tx.type],
            TRANSACTION_SOURCE_LABELS[tx.source],
            tx.reference ?? "—",
            credit ? formatCurrency(tx.amount) : "",
            !credit ? formatCurrency(tx.amount) : "",
            formatCurrency(tx.balance_after ?? 0),
          ];
        })
      : [["—", "No transactions in this period", "", "", "", "", ""]];

  autoTable(doc, {
    startY: 62,
    head: [["Date", "Type", "Source", "Reference", "Credit", "Debit", "Balance"]],
    body,
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [30, 41, 59] },
    columnStyles: {
      4: { halign: "right" },
      5: { halign: "right" },
      6: { halign: "right" },
    },
    margin: { left: marginX, right: marginX },
  });

  // ---------- Footer ----------
  const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  doc.setFontSize(8);
  doc.setTextColor(120);
  doc.text(
    `Generated ${formatDateTime(statement.generatedAt)} · System-generated statement, not valid without Sacco stamp.`,
    marginX,
    finalY + 10,
  );

  const filename = `${member.member_number}-${account.account_type}-statement-${statement.period.startDate}-to-${statement.period.endDate}.pdf`;
  doc.save(filename);
}
