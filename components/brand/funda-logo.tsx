import type { CSSProperties } from "react";
import { FUNDA_BRAND_ASSETS } from "@/lib/brand";
import styles from "./funda-logo.module.css";

type FundaLogoProps = {
  variant?: "wordmark" | "mark";
  tone?: "auto" | "brand" | "white";
  width?: number;
  className?: string;
  decorative?: boolean;
};

/** The approved artwork is an alpha mask, so both themes use the same exact silhouette. */
export default function FundaLogo({
  variant = "wordmark",
  tone = "auto",
  width = variant === "mark" ? 20 : 112,
  className,
  decorative = false,
}: FundaLogoProps) {
  const asset = FUNDA_BRAND_ASSETS[variant];
  const { bounds } = asset;
  const style = {
    "--funda-logo-width": `${width}px`,
    "--funda-logo-ratio": `${bounds.width} / ${bounds.height}`,
    "--funda-logo-image": `url("${asset.src}")`,
    "--funda-logo-size": `${(asset.width / bounds.width) * 100}% ${(asset.height / bounds.height) * 100}%`,
    "--funda-logo-position": `${(bounds.x / (asset.width - bounds.width)) * 100}% ${(bounds.y / (asset.height - bounds.height)) * 100}%`,
  } as CSSProperties;

  return (
    <span
      className={[styles.logo, className].filter(Boolean).join(" ")}
      style={style}
      data-funda-logo={variant}
      data-tone={tone}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "Funda"}
      aria-hidden={decorative || undefined}
    />
  );
}
