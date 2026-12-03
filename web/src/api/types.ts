// Wire shapes from the backend Pydantic schemas — identical to the tablet's.
// Money is a decimal string ("3.50"); don't do float math on it for display we
// only render, and adjustments are entered as strings.

export type Role = "cashier" | "manager" | "admin";
// Display label only — the wire value stays "cashier" (backend enum/permissions
// are unchanged); this bakery just calls that role "Baker".
export const roleLabel = (r: Role): string => (r === "cashier" ? "Baker" : r[0].toUpperCase() + r.slice(1));
// Categories are staff-editable, so the list is fetched (listCategories) rather
// than hardcoded here — the backend seeds it with presets.

export type FulfillmentType = "pickup" | "delivery";
export type PaymentMethod = "cash" | "card" | "etransfer";
export type PaidStatus = "unpaid" | "paid";
export type OrderStatus = "pending" | "in_progress" | "ready" | "cancelled";
export type FulfillmentStatus = "pending" | "fulfilled";
export type ItemType = "ingredient" | "product";

export interface TokenOut {
  access_token: string;
  token_type: string;
  expires_in: number;
  user_id: number;
  name: string;
  role: Role;
  sections: string[]; // effective sections this employee can access
}
/** The public login picker. Admins aren't on it, and it carries no real role. */
export interface RosterEntry {
  id: number;
  name: string;
}
/** Everyone active, admins included — signed-in pickers only. */
export interface StaffEntry {
  id: number;
  name: string;
}

export interface ProductPhoto {
  id: number;
  url: string;
  position: number;
}
export interface Product {
  id: number;
  name: string;
  price: string;
  category: string | null;
  active: boolean;
  /** Shown on the public menu site. Separate from `active`. */
  show_on_menu: boolean;
  /** Every photo, cover first. photo_url mirrors photos[0]. */
  photos: ProductPhoto[];
  photo_url: string | null;
  /** A person checked this product's flagged name and it's meant to be that way. */
  name_ok?: boolean;
  /** A sentence or two for customers. Optional. */
  description?: string | null;
}
/** A product on sale whose name needs a look: a double of another, or a number in it. */
export interface PolishRequest {
  field: "name" | "description";
  name: string;
  description: string;
  category?: string | null;
  baker_name?: string;
}
export interface ProductFlag {
  product_id: number;
  name: string;
  reasons: ("duplicate" | "number")[];
  duplicate_of: { id: number; name: string }[];
  message: string;
}
/** A photo uploaded but not yet matched to a product. */
export interface InboxPhoto {
  id: number;
  url: string;
  filename: string | null;
  uploaded_by: number | null;
  uploaded_by_name: string | null;
  uploaded_at: string;
}
export interface ScannedItem {
  product_id: number | null;
  product_name: string | null;
  catalog_price: string | null;
  written_as: string;
  quantity: number;
  unit_price: string;
  note: string;
}
export interface ScannedOrder {
  customer_name: string;
  customer_phone: string;
  needed_for_date: string;
  needed_for_time: string;
  fulfillment: "pickup" | "delivery" | "";
  delivery_name: string;
  delivery_address: string;
  /** The ticked box on the form. Never card details — those aren't read. */
  payment_method: "cash" | "card" | "";
  card_message: string;
  notes: string;
  items: ScannedItem[];
}
export interface ScannedVendorInvoice {
  vendor_id: number | null;
  vendor_name: string;
  invoice_number: string;
  date: string;
  total: string;
}
export interface ScannedShift {
  date: string;      // YYYY-MM-DD
  time_in: string;   // HH:MM, shop's local time
  time_out: string;  // HH:MM or "" if not written
}
export interface ScannedTimesheet {
  employee_id: number | null;
  employee_name: string;
  week_start: string;
  shifts: ScannedShift[];
}
export interface ScanResult {
  kind: "order" | "vendor_invoice" | "timesheet" | "unreadable";
  order: ScannedOrder | null;
  vendor_invoice: ScannedVendorInvoice | null;
  timesheet?: ScannedTimesheet | null;
  warnings: string[];
}
export type ScanKind = "order" | "vendor_invoice" | "timesheet";
/** What the public website shows: active AND switched on for the website. */
export interface PublicProduct {
  id: number;
  name: string;
  price: string;
  category: string | null;
  photo_url: string | null;
  /** Cover first. */
  photos: string[];
}
export interface ProductList {
  name: string;
  rows: number;
  /** The newest list, which opens first; the others are old lists. */
  current?: boolean;
}
export interface ProductListRow {
  name: string;
  baker_name: string;
  price: string;
  category: string | null;
  note: string;
  include: boolean;
  description?: string;
  /** Set when the item is already sold (saved from an older list): saving updates it. */
  current_id?: number | null;
  current_name?: string | null;
  current_price?: string | null;
}
export interface ProductListChange {
  action: "add" | "update" | "unchanged" | "skip" | "excluded";
  name: string;
  baker_name: string;
  product_id: number | null;
  old_name: string | null;
  old_price: string | null;
  new_price: string | null;
  reason: string;
}
export interface ProductListImport {
  applied: boolean;
  changes: ProductListChange[];
}
export interface PriceSheet {
  name: string;
  rows: number;
}
export interface PriceChange {
  action: "update" | "add" | "unchanged" | "skip";
  name: string;
  ingredient_id: number | null;
  unit: string | null;
  old_price: string | null;
  new_price: string | null;
  note: string;
  reason: string;
}
export interface PriceImport {
  sheet: string;
  applied: boolean;
  changes: PriceChange[];
}
export interface Ingredient {
  id: number;
  name: string;
  unit: string;
  cost_per_unit: string;
  low_stock_threshold: string;
  active: boolean;
}
export interface RecipeItem {
  ingredient_id: number;
  quantity: string;
}
export interface Recipe {
  id: number;
  product_id: number;
  yield_qty: number;
  items: RecipeItem[];
}
export interface TimeEntry {
  id: number;
  user_id: number;
  clock_in: string;
  clock_out: string | null;
  paid: boolean;
}

