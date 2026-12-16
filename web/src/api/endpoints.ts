// Typed API calls the web client uses. The web is now a full client at parity
// with the tablet (user decision): order-taking, first-login PIN, clock in/out,
// and order management — plus the oversight screens (reports, production,
// deliveries, employees & hours, tasks, notifications, Admin/Settings).

import { api, downloadCsv, openPdf, uploadFile } from "./client";
import type {
  BusinessProfile,
  EmployeeAccount,
  EmployeeDetail,
  PolishRequest,
  Company,
  CompanyDetail,
  CompanyType,
  InboxPhoto,
  PriceImport,
  PriceSheet,
  ProductList,
  PublicProduct,
  ScanKind,
  ScanResult,
  ProductListImport,
  ProductListRow,
  Deliveries,
  AssistantReply,
  Conversation,
  ConversationSummary,
  Customer,
  CustomerDetail,
  Employee,
  Feedback,
  HoursReport,
  Ingredient,
  Inquiry,
  LedgerEntryType,
  Notification,
  Order,
  OrderCreatePayload,
  OrderUpdatePayload,
  Page,
  Product,
  ProductionReport,
  Recipe,
  Problem,
  ProductFlag,
  RosterEntry,
  StaffEntry,
  SalesReport,
  Task,
  TimeEntry,
  EmailTemplate,
  TabletBuild,
  TokenOut,
  TrashItem,
  WeeklyHours,
} from "./types";

// ---- auth ----
export const fetchRoster = () => api<RosterEntry[]>("/auth/roster");
/** Who is signing in: a roster id, or a typed name for admins (who aren't on
 *  the public roster). */
export type Who = { user_id: number } | { name: string };
export const login = (who: Who, pin: string) =>
  api<TokenOut>("/auth/login", { method: "POST", body: { ...who, pin } });
export const changePin = (who: Who, current_pin: string, new_pin: string) =>
  api<TokenOut>("/auth/change-pin", { method: "POST", body: { ...who, current_pin, new_pin } });
export const fetchStaff = () => api<StaffEntry[]>("/auth/staff");
export const setPin = (who: Who, pin: string, setup_code: string) =>
  api<void>("/auth/set-pin", { method: "POST", body: { ...who, pin, setup_code } });

// ---- orders: take + manage ----
export const searchProducts = (q: string) =>
  api<Product[]>("/products/search", { query: { q, limit: 8 } });
export const createOrder = (payload: OrderCreatePayload) =>
  api<Order>("/orders", { method: "POST", body: payload });
export const listOrders = (params: {
  limit?: number;
  offset?: number;
  fulfillment_status?: string;
  fulfillment_type?: string;
  status?: string;
  paid_status?: string;
  payment_method?: string;
  product_name?: string;
  from?: string;
  to?: string;
  date_field?: string;
  sort?: string;
  exclude_cancelled?: boolean;
}) => api<Page<Order>>("/orders", { query: params });
export const getOrder = (id: number) => api<Order>(`/orders/${id}`);
export const updateOrderStatus = (id: number, status: string) =>
  api<Order>(`/orders/${id}`, { method: "PUT", body: { status } });
export const updateOrder = (id: number, payload: OrderUpdatePayload) =>
  api<Order>(`/orders/${id}`, { method: "PUT", body: payload });
export const lockOrder = (id: number) => api<Order>(`/orders/${id}/lock`, { method: "POST" });
export const releaseOrderLock = (id: number) => api<Order>(`/orders/${id}/release-lock`, { method: "POST" });
export const addOrderPayment = (
  id: number,
  body: { amount: string; method?: string | null; received_on?: string; note?: string | null },
) => api<Order>(`/orders/${id}/payments`, { method: "POST", body });

export const deleteOrderPayment = (orderId: number, paymentId: number) =>
  api<Order>(`/orders/${orderId}/payments/${paymentId}`, { method: "DELETE" });

export const markPaid = (id: number, payment_method?: string) =>
  api<Order>(`/orders/${id}/mark-paid`, { method: "POST", body: payment_method ? { payment_method } : {} });
export const fulfillOrder = (id: number) => api<Order>(`/orders/${id}/fulfill`, { method: "POST" });
export const cancelOrder = (id: number, reverse_stock: boolean) =>
  api<Order>(`/orders/${id}/cancel`, { method: "POST", body: { reverse_stock } });
