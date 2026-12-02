import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { parseMoneyInput } from '@/lib/money';

const BUCKET_NAME = 'anticipos';

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get('content-type') || '';
    let data: any = {};
    const filesToUpload: File[] = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      data = {
        titulo: formData.get('titulo') as string,
        concepto: formData.get('concepto') as string,
        valor: formData.get('valor') as string,
        tipo: formData.get('tipo') as string,
        observaciones: (formData.get('observaciones') as string) || '',
        solicitanteId: formData.get('solicitanteId') as string,
        solicitanteNombre: formData.get('solicitanteNombre') as string,
        solicitanteEmail: formData.get('solicitanteEmail') as string,
        aprobadorId: formData.get('aprobadorId') as string,
        aprobadorNombre: formData.get('aprobadorNombre') as string,
        aprobadorEmail: formData.get('aprobadorEmail') as string,
        nitProveedor: formData.get('nitProveedor') as string,
        nombreProveedor: formData.get('nombreProveedor') as string,
      };

      const files = formData.getAll('archivos');
      for (const item of files) {
        if (item && typeof item === 'object' && 'arrayBuffer' in item && (item as any).size > 0) {
          filesToUpload.push(item as File);
        }
      }
    } else {
      data = await request.json();
    }

    const { 
      titulo, 
      concepto, 
      valor, 
      tipo, 
      observaciones,
      solicitanteId,
      solicitanteNombre,
      solicitanteEmail,
      aprobadorId,
      aprobadorNombre,
      aprobadorEmail
    } = data;

    // Subir archivos y preparar para Power Automate
    const fileUrls: { nombre: string; url: string }[] = [];
    const filesForPowerAutomate: { nombre: string; base64: string }[] = [];

    if (filesToUpload.length > 0) {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

      for (const file of filesToUpload) {
        const arrayBuffer = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const base64 = buffer.toString('base64');

        filesForPowerAutomate.push({
          nombre: file.name,
          base64: base64
        });

        // Subir a Supabase Storage como respaldo/URL pública
        if (supabaseUrl && supabaseServiceKey) {
          try {
            const supabase = createClient(supabaseUrl, supabaseServiceKey);
            await supabase.storage.createBucket(BUCKET_NAME, { public: true }).catch(() => {});

            const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
            const fileName = `${Date.now()}_${cleanName}`;
            const mimeType = file.type || 'application/octet-stream';

            const { error: uploadErr } = await supabase.storage
              .from(BUCKET_NAME)
              .upload(fileName, buffer, {
                contentType: mimeType,
                upsert: false
              });

            if (uploadErr) {
              console.error(`Failed to upload ${file.name}:`, uploadErr);
            } else {
              const { data: pubData } = supabase.storage.from(BUCKET_NAME).getPublicUrl(fileName);
              fileUrls.push({
                nombre: file.name,
                url: pubData.publicUrl
              });
            }
          } catch (storageErr) {
            console.error('Error procesando archivos en Supabase:', storageErr);
          }
        }
      }
    }

    // Convert valor to number, accepting es-CO (1.500.000,50) and en-US formats
    const valorNum = parseMoneyInput(String(valor ?? '')) ?? 0;

    // 1. Authenticate with Graph API
    const tenantId = process.env.AZURE_TENANT_ID;
    const clientId = process.env.AZURE_CLIENT_ID;
    const clientSecret = process.env.AZURE_CLIENT_SECRET;

    if (!tenantId || !clientId || !clientSecret) {
      console.error('Faltan credenciales de Azure en las variables de entorno.');
      return NextResponse.json({ success: false, error: 'Configuración de servidor incompleta' }, { status: 500 });
    }

    const tokenParams = new URLSearchParams();
    tokenParams.append('client_id', clientId);
    tokenParams.append('scope', 'https://graph.microsoft.com/.default');
    tokenParams.append('client_secret', clientSecret);
    tokenParams.append('grant_type', 'client_credentials');

    const tokenRes = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenParams.toString(),
    });
    
    if (!tokenRes.ok) {
      throw new Error('Failed to get Graph token');
    }

    const tokenData = await tokenRes.json();
    const accessToken = tokenData.access_token;

    const siteId = 'firplaksa.sharepoint.com,61567c23-79a5-4438-a377-2f240de3c001,cbab86be-5337-4c4a-bfa5-29b6803775c3';

    // 2. Resolve SharePoint User IDs (Optional but recommended for Person/Group fields)
    let spAprobadorId = null;
    let spSolicitanteId = null;

    const resolveUser = async (email: string) => {
      if (!email) return null;
      try {
        const userQueryRes = await fetch(`https://graph.microsoft.com/v1.0/sites/${siteId}/lists/User Information List/items?$expand=fields&$filter=fields/EMail eq '${email}'`, {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Prefer': 'HonorNonIndexedQueriesWarningMayFailRandomly'
          }
        });
        if (userQueryRes.ok) {
          const userData = await userQueryRes.json();
          if (userData.value && userData.value.length > 0) {
            return parseInt(userData.value[0].id, 10);
          }
        }
      } catch (err) {
        console.error('Failed to resolve user ID dynamically', err);
      }
      return null;
    };

    spAprobadorId = await resolveUser(aprobadorEmail);
    spSolicitanteId = await resolveUser(solicitanteEmail);

    // Prepare Observaciones with fallback
    let finalObservaciones = observaciones || '';
    finalObservaciones += `\n\n---\nDetalles guardados desde la aplicación:`;
    finalObservaciones += `\nTipo de anticipo (URL): ${tipo}`;
    if (!spSolicitanteId) finalObservaciones += `\nSolicitante: ${solicitanteNombre} (${solicitanteEmail})`;
    if (!spAprobadorId) finalObservaciones += `\nAprobador: ${aprobadorNombre} (${aprobadorEmail})`;

    if (fileUrls.length > 0) {
      const urlsText = fileUrls.map(f => `${f.nombre}: ${f.url}`).join('\n');
      finalObservaciones += `\n\nDocumentos adjuntos:\n${urlsText}`;
    }

    // 3. Find the List ID for "anticipos"
    const listsRes = await fetch(`https://graph.microsoft.com/v1.0/sites/${siteId}/lists`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`
      }
    });

    if (!listsRes.ok) {
      throw new Error('Failed to fetch SharePoint lists');
    }

    const listsData = await listsRes.json();
    const anticiposList = listsData.value.find((l: any) => l.displayName.toLowerCase() === 'anticipos');

    if (!anticiposList) {
      console.error('No se encontró la lista "anticipos" en SharePoint.');
      return NextResponse.json({ error: 'La lista anticipos no existe en SharePoint' }, { status: 404 });
    }

    const listId = anticiposList.id;

    const spData = {
      fields: {
        Title: titulo || 'Sin Título',
        Concepto: concepto || 'Sin Concepto',
        Valor: valorNum,
        Observaciones: finalObservaciones
      } as Record<string, any>
    };
    
    // Si viene proveedor, lo agregamos (asumiendo que los nombres de columna en SharePoint son NITProveedor y Nombreproveedor)
    if (data.nitProveedor) {
      spData.fields.NITProveedor = data.nitProveedor;
    }
    if (data.nombreProveedor) {
      spData.fields.Nombreproveedor = data.nombreProveedor;
    }
    
    if (spAprobadorId) {
      spData.fields.AprobadorLookupId = spAprobadorId;
    }
    
    // Guardar el solicitante (creador) en la nueva columna
    if (spSolicitanteId) {
      // Asumimos que la columna tipo Persona se llama "Creadopor" (internamente)
      spData.fields.CreadoporLookupId = spSolicitanteId;
    }

    console.log('Sending to SharePoint (Anticipos):', JSON.stringify(spData, null, 2));

    const spRes = await fetch(`https://graph.microsoft.com/v1.0/sites/${siteId}/lists/${listId}/items`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(spData)
    });

    if (!spRes.ok) {
      const errText = await spRes.text();
      console.error('SharePoint error (Anticipos):', errText);
      return NextResponse.json({ error: 'Failed to create item in SharePoint', details: errText }, { status: 400 });
    }
    
    const spResult = await spRes.json();
    const itemId = spResult.id;

    // Enviar archivos a Power Automate para agregarlos directamente a los "Datos adjuntos" de SharePoint
    const anticiposWebhookUrl = process.env.POWER_AUTOMATE_ANTICIPOS_WEBHOOK || "https://8c18912a4169ec67aa9b39bdfb7cc3.10.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/20/workflows/7d797e03327f4477b524eb7f4b30accd/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=ixkS3uHc8Y8iV5Rj9k3gVyS9iIvVOXM3O-N7dUSb--c";
    if (anticiposWebhookUrl && filesForPowerAutomate.length > 0) {
      try {
        const payloadPA = {
          id_elemento: parseInt(String(itemId), 10) || itemId,
          archivos: filesForPowerAutomate
        };

        console.log(`Enviando ${filesForPowerAutomate.length} adjuntos a Power Automate para el item ${itemId}...`);
        const paRes = await fetch(anticiposWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payloadPA)
        });

        if (paRes.ok) {
          console.log('Archivos adjuntados exitosamente a SharePoint vía Power Automate');
        } else {
          console.error('Error en Power Automate Webhook:', paRes.status, await paRes.text());
        }
      } catch (paErr) {
        console.error('Excepción al conectar con Power Automate (archivos):', paErr);
      }
    }

    // Enviar correo de confirmación al solicitante/creador del anticipo
    const confirmacionWebhookUrl = process.env.POWER_AUTOMATE_ANTICIPO_CREADO_WEBHOOK || "https://8c18912a4169ec67aa9b39bdfb7cc3.10.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/08/workflows/3d848582fc52441d928520c7c304cd39/triggers/manual/paths/invoke?api-version=1";
    if (confirmacionWebhookUrl && solicitanteEmail) {
      try {
        const valorFormateado = new Intl.NumberFormat('es-CO', {
          style: 'currency',
          currency: 'COP',
          minimumFractionDigits: 0,
        }).format(valorNum);

        const fechaRegistro = new Date().toLocaleString('es-CO', {
          timeZone: 'America/Bogota',
          dateStyle: 'long',
          timeStyle: 'short',
        });

        const tituloCorreo = `Confirmación: Solicitud de Anticipo registrada #${itemId} - ${titulo || 'Sin Título'}`;

        const contenidoHtml = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 650px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; color: #1e293b;">
  <div style="background-color: #003366; color: #ffffff; padding: 22px 24px; text-align: center;">
    <h1 style="margin: 0; font-size: 20px; font-weight: 700; letter-spacing: 0.5px;">FIRPLAK S.A.</h1>
    <p style="margin: 6px 0 0; font-size: 14px; opacity: 0.9;">Confirmación de Solicitud de Anticipo</p>
  </div>
  
  <div style="padding: 24px;">
    <p style="font-size: 15px; margin-top: 0; color: #1e293b;">Hola <strong>${solicitanteNombre || 'Colaborador/a'}</strong>,</p>
    <p style="font-size: 14px; line-height: 1.5; color: #334155;">
      Te confirmamos que tu solicitud de anticipo ha sido registrada exitosamente en el sistema con el radicado <strong>#${itemId}</strong>. A continuación, encontrarás el resumen de los datos registrados:
    </p>

    <table style="width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 14px;">
      <tbody>
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 12px; font-weight: 600; color: #64748b; width: 38%; background-color: #f8fafc;">N° Radicado</td>
          <td style="padding: 10px 12px; font-weight: 700; color: #003366;">#${itemId}</td>
        </tr>
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 12px; font-weight: 600; color: #64748b; background-color: #f8fafc;">Título / Referencia</td>
          <td style="padding: 10px 12px; color: #1e293b; font-weight: 500;">${titulo || 'Sin Título'}</td>
        </tr>
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 12px; font-weight: 600; color: #64748b; background-color: #f8fafc;">Concepto</td>
          <td style="padding: 10px 12px; color: #1e293b;">${concepto || 'Sin Concepto'}</td>
        </tr>
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 12px; font-weight: 600; color: #64748b; background-color: #f8fafc;">Tipo de Anticipo</td>
          <td style="padding: 10px 12px; color: #1e293b;">${tipo ? tipo.toUpperCase() : 'GENERAL'}</td>
        </tr>
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 12px; font-weight: 600; color: #64748b; background-color: #f8fafc;">Valor Solicitado</td>
          <td style="padding: 10px 12px; font-weight: 700; color: #15803d; font-size: 15px;">${valorFormateado}</td>
        </tr>
        ${data.nombreProveedor ? `
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 12px; font-weight: 600; color: #64748b; background-color: #f8fafc;">Proveedor</td>
          <td style="padding: 10px 12px; color: #1e293b;">${data.nombreProveedor} ${data.nitProveedor ? `(NIT: ${data.nitProveedor})` : ''}</td>
        </tr>` : ''}
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 12px; font-weight: 600; color: #64748b; background-color: #f8fafc;">Aprobador Asignado</td>
          <td style="padding: 10px 12px; color: #1e293b;">${aprobadorNombre || 'Sin asignar'} ${aprobadorEmail ? `(${aprobadorEmail})` : ''}</td>
        </tr>
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 12px; font-weight: 600; color: #64748b; background-color: #f8fafc;">Archivos Adjuntos</td>
          <td style="padding: 10px 12px; color: #1e293b;">${filesToUpload.length > 0 ? `${filesToUpload.length} archivo(s)` : 'Ninguno'}</td>
        </tr>
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 12px; font-weight: 600; color: #64748b; background-color: #f8fafc;">Fecha y Hora de Radicación</td>
          <td style="padding: 10px 12px; color: #1e293b;">${fechaRegistro}</td>
        </tr>
        ${observaciones ? `
        <tr>
          <td style="padding: 10px 12px; font-weight: 600; color: #64748b; background-color: #f8fafc;">Observaciones</td>
          <td style="padding: 10px 12px; color: #1e293b; white-space: pre-line;">${observaciones}</td>
        </tr>` : ''}
      </tbody>
    </table>

    <div style="background-color: #f0fdf4; border-left: 4px solid #16a34a; padding: 12px 16px; margin: 20px 0; border-radius: 4px;">
      <p style="margin: 0; font-size: 13px; color: #166534; line-height: 1.4;">
        <strong>Estado actual:</strong> Tu solicitud se encuentra pendiente de revisión por parte del aprobador asignado. Te notificaremos cuando haya una novedad o decisión sobre tu solicitud.
      </p>
    </div>
  </div>

  <div style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px; text-align: center; font-size: 12px; color: #94a3b8;">
    <p style="margin: 0;">Portal de Anticipos y Devoluciones — Firplak S.A.</p>
    <p style="margin: 4px 0 0;">Este es un mensaje generado automáticamente, por favor no responda directamente a este correo.</p>
  </div>
</div>
        `.trim();

        const notifPayload = {
          correo: solicitanteEmail,
          titulo: tituloCorreo,
          contenido: contenidoHtml
        };

        const headers: Record<string, string> = {
          'Content-Type': 'application/json'
        };

        // Si la URL no tiene firma SAS ('sig='), se autentica con Bearer token de Azure AD
        if (!confirmacionWebhookUrl.includes('sig=')) {
          try {
            const flowTokenParams = new URLSearchParams({
              client_id: clientId,
              client_secret: clientSecret,
              scope: 'https://service.flow.microsoft.com//.default',
              grant_type: 'client_credentials'
            });
            const flowTokenRes = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: flowTokenParams.toString()
            });
            if (flowTokenRes.ok) {
              const flowTokenData = await flowTokenRes.json();
              if (flowTokenData.access_token) {
                headers['Authorization'] = `Bearer ${flowTokenData.access_token}`;
              }
            }
          } catch (tokenErr) {
            console.error('Error obteniendo token para Power Automate webhook:', tokenErr);
          }
        }

        console.log(`Enviando correo de confirmación de anticipo a ${solicitanteEmail} (item ${itemId})...`);
        const confirmRes = await fetch(confirmacionWebhookUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(notifPayload)
        });

        if (confirmRes.ok) {
          console.log(`Correo de confirmación enviado exitosamente a ${solicitanteEmail}`);
        } else {
          console.error('Error al enviar correo de confirmación a Power Automate:', confirmRes.status, await confirmRes.text());
        }
      } catch (confirmErr) {
        console.error('Excepción al enviar confirmación de anticipo a Power Automate:', confirmErr);
      }
    }

    return NextResponse.json({ success: true, id: itemId });

  } catch (error: any) {
    console.error('Submit Error (Anticipos):', error);
    return NextResponse.json({ success: false, error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
