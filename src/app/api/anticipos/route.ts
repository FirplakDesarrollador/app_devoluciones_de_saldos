import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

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

    // Convert valor to number
    const valorNum = parseFloat(String(valor)?.replace(/[^0-9.-]+/g,"")) || 0;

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
        console.error('Excepción al conectar con Power Automate:', paErr);
      }
    }

    return NextResponse.json({ success: true, id: itemId });

  } catch (error: any) {
    console.error('Submit Error (Anticipos):', error);
    return NextResponse.json({ success: false, error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