export const deleteOrder = (id: number) => api<void>(`/orders/${id}`, { method: "DELETE" });
export const addOrderNote = (id: number, text: string) =>
  api<Order>(`/orders/${id}/notes`, { method: "POST", body: { text, type: "general" } });
export const toggleOrderNote = (id: number, noteId: number) =>
  api<Order>(`/orders/${id}/notes/${noteId}/done`, { method: "POST" });
export const receiptPdf = (id: number) => openPdf(`/orders/${id}/receipt`);

// ---- time: clock in/out + my hours ----
export const clockIn = () => api<unknown>("/time/clock-in", { method: "POST" });
export const clockOut = () => api<unknown>("/time/clock-out", { method: "POST" });
export const myHours = () => api<WeeklyHours>("/time/hours", {});
export const getWeeklyHours = (employee_id: number | undefined, week: string) =>
  api<WeeklyHours>("/time/hours", { query: { employee_id, week } });
export const listTimeEntries = (params: { employee_id?: number; from?: string; to?: string }) =>
  api<TimeEntry[]>("/time/entries", { query: params });
export const createTimeEntry = (body: { user_id: number; clock_in: string; clock_out?: string | null }) =>
  api<TimeEntry>("/time/entries", { method: "POST", body });
export const updateTimeEntry = (id: number, body: { clock_in?: string; clock_out?: string | null }) =>
  api<TimeEntry>(`/time/entries/${id}`, { method: "PUT", body });
export const deleteTimeEntry = (id: number) =>
  api<void>(`/time/entries/${id}`, { method: "DELETE" });
export const markTimePaid = (ids: number[], paid: boolean) =>
  api<{ updated: number; paid: boolean }>("/time/entries/mark-paid", { method: "POST", body: { ids, paid } });

// ---- reports ----
export const getDailyReport = (day?: string) => api<SalesReport>("/reports/daily", { query: { day } });
export const getMonthlyReport = (year?: number, month?: number) =>
  api<SalesReport>("/reports/monthly", { query: { year, month } });
export const getSummary = (from: string, to: string) =>
  api<SalesReport>("/reports/summary", { query: { from, to } });
export const getProduction = (params: { from?: string; to?: string; fulfillment?: string }) =>
  api<ProductionReport>("/reports/production", { query: params });
export const getStaffHours = (week?: string) => api<HoursReport>("/reports/hours", { query: { week } });
export const exportSummaryCsv = (from: string, to: string) =>
  downloadCsv(`/reports/summary/export?from=${from}&to=${to}`, `sales_${from}_${to}.csv`);
export const openSummaryPdf = (from: string, to: string) =>
  openPdf(`/reports/summary/pdf?from=${from}&to=${to}`);

// ---- deliveries ----
export const getDeliveries = (params: { from?: string; to?: string }) =>
  api<Deliveries>("/deliveries", { query: params });
export const exportDeliveriesCsv = (from: string, to: string) =>
  downloadCsv(`/deliveries/export?from=${from}&to=${to}`, `deliveries_${from}_${to}.csv`);
export const deliveriesPdf = (from: string, to: string) =>
  openPdf(`/deliveries/pdf?from=${from}&to=${to}`);
export const exportProductionCsv = (from: string, to: string) =>
  downloadCsv(`/reports/production/export?from=${from}&to=${to}`, `production_${from}_${to}.csv`);

// ---- expenses ----
export const createExpense = (body: { description: string; amount: string; category?: string; spent_on?: string }) =>
  api<unknown>("/expenses", { method: "POST", body });
export const updateExpense = (id: number, body: { description?: string; amount?: string }) =>
  api<unknown>(`/expenses/${id}`, { method: "PUT", body });

// ---- catalog (Admin) ----
/** The catalog, optionally narrowed to what the shop is currently selling.
 *
 * `active: true` is the working catalog; `active: false` is the retired ones,
 * which live on the Deleted page. Callers pass the filter explicitly and key
 * their query on it — sharing one `["products"]` key across two filters would
 * have each screen serving the other's list. */
export const listProducts = (active?: boolean) =>
  api<Product[]>("/products", { query: { active } });
// Active products in one category — backs the order screen's category buttons.
export const listProductsByCategory = (category: string) =>
  api<Product[]>("/products", { query: { category, active: true } });
// Presets plus any category staff have added; also readable by cashiers.
export const listCategories = () => api<string[]>("/products/categories");
/** Doubles and names with a number in them (GET /products/flags). */
export const listProductFlags = () => api<ProductFlag[]>("/products/flags");
// ✨ in the name / description boxes: Claude's polished text for one field.
// Nothing is saved; the screen puts it in the box.
export const polishProduct = (body: PolishRequest) =>
  api<{ name: string; description: string }>("/products/polish", { method: "POST", body });
