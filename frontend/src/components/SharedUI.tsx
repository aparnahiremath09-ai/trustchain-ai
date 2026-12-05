import type { ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  Fingerprint,
  Gauge,
  History,
  Shield,
  ShieldAlert,
} from "lucide-react";
import type { Outcome } from "../types";

export type Page =
  | "overview"
  | "workspace"
  | "replay"
  | "evidence"
  | "audit"
  | "feedback"
  | "evaluation"
  | "policies"
  | "profile";

export function shortRecordLabel(recordId: string): string {
  return recordId.length > 20 && !recordId.includes(":") ? `#${recordId.slice(0, 8)}` : recordId;
}

export function downloadJsonFile(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function PageIntro({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-intro">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}

export function Metric({
  label,
  value,
  icon,
  detail,
  tone,
}: {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  detail: string;
  tone?: "teal" | "amber" | "critical" | "neutral";
}) {
  return (
    <div className={`metric-card ${tone ?? ""}`}>
      <div className={`metric-icon ${tone ?? ""}`}>{icon}</div>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      <div className="metric-detail">{detail}</div>
    </div>
  );
}

export function EmptyChart({
  title,
  description,
  onAction,
}: {
  title: string;
  description: string;
  onAction: () => void;
}) {
  return (
    <div className="empty-chart">
      <div className="empty-chart-icon">
        <Activity size={20} />
      </div>
      <strong>{title}</strong>
      <p>{description}</p>
      <button type="button" className="text-button" onClick={onAction}>
        Open decision workspace <ArrowUpRight size={14} />
      </button>
    </div>
  );
}

export function EmptyInline({ text, action }: { text: string; action: () => void }) {
  return (
    <div className="empty-inline">
      <span>{text}</span>
      <button type="button" onClick={action}>
        Create first decision <ArrowUpRight size={13} />
      </button>
    </div>
  );
}

export function OutcomeTag({ outcome }: { outcome: Outcome }) {
  const Icon = outcome === "APPROVE" ? BadgeCheck : outcome === "REVIEW" ? AlertTriangle : ShieldAlert;
  return (
    <span className={`outcome-tag ${outcome.toLowerCase()}`}>
      <Icon size={13} />
      {outcome}
    </span>
  );
}

export function EventGlyph({ type }: { type: string }) {
  const isWarn = type.includes("conflict") || type.includes("stale");
  const Icon = isWarn
    ? AlertTriangle
    : type.includes("feedback") || type.includes("outcome")
      ? Activity
      : type.includes("policy")
        ? Shield
        : type.includes("confidence")
          ? Gauge
          : type.includes("replay")
            ? History
            : Fingerprint;

  return (
    <span className={`event-glyph ${isWarn ? "warn" : ""}`}>
      <Icon size={15} />
    </span>
  );
}
