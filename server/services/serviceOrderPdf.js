const PDFDocument = require('pdfkit');

const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Recife' });
const dateLabel = value => value && !Number.isNaN(new Date(value).getTime()) ? dateTime.format(new Date(value)) : 'Não informado';
const clean = value => String(value ?? '').replace(/[\u2010-\u2015]/g, '-');

async function fetchCloudinaryImage(url) {
  try {
    const parsed = new URL(url);
    const cloud = process.env.CLOUDINARY_CLOUD_NAME;
    if (!cloud || parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com' || parsed.username || parsed.password || !parsed.pathname.startsWith(`/${cloud}/image/upload/`)) return null;
    if (/\.(webp|gif)$/i.test(parsed.pathname)) parsed.pathname = parsed.pathname.replace('/image/upload/', '/image/upload/c_limit,w_1200,h_900,f_png/');
    const response = await fetch(parsed.href, { redirect: 'error', signal: AbortSignal.timeout(6000) });
    if (!response.ok || !['image/jpeg', 'image/png'].includes((response.headers.get('content-type') || '').split(';')[0])) return null;
    if (Number(response.headers.get('content-length') || 0) > 3_000_000) return null;
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 3_000_000) { await response.body.cancel().catch(() => {}); return null; }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } catch { return null; }
}

async function generateServiceOrderPdf({ order, client, company, technician, imageLoader = fetchCloudinaryImage }) {
  const photoUrls = (order.photos || []).slice(0, 4);
  const [photos, signature] = await Promise.all([
    Promise.all(photoUrls.map(imageLoader)),
    order.signatureUrl ? imageLoader(order.signatureUrl) : Promise.resolve(null),
  ]);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, info: { Title: `Relatório da OS ${order._id}`, Author: clean(company?.name || 'CriaOS') } });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const width = doc.page.width - 96;
    const section = title => { doc.moveDown(0.7).font('Helvetica-Bold').fontSize(12).fillColor('#172554').text(title); doc.moveDown(0.25); };
    const field = (label, value) => { doc.font('Helvetica-Bold').fontSize(9).fillColor('#334155').text(`${label}: `, { continued: true }); doc.font('Helvetica').fillColor('#1e293b').text(clean(value || 'Não informado')); doc.moveDown(0.2); };
    const fittedImage = (buffer, maxWidth, maxHeight, center = false) => {
      const image = doc.openImage(buffer);
      const scale = Math.min(maxWidth / image.width, maxHeight / image.height);
      const displayWidth = image.width * scale;
      const displayHeight = image.height * scale;
      if (doc.y + displayHeight + 12 > doc.page.height - 48) doc.addPage();
      doc.image(image, 48 + (center ? (width - displayWidth) / 2 : 0), doc.y + 6, { width: displayWidth, height: displayHeight });
      doc.y += displayHeight + 12;
    };

    doc.font('Helvetica-Bold').fontSize(22).fillColor('#172554').text('Relatório de ordem de serviço');
    doc.font('Helvetica').fontSize(9).fillColor('#64748b').text(`OS ${clean(order._id)} · Gerado em ${dateLabel(new Date())}`);
    doc.moveDown(0.7).moveTo(48, doc.y).lineTo(48 + width, doc.y).strokeColor('#cbd5e1').stroke();
    section('Identificação');
    field('Empresa', company?.name);
    field('Cliente', client?.name);
    field('Técnico responsável', technician?.name || order.deletedTechnicianName);
    field('Status', { aberta: 'Aberta', em_andamento: 'Em andamento', concluida: 'Concluída', cancelada: 'Cancelada' }[order.status] || order.status);
    field('Chamado', dateLabel(order.calledAt));
    field('Início do atendimento', dateLabel(order.startedAt));
    field('Fim do atendimento', dateLabel(order.finishedAt));
    section('Atendimento');
    field('Solicitação', order.requestDescription);
    field('Serviço realizado', order.serviceDescription);
    field('Horas registradas', `${order.laborHours || 0} h`);
    if (order.hasPending || order.pendingNotes) {
      section('Pendências');
      field('Situação', order.hasPending ? 'Em aberto' : 'Resolvida');
      field('Motivo', { material: 'Falta de material', imprevisto: 'Imprevisto no local', retorno: 'Necessário retorno', outro: 'Outro motivo' }[order.pendingReason] || order.pendingReason);
      field('Detalhes', order.pendingNotes);
    }
    if (order.status === 'cancelada') { section('Cancelamento'); field('Motivo', order.cancellationReason); }
    if (order.checklist?.length) {
      section('Checklist');
      for (const item of order.checklist) doc.font('Helvetica').fontSize(9).fillColor('#1e293b').text(`${item.done ? '[x]' : '[ ]'} ${clean(item.item)}`);
    }
    if (photoUrls.length) {
      section('Fotos do atendimento');
      photoUrls.forEach((url, index) => {
        if (doc.y > doc.page.height - 285) doc.addPage();
        doc.font('Helvetica-Bold').fontSize(9).text(`Foto ${index + 1}`);
        if (photos[index]) {
          try { fittedImage(photos[index], width, 200, true); }
          catch { doc.font('Helvetica').text('Imagem indisponível no PDF. Consulte a OS no sistema.'); }
        } else doc.font('Helvetica').text('Imagem indisponível no PDF. Consulte a OS no sistema.');
        doc.moveDown(0.5);
      });
      if (order.photos.length > photoUrls.length) doc.font('Helvetica').fontSize(9).text(`Mais ${order.photos.length - photoUrls.length} foto(s) disponíveis na OS no sistema.`);
    }
    if (order.signatureUrl) {
      if (doc.y + 160 > doc.page.height - 48) doc.addPage();
      section('Assinatura do cliente');
      if (signature) {
        try { fittedImage(signature, 300, 110); }
        catch { doc.font('Helvetica').fontSize(9).text('Assinatura disponível na OS no sistema.'); }
      } else doc.font('Helvetica').fontSize(9).text('Assinatura disponível na OS no sistema.');
    }
    doc.end();
  });
}

module.exports = { generateServiceOrderPdf, fetchCloudinaryImage };
