/**
 * Reducing-balance amortization schedule generation.
 *
 * Deliberately a plain, side-effect-free TypeScript function rather
 * than SQL — this is the decision recorded in migration
 * 20260722000006's header comment ("easier to unit-test in
 * application code"). disburse_loan() (migration 20260722000015)
 * only validates the totals this produces and persists the rows;
 * it does not recompute the amortization math.
 *
 * If a test runner gets added to this project later, this is the
 * function to point it at — it takes plain numbers/dates in, returns
 * plain data out, no Supabase client or React involved.
 */

export interface AmortizationInstallment {
  installment_number: number;
  /** ISO date (yyyy-mm-dd) — matches the `date` column in loan_repayment_schedule. */
  due_date: string;
  principal_due: number;
  interest_due: number;
  amount_due: number;
}

export interface GenerateScheduleParams {
  principal: number;
  /** Annual interest rate as a percentage, e.g. 14 for 14%. */
  annualRatePercent: number;
  termMonths: number;
  /** First installment is due one month after this date. Defaults to today. */
  startDate?: Date;
}

export function generateAmortizationSchedule({
  principal,
  annualRatePercent,
  termMonths,
  startDate = new Date(),
}: GenerateScheduleParams): AmortizationInstallment[] {
  if (!Number.isFinite(principal) || principal <= 0) {
    throw new Error("principal must be a positive number");
  }
  if (!Number.isInteger(termMonths) || termMonths <= 0) {
    throw new Error("termMonths must be a positive integer");
  }
  if (!Number.isFinite(annualRatePercent) || annualRatePercent < 0) {
    throw new Error("annualRatePercent must be a non-negative number");
  }

  const monthlyRate = annualRatePercent / 100 / 12;

  // Standard reducing-balance annuity payment. Falls back to a
  // straight-line split when the rate is zero (division by zero
  // otherwise).
  const paymentAmount =
    monthlyRate === 0 ? principal / termMonths : (principal * monthlyRate) / (1 - (1 + monthlyRate) ** -termMonths);

  const schedule: AmortizationInstallment[] = [];
  let outstanding = principal;

  for (let installmentNumber = 1; installmentNumber <= termMonths; installmentNumber++) {
    const isLastInstallment = installmentNumber === termMonths;
    const interestDue = round2(outstanding * monthlyRate);

    // The final installment absorbs whatever principal is left,
    // rather than the formula's payment amount, so rounding drift
    // across the whole schedule can never leave a stray balance —
    // this is what lets disburse_loan()'s principal-sum check pass
    // exactly.
    let principalDue = isLastInstallment ? outstanding : round2(paymentAmount - interestDue);
    if (!isLastInstallment && principalDue > outstanding) {
      principalDue = outstanding;
    }

    schedule.push({
      installment_number: installmentNumber,
      due_date: formatIsoDate(addMonths(startDate, installmentNumber)),
      principal_due: principalDue,
      interest_due: interestDue,
      amount_due: round2(principalDue + interestDue),
    });

    outstanding = round2(outstanding - principalDue);
  }

  return schedule;
}

/** The level monthly payment amount (excluding the final true-up installment), for form previews. */
export function estimateMonthlyInstallment({
  principal,
  annualRatePercent,
  termMonths,
}: Pick<GenerateScheduleParams, "principal" | "annualRatePercent" | "termMonths">): number {
  const monthlyRate = annualRatePercent / 100 / 12;
  if (monthlyRate === 0) return round2(principal / termMonths);
  return round2((principal * monthlyRate) / (1 - (1 + monthlyRate) ** -termMonths));
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  result.setMonth(result.getMonth() + months);
  return result;
}

function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
