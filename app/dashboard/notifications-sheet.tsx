"use client";

import {
  Cancel01Icon,
  Copy01Icon,
  FlashIcon,
  Mortarboard01Icon,
  Notification01Icon,
  SmartPhone01Icon,
  Ticket01Icon,
  Tick02Icon,
  Tv01Icon,
  UserCircleIcon,
  Wallet01Icon,
  Wifi01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import sheet from "./dashboard.module.css";
import styles from "./notifications-sheet.module.css";

export type DashboardNotification = {
  id: string;
  title: string;
  body: string;
  kind: string;
  read_at: string | null;
  created_at: string;
};

export type NotificationOrder = { product: string; amount: number; createdAt: string };

type Tone = "done" | "in" | "wait" | "fail";

type NotificationView = {
  title: string;
  /** Who or what the order was for. */
  target: string | null;
  /** Free text, shown only when it says more than the status does. */
  text: string | null;
  code: string | null;
  amount: number | null;
  status: { label: string; tone: Tone } | null;
  size: { value: string; unit: string } | null;
  color: string;
  icon: IconSvgElement;
  order: NotificationOrder | null;
};

const networkColors: Record<string, string> = {
  mtn: "#eab308",
  airtel: "#ef4444",
  glo: "#16a34a",
  "9mobile": "#0ea5e9",
};

const naira = (value: string) => Number(value.replace(/,/g, ""));

function orderStatus(title: string): { label: string; tone: Tone } {
  if (/refund/i.test(title)) return { label: "Refunded", tone: "in" };
  if (/fail|declin|unsuccessful/i.test(title)) return { label: "Failed", tone: "fail" };
  if (/pending|processing|review/i.test(title)) return { label: "Processing", tone: "wait" };
  return { label: "Delivered", tone: "done" };
}

function serviceLook(text: string): { icon: IconSvgElement; color: string } {
  if (/electric|token:|meter|kwh/i.test(text)) return { icon: FlashIcon, color: "#f59e0b" };
  if (/dstv|gotv|startimes|cable|smartcard/i.test(text)) return { icon: Tv01Icon, color: "#6366f1" };
  if (/exam|waec|neco|jamb|nabteb/i.test(text)) return { icon: Mortarboard01Icon, color: "#8b5cf6" };
  if (/recharge (pin|card)|e-pin/i.test(text)) return { icon: Ticket01Icon, color: "#ec4899" };
  if (/airtime/i.test(text)) return { icon: SmartPhone01Icon, color: "#14b8a6" };
  return { icon: Wifi01Icon, color: "#6366f1" };
}

/** Notifications are stored as plain sentences, so the parts worth showing are read back out of them. */
function readNotification({ title, body, kind, created_at }: DashboardNotification): NotificationView {
  const base = { target: null, text: null, code: null, amount: null, status: null, size: null, order: null };
  if (kind !== "transaction") {
    const account = /profile|password|preference/i.test(title);
    return { ...base, title, text: body, color: account ? "#64748b" : "var(--brand-primary)", icon: account ? UserCircleIcon : Notification01Icon };
  }

  const wallet = body.match(/₦([\d,.]*\d)/);
  if (wallet && /^(wallet|payment under review)/i.test(title)) {
    const review = /review/i.test(title);
    return {
      ...base,
      title: review ? "Payment under review" : "Wallet top-up",
      text: review ? "We're checking it before crediting your wallet." : null,
      amount: naira(wallet[1]),
      status: review ? { label: "In review", tone: "wait" } : { label: "Received", tone: "in" },
      color: "#16a34a",
      icon: Wallet01Icon,
    };
  }

  const look = serviceLook(`${title} ${body}`);
  const status = orderStatus(title);
  const code = body.match(/\b(?:Token|PIN):\s*([\d-]*\d)/i)?.[1] ?? null;

  const order = body.match(/^(.+?)(?: for (.+?))? · ₦([\d,.]*\d) — ([\s\S]*)$/);
  if (order) {
    const [, product, target, amountText, message] = order;
    const network = product.match(/^(MTN|Airtel|Glo|9mobile)\b/i)?.[1].toLowerCase();
    const size = product.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB)\b/i);
    const amount = naira(amountText);
    return {
      title: product,
      target: target ?? null,
      text: status.tone === "fail" ? message : null,
      code,
      amount,
      status,
      size: size ? { value: size[1], unit: size[2].toUpperCase() } : null,
      color: (network && networkColors[network]) || look.color,
      icon: look.icon,
      order: { product, amount, createdAt: created_at },
    };
  }

  const meter = body.match(/for meter (\S+?)(?: \((.+)\))?\.$/);
  if (meter) return { ...base, ...look, title: meter[2] ?? title, target: meter[1], code, status };
  const smartcard = body.match(/^Renewed (.+) for smartcard (\S+?)\./);
  if (smartcard) return { ...base, ...look, title: smartcard[1], target: smartcard[2], status };
  return { ...base, ...look, title, text: body, code, status };
}

