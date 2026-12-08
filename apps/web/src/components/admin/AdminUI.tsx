import type { ButtonHTMLAttributes, ReactNode } from 'react';

// Shared building blocks for the admin panel, added to fix a real
// consistency problem: every admin page had independently hand-rolled its
// own table/button/status-text markup, so spacing, alignment, and status
// legibility drifted page to page (plain "PENDING_PAYMENT" text next to a
// pill-shaped badge two pages over, py-1 row padding here and py-2 there,
// numbers left-aligned like text everywhere). This file is the one place
// that shape now lives. Admin stays plain/functional per the project's design notes §1 — no
// fokak-* brand tokens here, only neutral grays plus semantic status colors.

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-fokak-navy">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-gray-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

// A bordered, shadowed white card on the layout's light-gray background —
// the single biggest lever for "looks unreliable": before this, every
// section (a create form, a list, a detail block) floated directly on the
// page with nothing separating it from the next, so nothing looked like a
// deliberately-designed unit.
export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border border-gray-200 bg-white p-5 shadow-sm ${className}`}>{children}</div>
  );
}

export type Align = 'left' | 'right' | 'center';

const ALIGN_CLASS: Record<Align, string> = {
  left: 'text-left',
  right: 'text-right tabular-nums',
  center: 'text-center',
};

export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-full border-collapse text-sm">{children}</table>
    </div>
  );
}

export function Thead({ children }: { children: ReactNode }) {
  return <thead className="border-b border-gray-200 bg-gray-50">{children}</thead>;
}

// Numbers (money, quantities, counts) pass align="right" so they line up on
// their decimal/ones place instead of ragging left like prose — the
// "sensible column widths and alignment" ask.
export function Th({ children, align = 'left' }: { children?: ReactNode; align?: Align }) {
  return (
    <th className={`whitespace-nowrap px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-gray-500 ${ALIGN_CLASS[align]}`}>
      {children}
    </th>
  );
}

export function Td({
  children,
  align = 'left',
  className = '',
}: {
  children?: ReactNode;
  align?: Align;
  className?: string;
}) {
  return <td className={`px-3 py-2.5 align-top text-sm text-fokak-navy ${ALIGN_CLASS[align]} ${className}`}>{children}</td>;
}

export function Tr({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return <tr className={`border-b border-gray-100 last:border-0 ${muted ? 'text-gray-400' : ''}`}>{children}</tr>;
}

// The consistent replacement for every page's own ad hoc
// "No X yet."/"Couldn't load Y." table row — same padding, same muted tone,
// everywhere a list can be empty.
export function TableEmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-3 py-10 text-center text-sm text-gray-400">
        {children}
      </td>
    </tr>
  );
}

export type BadgeTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

const BADGE_CLASSES: Record<BadgeTone, string> = {
  success: 'bg-green-50 text-green-700 ring-1 ring-inset ring-green-200',
  warning: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200',
  danger: 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-200',
  neutral: 'bg-gray-100 text-gray-600 ring-1 ring-inset ring-gray-200',
  info: 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200',
};

// Clear status badges, everywhere a status/enum value used to render as
// bare uppercase text (order.status, paymentStatus, SOLD_OUT/AVAILABLE,
// isActive, voided/not).
export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${BADGE_CLASSES[tone]}`}>
      {children}
    </span>
  );
}

export function orderStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'CONFIRMED':
    case 'DELIVERED':
      return 'success';
    case 'PENDING_PAYMENT':
    case 'AWAITING_VERIFICATION':
    case 'PREPARING':
    case 'OUT_FOR_DELIVERY':
      return 'warning';
    case 'CANCELLED':
    case 'REFUNDED':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function paymentStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'PAID':
      return 'success';
    case 'PARTIALLY_PAID':
    case 'PENDING_REVIEW':
      return 'warning';
    case 'FAILED':
    case 'REFUNDED':
      return 'danger';
    case 'UNPAID':
    default:
      return 'neutral';
  }
}

export function activeTone(isActive: boolean): BadgeTone {
  return isActive ? 'success' : 'neutral';
}

export function invoiceStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'PAID':
      return 'success';
    case 'PARTIALLY_PAID':
      return 'warning';
    case 'VOID':
      return 'danger';
    case 'OPEN':
    default:
      return 'neutral';
  }
}

export type AdminButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

const BUTTON_BASE = 'rounded-md text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40';
const BUTTON_VARIANTS: Record<AdminButtonVariant, string> = {
  primary: 'bg-fokak-navy px-3 py-1.5 text-white hover:bg-fokak-navy',
  secondary: 'border border-gray-300 bg-white px-3 py-1.5 text-gray-700 hover:bg-gray-50',
  danger: 'border border-red-200 bg-white px-3 py-1.5 text-red-600 hover:bg-red-50',
  ghost: 'text-blue-600 hover:underline disabled:no-underline',
};

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: AdminButtonVariant }) {
  return <button className={`${BUTTON_BASE} ${BUTTON_VARIANTS[variant]} ${className}`} {...props} />;
}

// A submit button sitting in a `flex items-end` row of `<label>` fields —
// every inline "Add X" create-form in the admin panel — needs the exact
// same invisible label-height above it that its sibling fields have, or
// `items-end` bottom-aligns it against the *label+input* stack while the
// button itself is only as tall as its own text, so it floats up into the
// label row instead of sitting flush with the inputs. Real bug found live
// (Box Sizes' "Add box size" button crowding the "Price" label) and
// present identically in every other inline create-form — this is the one
// fixed spot for all of them. `spacerClassName` matches whichever label
// span style the row's own fields use (some are `text-xs`, most are the
// default `text-sm` inherited from the form).
export function FieldButton({
  spacerClassName = 'mb-1 block font-medium',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: AdminButtonVariant; spacerClassName?: string }) {
  return (
    <span className="flex flex-col">
      <span aria-hidden="true" className={`invisible ${spacerClassName}`}>
        &nbsp;
      </span>
      <Button {...props}>{children}</Button>
    </span>
  );
}

// Loading indicators are the one animation exception to the project's design notes'
// disable-under-reduced-motion rule (they represent genuinely unknown-length
// work, not decoration) — same house rule the customer site's LoadingBlock
// already follows.
export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-sm text-gray-500">
      <span
        aria-hidden="true"
        className="h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-gray-600"
      />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <p className="text-sm text-gray-500">{message}</p>
      {action}
    </div>
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
      {children}
    </p>
  );
}

// Consolidated from two near-identical copies (AdminDashboardPage,
// FinanceDashboardPage).
export function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <div className="text-sm text-gray-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-fokak-navy">{value}</div>
      {hint && <div className="mt-1 text-xs text-gray-400">{hint}</div>}
    </div>
  );
}
