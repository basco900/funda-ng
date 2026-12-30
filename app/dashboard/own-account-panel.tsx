"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, ArrowLeft01Icon, ArrowRight01Icon, BankIcon, Copy01Icon, Loading03Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import type { CustomerVirtualAccount } from "../../lib/payments/virtual-account-state";
import styles from "./own-account-panel.module.css";

export type CustomerIdentityInput = { firstName: string; lastName: string; bvn: string };

type OwnAccountPanelProps = {
  account: CustomerVirtualAccount | null;
  fullName: string;
  copied: boolean;
  onCopy: () => void;
  /** Resolves to an error to show, or null once the details are accepted. */
  onSubmit: (identity: CustomerIdentityInput) => Promise<string | null>;
  /** The one-time account flow, for customers without a number of their own. */
  children: ReactNode;
};

export function OwnAccountPanel({ account, fullName, copied, onCopy, onSubmit, children }: OwnAccountPanelProps) {
  const [editing, setEditing] = useState(false);
  const state = account?.state ?? "none";

  if (state === "active" && account) {
    return (
      <>
        <section className={styles.own} aria-label="Your account number">
          <span className={styles.bank}>{account.bank_name}</span>
          <strong className={styles.number}>{account.account_number}</strong>
          <span className={styles.name}>{account.account_name}</span>
          <button type="button" className={styles.primary} onClick={onCopy}>
            <HugeiconsIcon icon={copied ? Tick02Icon : Copy01Icon} size={17} strokeWidth={2} />
            {copied ? "Copied" : "Copy account number"}
          </button>
        </section>
        {children}
      </>
    );
  }

  if (editing && state !== "checking") {
    return (
      <IdentityForm
        fullName={fullName}
        reason={account?.reason ?? null}
        onBack={() => setEditing(false)}
        onSubmit={async (identity) => {
          const error = await onSubmit(identity);
          if (!error) setEditing(false);
          return error;
        }}
      />
    );
  }

  return (
    <>
      {children}
      {state === "checking" ? (
        <div className={styles.row} role="status">
          <span className={styles.badge}>
            <HugeiconsIcon icon={Loading03Icon} size={18} strokeWidth={2} className={styles.spin} />
          </span>
          <strong>Checking your details</strong>
        </div>
      ) : (
        <button type="button" className={`${styles.row} ${state === "rejected" ? styles.rejected : ""}`} onClick={() => setEditing(true)}>
          <span className={styles.badge}>
            <HugeiconsIcon icon={state === "rejected" ? AlertCircleIcon : BankIcon} size={18} strokeWidth={1.8} />
          </span>
          <strong>{state === "rejected" ? "Fix your details to get your account number" : "Get your own account number"}</strong>
          <HugeiconsIcon icon={ArrowRight01Icon} size={17} strokeWidth={2} />
        </button>
      )}
    </>
  );
}

function IdentityForm({
  fullName,
  reason,
  onBack,
  onSubmit,
}: {
  fullName: string;
  reason: string | null;
  onBack: () => void;
  onSubmit: OwnAccountPanelProps["onSubmit"];
}) {
  const [first = "", ...rest] = fullName.trim().split(/\s+/);
  const [firstName, setFirstName] = useState(first);
  const [lastName, setLastName] = useState(rest.join(" "));
  const [bvn, setBvn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(reason);
  const ready = firstName.trim().length > 1 && lastName.trim().length > 1 && bvn.length === 11;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const failed = await onSubmit({ firstName: firstName.trim(), lastName: lastName.trim(), bvn });
    if (failed) {
      setError(failed);
      setBusy(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={submit}>
      <button type="button" className={styles.back} onClick={onBack} disabled={busy}>
        <HugeiconsIcon icon={ArrowLeft01Icon} size={17} strokeWidth={2} />
        Your own account number
      </button>
      <div className={styles.names}>
        <label className={styles.field}>
          First name
          <input value={firstName} onChange={(event) => setFirstName(event.target.value)} maxLength={60} autoComplete="given-name" required />
        </label>
        <label className={styles.field}>
          Last name
          <input value={lastName} onChange={(event) => setLastName(event.target.value)} maxLength={60} autoComplete="family-name" required />
        </label>
      </div>
      <label className={styles.field}>
        BVN
        <input
          className={styles.bvn}
          value={bvn}
          onChange={(event) => setBvn(event.target.value.replace(/\D/g, "").slice(0, 11))}
          inputMode="numeric"
          autoComplete="off"
          placeholder="11 digits"
          autoFocus
          required
        />
      </label>
      {/* Consent for sharing identity data, not helper text. */}
      <p className={styles.consent}>Your BVN goes to Bachs, our payment partner, to confirm your name. Funda does not keep it.</p>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className={styles.primary} disabled={!ready || busy}>
        {busy ? <HugeiconsIcon icon={Loading03Icon} size={17} strokeWidth={2} className={styles.spin} /> : null}
        {busy ? "Checking" : "Get my account number"}
      </button>
    </form>
  );
}
