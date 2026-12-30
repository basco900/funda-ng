"use client";

import {
  ArrowRight01Icon,
  Copy01Icon,
  PlusSignIcon,
  RefreshIcon,
  Tick02Icon,
  ViewIcon,
  ViewOffSlashIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import styles from "./wallet-card.module.css";

function Icon({ icon, size = 18 }: { icon: IconSvgElement; size?: number }) {
  return <HugeiconsIcon icon={icon} size={size} strokeWidth={1.8} aria-hidden="true" />;
}

const formatNaira = (amount: number) =>
  amount.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type WalletCardProps = {
  balance: number;
  cashback: number;
  visible: boolean;
  onToggleVisible: () => void;
  refreshing: boolean;
  onRefresh: () => void;
  account: { number: string; bank: string | null } | null;
  accountCopied: boolean;
  onCopyAccount: (accountNumber: string) => void;
  onFund: () => void;
  onHistory: () => void;
};

export default function WalletCard(props: WalletCardProps) {
  const { account, visible } = props;
  const [whole, kobo] = formatNaira(props.balance).split(".");

  return (
    <section className={styles.card} aria-label="Wallet">
      <div className={styles.top}>
        <div className={styles.label}>
          <button
            type="button"
            className={styles.quiet}
            onClick={props.onToggleVisible}
            aria-label={visible ? "Hide balance" : "Show balance"}
          >
            Available balance
            <Icon icon={visible ? ViewIcon : ViewOffSlashIcon} />
          </button>
          <button
            type="button"
            className={styles.refresh}
            onClick={props.onRefresh}
            disabled={props.refreshing}
            aria-label="Refresh balance"
          >
            <Icon icon={RefreshIcon} />
          </button>
        </div>
        <button type="button" className={styles.quiet} onClick={props.onHistory}>
          History
          <Icon icon={ArrowRight01Icon} size={16} />
        </button>
      </div>

      <strong className={styles.balance} data-long={whole.length > 7 || undefined}>
        <span>₦</span>
        {visible ? (
          <>
            {whole}
            <small>.{kobo}</small>
          </>
        ) : (
          "••••••"
        )}
      </strong>

      {props.cashback > 0 && visible ? (
        <p className={styles.cashback}>+₦{formatNaira(props.cashback)} cashback</p>
      ) : null}

      <div className={styles.fund}>
        {account ? (
          <button
            type="button"
            className={styles.account}
            onClick={() => props.onCopyAccount(account.number)}
            aria-label={`Copy account number ${account.number}`}
          >
            <span>{account.bank || "Your account"}</span>
            <strong>
              {account.number}
              <Icon icon={props.accountCopied ? Tick02Icon : Copy01Icon} size={16} />
            </strong>
          </button>
        ) : null}
        <button type="button" className={styles.primary} onClick={props.onFund}>
          <Icon icon={PlusSignIcon} />
          Add money
        </button>
      </div>
    </section>
  );
}