export interface OrderItemOut {
  id: number;
  product_id: number;
  product_name: string;
  quantity: number;
  unit_price: string;
  note: string | null;
}
export type NoteType = "general" | "payment";
export type PaymentTiming = "now" | "later";

export interface OrderNoteOut {
  id: number;
  text: string;
  type: NoteType;
  done: boolean;
  done_at: string | null;
  done_by: number | null;
  created_at: string;
}
export interface Order {
  id: number;
  client_name: string;
  client_phone: string | null;
  order_date: string;
  needed_for_date: string | null;
  fulfillment_type: FulfillmentType;
  delivery_price: string | null;
  delivery_address: string | null;
  delivery_name: string | null;
  card_message: string | null;
  for_whom: string | null;
  payment_timing: PaymentTiming;
  payment_method: PaymentMethod | null;
  /** How they said they'd pay, recorded before any money moved. */
  expected_payment_method: PaymentMethod | null;
  paid_status: PaidStatus;
  status: OrderStatus;
  fulfillment_status: FulfillmentStatus;
  total: string;
  /** Collected so far, and what's still owed. Derived from `payments` on the
   *  server, so they can't drift from the money. Note `paid_status` stays
   *  two-state: an order with a deposit is still "unpaid" until the balance
   *  reaches zero. */
  amount_paid: string;
  balance_due: string;
  locked_by: number | null;
  items: OrderItemOut[];
  notes: OrderNoteOut[];
  payments: OrderPaymentOut[];
}

/** One payment against an order — a deposit, or the balance, or anything
 *  between. Each carries its own date because that's the day it counts as
 *  income. */
export interface OrderPaymentOut {
  id: number;
  amount: string;
  method: PaymentMethod | null;
  received_on: string;
  note: string | null;
  taken_by: number | null;
  created_at: string;
}

// Payload for POST /orders (mirrors backend OrderCreate).
export interface OrderCreatePayload {
  idempotency_key: string;
  client_name: string;
  client_phone?: string | null;
  needed_for_date?: string | null;
  fulfillment_type: FulfillmentType;
  delivery_price?: string | null;
  delivery_address?: string | null;
  delivery_name?: string | null;
  card_message?: string | null;
  for_whom?: string | null;
  payment_timing: PaymentTiming;
  payment_method?: PaymentMethod | null;
  expected_payment_method?: PaymentMethod | null;
  /** Fixed amount taken now on a pay-later order; null when nothing was taken.
   *  The server caps it at the total and refuses it alongside payment_timing
   *  "now", which already means the whole amount. */
  deposit?: string | null;
  items: (
    | { product_id: number; quantity: number; note?: string | null }
    | { custom_name: string; custom_price: string; save_as_product: boolean; quantity: number; note?: string | null }
  )[];
  notes: { text: string; type: NoteType }[];
}

