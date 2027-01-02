const { z } = require('zod');
const FinancialEntry = require('../models/FinancialEntry');
const FinancialReceipt = require('../models/FinancialReceipt');
const asyncHandler = require('../utils/asyncHandler');
const { logAction } = require('../services/audit');
const ServiceOrder = require('../models/ServiceOrder');
const v = require('../utils/validation');
const transaction = require('../utils/transaction');

const entrySchema = z.object({
  type: z.enum(['receita', 'despesa']),
  description: v.name,
  amount: v.money,
  dueDate: v.date,
  relatedServiceOrderId: v.objectId.nullable().optional(),
  category: v.text(100).optional(),
  paymentMethod: v.text(100).optional(),
  counterparty: v.text(200).optional(),
  project: v.text(200).optional(),
  account: v.text(200).optional(),
  distribution: v.text(200).optional(),
  notes: v.text(1000).optional(),
});

const list = asyncHandler(async (req, res) => {
  const filter = { companyId: req.user.companyId };
  const query = z.object({ type: z.enum(['receita', 'despesa']).optional() }).parse(req.query);
  if (query.type) filter.type = query.type;
  const entries = await FinancialEntry.find(filter).sort({ dueDate: 1 });
  res.json(entries);
});

const create = asyncHandler(async (req, res) => {
  const data = entrySchema.parse(req.body);
  if (data.relatedServiceOrderId && !await ServiceOrder.exists({ _id: data.relatedServiceOrderId, companyId: req.user.companyId })) throw v.httpError(400, 'Ordem de serviço não encontrada nesta empresa.');
  const entry = await transaction(async (session) => {
    if (data.relatedServiceOrderId && !await ServiceOrder.findOneAndUpdate({ _id: data.relatedServiceOrderId, companyId: req.user.companyId }, { $inc: { __v: 1 } }, { session })) throw v.httpError(400, 'Ordem de serviço não encontrada nesta empresa.');
    const [created] = await FinancialEntry.create([{ ...data, dueDate: new Date(data.dueDate), companyId: req.user.companyId }], { session });
    return created;
  });
  await logAction({ companyId: req.user.companyId, userId: req.user._id, action: 'create', entity: 'FinancialEntry', entityId: entry._id });
  res.status(201).json(entry);
});

const markPaid = asyncHandler(async (req, res) => {
  const { paidDate } = z.object({ paidDate: v.date.optional() }).strict().parse(req.body || {});
  if (paidDate && new Date(`${paidDate}T00:00:00-03:00`).getTime() > Date.now()) throw v.httpError(400, 'A data da baixa não pode ser futura.');
  const existing = await FinancialEntry.findOne({ _id: req.params.id, companyId: req.user.companyId });
  if (!existing) return res.status(404).json({ error: 'Lançamento não encontrado' });
  if (existing.paidDate) return res.json(existing);
  if (existing.type === 'despesa' && !existing.receiptName) throw v.httpError(400, 'Anexe o comprovante antes de registrar uma saída como paga.');
  const entry = await FinancialEntry.findOneAndUpdate(
    { _id: req.params.id, companyId: req.user.companyId, paidDate: null },
    { paidDate: paidDate ? new Date(`${paidDate}T12:00:00.000Z`) : new Date() },
    { new: true }
  );
  if (!entry) {
    const existing = await FinancialEntry.findOne({ _id: req.params.id, companyId: req.user.companyId });
    if (!existing) return res.status(404).json({ error: 'Lançamento não encontrado' });
    return res.json(existing);
  }
  await logAction({ companyId: req.user.companyId, userId: req.user._id, action: 'mark-paid', entity: 'FinancialEntry', entityId: entry._id });
  res.json(entry);
});

const remove = asyncHandler(async (req, res) => {
  const entry = await FinancialEntry.findOneAndDelete({ _id: req.params.id, companyId: req.user.companyId });
  if (!entry) return res.status(404).json({ error: 'Lançamento não encontrado' });
  await FinancialReceipt.deleteOne({ entryId: entry._id, companyId: req.user.companyId });
  await FinancialReceipt.deleteOne({ entryId: entry._id, companyId: req.user.companyId });
  await logAction({ companyId: req.user.companyId, userId: req.user._id, action: 'delete', entity: 'FinancialEntry', entityId: entry._id });
  res.status(204).end();
});

const uploadReceipt = asyncHandler(async (req, res) => {
  if (!req.file) throw v.httpError(400, 'Selecione um comprovante PDF, JPG ou PNG.');
  const buffer = req.file.buffer;
  const mimeType = req.file.mimetype;
  const valid = mimeType === 'application/pdf' ? buffer.subarray(0, 5).toString('ascii') === '%PDF-' :
    mimeType === 'image/png' ? buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) :
    mimeType === 'image/jpeg' && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  if (!valid) throw v.httpError(400, 'O arquivo não corresponde ao formato informado.');
  const entry = await FinancialEntry.findOne({ _id: req.params.id, companyId: req.user.companyId });
  if (!entry) return res.status(404).json({ error: 'Lançamento não encontrado' });
  if (entry.paidDate && entry.receiptName) throw v.httpError(409, 'O comprovante de um lançamento pago não pode ser substituído.');
  const receiptName = String(req.file.originalname || 'comprovante').replace(/[^\w. -]/g, '_').slice(0, 100);
  await FinancialReceipt.findOneAndUpdate({ entryId: entry._id, companyId: req.user.companyId }, { $set: { data: buffer, mimeType } }, { upsert: true, new: true });
  entry.receiptName = receiptName;
  await entry.save();
  await logAction({ companyId: req.user.companyId, userId: req.user._id, action: 'upload-receipt', entity: 'FinancialEntry', entityId: entry._id });
  res.json(entry);
});

const downloadReceipt = asyncHandler(async (req, res) => {
  const entry = await FinancialEntry.findOne({ _id: req.params.id, companyId: req.user.companyId });
  if (!entry) return res.status(404).json({ error: 'Lançamento não encontrado' });
  const receipt = await FinancialReceipt.findOne({ entryId: entry._id, companyId: req.user.companyId });
  if (!receipt) return res.status(404).json({ error: 'Comprovante não encontrado' });
  res.set('Content-Type', receipt.mimeType);
  res.set('Content-Disposition', `attachment; filename="${entry.receiptName || 'comprovante'}"`);
  res.send(receipt.data);
});

module.exports = { list, create, markPaid, remove, uploadReceipt, downloadReceipt };
