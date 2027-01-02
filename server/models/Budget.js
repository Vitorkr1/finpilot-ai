const mongoose = require('mongoose');

const STATUSES = ['rascunho', 'enviado', 'aprovado', 'recusado'];

const budgetItemSchema = new mongoose.Schema(
  {
    description: { type: String, required: true, trim: true },
    qty: { type: Number, required: true, min: 0 },
    unitPrice: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const budgetSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
    clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true },
    items: { type: [budgetItemSchema], default: [] },
    total: { type: Number, default: 0 },
    subtotal: { type: Number, default: 0 },
    discountPercent: { type: Number, min: 0, max: 100, default: 0 },
    validUntil: { type: Date, default: null },
    issuerContact: { type: String, default: '', trim: true },
    issuerDocument: { type: String, default: '', trim: true },
    issuerAddress: { type: String, default: '', trim: true },
    clientContact: { type: String, default: '', trim: true },
    paymentTerms: { type: String, default: '', trim: true },
    notes: { type: String, default: '', trim: true },
    systemPowerKwp: { type: Number, default: null, min: 0 },
    status: { type: String, enum: STATUSES, default: 'rascunho' },
    convertedToServiceOrder: { type: Boolean, default: false },
    approvalTokenHash: { type: String, default: null, select: false },
    approvalExpiresAt: { type: Date, default: null },
    approvalDecidedAt: { type: Date, default: null },
    approvalSignature: { type: Buffer, default: null, select: false },
  },
  { timestamps: true, optimisticConcurrency: true }
);

budgetSchema.index({ companyId: 1, clientId: 1 });
budgetSchema.index({ approvalTokenHash: 1 }, { unique: true, partialFilterExpression: { approvalTokenHash: { $type: 'string' } } });

budgetSchema.pre('validate', function computeTotal(next) {
  this.subtotal = Math.round(this.items.reduce((sum, item) => sum + Math.round(item.qty * item.unitPrice * 100), 0)) / 100;
  this.total = Math.round(this.subtotal * (100 - (this.discountPercent || 0))) / 100;
  next();
});

module.exports = mongoose.model('Budget', budgetSchema);
module.exports.STATUSES = STATUSES;
