import assert from 'node:assert/strict';
import { formatMoneyEsCO, parseMoneyInput, toCanonicalMoneyString } from './money.ts';
import { empresaLabelForEmail } from './empresa.ts';
import { buildCertificadoEmailPayload } from './certificadoEmail.ts';

function eq(actual: unknown, expected: unknown, msg: string) {
  assert.deepEqual(actual, expected, msg);
}

// parseMoneyInput
const cases: [string, number | null][] = [
  ['1500000', 1500000],
  ['1500000,5', 1500000.5],
  ['1500000,50', 1500000.5],
  ['1.500.000,50', 1500000.5],
  ['1.500.000', 1500000],
  ['1,500,000.50', 1500000.5],
  ['1500000.50', 1500000.5],
  ['$ 1.500.000,50', 1500000.5],
  ['COP 1.500.000,50', 1500000.5],
  ['1.50', 1.5],
  ['1.5', 1.5],
  ['1.500', 1500],
  ['0,50', 0.5],
  ['0.50', 0.5],
  ['', null],
  ['   ', null],
  ['abc', null],
  ['1.500.000,5', 1500000.5],
  ['2000', 2000],
  ['2000,00', 2000],
];

for (const [input, expected] of cases) {
  eq(parseMoneyInput(input), expected, `parseMoneyInput(${JSON.stringify(input)})`);
}

eq(toCanonicalMoneyString(1500000.5), '1500000.50', 'canonical');
eq(toCanonicalMoneyString(2000), '2000.00', 'canonical int');
eq(formatMoneyEsCO(1500000.5), '1.500.000,50', 'format es-CO');
eq(formatMoneyEsCO(2000), '2.000,00', 'format es-CO miles');

// format on blur must be parseable back to the same number (no value drift)
for (const n of [0, 0.5, 1.5, 1500, 2000, 1500000.5, 1234567.89]) {
  const formatted = formatMoneyEsCO(n);
  eq(parseMoneyInput(formatted), n, `roundtrip ${n} via ${JSON.stringify(formatted)}`);
}

eq(empresaLabelForEmail('viventta'), 'VIVENTTA', 'viventta');
eq(empresaLabelForEmail('FIRPLAK'), 'FIRPLAK', 'firplak');
eq(empresaLabelForEmail('firplak-home'), 'FIRPLAK HOME', 'firplak-home');
eq(empresaLabelForEmail(''), '', 'empty empresa');
eq(empresaLabelForEmail(undefined), '', 'undefined empresa');

const payloadViventta = buildCertificadoEmailPayload({
  empresa: 'viventta',
  id: 123,
  nombreCliente: 'Acme S.A.S.',
  valorAutorizado: 1500000.5,
  nombreArchivo: 'certificacion_bancaria.pdf',
  archivoUrl: 'https://example.com/cert.pdf',
});

eq(payloadViventta.titulo, '[VIVENTTA] Certificación bancaria - devolución #123', 'asunto viventta');
assert.ok(payloadViventta.contenido.includes('Esta solicitud corresponde a VIVENTTA.'), 'cuerpo menciona VIVENTTA');
assert.ok(payloadViventta.contenido.includes('Se adjunta la certificación bancaria de Acme S.A.S.'), 'cuerpo respeta texto original');
assert.ok(payloadViventta.contenido.includes('Valor autorizado:'), 'cuerpo incluye valor');
eq(payloadViventta.nombreArchivo, 'certificacion_bancaria.pdf', 'nombre archivo');
eq(payloadViventta.archivoUrl, 'https://example.com/cert.pdf', 'url archivo');

const payloadFirplak = buildCertificadoEmailPayload({
  empresa: 'firplak',
  id: '45',
  nombreCliente: 'Cliente Uno',
  nombreArchivo: 'certificacion_bancaria.pdf',
  archivoUrl: 'https://example.com/cert.pdf',
});
eq(payloadFirplak.titulo, '[FIRPLAK] Certificación bancaria - devolución #45', 'asunto firplak');
assert.ok(payloadFirplak.contenido.includes('Esta solicitud corresponde a FIRPLAK.'), 'cuerpo menciona FIRPLAK');
assert.equal(payloadFirplak.contenido.includes('Valor autorizado:'), false, 'sin valor no lo agrega');

const payloadHome = buildCertificadoEmailPayload({
  empresa: 'firplak-home',
  id: 7,
  nombreCliente: 'Cliente Home',
  valorAutorizado: 2000,
  nombreArchivo: 'certificacion_bancaria.pdf',
  archivoUrl: 'https://example.com/cert.pdf',
});
eq(payloadHome.titulo, '[FIRPLAK HOME] Certificación bancaria - devolución #7', 'asunto firplak home');
assert.ok(payloadHome.contenido.includes('FIRPLAK HOME'), 'cuerpo firplak home');

const payloadSinEmpresa = buildCertificadoEmailPayload({
  id: 9,
  nombreCliente: 'Sin empresa',
  nombreArchivo: 'certificacion_bancaria.pdf',
  archivoUrl: 'https://example.com/cert.pdf',
});
eq(payloadSinEmpresa.titulo, 'Certificación bancaria - devolución #9', 'asunto sin empresa no inventa tag');
assert.equal(payloadSinEmpresa.contenido.includes('Esta solicitud corresponde a'), false, 'sin empresa no afirma una');

console.log('OK: money, empresa y correo de certificación (simulación, sin envío)');
