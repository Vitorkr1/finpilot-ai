const { z } = require('zod');
const ServiceOrder = require('../models/ServiceOrder');
const Client = require('../models/Client');
const User = require('../models/User');
const StockItem = require('../models/StockItem');
const { getTemplate, getDefaultChecklist } = require('../services/checklistTemplates');
const cloudinary = require('../services/cloudinary');
const asyncHandler = require('../utils/asyncHandler');
const { logAction } = require('../services/audit');
const v = require('../utils/validation');
const transaction = require('../utils/transaction');
const { dateTime, openingFields, executionFields, validateAttendance, attendanceUpdate } = require('../services/serviceOrderData');
const { lockTechnician } = require('../services/teamAccess');
const { generateServiceOrderPdf } = require('../services/serviceOrderPdf');

const addMaterialSchema = z.object({
  stockItemId: v.objectId,
  qty: v.quantity.refine((value) => value > 0),
});

const createSchema = z.object({
  clientId: v.objectId,
  technicianId: v.objectId.optional(),
  segment: z.enum(['eletrica', 'solar', 'ar_condicionado', 'seguranca', 'manutencao', 'outro']).optional(),
  laborHours: v.quantity.optional(),
  ...openingFields,
}).strict();

const updateSchema = z.object({
  clientId: v.objectId.optional(),
  segment: z.enum(['eletrica', 'solar', 'ar_condicionado', 'seguranca', 'manutencao', 'outro']).optional(),
  technicianId: v.objectId.nullable().optional(),
  status: z.enum(['aberta', 'em_andamento', 'concluida', 'cancelada']).optional(),
  cancellationReason: z.string().trim().max(2000).optional(),
  laborHours: v.quantity.optional(),
  checklist: z.array(z.object({ item: v.name, done: z.boolean() })).max(200).optional(),
  ...openingFields,
  ...executionFields,
  expectedUpdatedAt: dateTime.optional(),
}).strict().refine((data) => Object.keys(data).some((key) => key !== 'expectedUpdatedAt'));

const list = asyncHandler(async (req, res) => {
  const filter = { companyId: req.user.companyId };
  const query = z.object({ status: z.enum(['aberta', 'em_andamento', 'concluida', 'cancelada']).optional(), technicianId: v.objectId.optional() }).parse(req.query);
  if (query.status) filter.status = query.status;
  if (query.technicianId) filter.technicianId = query.technicianId;
  if (req.user.role === 'tecnico') filter.technicianId = req.user._id;
  const orders = await ServiceOrder.find(filter).sort({ createdAt: -1 });
  res.json(orders);
});

const getOne = asyncHandler(async (req, res) => {
  const order = await ServiceOrder.findOne({ _id: req.params.id, companyId: req.user.companyId, ...(req.user.role === 'tecnico' ? { technicianId: req.user._id } : {}) });
  if (!order) return res.status(404).json({ error: 'Ordem de serviço não encontrada' });
  res.json(order);
});

