'use client';

import { formatMoneyEsCO, parseMoneyInput, toCanonicalMoneyString } from '@/lib/money';
import { useState } from 'react';

function initialDisplay(value: string | number | undefined): string {
  if (value == null || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value)) {
    return formatMoneyEsCO(value);
  }
  const parsed = parseMoneyInput(String(value));
  return parsed == null ? String(value) : formatMoneyEsCO(parsed);
}

type ValorInputProps = {
  id?: string;
  name?: string;
  required?: boolean;
  className?: string;
  defaultValue?: string | number;
  /** Si se pasa, el input es controlado (el padre guarda el texto). */
  value?: string;
  onChangeText?: (text: string) => void;
  onParsedChange?: (value: number | null) => void;
};

/**
 * Campo de valor: se escribe con libertad y solo se formatea
 * a 2 decimales (es-CO) al salir del campo (blur).
 * Si hay `name`, se envía un hidden con el número canónico (1500000.50).
 */
export default function ValorInput({
  id,
  name,
  required,
  className,
  defaultValue,
  value,
  onChangeText,
  onParsedChange,
}: ValorInputProps) {
  const isControlled = value !== undefined;
  const [internal, setInternal] = useState(() => initialDisplay(defaultValue));
  const text = isControlled ? value : internal;

  const setText = (next: string) => {
    if (!isControlled) setInternal(next);
    onChangeText?.(next);
  };

  const parsed = parseMoneyInput(text);
  const canonical = parsed == null ? '' : toCanonicalMoneyString(parsed);

  const applyFormat = () => {
    const n = parseMoneyInput(text);
    if (n != null) {
      const formatted = formatMoneyEsCO(n);
      if (formatted !== text) setText(formatted);
      onParsedChange?.(n);
    } else {
      onParsedChange?.(null);
    }
  };

  return (
    <>
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        id={id}
        required={required}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={applyFormat}
        className={className}
      />
      {name ? <input type="hidden" name={name} value={canonical} /> : null}
    </>
  );
}
