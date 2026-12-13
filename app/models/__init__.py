"""SQLAlchemy models — the full BOS schema (spec §5).

All tables are defined here (schema is a Phase-1 deliverable), even though
only Orders/Inventory/Products/Ingredients/Recipes get API surface in Phase 1.
The rest (users beyond the stub, tasks, notifications, time_entries, expenses,
daily_reports) exist so later phases add endpoints without a second migration.
"""

from app.models.base import Base
from app.models.enums import (
    CompanyType,
    FulfillmentStatus,
    FulfillmentType,
    ItemType,
    LedgerEntryType,
    NoteType,
    OrderStatus,
    PaidStatus,
    PaymentMethod,
    PaymentTiming,
    UserRole,
)
from app.models.assistant import AssistantConversation, AssistantMessage
from app.models.bookkeeping import Company, EmployeePayment, LedgerEntry
from app.models.catalog import (
    Ingredient,
    Product,
    ProductListDismissal,
    ProductPhoto,
    Recipe,
    RecipeItem,
)
from app.models.customer import Customer
from app.models.email_template import EmailTemplate
from app.models.feedback import Feedback
from app.models.order import Order, OrderItem, OrderNote, OrderPayment
from app.models.photo_inbox import InboxPhoto
from app.models.settings import AppSettings
from app.models.stock import StockAdjustment, StockLevel
from app.models.sync import SyncedOperation
from app.models.trash import TrashItem
from app.models.user import LoginAttempt, User
from app.models.misc import (
    DailyReport,
    Expense,
    Inquiry,
    Notification,
    Task,
    TimeEntry,
)

__all__ = [
    "Base",
    "CompanyType",
    "FulfillmentStatus",
    "FulfillmentType",
    "ItemType",
    "LedgerEntryType",
    "NoteType",
    "OrderStatus",
    "PaidStatus",
    "PaymentMethod",
    "PaymentTiming",
    "UserRole",
    "AssistantConversation",
    "AssistantMessage",
    "Company",
    "Customer",
    "EmailTemplate",
    "Feedback",
    "InboxPhoto",
    "LedgerEntry",
    "EmployeePayment",
    "Ingredient",
    "Product",
    "ProductPhoto",
    "ProductListDismissal",
    "Recipe",
    "RecipeItem",
    "Order",
    "OrderItem",
    "OrderNote",
    "OrderPayment",
    "AppSettings",
    "StockAdjustment",
    "StockLevel",
    "SyncedOperation",
    "TrashItem",
    "User",
    "LoginAttempt",
    "DailyReport",
    "Expense",
    "Inquiry",
    "Notification",
    "Task",
    "TimeEntry",
]