export const createProduct = (body: { name: string; price: string; category?: string | null; photo_url?: string | null; description?: string | null }) =>
  api<Product>("/products", { method: "POST", body });
export const updateProduct = (id: number, body: Partial<Product>) =>
  api<Product>(`/products/${id}`, { method: "PUT", body });
export const deleteProduct = (id: number) =>
  api<void>(`/products/${id}`, { method: "DELETE" });
export const deleteProductPhoto = (productId: number, photoId: number) =>
  api<Product>(`/products/${productId}/photos/${photoId}`, { method: "DELETE" });
// Matched to the wrong product: back to the Photos inbox to match again.
export const productPhotoToInbox = (productId: number, photoId: number) =>
  api<Product>(`/products/${productId}/photos/${photoId}/to-inbox`, { method: "POST" });
export const setProductCover = (productId: number, photoId: number) =>
  api<Product>(`/products/${productId}/photos/${photoId}/cover`, { method: "POST" });
export const getTabletBuild = () => api<TabletBuild>("/settings/tablet-build");

// ---- email templates ----
export const listEmailTemplates = () => api<EmailTemplate[]>("/email-templates");
export const createEmailTemplate = (body: {
  name: string; subject: string; intro: string; signoff: string; product_ids: number[];
}) => api<EmailTemplate>("/email-templates", { method: "POST", body });
export const updateEmailTemplate = (id: number, body: {
  name: string; subject: string; intro: string; signoff: string; product_ids: number[];
}) => api<EmailTemplate>(`/email-templates/${id}`, { method: "PUT", body });
export const deleteEmailTemplate = (id: number) =>
  api<void>(`/email-templates/${id}`, { method: "DELETE" });

export const uploadProductPhoto = (id: number, file: File) =>
  uploadFile<Product>(`/products/${id}/photo`, file);

// ---- photo inbox: upload now, assign to a product later ----
export const listInboxPhotos = () => api<InboxPhoto[]>("/photo-inbox");
export const uploadInboxPhoto = (file: File) => uploadFile<InboxPhoto>("/photo-inbox", file);
export const assignInboxPhoto = (photoId: number, productId: number) =>
  api<Product>(`/photo-inbox/${photoId}/assign`, { method: "POST", body: { product_id: productId } });
export const discardInboxPhoto = (photoId: number) =>
  api<void>(`/photo-inbox/${photoId}`, { method: "DELETE" });
export const listIngredients = (active?: boolean) =>
  api<Ingredient[]>("/ingredients", { query: active === undefined ? {} : { active } });
export const createIngredient = (body: {
  name: string;
  unit: string;
  cost_per_unit: string;
  low_stock_threshold: string;
}) => api<Ingredient>("/ingredients", { method: "POST", body });
export const updateIngredient = (id: number, body: Partial<Ingredient>) =>
  api<Ingredient>(`/ingredients/${id}`, { method: "PUT", body });
// The baker's item list: rows come back edited (nicer names, prices) and are
// previewed, then saved as products.
export const listProductLists = () => api<ProductList[]>("/product-lists");
export const getProductList = (name: string) =>
  api<ProductListRow[]>(`/product-lists/${encodeURIComponent(name)}`);
// On sale but not from this list and not waiting on it: the old ones.
export const listNotOnList = (name: string) =>
  api<Product[]>(`/product-lists/${encodeURIComponent(name)}/not-on-list`);
// "Don't need this one": off the list (nothing deleted), and back again.
export const removeListItem = (name: string, baker_name: string) =>
  api<void>(`/product-lists/${encodeURIComponent(name)}/remove`, { method: "POST", body: { baker_name } });
export const bringBackListItem = (name: string, baker_name: string) =>
  api<void>(`/product-lists/${encodeURIComponent(name)}/bring-back`, { method: "POST", body: { baker_name } });
export const listRemovedItems = (name: string) =>
  api<ProductListRow[]>(`/product-lists/${encodeURIComponent(name)}/removed`);
export const importProductList = (rows: ProductListRow[], apply: boolean, list?: string) =>
  api<ProductListImport>("/product-lists/import", { method: "POST", body: { rows, apply, list } });
