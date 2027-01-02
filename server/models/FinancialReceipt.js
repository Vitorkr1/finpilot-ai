const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  entryId: { type: mongoose.Schema.Types.ObjectId, ref: 'FinancialEntry', required: true },
  mimeType: { type: String, enum: ['application/pdf', 'image/jpeg', 'image/png'], required: true },
  data: { type: Buffer, required: true },
}, { timestamps: true });

schema.index({ entryId: 1 }, { unique: true });
module.exports = mongoose.model('FinancialReceipt', schema);
