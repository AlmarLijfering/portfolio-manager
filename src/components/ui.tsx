import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { cx, fmtMoney, fmtPct } from '../lib/util';

// ---------- icons (inline, 20px, stroke), same set and style as Household Finance ----------
const P: Record<string, ReactNode> = {
  chev: <path d="M9 6l6 6-6 6" />,
  chevl: <path d="M15 6l-6 6 6 6" />,
  up: <path d="M6 15l6-6 6 6" />,
  down: <path d="M6 9l6 6 6-6" />,
  lock: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  cloud: <path d="M7 18a5 5 0 0 1-.6-10A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z" />,
  home: <path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z" />,
  list: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  layers: <path d="M12 3 2 8l10 5 10-5zM2 13l10 5 10-5M2 17.5l10 5 10-5" />,
  pie: (
    <>
      <path d="M12 3a9 9 0 1 0 9 9h-9z" />
      <path d="M15 3.5A9 9 0 0 1 20.5 9H15z" />
    </>
  ),
  forecast: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />,
  coins: (
    <>
      <ellipse cx="9" cy="7" rx="6" ry="3" />
      <path d="M3 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7M9 15v4c0 1.7 2.7 3 6 3s6-1.3 6-3v-5c0-1.6-2.4-2.9-5.5-3" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  tag: <path d="M3 12V4h8l10 10-8 8zM7.5 8.5h.01" />,
  refresh: <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  check: <path d="M5 12l5 5 9-10" />,
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  edit: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16v4z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="19" cy="12" r="1.5" />
    </>
  ),
  download: <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />,
  upload: <path d="M12 21V9M7 14l5-5 5 5M5 3h14" />,
  alert: <path d="M12 3 2 20h20zM12 10v4M12 17h.01" />,
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
    </>
  ),
  chart: <path d="M3 3v18h18M7 15l3-4 3 2 5-7" />,
  scale: <path d="M12 3v18M5 7h14M5 7l-3 7a4 4 0 0 0 6 0zM19 7l-3 7a4 4 0 0 0 6 0zM8 21h8" />
};
export function Icon({ name, size = 20, className }: { name: string; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name]}
    </svg>
  );
}

// ---------- numbers ----------
export function Money({ v, cur, sign, tone, compact, className }: { v: number | null | undefined; cur?: string; sign?: boolean; tone?: boolean; compact?: boolean; className?: string }) {
  if (v == null || !Number.isFinite(v)) return <span className="money muted">–</span>;
  return (
    <span className={cx('money', tone && v > 0.004 && 'pos', tone && v < -0.004 && 'neg', className)}>
      {fmtMoney(v, { sign, compact })}
      {cur ? <span className="cur">{cur}</span> : null}
    </span>
  );
}
export function Pct({ v, sign = true, tone = true }: { v: number | null | undefined; sign?: boolean; tone?: boolean }) {
  return <span className={cx('money', tone && v != null && v > 0.00005 && 'pos', tone && v != null && v < -0.00005 && 'neg')}>{fmtPct(v, { sign })}</span>;
}

// ---------- inputs ----------
export function Field({ label, help, children, className }: { label: string; help?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('field', className)}>
      <span>{label}</span>
      {children}
      {help ? <small className="help">{help}</small> : null}
    </label>
  );
}

export function Seg<T extends string>({ value, options, onChange, ariaLabel }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; ariaLabel?: string }) {
  return (
    <div className="seg" role="group" aria-label={ariaLabel}>
      {options.map(([k, l]) => (
        <button key={k} type="button" className={cx(value === k && 'on')} aria-pressed={value === k} onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  );
}

// ---------- dialog ----------
export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // with one dialog opened from another, Escape closes only the one on top
    const k = (e: KeyboardEvent) => {
      const all = document.querySelectorAll('.overlay');
      if (e.key === 'Escape' && all[all.length - 1] === box.current) onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" ref={box} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('dialog', wide && 'wide')} role="dialog" aria-modal="true" aria-label={title}>
        <div className="dialog-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer ? <div className="dialog-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub ? <div className="sub">{sub}</div> : null}
      </div>
      {children ? <div className="actions">{children}</div> : null}
    </div>
  );
}

export function Kpi({ label, children, sub }: { label: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div>
      <div className="k-label">{label}</div>
      <div className="k-val">{children}</div>
      {sub ? <div className="k-sub">{sub}</div> : null}
    </div>
  );
}

// ---------- toast ----------
interface ToastMsg {
  text: string;
  action?: { label: string; run: () => void };
}
const ToastCtx = createContext<(t: ToastMsg | string) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<ToastMsg | null>(null);
  useEffect(() => {
    if (!t) return;
    const h = setTimeout(() => setT(null), t.action ? 9000 : 3500);
    return () => clearTimeout(h);
  }, [t]);
  return (
    <ToastCtx.Provider value={(x) => setT(typeof x === 'string' ? { text: x } : x)}>
      {children}
      {t ? (
        <div className="toast" role="status">
          {t.text}
          {t.action ? (
            <button
              onClick={() => {
                t.action!.run();
                setT(null);
              }}
            >
              {t.action.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export function Confirm({ title, body, confirm, danger, onYes, onClose }: { title: string; body: ReactNode; confirm: string; danger?: boolean; onYes: () => void; onClose: () => void }) {
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className={cx('btn', danger ? 'danger' : 'primary')}
            onClick={() => {
              onYes();
              onClose();
            }}
          >
            {confirm}
          </button>
        </>
      }
    >
      <p>{body}</p>
    </Modal>
  );
}

/** Small numeric input that keeps what is typed and reports a number (or null). */
export function NumInput({ value, onChange, placeholder, className, step, ariaLabel }: { value: number | null | undefined; onChange: (v: number | null) => void; placeholder?: string; className?: string; step?: string; ariaLabel?: string }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    if (!focus) setText(value == null ? '' : String(value));
  }, [value, focus]);
  return (
    <input
      className={cx('input num', className)}
      inputMode="decimal"
      value={text}
      placeholder={placeholder}
      aria-label={ariaLabel}
      step={step}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      onChange={(e) => {
        setText(e.target.value);
        const s = e.target.value.trim().replace(/\s/g, '');
        if (!s) return onChange(null);
        const norm = s.includes(',') && !s.includes('.') ? s.replace(',', '.') : s.replace(/,/g, '');
        const n = Number(norm);
        onChange(Number.isFinite(n) ? n : null);
      }}
    />
  );
}
