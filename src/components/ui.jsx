// Primitives d'interface : sobres, tactiles (cibles ≥ 40 px), cohérentes avec theme.css.

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { IconClose } from './Icons.jsx';

const cx = (...c) => c.filter(Boolean).join(' ');

export function Button({ variant = 'primary', size = 'md', className, children, ...p }) {
  const styles = {
    primary: 'bg-ink text-surface border border-ink hover:bg-[#333]',
    secondary: 'bg-surface text-ink border border-line-strong hover:border-ink',
    ghost: 'bg-transparent text-ink border border-transparent hover:bg-accent-soft',
    danger: 'bg-surface text-bad border border-bad-soft hover:bg-bad-soft',
  }[variant];
  const sizes = { sm: 'h-9 px-3 text-xs', md: 'h-11 px-5 text-[0.8rem]', lg: 'h-12 px-6 text-sm' }[size];
  return (
    <button
      type="button"
      className={cx('inline-flex items-center justify-center gap-2 rounded-dr tracking-[0.08em] uppercase font-[450] transition-colors disabled:opacity-40 disabled:pointer-events-none', styles, sizes, className)}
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
      className={cx('inline-flex h-10 w-10 items-center justify-center rounded-dr transition-colors', active ? 'bg-ink text-surface' : 'text-ink hover:bg-accent-soft', className)}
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
      className={cx('h-9 shrink-0 whitespace-nowrap rounded-full border px-4 text-[0.78rem] transition-colors',
        active ? 'border-ink bg-ink text-surface' : 'border-line bg-surface text-ink hover:border-line-strong', className)}
      {...p}
    >
      {children}
    </button>
  );
}

export function Field({ label, hint, children, className }) {
  return (
    <label className={cx('block', className)}>
      <span className="dr-label mb-1.5 block">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}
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
    <div className={cx('mb-6 flex items-end justify-between gap-4', className)}>
      <div>
        {kicker && <div className="dr-label mb-2">{kicker}</div>}
        <h2 className="dr-title text-[2rem] sm:text-[2.6rem]">{title}</h2>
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
      <div className="absolute inset-0 bg-[rgba(26,26,26,0.28)]" onClick={onClose} />
      <div className={cx('dr-sheet relative flex max-h-[92vh] w-full flex-col bg-surface shadow-[var(--dr-shadow-soft)] sm:rounded-dr-lg', wide ? 'sm:max-w-4xl' : 'sm:max-w-xl')}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h3 className="dr-title text-2xl">{title}</h3>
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
    <div className="dr-card flex flex-col items-center px-6 py-14 text-center">
      <p className="dr-title mb-2 text-2xl">{title}</p>
      {children && <p className="mb-6 max-w-sm text-sm text-muted">{children}</p>}
      {action}
    </div>
  );
}

export function Toasts({ toasts }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--dr-nav-height)+env(safe-area-inset-bottom)+12px)] z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6">
      {toasts.map((t) => (
        <div key={t.id} className={cx('dr-fade pointer-events-auto max-w-md rounded-dr border px-4 py-3 text-sm shadow-[var(--dr-shadow-soft)]',
          t.tone === 'error' ? 'border-bad-soft bg-bad-soft text-bad' : 'border-line bg-surface text-ink')}>
          {t.message}
        </div>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-1">
      <span className="text-sm">{label}</span>
      <button
        type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={cx('relative h-6 w-11 shrink-0 rounded-full transition-colors', checked ? 'bg-ink' : 'bg-line-strong')}
      >
        <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-surface transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
    </label>
  );
}

export function Swatch({ hex, size = 14, className }) {
  return <span className={cx('inline-block shrink-0 rounded-full border border-[rgba(0,0,0,0.08)]', className)} style={{ background: hex, width: size, height: size }} />;
}

export { cx };
