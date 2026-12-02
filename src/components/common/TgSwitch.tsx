'use client';

interface TgSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  description?: string;
  id?: string;
}

export function TgSwitch({
  checked,
  onChange,
  disabled = false,
  label,
  description,
  id,
}: TgSwitchProps) {
  const toggleBtn = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? 'bg-[var(--tg-accent)]' : 'bg-[var(--tg-border-strong)]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-5.5' : 'translate-x-0.5'
        }`}
      />
    </button>
  );

  if (!label) {
    return toggleBtn;
  }

  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <label
          htmlFor={id}
          className="cursor-pointer text-sm font-medium text-[var(--tg-text-primary)]"
        >
          {label}
        </label>
        {description ? (
          <p className="text-xs text-[var(--tg-text-secondary)]">
            {description}
          </p>
        ) : null}
      </div>
      {toggleBtn}
    </div>
  );
}