const downloadReport = asyncHandler(async (req, res) => {
  const order = await ServiceOrder.findOne({ _id: req.params.id, companyId: req.user.companyId, ...(req.user.role === 'tecnico' ? { technicianId: req.user._id } : {}) });
  if (!order) return res.status(404).json({ error: 'Ordem de serviço não encontrada' });
  const [client, technician] = await Promise.all([
    Client.findOne({ _id: order.clientId, companyId: req.user.companyId }),
    order.technicianId ? User.findOne({ _id: order.technicianId, companyId: req.user.companyId }).select('name') : Promise.resolve(null),
  ]);
  const pdf = await generateServiceOrderPdf({ order, client, company: req.company, technician });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="relatorio-os-${order._id}.pdf"`);
  res.send(pdf);
});

const create = asyncHandler(async (req, res) => {
  const data = createSchema.parse(req.body);
  if (!data.calledAt) data.calledAt = new Date().toISOString();
  validateAttendance(data);

  const client = await Client.findOne({ _id: data.clientId, companyId: req.user.companyId });
  if (!client) return res.status(400).json({ error: 'Cliente não encontrado nesta empresa' });

  if (data.technicianId) {
    const tech = await User.findOne({ _id: data.technicianId, companyId: req.user.companyId, active: true, role: 'tecnico' });
    if (!tech) return res.status(400).json({ error: 'Técnico não encontrado nesta empresa' });
  }

  // Pro: checklist dinâmico por segmento. Basic: checklist fixo simples (Seção 5).
  const checklist = req.company.plan === 'pro' && data.segment ? getTemplate(data.segment) : getDefaultChecklist();

  const order = await transaction(async (session) => {
    const reference = await Client.findOneAndUpdate({ _id: data.clientId, companyId: req.user.companyId }, { $inc: { __v: 1 } }, { session });
    if (!reference) throw v.httpError(400, 'Cliente não encontrado nesta empresa.');
    await lockTechnician(data.technicianId, req.user.companyId, session);
    const [created] = await ServiceOrder.create([{ ...data, companyId: req.user.companyId, checklist }], { session });
    return created;
  });
  await logAction({ companyId: req.user.companyId, userId: req.user._id, action: 'create', entity: 'ServiceOrder', entityId: order._id });
  res.status(201).json(order);
});

const update = asyncHandler(async (req, res) => {
  const { expectedUpdatedAt, ...data } = updateSchema.parse(req.body);
  if (req.user.role === 'tecnico' && ['clientId', 'segment', 'technicianId', 'laborHours', 'calledAt', 'requestDescription'].some((key) => key in data)) throw v.httpError(403, 'Técnicos podem registrar a execução, o checklist e as pendências das próprias ordens. Os dados do chamado e a atribuição são alterados pelo administrador.');
  if (req.user.role === 'financeiro' && ['clientId', 'segment', 'technicianId', 'laborHours', 'calledAt', 'requestDescription'].some((key) => key in data)) throw v.httpError(403, 'A edição dos dados da OS é exclusiva do administrador. O financeiro pode registrar o atendimento.');

  const scope = { _id: req.params.id, companyId: req.user.companyId, ...(req.user.role === 'tecnico' ? { technicianId: req.user._id } : {}) };
  const current = await ServiceOrder.findOne(scope).lean();
  if (!current) return res.status(404).json({ error: 'Ordem de serviço não encontrada' });
  if (expectedUpdatedAt && new Date(expectedUpdatedAt).getTime() !== current.updatedAt.getTime()) throw v.httpError(409, 'Esta OS foi alterada por outra pessoa. Feche o atendimento, atualize a lista e abra novamente para conferir os dados antes de salvar.');

  const isCancellation = data.status === 'cancelada' && current.status !== 'cancelada';
  if (data.status === 'cancelada' && current.status === 'cancelada') throw v.httpError(409, 'Esta OS já está cancelada. O motivo original foi preservado.');
  if (current.status === 'cancelada' && data.status && data.status !== 'cancelada') throw v.httpError(409, 'Uma OS cancelada não pode ser reaberta por esta operação. O histórico de cancelamento precisa ser preservado.');
  if (data.cancellationReason !== undefined && !isCancellation) throw v.httpError(400, 'O motivo só pode ser informado durante o cancelamento da OS.');
  if (isCancellation && !data.cancellationReason?.trim()) throw v.httpError(400, 'Informe o motivo do cancelamento da OS.');

  const patch = attendanceUpdate(current, data);
  if (isCancellation) {
    patch.cancellationReason = data.cancellationReason.trim();
    patch.cancelledAt = new Date();
    patch.cancelledBy = req.user._id;
    patch.cancelledByName = req.user.name || req.user.email || 'Usuário não identificado';
  }

  if (data.clientId && String(data.clientId) !== String(current.clientId)) {
    if (current.budgetId) throw v.httpError(409, 'Esta OS veio de um orçamento. O cliente não pode ser alterado.');
    const [appointment, financial] = await Promise.all([
      require('../models/Appointment').exists({ companyId: req.user.companyId, serviceOrderId: current._id }),
      require('../models/FinancialEntry').exists({ companyId: req.user.companyId, relatedServiceOrderId: current._id }),
    ]);
    if (appointment || financial) throw v.httpError(409, 'Esta OS possui agendamento ou lançamento financeiro vinculado. O cliente não pode ser alterado.');
    const client = await Client.findOne({ _id: data.clientId, companyId: req.user.companyId });
    if (!client) throw v.httpError(400, 'Cliente não encontrado nesta empresa');
  }

  if (data.technicianId) {
    const tech = await User.findOne({ _id: data.technicianId, companyId: req.user.companyId, active: true, role: 'tecnico' });
    if (!tech) return res.status(400).json({ error: 'Técnico não encontrado nesta empresa' });
  }

  const save = (session) => ServiceOrder.findOneAndUpdate(
    { ...scope, updatedAt: current.updatedAt, __v: current.__v },
    { $set: { ...patch, ...('technicianId' in data ? { deletedTechnicianName: '' } : {}) }, $inc: { __v: 1 } },
    { new: true, runValidators: true, ...(session ? { session } : {}) }
  );
  const order = 'technicianId' in data ? await transaction(async (session) => {
    await lockTechnician(data.technicianId, req.user.companyId, session);
    return save(session);
  }) : await save();
  if (!order) throw v.httpError(409, 'Esta OS foi alterada durante o salvamento. Atualize a lista e confira os dados antes de tentar novamente.');
  await logAction({
    companyId: req.user.companyId, userId: req.user._id,
    action: isCancellation ? 'cancel' : 'update', entity: 'ServiceOrder', entityId: order._id,
    ...(isCancellation ? { details: { reason: order.cancellationReason, cancelledAt: order.cancelledAt } } : {}),
  });
  res.json(order);
});

const checkDeletion = asyncHandler(async (req, res) => {
  const order = await ServiceOrder.findOne({ _id: req.params.id, companyId: req.user.companyId }).select('companyId status').lean();
  if (!order) throw v.httpError(404, 'Ordem de serviço não encontrada.');
  res.json({ canDelete: false, reasons: ['Ordens de serviço são registros operacionais e não podem ser excluídas permanentemente. Cancele a OS informando o motivo para preservar o histórico.'], status: order.status });
});

const remove = asyncHandler(async (req, res) => {
  const exists = await ServiceOrder.exists({ _id: req.params.id, companyId: req.user.companyId });
  if (!exists) throw v.httpError(404, 'Ordem de serviço não encontrada.');
  throw v.httpError(409, 'A exclusão permanente de ordens de serviço foi desativada. Para encerrar a OS, use Cancelar OS e informe o motivo.');
});

const checklistTemplate = asyncHandler(async (req, res) => {
  res.json({ checklist: getTemplate(req.params.segment) });
});

// Estoque é recurso Pro (Seção 5): baixa automática no estoque ao registrar
// material usado na OS. Decrementa de forma atômica (só se houver saldo).
const addMaterial = asyncHandler(async (req, res) => {
  const { stockItemId, qty } = addMaterialSchema.parse(req.body);

  const order = await transaction(async (session) => {
    const scope = { _id: req.params.id, companyId: req.user.companyId, ...(req.user.role === 'tecnico' ? { technicianId: req.user._id } : {}) };
    const exists = await ServiceOrder.exists(scope).session(session);
    if (!exists) throw v.httpError(404, 'Ordem de serviço não encontrada.');
    const stockItem = await StockItem.findOneAndUpdate(
      { _id: stockItemId, companyId: req.user.companyId, quantity: { $gte: qty } },
      { $inc: { quantity: -qty } }, { new: true, session });
    if (!stockItem) throw v.httpError(409, 'Estoque insuficiente ou item não encontrado.');
    return ServiceOrder.findOneAndUpdate(scope, { $push: { materialsUsed: { stockItemId, qty } } }, { new: true, runValidators: true, session });
  });

  await logAction({
    companyId: req.user.companyId,
    userId: req.user._id,
    action: 'add-material',
    entity: 'ServiceOrder',
    entityId: order._id,
    details: { stockItemId, qty },
  });

  res.status(201).json(order);
});

// Fotos e assinatura da OS vão para o Cloudinary (Seção 3/11) — nunca para o
// disco local, que some a cada reinício/deploy no Render free.
const addPhoto = asyncHandler(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Envie um arquivo de imagem no campo "photo"' });

  const order = await ServiceOrder.findOne({ _id: req.params.id, companyId: req.user.companyId, ...(req.user.role === 'tecnico' ? { technicianId: req.user._id } : {}) });
  if (!order) return res.status(404).json({ error: 'Ordem de serviço não encontrada' });

  const url = await cloudinary.uploadBuffer(req.file.buffer, `criaos/${req.user.companyId}/service-orders`);
  const updated = await ServiceOrder.findOneAndUpdate({ _id: order._id, companyId: req.user.companyId, ...(req.user.role === 'tecnico' ? { technicianId: req.user._id } : {}) }, { $push: { photos: url } }, { new: true });
  if (!updated) throw v.httpError(409, 'A ordem de serviço foi removida durante o envio.');

  await logAction({ companyId: req.user.companyId, userId: req.user._id, action: 'add-photo', entity: 'ServiceOrder', entityId: order._id });
  res.status(201).json(updated);
});

const setSignature = asyncHandler(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Envie um arquivo de imagem no campo "signature"' });

  const order = await ServiceOrder.findOne({ _id: req.params.id, companyId: req.user.companyId, ...(req.user.role === 'tecnico' ? { technicianId: req.user._id } : {}) });
  if (!order) return res.status(404).json({ error: 'Ordem de serviço não encontrada' });

  if (order.signatureUrl || order.status === 'cancelada') throw v.httpError(409, 'Esta OS já foi assinada ou cancelada.');
  const url = await cloudinary.uploadBuffer(req.file.buffer, `criaos/${req.user.companyId}/signatures`);
  const updated = await ServiceOrder.findOneAndUpdate({ _id: order._id, companyId: req.user.companyId, signatureUrl: null, status: { $ne: 'cancelada' }, ...(req.user.role === 'tecnico' ? { technicianId: req.user._id } : {}) }, { $set: { signatureUrl: url } }, { new: true });
  if (!updated) throw v.httpError(409, 'A ordem foi removida ou atribuída a outro técnico durante o envio.');

  await logAction({ companyId: req.user.companyId, userId: req.user._id, action: 'set-signature', entity: 'ServiceOrder', entityId: order._id });
  res.status(201).json(updated);
});

module.exports = { list, getOne, downloadReport, create, update, remove, checkDeletion, checklistTemplate, addMaterial, addPhoto, setSignature };
