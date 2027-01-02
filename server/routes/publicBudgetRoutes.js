const express = require('express');
const rateLimit = require('express-rate-limit');
const crypto = require('node:crypto');
const { z } = require('zod');
const Budget = require('../models/Budget');
const Client = require('../models/Client');
const Company = require('../models/Company');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();
router.use(rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Muitas consultas. Aguarde um minuto.' } }));
router.use((req, res, next) => { res.set('Referrer-Policy', 'no-referrer'); next(); });

function tokenHash(token) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token || '')) return null;
  return crypto.createHash('sha256').update(token).digest('hex');
}

router.get('/:token', asyncHandler(async (req, res) => {
  const hash = tokenHash(req.params.token);
  if (!hash) return res.status(404).json({ error: 'Link inválido ou expirado.' });
  const budget = await Budget.findOne({ approvalTokenHash: hash, approvalExpiresAt: { $gt: new Date() }, status: 'enviado', convertedToServiceOrder: false });
  if (!budget) return res.status(404).json({ error: 'Link inválido ou expirado.' });
  const [company, client] = await Promise.all([
    Company.findById(budget.companyId).select('name subscriptionStatus'),
    Client.findOne({ _id: budget.clientId, companyId: budget.companyId }).select('name'),
  ]);
  if (!company || company.subscriptionStatus === 'suspended' || !client) return res.status(404).json({ error: 'Link inválido ou expirado.' });
  res.json({ number: `ORC-${String(budget._id).toUpperCase()}`, company: company.name, client: client.name, items: budget.items, subtotal: budget.subtotal || budget.items.reduce((sum, item) => sum + item.qty * item.unitPrice, 0), discountPercent: budget.discountPercent || 0, total: budget.total, paymentTerms: budget.paymentTerms, notes: budget.notes, expiresAt: budget.approvalExpiresAt });
}));

router.post('/:token/decision', asyncHandler(async (req, res) => {
  const hash = tokenHash(req.params.token);
  if (!hash) return res.status(404).json({ error: 'Link inválido ou expirado.' });
  const { decision, signatureData } = z.object({ decision: z.enum(['aprovado', 'recusado']), signatureData: z.string().max(90000).optional() }).strict().parse(req.body);
  let signature = null;
  if (decision === 'aprovado' && signatureData) {
    if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(signatureData)) return res.status(400).json({ error: 'Assinatura inválida.' });
    signature = Buffer.from(signatureData.split(',')[1], 'base64');
    if (signature.length > 65000 || !signature.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return res.status(400).json({ error: 'Assinatura inválida.' });
  }
  const current = await Budget.findOne({ approvalTokenHash: hash, approvalExpiresAt: { $gt: new Date() }, status: 'enviado', convertedToServiceOrder: false }).select('companyId');
  if (!current || !await Company.exists({ _id: current.companyId, subscriptionStatus: { $ne: 'suspended' } })) return res.status(409).json({ error: 'Este link já foi usado, alterado ou expirou.' });
  const budget = await Budget.findOneAndUpdate(
    { approvalTokenHash: hash, approvalExpiresAt: { $gt: new Date() }, status: 'enviado', convertedToServiceOrder: false },
    { $set: { status: decision, approvalTokenHash: null, approvalExpiresAt: null, approvalDecidedAt: new Date(), approvalSignature: signature }, $inc: { __v: 1 } },
    { new: true }
  );
  if (!budget) return res.status(409).json({ error: 'Este link já foi usado, alterado ou expirou.' });
  res.json({ status: budget.status });
}));

module.exports = router;
