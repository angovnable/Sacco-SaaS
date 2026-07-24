export type MemberStatus = "active" | "dormant" | "exited";
export type AccountType = "shares" | "regular" | "fixed_deposit" | "target";
export type AccountStatus = "active" | "dormant" | "closed";

export interface SavingsAccount {
  id: string;
  sacco_id: string;
  member_id: string;
  account_type: AccountType;
  balance: number;
  status: AccountStatus;
  created_at: string;
  updated_at: string;
}

export interface Member {
  id: string;
  sacco_id: string;
  user_id: string | null;
  member_number: string;
  full_name: string;
  id_number: string;
  phone_number: string;
  email: string | null;
  next_of_kin_name: string | null;
  next_of_kin_phone: string | null;
  status: MemberStatus;
  joined_at: string;
  created_at: string;
  updated_at: string;
}

export interface MemberWithAccounts extends Member {
  savings_accounts: SavingsAccount[];
}

export interface CreateMemberInput {
  saccoId: string;
  fullName: string;
  idNumber: string;
  phoneNumber: string;
  email?: string;
  nextOfKinName?: string;
  nextOfKinPhone?: string;
  openSharesAccount?: boolean;
}

export interface CreateMemberResult {
  member_id: string;
  member_number: string;
  shares_account_id: string | null;
}

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  shares: "Shares",
  regular: "Regular Savings",
  fixed_deposit: "Fixed Deposit",
  target: "Target Savings",
};

export const MEMBER_STATUS_LABELS: Record<MemberStatus, string> = {
  active: "Active",
  dormant: "Dormant",
  exited: "Exited",
};
