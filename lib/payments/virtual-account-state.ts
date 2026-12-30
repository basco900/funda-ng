/** Where a customer stands in getting a permanent account number of their own. */
export type VirtualAccountState = "none" | "checking" | "rejected" | "active";

/** The only virtual account details that leave the server. */
export type CustomerVirtualAccount = {
  state: VirtualAccountState;
  /** Why the details were turned down, in words the customer can act on. */
  reason: string | null;
  account_number: string | null;
  account_name: string | null;
  bank_name: string | null;
  lastDeposit: { senderName: string | null; senderBank: string | null; chargeId: string | null };
};

export type BachsAccount = {
  id: string;
  capabilities?: Record<string, { status?: string } | undefined> | null;
  requirements?: {
    currently_due?: string[] | null;
    past_due?: string[] | null;
    pending_verification?: string[] | null;
    errors?: Array<{ reason?: string | null }> | null;
  } | null;
};

const unavailable = "We couldn't open an account number with these details. Please contact support.";

/** Reads Bachs' capability and requirements as a single customer-facing state. */
export function readBachsAccountState(account: BachsAccount): { state: VirtualAccountState; reason: string | null } {
  const status = account.capabilities?.ngn_virtual_accounts?.status;
  if (status === "active") return { state: "active", reason: null };
  if (status === "rejected" || status === "unsupported") return { state: "rejected", reason: unavailable };

  const requirements = account.requirements ?? {};
  const due = [...(requirements.currently_due ?? []), ...(requirements.past_due ?? [])];
  const checking = Boolean(requirements.pending_verification?.length);
  const errors = requirements.errors ?? [];
  if (errors.length && (due.length || !checking)) {
    return { state: "rejected", reason: errors.find((item) => item.reason)?.reason ?? "Check your name and BVN, then try again." };
  }
  if (due.length) return { state: "none", reason: null };
  return { state: "checking", reason: null };
}

const text = (value: unknown) => (typeof value === "string" && value ? value : null);

export function toCustomerVirtualAccount(
  row: {
    account_scope: string;
    status: string;
    status_reason: string | null;
    account_number: string | null;
    account_name: string | null;
    bank_name: string | null;
    metadata: Record<string, unknown> | null;
  } | null,
): CustomerVirtualAccount {
  const metadata = row?.metadata ?? {};
  // Platform-scope rows hold Funda's own shared number, which must never be shown as the customer's.
  const own = row?.account_scope === "connected" && row.status === "active" && !metadata.is_temporary && row.account_number ? row : null;
  const saved = metadata.identity_state;
  const state: VirtualAccountState = own ? "active" : saved === "checking" || saved === "rejected" ? saved : "none";
  return {
    state,
    reason: state === "rejected" ? (row?.status_reason ?? null) : null,
    account_number: own?.account_number ?? null,
    account_name: own?.account_name ?? null,
    bank_name: own?.bank_name ?? null,
    lastDeposit: {
      senderName: text(metadata.verified_sender_name),
      senderBank: text(metadata.verified_sender_bank),
      chargeId: text(metadata.last_deposit_charge_id),
    },
  };
}