// Supplier price sheets shipped with the app: preview, then apply.
export const listPriceSheets = () => api<PriceSheet[]>("/price-sheets");
export const importPriceSheet = (name: string, apply: boolean) =>
  api<PriceImport>(`/price-sheets/${encodeURIComponent(name)}/import`, {
    method: "POST",
    query: { apply },
  });
export const getRecipe = (productId: number) => api<Recipe>(`/recipes/${productId}`);
export const upsertRecipe = (body: { product_id: number; yield_qty: number; items: { ingredient_id: number; quantity: string }[] }) =>
  api<Recipe>("/recipes", { method: "POST", body });

// ---- settings (Admin) ----
// The website's own product feed — flyers use it so they show exactly what the
// website shows.
export const listPublicProducts = () => api<PublicProduct[]>("/public/products");
export const getBusinessProfile = () => api<BusinessProfile>("/settings/business-profile");
export const updateBusinessProfile = (body: BusinessProfile) =>
  api<BusinessProfile>("/settings/business-profile", { method: "PUT", body });

// ---- employees (Admin) ----
export const listEmployees = (include_inactive = false) =>
  api<Employee[]>("/employees", { query: { include_inactive } });
export const createEmployee = (body: { name: string; role: string }) =>
  api<Employee>("/employees", { method: "POST", body });
export const resetPin = (id: number) => api<Employee>(`/employees/${id}/reset-pin`, { method: "POST" });
export const deactivateEmployee = (id: number) => api<Employee>(`/employees/${id}`, { method: "DELETE" });
export const deleteEmployee = (id: number) =>
  api<Employee>(`/employees/${id}`, { method: "DELETE", query: { hard: true } });
export const grantableSections = () => api<string[]>("/employees/sections");
export const updateEmployee = (
  id: number,
  body: { name?: string; role?: string; active?: boolean; permissions?: string[] | null; hourly_rate?: string },
) => api<Employee>(`/employees/${id}`, { method: "PUT", body });

// ---- tasks ----
export const listTasks = (params: { employee_id?: number; done?: boolean; date?: string }) =>
  api<Task[]>("/tasks", { query: params });
export const createTask = (body: { title: string; description?: string; assigned_to: number; due_date?: string | null }) =>
  api<Task>("/tasks", { method: "POST", body });
export const toggleTaskDone = (id: number) => api<Task>(`/tasks/${id}/done`, { method: "POST" });

// ---- notifications ----
export const listNotifications = (params: { unread_only?: boolean; limit?: number }) =>
  api<Page<Notification>>("/notifications", { query: params });
export const markNotificationRead = (id: number) =>
  api<Notification>(`/notifications/${id}/read`, { method: "POST" });
export const markAllNotificationsRead = () => api<{ unread: number }>("/notifications/read-all", { method: "POST" });
export const unreadCount = () => api<{ unread: number }>("/notifications/unread-count");

// ---- inquiries (justcakeskosher.com submissions) ----
export const listInquiries = (params: { handled?: boolean } = {}) =>
  api<Inquiry[]>("/inquiries", { query: params });
export const toggleInquiryHandled = (id: number) =>
  api<Inquiry>(`/inquiries/${id}/handled`, { method: "POST" });

// ---- bookkeeping (accounts payable/receivable) ----
export const listCompanies = (includeInactive = false) =>
  api<Company[]>("/bookkeeping/companies", { query: { include_inactive: includeInactive } });
export const getCompany = (id: number) => api<CompanyDetail>(`/bookkeeping/companies/${id}`);
export const createCompany = (body: { name: string; type: CompanyType }) =>
  api<Company>("/bookkeeping/companies", { method: "POST", body });
export const updateCompany = (id: number, body: Partial<{ name: string; type: CompanyType; active: boolean }>) =>
  api<Company>(`/bookkeeping/companies/${id}`, { method: "PUT", body });
export const addLedgerEntry = (
  companyId: number,
  body: { entry_date: string; type: LedgerEntryType; amount: string; invoice_number?: string | null },
) => api<CompanyDetail>(`/bookkeeping/companies/${companyId}/entries`, { method: "POST", body });
export const updateLedgerEntry = (
  companyId: number,
  entryId: number,
  body: Partial<{ entry_date: string; type: LedgerEntryType; amount: string; invoice_number: string | null }>,
) => api<CompanyDetail>(`/bookkeeping/companies/${companyId}/entries/${entryId}`, { method: "PUT", body });
export const deleteLedgerEntry = (companyId: number, entryId: number) =>
  api<CompanyDetail>(`/bookkeeping/companies/${companyId}/entries/${entryId}`, { method: "DELETE" });

