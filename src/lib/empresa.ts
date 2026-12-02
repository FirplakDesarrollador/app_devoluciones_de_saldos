export const EMPRESA_SLUGS = ['firplak', 'firplak-home', 'viventta'] as const;
export type EmpresaSlug = (typeof EMPRESA_SLUGS)[number];

/** Etiqueta para UI (página de aprobación, títulos). */
export const EMPRESA_LABELS: Record<string, string> = {
  firplak: 'Firplak',
  'firplak-home': 'Firplak Home',
  viventta: 'Viventta',
};

/**
 * Etiqueta en mayúsculas para el correo de certificación bancaria,
 * de modo que se distinga claramente en qué banco inscribir la cuenta.
 */
const EMPRESA_EMAIL_LABELS: Record<string, string> = {
  firplak: 'FIRPLAK',
  'firplak-home': 'FIRPLAK HOME',
  viventta: 'VIVENTTA',
};

export function normalizeEmpresa(empresa: string | null | undefined): string {
  return (empresa || '').trim().toLowerCase();
}

/** FIRPLAK, FIRPLAK HOME, VIVENTTA. Vacío si no hay dato. */
export function empresaLabelForEmail(empresa: string | null | undefined): string {
  const key = normalizeEmpresa(empresa);
  if (!key) return '';
  return EMPRESA_EMAIL_LABELS[key] || key.toUpperCase();
}
