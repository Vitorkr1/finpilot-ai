const express = require('express');
const rateLimit = require('express-rate-limit');
const { requireAuth, requireTenant, requireRole } = require('../middleware/auth');
const loadCompany = require('../middleware/loadCompany');
const { list, getOne, create, update, remove, convertToServiceOrder, downloadPdf, createApprovalLink, getSettings, updateSettings } = require('../controllers/budgetController');

const router = express.Router();
router.param('id', require('../utils/validation').validateId);
router.param('clientId', require('../utils/validation').validateId);

router.use(requireAuth, requireTenant, loadCompany);
const discountLimit = rateLimit({ windowMs: 60_000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false, skip: req => req.body?.discountPercent === undefined || Number(req.body.discountPercent) <= (req.company.budgetDiscountLimit ?? 20), message: { error: 'Muitas tentativas de autorizar desconto. Aguarde um minuto.' } });
router.get('/', list);
router.get('/settings', getSettings);
router.patch('/settings', requireRole('admin'), updateSettings);
router.get('/:id', getOne);
router.get('/:id/pdf', downloadPdf);
router.post('/', discountLimit, create);
router.patch('/:id', discountLimit, update);
router.delete('/:id', remove);
router.post('/:id/convert', requireRole('admin', 'financeiro'), convertToServiceOrder);
router.post('/:id/approval-link', requireRole('admin', 'financeiro'), createApprovalLink);

module.exports = router;
