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
  res.json({ company: company.name, client: client.name, items: budget.items, total: budget.total, expiresAt: budget.approvalExpiresAt });
}));

router.post('/:token/decision', asyncHandler(async (req, res) => {
  const hash = tokenHash(req.params.token);
  if (!hash) return res.status(404).json({ error: 'Link inválido ou expirado.' });
  const { decision } = z.object({ decision: z.enum(['aprovado', 'recusado']) }).strict().parse(req.body);
  const current = await Budget.findOne({ approvalTokenHash: hash, approvalExpiresAt: { $gt: new Date() }, status: 'enviado', convertedToServiceOrder: false }).select('companyId');
  if (!current || !await Company.exists({ _id: current.companyId, subscriptionStatus: { $ne: 'suspended' } })) return res.status(409).json({ error: 'Este link já foi usado, alterado ou expirou.' });
  const budget = await Budget.findOneAndUpdate(
    { approvalTokenHash: hash, approvalExpiresAt: { $gt: new Date() }, status: 'enviado', convertedToServiceOrder: false },
    { $set: { status: decision, approvalTokenHash: null, approvalExpiresAt: null, approvalDecidedAt: new Date() }, $inc: { __v: 1 } },
    { new: true }
  );
  if (!budget) return res.status(409).json({ error: 'Este link já foi usado, alterado ou expirou.' });
  res.json({ status: budget.status });
}));

module.exports = router;
