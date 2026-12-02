import { empresaLabelForEmail } from './empresa';

export function formatValorAutorizado(valorAutorizado?: number | null): string {
  if (valorAutorizado == null || !Number.isFinite(valorAutorizado)) return '';
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
  }).format(valorAutorizado);
}

export type CertificadoEmailInput = {
  empresa?: string | null;
  id: string | number;
  nombreCliente?: string | null;
  valorAutorizado?: number | null;
  nombreArchivo: string;
  archivoUrl: string;
};

export type CertificadoEmailPayload = {
  titulo: string;
  contenido: string;
  nombreArchivo: string;
  archivoUrl: string;
  empresa: string;
};

/**
 * Arma el payload del correo de certificación bancaria (asunto y cuerpo)
 * que se envía vía Power Automate al autorizar una devolución.
 * No envía nada: solo construye el JSON.
 */
export function buildCertificadoEmailPayload(input: CertificadoEmailInput): CertificadoEmailPayload {
  const nombreCliente = (input.nombreCliente || 'Cliente').trim() || 'Cliente';
  const empresa = empresaLabelForEmail(input.empresa);
  const titulo = empresa
    ? `[${empresa}] Certificación bancaria - devolución #${input.id}`
    : `Certificación bancaria - devolución #${input.id}`;

  const valFormat = formatValorAutorizado(input.valorAutorizado);
  const empresaLine = empresa
    ? `Esta solicitud corresponde a ${empresa}.`
    : '';
  const detalle = `Se adjunta la certificación bancaria de ${nombreCliente}.${valFormat ? ` Valor autorizado: ${valFormat}` : ''}`;
  const contenido = [empresaLine, detalle].filter(Boolean).join('\n\n');

  return {
    titulo,
    contenido,
    nombreArchivo: input.nombreArchivo,
    archivoUrl: input.archivoUrl,
    empresa,
  };
}
