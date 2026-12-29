import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';

export const SectionBlock: React.FC<{
  title: string;
  description?: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, description, rightSlot, children }) => (
  <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 md:p-6">
    <div className="flex flex-wrap items-start justify-between gap-4 pb-4 mb-5 border-b border-slate-100 dark:border-slate-800/80">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
        {description ? (
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
            {description}
          </p>
        ) : null}
      </div>
      {rightSlot ? <div className="shrink-0">{rightSlot}</div> : null}
    </div>
    <div className="space-y-4">{children}</div>
  </section>
);

export const FieldRow: React.FC<{
  label: string;
  hint?: string;
  children: React.ReactNode;
}> = ({ label, hint, children }) => (
  <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-2 md:gap-5 items-start">
    <div className="pt-1">
      <label className="block text-[13px] font-medium text-slate-800 dark:text-slate-200">
        {label}
      </label>
      {hint ? (
        <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">{hint}</p>
      ) : null}
    </div>
    <div className="min-w-0">{children}</div>
  </div>
);

export const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}> = ({ checked, onChange, ariaLabel, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 disabled:cursor-not-allowed ${
      checked ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
        checked ? 'translate-x-6' : 'translate-x-1'
      }`}
    />
  </button>
);

export const ToggleRow: React.FC<{
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}> = ({ label, description, checked, onChange, disabled }) => (
  <div className="flex items-center justify-between gap-4 py-2.5 border-b border-slate-100 dark:border-slate-800/70 last:border-b-0">
    <div className="min-w-0">
      <div className="text-[13px] font-medium text-slate-800 dark:text-slate-200">{label}</div>
      {description ? (
        <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">{description}</div>
      ) : null}
    </div>
    <div className="flex items-center gap-3 shrink-0">
      <span className="text-[12px] text-slate-500 dark:text-slate-400 w-7 text-right">
        {checked ? 'On' : 'Off'}
      </span>
      <ToggleSwitch checked={checked} onChange={onChange} ariaLabel={label} disabled={disabled} />
    </div>
  </div>
);

export const inputClass =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-2 text-[13px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20';

export const TextInput: React.FC<{
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  mono?: boolean;
  disabled?: boolean;
}> = ({ value, onChange, placeholder, mono, disabled }) => (
  <input
    type="text"
    value={value}
    disabled={disabled}
    placeholder={placeholder}
    onChange={(e) => onChange(e.target.value)}
    className={`${inputClass} ${mono ? 'font-mono text-[12px]' : ''}`}
  />
);

export const NumberInput: React.FC<{
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (val: number) => void;
}> = ({ value, min, max, step = 1, suffix, onChange }) => (
  <div className="flex items-center gap-2">
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={Number.isFinite(value) ? value : min}
      onChange={(e) => {
        const parsed = Number(e.target.value);
        if (Number.isFinite(parsed)) onChange(parsed);
      }}
      className={`${inputClass} tabular-nums font-mono max-w-[160px]`}
    />
    {suffix ? (
      <span className="text-[12px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
        {suffix}
      </span>
    ) : null}
  </div>
);

export const ColorField: React.FC<{
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
}> = ({ value, onChange, placeholder = '#0F172A' }) => {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : '#0F172A';
  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        value={safeHex}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        className="h-9 w-11 rounded border border-slate-300 dark:border-slate-700 bg-transparent cursor-pointer shrink-0"
      />
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} font-mono text-[12px] max-w-[160px]`}
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          className="text-[12px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 whitespace-nowrap"
        >
          Clear
        </button>
      ) : null}
    </div>
  );
};

export const StringListEditor: React.FC<{
  items: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  addLabel?: string;
  transform?: (raw: string) => string;
  emptyText?: string;
  mono?: boolean;
}> = ({
  items,
  onChange,
  placeholder,
  addLabel = 'Add',
  transform = (v) => v.trim(),
  emptyText = 'No entries added yet.',
  mono = true,
}) => {
  const [draft, setDraft] = useState('');

  const handleAdd = () => {
    const cleaned = transform(draft);
    if (!cleaned) return;
    if (items.includes(cleaned)) {
      setDraft('');
      return;
    }
    onChange([...items, cleaned]);
    setDraft('');
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          className={`${inputClass} ${mono ? 'font-mono text-[12px]' : ''}`}
        />
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[13px] font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          {addLabel}
        </button>
      </div>
      {items.length === 0 ? (
        <p className="text-[12px] text-slate-500 dark:text-slate-400">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
          {items.map((item) => (
            <li
              key={item}
              className="flex items-center justify-between gap-3 px-3 py-2 text-[12px] bg-slate-50/60 dark:bg-[#0B1120]/60"
            >
              <span className={`truncate ${mono ? 'font-mono' : ''} text-slate-800 dark:text-slate-200`}>
                {item}
              </span>
              <button
                type="button"
                onClick={() => onChange(items.filter((x) => x !== item))}
                aria-label={`Remove ${item}`}
                className="p-1 text-slate-400 hover:text-red-600 transition-colors shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
