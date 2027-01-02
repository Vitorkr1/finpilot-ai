const { z } = require('zod');
const crypto = require('node:crypto');
const Budget = require('../models/Budget');
const Company = require('../models/Company');
const Client = require('../models/Client');
const User = require('../models/User');
const ServiceOrder = require('../models/ServiceOrder');
const { getDefaultChecklist } = require('../services/checklistTemplates');
const { generateBudgetPdf } = require('../services/pdf');
const asyncHandler = require('../utils/asyncHandler');
const { logAction } = require('../services/audit');
const v = require('../utils/validation');
const transaction = require('../utils/transaction');

const budgetItemSchema = z.object({
  description: v.name,
  qty: v.quantity,
  unitPrice: v.money,
});

const budgetSchema = z.object({
  clientId: v.objectId,
  items: z.array(budgetItemSchema).max(200).default([]),
  status: z.enum(['rascunho', 'enviado', 'aprovado', 'recusado']).optional(),
  discountPercent: z.number().finite().min(0).max(100).optional(),
  validUntil: v.date.nullable().optional(),
  issuerContact: v.text(300).optional(),
  issuerDocument: v.text(30).optional(),
  issuerAddress: v.text(500).optional(),
  clientContact: v.text(300).optional(),
  paymentTerms: v.text(500).optional(),
  notes: v.text(1000).optional(),
  systemPowerKwp: z.number().finite().min(0).max(1000000).nullable().optional(),
  adminPassword: z.string().min(1).max(256).optional(),
});

async function authorizeDiscount(req, percent, adminPassword) {
  if (percent <= (req.company.budgetDiscountLimit ?? 20)) return;
  if (!adminPassword) throw v.httpError(403, 'Desconto acima do limite. Informe a senha de um administrador da empresa.');
  const admins = await User.find({ companyId: req.user.companyId, role: 'admin', active: true }).select('+passwordHash');
  for (const admin of admins) if (await admin.comparePassword(adminPassword)) return;
  throw v.httpError(403, 'Não foi possível autorizar o desconto. Confira a senha do administrador.');
}

async function assertClientBelongsToCompany(clientId, companyId) {
  const client = await Client.findOne({ _id: clientId, companyId });
  if (!client) {
    const err = new Error('Cliente não encontrado nesta empresa');
    err.status = 400;
    throw err;
  }
}

const list = asyncHandler(async (req, res) => {
  const budgets = await Budget.find({ companyId: req.user.companyId }).sort({ createdAt: -1 });
  res.json(budgets);
});

const getOne = asyncHandler(async (req, res) => {
  const budget = await Budget.findOne({ _id: req.params.id, companyId: req.user.companyId });
  if (!budget) return res.status(404).json({ error: 'Orçamento não encontrado' });
  res.json(budget);
});

const create = asyncHandler(async (req, res) => {
  const { adminPassword, ...data } = budgetSchema.parse(req.body);
  await assertClientBelongsToCompany(data.clientId, req.user.companyId);
  await authorizeDiscount(req, data.discountPercent || 0, adminPassword);
  if (data.validUntil) data.validUntil = new Date(`${data.validUntil}T12:00:00.000Z`);

  const budget = await transaction(async (session) => {
    const reference = await Client.findOneAndUpdate({ _id: data.clientId, companyId: req.user.companyId }, { $inc: { __v: 1 } }, { session });
    if (!reference) throw v.httpError(400, 'Cliente não encontrado nesta empresa.');
    const [created] = await Budget.create([{ ...data, companyId: req.user.companyId }], { session });
    return created;
  });
  await logAction({ companyId: req.user.companyId, userId: req.user._id, action: 'create', entity: 'Budget', entityId: budget._id });
  res.status(201).json(budget);
});

const update = asyncHandler(async (req, res) => {
  const { adminPassword, ...data } = budgetSchema.partial().parse(req.body);
  if (data.clientId) {
    await assertClientBelongsToCompany(data.clientId, req.user.companyId);
  }

  const budget = await transaction(async (session) => {
    const current = await Budget.findOne({ _id: req.params.id, companyId: req.user.companyId }).session(session);
    if (!current) throw v.httpError(404, 'Orçamento não encontrado.');
    if (current.convertedToServiceOrder) throw v.httpError(409, 'Orçamento já convertido em OS não pode ser editado.');
    if (data.discountPercent !== undefined || data.items !== undefined) await authorizeDiscount(req, data.discountPercent ?? current.discountPercent ?? 0, adminPassword);
    if (data.clientId && !await Client.findOneAndUpdate({ _id: data.clientId, companyId: req.user.companyId }, { $inc: { __v: 1 } }, { session })) throw v.httpError(400, 'Cliente não encontrado nesta empresa.');
    Object.assign(current, data);
    if (data.validUntil) current.validUntil = new Date(`${data.validUntil}T12:00:00.000Z`);
    if (current.status === 'aprovado' && Object.keys(data).some(key => key !== 'status')) current.status = 'rascunho';
    current.approvalTokenHash = null;
    current.approvalExpiresAt = null;
    current.approvalDecidedAt = null;
    current.approvalSignature = null;
    await current.save({ session });
    return current;
  });
  await logAction({ companyId: req.user.companyId, userId: req.user._id, action: 'update', entity: 'Budget', entityId: budget._id });
  res.json(budget);
});

