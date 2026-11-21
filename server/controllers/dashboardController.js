const ServiceOrder = require('../models/ServiceOrder');
const FinancialEntry = require('../models/FinancialEntry');
const Appointment = require('../models/Appointment');
const RouteSession = require('../models/RouteSession');
const asyncHandler = require('../utils/asyncHandler');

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

module.exports = { summary };
