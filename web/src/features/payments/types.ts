export type StkRequestStatus = "pending" | "dispatch_failed" | "failed" | "completed";

export type MpesaTransactionStatus = "received" | "matched" | "failed";

/** public.mpesa_stk_requests row — see migration 20260722000014. */
export interface StkPushRequest {
  id: string;
  sacco_id: string;
  account_id: string;
  member_id: string;
  phone_number: string;
  amount: number;
  checkout_request_id: string | null;
  merchant_request_id: string | null;
  status: StkRequestStatus;
  result_code: number | null;
  result_desc: string | null;
  mpesa_transaction_id: string | null;
  initiated_by: string | null;
  created_at: string;
  updated_at: string;
}

/** Result shape returned by the initiate_mpesa_stk_push() RPC. */
export interface InitiateStkPushResult {
  id: string;
  sacco_id: string;
  account_id: string;
  member_id: string;
  phone_number: string;
  amount: number;
  status: "pending";
}

export interface InitiateStkPushInput {
  accountId: string;
  phoneNumber: string;
  amount: number;
}

/** public.mpesa_transactions row — see migration 20260722000007/000014. */
export interface MpesaTransaction {
  id: string;
  sacco_id: string;
  member_id: string | null;
  mpesa_receipt: string;
  amount: number;
  phone_number: string;
  matched_transaction_id: string | null;
  stk_request_id: string | null;
  status: MpesaTransactionStatus;
  created_at: string;
}

/** mpesa_stk_requests joined through to the member, for the recent-activity feed. */
export interface StkPushRequestWithMember extends StkPushRequest {
  members: {
    full_name: string;
    member_number: string;
  } | null;
}

export const STK_STATUS_LABELS: Record<StkRequestStatus, string> = {
  pending: "Awaiting PIN entry…",
  dispatch_failed: "Could not reach M-Pesa",
  failed: "Declined or cancelled",
  completed: "Completed",
};

export const MPESA_TRANSACTION_STATUS_LABELS: Record<MpesaTransactionStatus, string> = {
  received: "Received",
  matched: "Matched",
  failed: "Failed",
};

/** Terminal statuses — once reached, polling should stop. */
export function isTerminalStkStatus(status: StkRequestStatus): boolean {
  return status !== "pending";
}