const remove = asyncHandler(async (req, res) => {
  const budget = await transaction(async (session) => {
    const budget = await Budget.findOneAndDelete({ _id: req.params.id, companyId: req.user.companyId }).session(session);
    if (!budget) throw v.httpError(404, 'Orçamento não encontrado.');
    if (budget.convertedToServiceOrder || await ServiceOrder.exists({ budgetId: budget._id, companyId: req.user.companyId }).session(session)) throw v.httpError(409, 'Este orçamento está vinculado a uma ordem de serviço.');
    return budget;
  });
  await logAction({ companyId: req.user.companyId, userId: req.user._id, action: 'delete', entity: 'Budget', entityId: budget._id });
  res.status(204).end();
});

const convertToServiceOrder = asyncHandler(async (req, res) => {
  const serviceOrder = await transaction(async (session) => {
    const budget = await Budget.findOneAndUpdate(
      { _id: req.params.id, companyId: req.user.companyId, status: 'aprovado', convertedToServiceOrder: false },
      { $set: { convertedToServiceOrder: true }, $inc: { __v: 1 } }, { new: true, session });
    if (!budget) {
      const exists = await Budget.exists({ _id: req.params.id, companyId: req.user.companyId }).session(session);
      throw v.httpError(exists ? 409 : 404, exists ? 'Apenas orçamentos aprovados e ainda não convertidos podem virar ordem de serviço.' : 'Orçamento não encontrado.');
    }
    const client = await Client.exists({ _id: budget.clientId, companyId: req.user.companyId }).session(session);
    if (!client) throw v.httpError(409, 'O cliente deste orçamento não existe mais.');
    const [order] = await ServiceOrder.create([{
      companyId: req.user.companyId, clientId: budget.clientId, budgetId: budget._id,
      status: 'aberta', checklist: getDefaultChecklist(), calledAt: new Date(),
    }], { session });
    return order;
  });

  await logAction({
    companyId: req.user.companyId,
    userId: req.user._id,
    action: 'convert',
    entity: 'Budget',
    entityId: req.params.id,
    details: { serviceOrderId: serviceOrder._id },
  });

  res.status(201).json(serviceOrder);
});

const downloadPdf = asyncHandler(async (req, res) => {
  const budget = await Budget.findOne({ _id: req.params.id, companyId: req.user.companyId }).select('+approvalSignature');
  if (!budget) return res.status(404).json({ error: 'Orçamento não encontrado' });

  const client = await Client.findOne({ _id: budget.clientId, companyId: req.user.companyId });
  const pdfBuffer = await generateBudgetPdf({ budget, client, company: req.company });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="orcamento-${budget._id}.pdf"`);
  res.send(pdfBuffer);
});

const createApprovalLink = asyncHandler(async (req, res) => {
  const token = crypto.randomBytes(32).toString('base64url');
  const approvalTokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const current = await Budget.findOne({ _id: req.params.id, companyId: req.user.companyId }).select('validUntil');
  if (!current) throw v.httpError(404, 'Orçamento não encontrado.');
  const validUntil = current.validUntil ? new Date(`${current.validUntil.toISOString().slice(0, 10)}T23:59:59-03:00`) : null;
  if (validUntil && validUntil.getTime() <= Date.now()) throw v.httpError(409, 'A validade do orçamento terminou. Atualize a proposta antes de enviar.');
  const expiresAt = new Date(Math.min(Date.now() + 30 * 24 * 60 * 60 * 1000, validUntil?.getTime() ?? Infinity));
  const budget = await Budget.findOneAndUpdate(
    { _id: req.params.id, companyId: req.user.companyId, status: { $in: ['rascunho', 'enviado'] }, convertedToServiceOrder: false, 'items.0': { $exists: true } },
    { $set: { status: 'enviado', approvalTokenHash, approvalExpiresAt: expiresAt, approvalDecidedAt: null, approvalSignature: null }, $inc: { __v: 1 } },
    { new: true }
  );
  if (!budget) throw v.httpError(409, 'Envie um orçamento com itens, ainda não aprovado nem convertido.');
  await logAction({ companyId: req.user.companyId, userId: req.user._id, action: 'share-link', entity: 'Budget', entityId: budget._id });
  res.json({ token, expiresAt });
});

const getSettings = asyncHandler(async (req, res) => {
  res.json({ discountLimit: req.company.budgetDiscountLimit ?? 20 });
});

const updateSettings = asyncHandler(async (req, res) => {
  const { discountLimit } = z.object({ discountLimit: z.number().finite().min(0).max(100) }).strict().parse(req.body);
  await Company.updateOne({ _id: req.user.companyId }, { $set: { budgetDiscountLimit: discountLimit } });
  await logAction({ companyId: req.user.companyId, userId: req.user._id, action: 'discount-limit', entity: 'Company', entityId: req.user.companyId, details: { discountLimit } });
  res.json({ discountLimit });
});

module.exports = { list, getOne, create, update, remove, convertToServiceOrder, downloadPdf, createApprovalLink, getSettings, updateSettings };