// Pay a vendor invoice: records the payment and an expense (so it shows in
// Reports on the day paid). Undo takes both back.
export const markLedgerPaid = (companyId: number, entryId: number, paidOn: string) =>
  api<CompanyDetail>(`/bookkeeping/companies/${companyId}/entries/${entryId}/mark-paid`, {
    method: "POST", body: { paid_on: paidOn },
  });
export const unmarkLedgerPaid = (companyId: number, entryId: number) =>
  api<CompanyDetail>(`/bookkeeping/companies/${companyId}/entries/${entryId}/unmark-paid`, { method: "POST" });

// ---- scan a document (AI reads a photo/PDF into a draft; nothing is saved) ----
export const scanOptions = () => api<{ kinds: ScanKind[]; enabled: boolean }>("/scan");
export const scanDocument = (file: File, hint?: ScanKind) =>
  uploadFile<ScanResult>("/scan", file, hint ? { hint } : {});

// ---- trash ----
export const listTrash = (includeRestored = false) =>
  api<TrashItem[]>("/trash", { query: { include_restored: includeRestored } });
export const restoreTrashItem = (id: number) =>
  api<TrashItem>(`/trash/${id}/restore`, { method: "POST" });

// ---- feedback ----
export const submitFeedback = (body: { message: string; source: string; context?: string }) =>
  api<Feedback>("/feedback", { method: "POST", body });
export const listFeedback = (params: { handled?: boolean } = {}) =>
  api<Feedback[]>("/feedback", { query: params });
export const setFeedbackHandled = (id: number, handled: boolean) =>
  api<Feedback>(`/feedback/${id}/handled`, { method: "POST", body: { handled } });

// ---- assistant ----
export const assistantStatus = () => api<{ enabled: boolean }>("/assistant/status");
export const assistantChat = (message: string, conversationId: number | null) =>
  api<AssistantReply>("/assistant/chat", {
    method: "POST",
    body: { message, conversation_id: conversationId ?? undefined },
  });
export const assistantConversations = () =>
  api<ConversationSummary[]>("/assistant/conversations");
export const assistantConversation = (id: number) =>
  api<Conversation>(`/assistant/conversations/${id}`);
export const deleteAssistantConversation = (id: number) =>
  api<void>(`/assistant/conversations/${id}`, { method: "DELETE" });
export const assistantAct = (action: string, args: Record<string, unknown>) =>
  api<{ result: string }>("/assistant/act", { method: "POST", body: { action, args } });

// ---- customers ----
export const searchCustomers = (q: string) =>
  api<Customer[]>("/customers", { query: { q, limit: 8 } });
export const listCustomers = (q?: string) =>
  api<Customer[]>("/customers", { query: { q: q || undefined, limit: 50 } });
export const getCustomer = (id: number) => api<CustomerDetail>(`/customers/${id}`);
export const updateCustomer = (
  id: number,
  body: Partial<{ name: string; phone: string; address: string; notes: string }>,
) => api<Customer>(`/customers/${id}`, { method: "PUT", body });
export const mergeCustomers = (keepId: number, sourceId: number) =>
  api<CustomerDetail>(`/customers/${keepId}/merge`, {
    method: "POST",
    body: { source_id: sourceId },
  });

export const listProblems = () => api<Problem[]>("/problems");

// ---- Bookkeeping -> Employees ----
export const listEmployeeAccounts = () => api<EmployeeAccount[]>("/payroll/employees");
export const getEmployeeAccount = (id: number) => api<EmployeeDetail>(`/payroll/employees/${id}`);
export const setEmployeeRate = (id: number, hourly_rate: string) =>
  api<EmployeeDetail>(`/payroll/employees/${id}/rate`, { method: "PUT", body: { hourly_rate } });
export const addEmployeeHours = (id: number, day: string, hours: string) =>
  api<EmployeeDetail>(`/payroll/employees/${id}/hours`, { method: "POST", body: { day, hours } });
export const removeEmployeeHours = (entryId: number) =>
  api<EmployeeDetail>(`/payroll/hours/${entryId}`, { method: "DELETE" });
export const payEmployee = (id: number, paid_on: string, amount: string, note: string | null) =>
  api<EmployeeDetail>(`/payroll/employees/${id}/payments`, { method: "POST", body: { paid_on, amount, note } });
export const removeEmployeePayment = (paymentId: number) =>
  api<EmployeeDetail>(`/payroll/payments/${paymentId}`, { method: "DELETE" });
