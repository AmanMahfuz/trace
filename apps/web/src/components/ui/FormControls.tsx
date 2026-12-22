'use client';

import React, { createContext, forwardRef, useContext, useId, useState } from 'react';

const FieldIdContext = createContext<string | undefined>(undefined);

const BASE_CONTROL_CLASSES =
  'w-full min-w-0 rounded-[8px] border text-[14px] text-[#181C1C] placeholder:text-[#6E7977] transition-colors focus:outline-none focus:ring-2';

function getStateClasses(hasError?: boolean): string {
  if (hasError) {
    return 'border-[#BA1A1A] bg-[#FFF5F5] focus:border-[#BA1A1A] focus:ring-[#BA1A1A]/25 disabled:bg-[#F1F4F3] disabled:text-[#6E7977] disabled:border-[#E2E8E5] disabled:cursor-not-allowed';
  }
  return 'border-[#BDC9C6] bg-white focus:border-[#005C55] focus:ring-[#005C55]/25 disabled:bg-[#F1F4F3] disabled:text-[#6E7977] disabled:border-[#E2E8E5] disabled:cursor-not-allowed';
}

export interface FieldProps {
  label?: React.ReactNode;
  htmlFor?: string;
  hint?: React.ReactNode;
  error?: string | null;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  className = '',
  children,
}: FieldProps) {
  const autoId = useId();
  const controlId = htmlFor ?? (label ? autoId : undefined);

  return (
    <FieldIdContext.Provider value={controlId}>
      <div className={`min-w-0 flex flex-col ${className}`}>
        {label ? (
          <label
            htmlFor={controlId}
            className="mb-[6px] text-[12px] font-medium text-[#181C1C] leading-[16px]"
          >
            {label}
            {required ? (
              <span className="text-[#BA1A1A] ml-0.5" aria-hidden="true">
                *
              </span>
            ) : null}
          </label>
        ) : null}
        {children}
        {error ? (
          <p role="alert" className="mt-[4px] text-[12px] text-[#BA1A1A] leading-[16px]">
            {error}
          </p>
        ) : hint ? (
          <p className="mt-[4px] text-[12px] text-[#6E7977] leading-[16px]">{hint}</p>
        ) : null}
      </div>
    </FieldIdContext.Provider>
  );
}

export function FieldStack({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`flex flex-col gap-[16px] ${className}`}>{children}</div>;
}

