export type Role = 'super_admin' | 'admin' | 'financeiro' | 'tecnico'
export type Plan = 'basic' | 'pro'
export type SubscriptionStatus = 'active' | 'overdue' | 'suspended'

export interface Company {
  _id: string
  name: string
  cnpj?: string
  budgetDiscountLimit?: number
  segment: string
  plan: Plan
  commercialPlan?: 'equipe' | 'escala' | null
  price: number | null
  subscriptionStatus: SubscriptionStatus
  nextDueDate?: string
}

export interface User {
  _id: string
  companyId: string | null
  name: string
  email: string
  role: Role
  active: boolean
}

export interface Client {
  _id: string
  name: string
  phone?: string
  email?: string
  document?: string
  address?: string
  notes?: string
}

export interface BudgetItem {
  description: string
  qty: number
  unitPrice: number
}

export type BudgetStatus = 'rascunho' | 'enviado' | 'aprovado' | 'recusado'

export interface Budget {
  _id: string
  clientId: string
  items: BudgetItem[]
  total: number
  subtotal?: number
  discountPercent?: number
  validUntil?: string | null
  issuerContact?: string
  issuerDocument?: string
  issuerAddress?: string
  clientContact?: string
  paymentTerms?: string
  notes?: string
  systemPowerKwp?: number | null
  approvalDecidedAt?: string | null
  status: BudgetStatus
  convertedToServiceOrder: boolean
  createdAt: string
}

export type ServiceOrderStatus = 'aberta' | 'em_andamento' | 'concluida' | 'cancelada'
export type PendingReason = 'material' | 'imprevisto' | 'retorno' | 'outro'

export interface ChecklistItem {
  item: string
  done: boolean
}

export interface ServiceOrder {
  _id: string
  clientId: string
  budgetId: string | null
  technicianId: string | null
  deletedTechnicianName?: string
  segment: string
  checklist: ChecklistItem[]
  photos: string[]
  materialsUsed?: { stockItemId: string; qty: number }[]
  signatureUrl: string | null
  laborHours: number
  status: ServiceOrderStatus
  cancellationReason?: string
  cancelledAt?: string | null
  cancelledBy?: string | null
  cancelledByName?: string
  createdAt: string
  updatedAt?: string
  calledAt?: string | null
  requestDescription?: string
  startedAt?: string | null
  finishedAt?: string | null
  serviceDescription?: string
  hasPending?: boolean
  pendingReason?: PendingReason | null
  pendingNotes?: string
}

export type AppointmentStatus = 'agendado' | 'confirmado' | 'concluido' | 'cancelado'

export interface Appointment {
  _id: string
  technicianId: string
  deletedTechnicianName?: string
  serviceOrderId: string | null
  date: string
  startTime: string
  endTime: string
  status: AppointmentStatus
}

export interface StockItem {
  _id: string
  name: string
  sku?: string
  quantity: number
  minQuantity: number
  unit: string
  unitPrice?: number | null
}

export type FinancialEntryType = 'receita' | 'despesa'

export interface FinancialEntry {
  _id: string
  type: FinancialEntryType
  description: string
  amount: number
  dueDate: string
  paidDate: string | null
  relatedServiceOrderId: string | null
  category?: string
  paymentMethod?: string
  counterparty?: string
  project?: string
  account?: string
  distribution?: string
  notes?: string
  receiptName?: string
}
