/**
 * Parseo y formato de valores monetarios en estilo es-CO
 * (punto de miles, coma decimal), aceptando también captura en-US.
 */

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Cadena canónica con punto decimal (para hidden input / API). */
export function toCanonicalMoneyString(value: number): string {
  return roundMoney(value).toFixed(2);
}

export function formatMoneyEsCO(value: number, fractionDigits = 2): string {
  return new Intl.NumberFormat('es-CO', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(roundMoney(value));
}

/**
 * Convierte el texto que escribió el usuario a número.
 * Devuelve null si está vacío o no es un número válido.
 *
 * Reglas:
 * - Si hay punto y coma, el último separador es el decimal
 *   (1.500.000,50 → es-CO; 1,500,000.50 → en-US).
 * - Solo comas: una coma con 1-2 decimales es decimal; si no, miles.
 * - Solo puntos: varios puntos son miles; un punto con exactamente 3
 *   dígitos también es miles (es-CO: 1.500 = 1500); 1-2 dígitos son decimales.
 */
export function parseMoneyInput(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? roundMoney(raw) : null;
  }

  let s = String(raw).trim();
  if (!s) return null;

  s = s
    .replace(/COP/gi, '')
    .replace(/\$/g, '')
    .replace(/[\s\u00a0\u202f\u2009]/g, '');

  if (!s || s === '-' || s === '.' || s === ',' || s === '-.' || s === '-,') return null;

  const negative = s.startsWith('-');
  if (negative) s = s.slice(1);

  if (!/^[0-9.,]+$/.test(s)) return null;

  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  if (hasComma && hasDot) {
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > lastDot) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length >= 1 && parts[1].length <= 2) {
      s = parts[0] + '.' + parts[1];
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasDot) {
    const parts = s.split('.');
    if (parts.length > 2) {
      s = s.replace(/\./g, '');
    } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length > 0) {
      s = parts[0] + parts[1];
    }
    // else: keep as decimal (1.5, 1500000.50, 0.5)
  }

  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return roundMoney(negative ? -n : n);
}