export interface TextInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  error?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  containerClassName?: string;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { error, leftIcon, rightIcon, className = '', containerClassName = '', id, name, ...props },
  ref
) {
  const fieldId = useContext(FieldIdContext);
  const autoId = useId();
  const resolvedId = id ?? fieldId ?? autoId;
  const resolvedName = name ?? resolvedId;
  const padLeft = leftIcon ? 'pl-[36px]' : 'pl-[12px]';
  const padRight = rightIcon ? 'pr-[36px]' : 'pr-[12px]';

  if (leftIcon || rightIcon) {
    return (
      <div className={`relative flex items-center w-full min-w-0 ${containerClassName}`}>
        {leftIcon ? (
          <span className="pointer-events-none absolute left-[10px] inline-flex items-center justify-center text-[#6E7977]">
            {leftIcon}
          </span>
        ) : null}
        <input
          ref={ref}
          id={resolvedId}
          name={resolvedName}
          aria-invalid={error || undefined}
          className={`${BASE_CONTROL_CLASSES} ${getStateClasses(error)} h-[40px] ${padLeft} ${padRight} ${className}`}
          {...props}
        />
        {rightIcon ? (
          <span className="absolute right-[8px] inline-flex items-center justify-center text-[#3E4947]">
            {rightIcon}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <input
      ref={ref}
      id={resolvedId}
      name={resolvedName}
      aria-invalid={error || undefined}
      className={`${BASE_CONTROL_CLASSES} ${getStateClasses(error)} h-[40px] px-[12px] ${className}`}
      {...props}
    />
  );
});

export interface DateInputProps extends TextInputProps {
  nativeDate?: boolean;
}

export const DateInput = forwardRef<HTMLInputElement, DateInputProps>(function DateInput(
  { nativeDate = false, className = '', ...props },
  ref
) {
  return (
    <TextInput
      ref={ref}
      type={nativeDate ? 'date' : 'text'}
      className={`font-mono tabular-nums ${className}`}
      {...props}
    />
  );
});

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { error, className = '', id, name, ...props },
  ref
) {
  const fieldId = useContext(FieldIdContext);
  const autoId = useId();
  const resolvedId = id ?? fieldId ?? autoId;
  const resolvedName = name ?? resolvedId;

  return (
    <textarea
      ref={ref}
      id={resolvedId}
      name={resolvedName}
      aria-invalid={error || undefined}
      className={`${BASE_CONTROL_CLASSES} ${getStateClasses(error)} min-h-[84px] px-[12px] py-[10px] leading-[20px] ${className}`}
      {...props}
    />
  );
});

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  error?: boolean;
  containerClassName?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { error, className = '', containerClassName = '', children, id, name, ...props },
  ref
) {
  const fieldId = useContext(FieldIdContext);
  const autoId = useId();
  const resolvedId = id ?? fieldId ?? autoId;
  const resolvedName = name ?? resolvedId;

  return (
    <div className={`relative flex items-center w-full min-w-0 ${containerClassName}`}>
      <select
        ref={ref}
        id={resolvedId}
        name={resolvedName}
        aria-invalid={error || undefined}
        className={`${BASE_CONTROL_CLASSES} ${getStateClasses(error)} appearance-none h-[40px] pl-[12px] pr-[36px] ${className}`}
        {...props}
      >
        {children}
      </select>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-[10px] inline-flex items-center justify-center text-[#3E4947]"
      >
        <span className="material-symbols-outlined text-[18px]">expand_more</span>
      </span>
    </div>
  );
});

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, id, className = '', ...props },
  ref
) {
  const autoId = useId();
  const inputId = id ?? autoId;

  return (
    <label
      htmlFor={inputId}
      className={`inline-flex items-center gap-[8px] cursor-pointer select-none text-[14px] text-[#181C1C] ${
        props.disabled ? 'opacity-50 cursor-not-allowed' : ''
      } ${className}`}
    >
      <input
        ref={ref}
        id={inputId}
        name={props.name ?? inputId}
        type="checkbox"
        className="h-[18px] w-[18px] shrink-0 rounded-[4px] border border-[#BDC9C6] bg-white text-[#005C55] accent-[#005C55] focus:outline-none focus:ring-2 focus:ring-[#005C55]/25 disabled:bg-[#F1F4F3] disabled:cursor-not-allowed"
        {...props}
      />
      {label ? <span>{label}</span> : null}
    </label>
  );
});

export interface TagInputProps {
  tags: string[];
  onChange: (nextTags: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
  error?: boolean;
  id?: string;
  'aria-label'?: string;
}

export function TagInput({
  tags,
  onChange,
  placeholder = 'Type and press Enter…',
  disabled = false,
  error = false,
  id,
  'aria-label': ariaLabel,
}: TagInputProps) {
  const fieldId = useContext(FieldIdContext);
  const autoId = useId();
  const resolvedId = id ?? fieldId ?? autoId;
  const [draft, setDraft] = useState('');

  const addTag = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    if (!tags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      onChange([...tags, clean]);
    }
    setDraft('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addTag(draft);
    } else if (e.key === 'Backspace' && !draft && tags.length > 0) {
      onChange(tags.slice(0, -1));
    }
  };

  return (
    <div
      className={`${BASE_CONTROL_CLASSES} ${getStateClasses(error)} min-h-[40px] px-[12px] py-[6px] flex flex-wrap items-center gap-[6px] focus-within:border-[#005C55] focus-within:ring-2 focus-within:ring-[#005C55]/25 ${
        disabled ? 'bg-[#F1F4F3] cursor-not-allowed' : ''
      }`}
    >
      {tags.map((tag, idx) => (
        <span
          key={`${tag}-${idx}`}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-[#E8F3F0] text-[#003733] text-[12px] font-medium"
        >
          <span>{tag}</span>
          {!disabled && (
            <button
              type="button"
              aria-label={`Remove ${tag}`}
              onClick={() => onChange(tags.filter((_, i) => i !== idx))}
              className="text-[#005C55] hover:text-[#181C1C]"
            >
              ×
            </button>
          )}
        </span>
      ))}
      <input
        id={resolvedId}
        name={resolvedId}
        type="text"
        value={draft}
        disabled={disabled}
        aria-label={ariaLabel}
        placeholder={tags.length === 0 ? placeholder : ''}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => addTag(draft)}
        className="min-w-[120px] flex-1 bg-transparent text-[14px] text-[#181C1C] placeholder:text-[#6E7977] focus:outline-none disabled:cursor-not-allowed"
      />
    </div>
  );
}
