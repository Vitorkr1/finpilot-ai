const mongoose = require('mongoose');

const SEGMENTS = ['eletrica', 'solar', 'ar_condicionado', 'seguranca', 'manutencao', 'outro'];
const PLANS = ['basic', 'pro'];
const SUBSCRIPTION_STATUSES = ['active', 'overdue', 'suspended'];

const companySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    cnpj: { type: String, trim: true },
    budgetDiscountLimit: { type: Number, min: 0, max: 100, default: 20 },
    segment: { type: String, enum: SEGMENTS, default: 'outro' },
    plan: { type: String, enum: PLANS, default: 'basic' },
    commercialPlan: { type: String, enum: ['equipe', 'escala'], default: null },
    price: { type: Number, default: null },
    subscriptionStatus: { type: String, enum: SUBSCRIPTION_STATUSES, default: 'active' },
    nextDueDate: { type: Date },
    userRevision: { type: Number, default: 0, select: false },
    clientRevision: { type: Number, default: 0, select: false },
  },
  { timestamps: true }
);

companySchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('Company', companySchema);
module.exports.SEGMENTS = SEGMENTS;
module.exports.PLANS = PLANS;
module.exports.SUBSCRIPTION_STATUSES = SUBSCRIPTION_STATUSES;
