// Primitives d'interface : sobres, tactiles (cibles ≥ 40 px), cohérentes avec theme.css.

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { IconClose } from './Icons.jsx';

const cx = (...c) => c.filter(Boolean).join(' ');

export function Button({ variant = 'primary', size = 'md', className, children, ...p }) {
  const styles = {
    primary: 'bg-ink text-surface hover:bg-[#2a2a2e] shadow-[var(--dr-shadow-1)]',
    secondary: 'bg-surface text-ink border border-line hover:border-line-strong hover:bg-surface-2 shadow-[var(--dr-shadow-1)]',
    ghost: 'bg-transparent text-ink hover:bg-[rgba(14,14,16,0.05)]',
    danger: 'bg-surface text-bad border border-bad-soft hover:bg-bad-soft',
    accent: 'bg-accent text-surface hover:brightness-110 shadow-[var(--dr-shadow-1)]',
  }[variant];
  const sizes = { sm: 'h-8 px-3 text-[13px] gap-1.5', md: 'h-10 px-4 text-[14px] gap-2', lg: 'h-12 px-5 text-[15px] gap-2' }[size];
  return (
    <button
      type="button"
      className={cx('dr-press inline-flex items-center justify-center whitespace-nowrap rounded-dr font-medium transition-colors disabled:pointer-events-none disabled:opacity-40', styles, sizes, className)}
      {...p}
    >
      {children}
    </button>
  );
}

export function IconButton({ label, className, children, active, ...p }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx('dr-press inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors disabled:opacity-30', active ? 'bg-ink text-surface' : 'text-ink hover:bg-[rgba(14,14,16,0.06)]', className)}
      {...p}
    >
      {children}
    </button>
  );
}

export function Chip({ active, className, children, ...p }) {
  return (
    <button
      type="button"
      className={cx('dr-press h-8 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-medium transition-colors disabled:opacity-40',
        active ? 'border-ink bg-ink text-surface' : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink', className)}
      {...p}
    >
      {children}
    </button>
  );
}

export function Field({ label, hint, children, className }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1.5 block text-[13px] font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-faint">{hint}</span>}
    </label>
  );
}

export function Select({ value, onChange, options, placeholder, className }) {
  return (
    <select className={cx('dr-input appearance-none pr-8', className)} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => {
        const v = typeof o === 'object' ? o.value : o;
        const l = typeof o === 'object' ? o.label : o;
        return <option key={v} value={v}>{l}</option>;
      })}
    </select>
  );
}

export function SectionTitle({ kicker, title, action, className }) {
  return (
    <div className={cx('mb-7 flex flex-wrap items-end justify-between gap-4', className)}>
      <div>
        {kicker && <div className="mb-1.5 text-[13px] font-medium text-muted">{kicker}</div>}
        <h2 className="dr-title text-[28px] sm:text-[34px]">{title}</h2>
      </div>
      {action}
    </div>
  );
}

/** Panneau modal : feuille ancrée en bas sur mobile, fenêtre centrée sur ordinateur. */
export function Sheet({ open, onClose, title, children, footer, wide }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return portal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-[rgba(14,14,16,0.22)] backdrop-blur-[2px]" onClick={onClose} />
      <div className={cx('dr-sheet relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-dr-xl bg-surface shadow-[var(--dr-shadow-3)] sm:m-4 sm:rounded-dr-xl', wide ? 'sm:max-w-5xl' : 'sm:max-w-xl')}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h3 className="dr-title truncate text-[17px]">{title}</h3>
          <IconButton label="Fermer" onClick={onClose}><IconClose /></IconButton>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>,
  );
}

/**
 * Rend un calque plein écran directement dans <body> : aucun ancêtre (animation, transform, z-index)
 * ne peut le piéger sous la navigation. La classe dr-root réapplique typographie et couleurs du module.
 */
export function portal(node) {
  return createPortal(<div className="dr-root">{node}</div>, document.body);
}

export function Spinner({ className }) {
  return <span className={cx('inline-block h-4 w-4 animate-spin rounded-full border border-line-strong border-t-ink', className)} aria-label="Chargement" />;
}

export function Empty({ title, children, action }) {
  return (
    <div className="dr-card flex flex-col items-center px-6 py-16 text-center">
      <p className="dr-title mb-2 text-[18px]">{title}</p>
      {children && <p className="mb-6 max-w-sm text-[13px] text-muted">{children}</p>}
      {action}
    </div>
  );
}

export function Toasts({ toasts }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--dr-nav-height)+env(safe-area-inset-bottom)+28px)] z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-6">
      {toasts.map((t) => (
        <div key={t.id} className={cx('dr-fade pointer-events-auto max-w-md rounded-dr-lg border px-4 py-3 text-[13px] shadow-[var(--dr-shadow-3)]',
          t.tone === 'error' ? 'border-bad-soft bg-bad-soft text-bad' : 'dr-glass border-line text-ink')}>
          {t.message}
        </div>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-1">
      <span className="text-[14px]">{label}</span>
      <button
        type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={cx('relative h-6 w-11 shrink-0 rounded-full transition-colors', checked ? 'bg-accent' : 'bg-line-strong')}
      >
        <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-surface shadow-[var(--dr-shadow-1)] transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
    </label>
  );
}

export function Swatch({ hex, size = 14, className }) {
  return <span className={cx('inline-block shrink-0 rounded-full border border-[rgba(0,0,0,0.08)]', className)} style={{ background: hex, width: size, height: size }} />;
}

/** Contrôle segmenté (choix exclusif court) : style « app » moderne. */
export function Segmented({ value, onChange, options, className }) {
  return (
    <div className={cx('inline-flex rounded-full border border-line bg-surface-2 p-0.5', className)} role="radiogroup">
      {options.map((o) => {
        const v = typeof o === 'object' ? o.value : o;
        const l = typeof o === 'object' ? o.label : o;
        const on = v === value;
        return (
          <button key={v} type="button" role="radio" aria-checked={on} onClick={() => onChange(v)} disabled={o.disabled}
            className={cx('dr-press h-8 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium transition-all disabled:opacity-40',
              on ? 'bg-surface text-ink shadow-[var(--dr-shadow-2)]' : 'text-muted hover:text-ink')}>
            {l}
          </button>
        );
      })}
    </div>
  );
}

export { cx };
