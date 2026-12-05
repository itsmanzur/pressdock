import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { X, type LucideIcon } from 'lucide-react';
import type { RecordStatus } from '../schema/types';

export function Modal({
  title,
  description,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const { t } = useTranslation();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  // keyboard users start inside the dialog and return to where they were
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!panel.current?.contains(before)) panel.current?.focus();
    return () => before?.focus?.();
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex animate-fade items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label={title}>
      <div ref={panel} tabIndex={-1} className={`pop flex max-h-[90vh] w-full flex-col outline-none ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <div className="flex items-start gap-3 px-6 pt-5 pb-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg leading-7 font-semibold">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          <button className="btn btn-ghost btn-icon -mt-1 -mr-2" onClick={onClose} aria-label={t('common.close')}>
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto px-6 pb-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 rounded-b-xl border-t border-line bg-canvas px-6 py-3.5">{footer}</div>}
      </div>
    </div>
  );
}

export function FieldWrap({
  label,
  required,
  error,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  const id = useId();
  // The label is not tied to one control (some fields have several), so the wrapper is a named group.
  return (
    <div className="min-w-0" role="group" aria-labelledby={id}>
      <label className="label" id={id}>
        {label}
        {required && <span className="ml-0.5 text-red-600 dark:text-red-400">*</span>}
        {hint && <span className="ml-1.5 text-xs font-normal text-faint">{hint}</span>}
      </label>
      {children}
      {error && <p className="mt-1.5 text-xs text-red-700 dark:text-red-400">{error}</p>}
    </div>
  );
}

/** Button with a floating panel; closes on an outside click, on Escape, or when the content calls `close`. */
export function Popover({
  trigger,
  children,
  align = 'right',
  className = '',
  wrapClass = '',
}: {
  trigger: (p: { open: boolean; toggle: () => void }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  className?: string;
  wrapClass?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      box.current?.querySelector('button')?.focus();
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div ref={box} className={`relative ${wrapClass}`}>
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && <div className={`pop absolute top-full z-40 mt-1.5 ${align === 'right' ? 'right-0' : 'left-0'} ${className}`}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, text, children }: { icon: LucideIcon; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
        <Icon size={26} strokeWidth={1.75} />
      </span>
      <h2 className="text-base font-semibold">{title}</h2>
      {text && <p className="mt-1 max-w-sm text-sm leading-relaxed text-muted">{text}</p>}
      {children && <div className="mt-5 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

/** Scrolling page with a title, used by every screen that is not a data grid. */
export function Page({ title, text, actions, children, width = 'max-w-4xl' }: { title: string; text?: string; actions?: ReactNode; children: ReactNode; width?: string }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className={`mx-auto px-4 py-6 sm:px-8 sm:py-8 ${width}`}>
        <div className="mb-6 flex flex-wrap items-start gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1 basis-64">
            <h1 className="text-2xl leading-8 font-semibold tracking-tight">{title}</h1>
            {text && <p className="mt-1 text-sm text-muted">{text}</p>}
          </div>
          {actions}
        </div>
        {children}
      </div>
    </div>
  );
}

/** Pick one of a few options; behaves like a radio group. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; icon?: LucideIcon }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg bg-sunken p-1">
      {options.map(({ value: v, label: text, icon: Icon }) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => onChange(v)}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-sm ${v === value ? 'bg-surface font-medium text-ink shadow-card dark:bg-edge' : 'text-muted hover:text-ink'}`}
        >
          {Icon && <Icon size={15} />} {text}
        </button>
      ))}
    </div>
  );
}

const AVATAR = ['bg-indigo-600', 'bg-teal-700', 'bg-fuchsia-800', 'bg-amber-700', 'bg-sky-700', 'bg-violet-700'];

/** First letter of the site on a colour that stays the same for that site. */
export function SiteAvatar({ name, seed, size = 'h-9 w-9 text-sm' }: { name: string; seed: string; size?: string }) {
  const n = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 0);
  return (
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-lg font-semibold text-white uppercase ${AVATAR[n % AVATAR.length]} ${size}`}>
      {[...name.trim()][0] ?? '?'}
    </span>
  );
}

export const STATUS_STYLE: Record<RecordStatus, string> = {
  synced: 'tone-green',
  dirty: 'tone-amber',
  new: 'tone-blue',
  deleted: 'tone-neutral',
  conflict: 'tone-red',
};

const STATUS_DOT: Record<RecordStatus, string> = {
  synced: 'bg-emerald-500',
  dirty: 'bg-amber-500',
  new: 'bg-sky-500',
  deleted: 'bg-slate-400',
  conflict: 'bg-red-500',
};

export function StatusBadge({ status }: { status: RecordStatus }) {
  const { t } = useTranslation();
  return (
    <span className={`badge ${STATUS_STYLE[status]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[status]}`} /> {t(`status.${status}`)}
    </span>
  );
}