// Payload for PUT /orders/{id} (mirrors backend OrderUpdate). Every field is
// optional — sent fields replace, omitted fields are left as-is; `items` when
// present replaces the whole set (same item shape as create).
export interface OrderUpdatePayload {
  client_name?: string;
  client_phone?: string | null;
  needed_for_date?: string | null;
  fulfillment_type?: FulfillmentType;
  delivery_price?: string | null;
  delivery_address?: string | null;
  delivery_name?: string | null;
  card_message?: string | null;
  for_whom?: string | null;
  items?: OrderCreatePayload["items"];
}

export interface WeeklyHours {
  user_id: number;
  week_start: string;
  week_end: string;
  days: { day: string; hours: number }[];
  total_hours: number;
  open_entry: { id: number; clock_in: string; clock_out: string | null } | null;
}
export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface StockLevel {
  item_type: ItemType;
  item_id: number;
  quantity: string;
  updated_at: string;
  name: string | null;
  low_stock_threshold: string | null;
  is_low: boolean | null;
}

export interface DayHours {
  day: string;
  hours: number;
}
export interface StaffHoursRow {
  user_id: number;
  name: string;
  total_hours: number;
}
export interface HoursReport {
  week_start: string;
  week_end: string;
  rows: StaffHoursRow[];
  grand_total_hours: number;
}

export interface DeliveryRow {
  order_id: number;
  needed_for_date: string | null;
  client_name: string;
  client_phone: string | null;
  delivery_address: string | null;
  delivery_name: string | null;
  items: { product_name: string; quantity: number }[];
  box_count: number;
  total: string;
  paid_status: PaidStatus;
}
export interface Deliveries {
  from_date: string;
  to_date: string;
  rows: DeliveryRow[];
}

export interface ProductionRow {
  product_id: number;
  product_name: string;
  total_quantity: number;
  order_count: number;
  in_stock: string;
  to_bake: string;
}
export interface ProductionReport {
  from_date: string;
  to_date: string;
  rows: ProductionRow[];
  total_needed: number;
  total_to_bake: string;
}

export interface PaymentBreakdown {
  cash: string;
  card: string;
  etransfer: string;
  unspecified: string;
  unpaid: string;
}
export interface ExpenseOut {
  id: number;
  description: string;
  amount: string;
  category: string | null;
  spent_on: string;
  logged_by: number | null;
}
export interface SalesReport {
  from_date: string;
  to_date: string;
  revenue: string;
  order_count: number;
  ingredient_cost: string;
  expenses_total: string;
  labor_cost: string;
  profit: string;
  payment_breakdown: PaymentBreakdown;
  expenses: ExpenseOut[];
}

export interface Task {
  id: number;
  title: string;
  description: string | null;
  assigned_to: number;
  assigned_by: number;
  due_date: string | null;
  done: boolean;
  is_overdue: boolean;
  created_at: string;
}
export interface Employee {
  id: number;
  name: string;
  role: Role;
  active: boolean;
  hourly_rate: string;
  pin_set: boolean;
  permissions: string[] | null;      // raw override (null = using role default)
  effective_sections: string[];      // what they can actually access
  setup_code?: string | null;        // one-time first-login code (create/reset only)
}
export interface Notification {
  id: number;
  type: string;
  message: string;
  related_order_id: number | null;
  related_task_id: number | null;
  related_item_type: ItemType | null;
  related_item_id: number | null;
  read: boolean;
  created_at: string;
}
export interface BusinessProfile {
  business_name: string | null;
  business_address: string | null;
  business_phone: string | null;
}

export type RealtimeEvent =
  | { type: "orders_changed" }
  | { type: "stock_changed" }
  | { type: "inquiry_created" }
  | { type: "notification"; notification: { type: string; message: string } };

export interface InquiryItem {
  product_id: number;
  product_name: string;
  unit_price: string;
  quantity: number;
}

export interface Inquiry {
  id: number;
  customer_name: string;
  customer_phone: string;
  note: string | null;
  items: InquiryItem[];
  handled: boolean;
  handled_by: number | null;
  handled_at: string | null;
  created_at: string;
}