function dayLabel(createdAt: string, now: Date): string {
  const day = new Date(createdAt);
  const startOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const daysAgo = Math.round((startOf(now) - startOf(day)) / 86_400_000);
  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  return day.toLocaleDateString("en-NG", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: day.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

const clock = (createdAt: string) =>
  new Date(createdAt).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit", hour12: true });

function CodeChip({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className={styles.code}
      aria-label={copied ? "Copied" : `Copy ${code}`}
      onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => undefined)}
    >
      <span>{code}</span>
      <HugeiconsIcon icon={copied ? Tick02Icon : Copy01Icon} size={14} strokeWidth={2} aria-hidden="true" />
    </button>
  );
}

function NotificationRow({ item, unread, onOpen }: { item: DashboardNotification; unread: boolean; onOpen?: () => void }) {
  const view = readNotification(item);
  const summary = (
    <>
      <span className={styles.tile} style={{ "--tile": view.color } as CSSProperties}>
        {view.size ? (
          <>
            <b>{view.size.value}</b>
            <small>{view.size.unit}</small>
          </>
        ) : (
          <HugeiconsIcon icon={view.icon} size={20} strokeWidth={1.8} aria-hidden="true" />
        )}
      </span>
      <span className={styles.main}>
        <strong className={styles.title}>{view.title}</strong>
        <span className={styles.meta}>
          {view.target ? <span>{view.target}</span> : null}
          <time dateTime={item.created_at}>{clock(item.created_at)}</time>
        </span>
      </span>
      {view.status ? (
        <span className={styles.side}>
          {view.amount !== null ? <strong>₦{view.amount.toLocaleString("en-NG")}</strong> : null}
          <span className={styles.status} data-tone={view.status.tone}>{view.status.label}</span>
        </span>
      ) : null}
    </>
  );
  return (
    <li className={styles.row} data-unread={unread || undefined}>
      {onOpen ? (
        <button type="button" className={styles.summary} onClick={onOpen}>{summary}</button>
      ) : (
        <div className={styles.summary}>{summary}</div>
      )}
      {view.text ? <p className={styles.text}>{view.text}</p> : null}
      {view.code ? <CodeChip code={view.code} /> : null}
    </li>
  );
}

export default function NotificationsSheet({
  notifications,
  unreadIds,
  receiptFor,
  onClose,
}: {
  notifications: DashboardNotification[];
  unreadIds: Set<string>;
  /** Returns a handler that opens the order's receipt, when that order is loaded. */
  receiptFor: (order: NotificationOrder) => (() => void) | undefined;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const days = useMemo(() => {
    const now = new Date();
    const groups: { label: string; items: DashboardNotification[] }[] = [];
    for (const item of notifications) {
      const label = dayLabel(item.created_at, now);
      const last = groups.at(-1);
      if (last?.label === label) last.items.push(item);
      else groups.push({ label, items: [item] });
    }
    return groups;
  }, [notifications]);

  return (
    <div className={sheet.modalOverlay} onClick={onClose}>
      <div
        className={`${sheet.iosBottomSheet} ${styles.sheet}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="notifications-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={sheet.sheetHandle} />
        <div className={sheet.sheetHeaderRow}>
          <h3 id="notifications-title" className={`${sheet.sheetTitle} ${styles.heading}`}>
            Notifications
            {unreadIds.size > 0 ? <span className={styles.newCount}>{unreadIds.size} new</span> : null}
          </h3>
          <button type="button" className={sheet.sheetCloseBtn} onClick={onClose} aria-label="Close">
            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.scroller}>
          {days.length ? (
            days.map((day) => (
              <section key={day.label} className={styles.day}>
                <h4>{day.label}</h4>
                <ul>
                  {day.items.map((item) => {
                    const { order } = readNotification(item);
                    return <NotificationRow key={item.id} item={item} unread={unreadIds.has(item.id)} onOpen={order ? receiptFor(order) : undefined} />;
                  })}
                </ul>
              </section>
            ))
          ) : (
            <div className={styles.empty}>
              <span>
                <HugeiconsIcon icon={Notification01Icon} size={26} strokeWidth={1.6} aria-hidden="true" />
              </span>
              <strong>No notifications yet</strong>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
