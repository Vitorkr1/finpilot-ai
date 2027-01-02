const ServiceOrder = require('../models/ServiceOrder');
const FinancialEntry = require('../models/FinancialEntry');
const Appointment = require('../models/Appointment');
const RouteSession = require('../models/RouteSession');
const asyncHandler = require('../utils/asyncHandler');

function todayInRecife() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Recife', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(part => [part.type, part.value]));
  return new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00.000Z`);
}

function startOfMonth() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

function todayRange() {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}

const summary = asyncHandler(async (req, res) => {
  const companyId = req.user.companyId;
  const monthStart = startOfMonth();
  const { start: todayStart, end: tomorrowStart } = todayRange();
  const financial = req.user.role === 'admin' || req.user.role === 'financeiro';
  const scope = { companyId, ...(req.user.role === 'tecnico' ? { technicianId: req.user._id } : {}) };
  const operationalScope = { ...scope, status: { $in: ['aberta', 'em_andamento'] } };

  const [openOrders, closedOrders, pendingOrders, appointmentsToday, activeRoutes, unassignedOrders, revenueAgg, expensesAgg] = await Promise.all([
    ServiceOrder.countDocuments(operationalScope),
    ServiceOrder.countDocuments({ ...scope, status: 'concluida' }),
    ServiceOrder.countDocuments({ ...operationalScope, hasPending: true }),
    Appointment.countDocuments({ ...scope, date: { $gte: todayStart, $lt: tomorrowStart }, status: { $in: ['agendado', 'confirmado'] } }),
    RouteSession.countDocuments({ companyId, ...(req.user.role === 'tecnico' ? { technicianId: req.user._id } : {}), expiresAt: { $gt: new Date() } }),
    financial ? ServiceOrder.countDocuments({ companyId, technicianId: null, status: { $in: ['aberta', 'em_andamento'] } }) : Promise.resolve(null),
    financial ? FinancialEntry.aggregate([
      { $match: { companyId, type: 'receita', paidDate: { $gte: monthStart } } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]) : Promise.resolve([]),
    financial ? FinancialEntry.aggregate([
      { $match: { companyId, type: 'despesa', paidDate: { $gte: monthStart } } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]) : Promise.resolve([]),
  ]);

  res.json({
    openServiceOrders: openOrders,
    closedServiceOrders: closedOrders,
    pendingServiceOrders: pendingOrders,
    appointmentsToday,
    activeRoutes,
    unassignedServiceOrders: unassignedOrders,
    revenueThisMonth: financial ? revenueAgg[0]?.total || 0 : null,
    expensesThisMonth: financial ? expensesAgg[0]?.total || 0 : null,
  });
});

const alerts = asyncHandler(async (req, res) => {
  const companyId = req.user.companyId;
  const scope = { companyId, ...(req.user.role === 'tecnico' ? { technicianId: req.user._id } : {}) };
  const today = todayInRecife();
  const from = new Date(today); from.setUTCDate(from.getUTCDate() - 1);
  const until = new Date(today); until.setUTCDate(until.getUTCDate() + 2);
  const [pendingOrders, appointments] = await Promise.all([
    ServiceOrder.find({ ...scope, hasPending: true, status: { $in: ['aberta', 'em_andamento'] } }).sort({ updatedAt: 1 }).limit(8).populate({ path: 'clientId', select: 'name', match: { companyId } }).select('clientId pendingReason pendingNotes updatedAt'),
    Appointment.find({ ...scope, date: { $gte: from, $lt: until }, status: { $in: ['agendado', 'confirmado'] } }).sort({ date: 1, startTime: 1 }).limit(12).populate({ path: 'technicianId', select: 'name', match: { companyId } }).populate({ path: 'serviceOrderId', select: 'clientId', match: { companyId }, populate: { path: 'clientId', select: 'name', match: { companyId } } }).select('date startTime technicianId serviceOrderId status'),
  ]);
  res.json({
    pendingOrders: pendingOrders.map(order => ({ id: order._id, client: order.clientId?.name || 'Cliente', reason: order.pendingReason, notes: order.pendingNotes, updatedAt: order.updatedAt })),
    appointments: appointments.map(item => ({ id: item._id, date: item.date, startTime: item.startTime, technician: item.technicianId?.name || 'Técnico', client: item.serviceOrderId?.clientId?.name || null, status: item.status })),
  });
});

module.exports = { summary, alerts };
