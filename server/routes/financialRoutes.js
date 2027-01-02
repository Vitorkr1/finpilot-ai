const express = require('express');
const multer = require('multer');
const { requireAuth, requireTenant, requireRole } = require('../middleware/auth');
const loadCompany = require('../middleware/loadCompany');
const { list, create, markPaid, remove, uploadReceipt, downloadReceipt } = require('../controllers/financialController');

const router = express.Router();
router.param('id', require('../utils/validation').validateId);
router.param('clientId', require('../utils/validation').validateId);

// Financeiro essencial é recurso Basic (Seção 5) — disponível para todos os planos.
router.use(requireAuth, requireTenant, loadCompany, requireRole('admin', 'financeiro'));
const receiptUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 500 * 1024, files: 1, fields: 0, parts: 1 }, fileFilter: (_req, file, callback) => callback(null, ['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimetype)) });
router.get('/', list);
router.post('/', create);
router.post('/:id/receipt', receiptUpload.single('receipt'), uploadReceipt);
router.get('/:id/receipt', downloadReceipt);
router.patch('/:id/mark-paid', markPaid);
router.delete('/:id', remove);

module.exports = router;