// ---- bookkeeping (accounts payable/receivable) ----
export type CompanyType = "payable" | "receivable"; // payable = we owe them, receivable = they owe us
export type LedgerEntryType = "charge" | "payment";

export interface LedgerEntry {
  id: number;
  entry_date: string;
  type: LedgerEntryType;
  amount: string;
  /** The supplier's invoice number, stored exactly as typed. */
  invoice_number: string | null;
  /** A vendor invoice marked paid: the day, and the payment line it made. */
  paid_on?: string | null;
  payment_entry_id?: number | null;
  /** A charge's unpaid part after payments on account (oldest bills first). */
  open_amount?: string | null;
}
export interface Company {
  id: number;
  name: string;
  type: CompanyType;
  active: boolean;
  balance: string; // sum(charges) - sum(payments); computed server-side
}
export interface CompanyDetail extends Company {
  entries: LedgerEntry[];
}

// ---- feedback (staff notes about the software itself) ----
export interface Feedback {
  id: number;
  message: string;
  source: string;       // "web" | "tablet"
  context: string | null; // route/screen the sender was on
  user_id: number | null;
  user_name: string | null;
  created_at: string;
  handled: boolean;
  handled_by: number | null;
  handled_at: string | null;
}

// ---- assistant ----
export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}
export interface AssistantProposal {
  action: string;
  args: Record<string, unknown>;
  summary: string; // built server-side from validated args, never by the model
}
export interface AssistantReply {
  conversation_id: number;
  title: string;
  reply: string;
  /** One instruction can mean several changes; each is confirmed on its own. */
  proposals: AssistantProposal[];
}
export interface ConversationSummary {
  id: number;
  title: string;
  updated_at: string;
}
export interface Conversation {
  id: number;
  title: string;
  messages: ChatTurn[];
}

// ---- customers ----
export interface Customer {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  active: boolean;
}
export interface CustomerOrderRow {
  id: number;
  order_date: string;
  needed_for_date: string | null;
  total: string;
  status: string;
  paid_status: string;
  for_whom: string | null;
  items: string;
}
export interface CustomerDetail extends Customer {
  order_count: number;      // paid, non-cancelled — cash basis
  lifetime_value: string;
  orders: CustomerOrderRow[];
}

// ---- trash (deleted things, kept) ----
export interface TrashItem {
  id: number;
  kind: string;            // ledger_entry | expense | time_entry | order | customer
  label: string;           // written at delete time — the row it describes is gone
  payload: Record<string, unknown>;
  deleted_by: number | null;
  deleted_by_name: string | null;
  deleted_at: string;
  restored_at: string | null;
  restorable: boolean;     // some kinds are kept but must be re-entered by hand
}

// ---- tablet app build ----
/** The signed APK to sideload. Served from backend config so a new build
    needs no dashboard rebuild. */
export interface TabletBuild {
  version: string;
  build: string;      // Android versionCode
  built_on: string;
  url: string;
}

// ---- email templates ----
/** Saved product email: the wording *and* the selection. */
export interface EmailTemplate {
  id: number;
  name: string;
  subject: string;
  intro: string | null;
  signoff: string | null;
  product_ids: number[];
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/** One item from the problem checker (GET /problems). */
export interface Problem {
  kind: string;
  severity: "high" | "medium" | "low";
  title: string;
  detail: string;
  count: number;
  order_ids: number[];
  screen: string;
}

// ---- Bookkeeping -> Employees: hours earned, payments made, balance owed ----
export interface EmployeeAccount {
  id: number;
  name: string;
  hourly_rate: string;
  /** Hours worked and not yet settled. */
  hours: string;
  /** Those hours x the rate. */
  earned: string;
  /** Every payment made in Bookkeeping. */
  paid: string;
  /** earned - paid; negative = paid ahead. */
  balance: string;
  clocked_in: boolean;
}
export interface EmployeeShift {
  id: number;
  day: string;
  /** null while still clocked in. */
  hours: string | null;
  /** Marked paid the older way, in Settings. */
  paid: boolean;
  earned: string | null;
}
export interface EmployeePaymentLine {
  id: number;
  paid_on: string;
  amount: string;
  note: string | null;
}
export interface EmployeeDetail extends EmployeeAccount {
  shifts: EmployeeShift[];
  payments: EmployeePaymentLine[];
}
