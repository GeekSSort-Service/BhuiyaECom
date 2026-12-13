//! What History records, and which of the old admin's filter groups each kind belongs to (spec/06 2.1).

#[cfg(test)]
mod tests;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    ProductAdd,
    ProductChange,
    ProductRemove,
    VariantAdd,
    VariantChange,
    VariantRemove,
    StockCount,
    StockWriteOff,
    StockWriteOffUndo,
    ExpiryChange,
    CategoryAdd,
    CategoryChange,
    CategoryDelete,
    CategoryProducts,
    SizeGuideChange,
    OrderConfirmed,
    OrderCancelled,
    OrderEntered,
    OrderAdvance,
    ExpenseAdd,
    ExpenseEdit,
    ExpenseDelete,
    StaffAdd,
    StaffChange,
    StaffPassword,
    DeliveryChange,
    ShopChange,
    PurchaseAdd,
    PurchaseChange,
    PurchaseDelete,
    SupplierPay,
    TaxChange,
    TaxProduct,
    BlogAdd,
    BlogChange,
    BlogPublish,
    BlogDelete,
    BannerAdd,
    BannerChange,
    BannerRemove,
    PopupAdd,
    PopupChange,
    PopupRemove,
    DiscountAdd,
    DiscountChange,
    DiscountDelete,
    ReviewChange,
    TicketChange,
    TicketReply,
    OrderBooked,
    OrderDelivered,
    OrderReturned,
    OrderRestocked,
    CourierChange,
    AdsRate,
    ProductImport,
    ProductPageDetails,
    DisplayChange,
    SaleAdd,
    SaleChange,
    SaleDelete,
    LoyaltySettings,
    LoyaltyAdjust,
    LoyaltyRedeem,
    MessageWording,
    MessageRetry,
    CrmSettings,
    ProductLasts,
    CrmSms,
    CrmWhatsapp,
    CrmCall,
    CrmNote,
    CrmStop,
    CrmResume,
    CrmFollowup,
    SaleDiscount,
    SaleCredit,
    SalePayment,
    SaleReturn,
    DueCollect,
    ClosingAdd,
    ClosingEdit,
    RulesChange,
    BundleAdd,
    BundleChange,
    BundleDelete,
    CollectionAdd,
    CollectionChange,
    CollectionDelete,
    BarcodeMade,
    CourierPaid,
}

/// The groups the History screen filters by.
pub const AREAS: [&str; 5] = ["sales", "stock", "buying", "customers", "settings"];

impl Kind {
    pub const ALL: [Kind; 91] = [
        Kind::ProductAdd,
        Kind::ProductChange,
        Kind::ProductRemove,
        Kind::VariantAdd,
        Kind::VariantChange,
        Kind::VariantRemove,
        Kind::StockCount,
        Kind::StockWriteOff,
        Kind::StockWriteOffUndo,
        Kind::ExpiryChange,
        Kind::CategoryAdd,
        Kind::CategoryChange,
        Kind::CategoryDelete,
        Kind::CategoryProducts,
        Kind::SizeGuideChange,
        Kind::OrderConfirmed,
        Kind::OrderCancelled,
        Kind::OrderEntered,
        Kind::OrderAdvance,
        Kind::ExpenseAdd,
        Kind::ExpenseEdit,
        Kind::ExpenseDelete,
        Kind::StaffAdd,
        Kind::StaffChange,
        Kind::StaffPassword,
        Kind::DeliveryChange,
        Kind::ShopChange,
        Kind::PurchaseAdd,
        Kind::PurchaseChange,
        Kind::PurchaseDelete,
        Kind::SupplierPay,
        Kind::TaxChange,
        Kind::TaxProduct,
        Kind::BlogAdd,
        Kind::BlogChange,
        Kind::BlogPublish,
        Kind::BlogDelete,
        Kind::BannerAdd,
        Kind::BannerChange,
        Kind::BannerRemove,
        Kind::PopupAdd,
        Kind::PopupChange,
        Kind::PopupRemove,
        Kind::DiscountAdd,
        Kind::DiscountChange,
        Kind::DiscountDelete,
        Kind::ReviewChange,
        Kind::TicketChange,
        Kind::TicketReply,
        Kind::OrderBooked,
        Kind::OrderDelivered,
        Kind::OrderReturned,
        Kind::OrderRestocked,
        Kind::CourierChange,
        Kind::AdsRate,
        Kind::ProductImport,
        Kind::ProductPageDetails,
        Kind::DisplayChange,
        Kind::SaleAdd,
        Kind::SaleChange,
        Kind::SaleDelete,
        Kind::LoyaltySettings,
        Kind::LoyaltyAdjust,
        Kind::LoyaltyRedeem,
        Kind::MessageWording,
        Kind::MessageRetry,
        Kind::CrmSettings,
        Kind::ProductLasts,
        Kind::CrmSms,
        Kind::CrmWhatsapp,
        Kind::CrmCall,
        Kind::CrmNote,
        Kind::CrmStop,
        Kind::CrmResume,
        Kind::CrmFollowup,
        Kind::SaleDiscount,
        Kind::SaleCredit,
        Kind::SalePayment,
        Kind::SaleReturn,
        Kind::DueCollect,
        Kind::ClosingAdd,
        Kind::ClosingEdit,
        Kind::RulesChange,
        Kind::BundleAdd,
        Kind::BundleChange,
        Kind::BundleDelete,
        Kind::CollectionAdd,
        Kind::CollectionChange,
        Kind::CollectionDelete,
        Kind::BarcodeMade,
        Kind::CourierPaid,
    ];

    /// The word stored in the database.
    pub fn as_str(self) -> &'static str {
        match self {
            Kind::ProductAdd => "product.add",
            Kind::ProductChange => "product.change",
            Kind::ProductRemove => "product.remove",
            Kind::VariantAdd => "variant.add",
            Kind::VariantChange => "variant.change",
            Kind::VariantRemove => "variant.remove",
            Kind::StockCount => "stock.count",
            Kind::StockWriteOff => "stock.writeoff",
            Kind::StockWriteOffUndo => "stock.writeoff.undo",
            Kind::ExpiryChange => "expiry.change",
            Kind::CategoryAdd => "category.add",
            Kind::CategoryChange => "category.change",
            Kind::CategoryDelete => "category.delete",
            Kind::CategoryProducts => "category.products",
            Kind::SizeGuideChange => "size_guide.change",
            Kind::OrderConfirmed => "order.confirmed",
            Kind::OrderCancelled => "order.cancelled",
            Kind::OrderEntered => "order.entered",
            Kind::OrderAdvance => "order.advance",
            Kind::ExpenseAdd => "expense.add",
            Kind::ExpenseEdit => "expense.edit",
            Kind::ExpenseDelete => "expense.delete",
            Kind::StaffAdd => "staff.add",
            Kind::StaffChange => "staff.change",
            Kind::StaffPassword => "staff.password",
            Kind::DeliveryChange => "delivery.change",
            Kind::ShopChange => "shop.change",
            Kind::PurchaseAdd => "purchase.add",
            Kind::PurchaseChange => "purchase.change",
            Kind::PurchaseDelete => "purchase.delete",
            Kind::SupplierPay => "supplier.pay",
            Kind::TaxChange => "tax.change",
            Kind::TaxProduct => "tax.product",
            Kind::BlogAdd => "blog.add",
            Kind::BlogChange => "blog.change",
            Kind::BlogPublish => "blog.publish",
            Kind::BlogDelete => "blog.delete",
            Kind::BannerAdd => "banner.add",
            Kind::BannerChange => "banner.change",
            Kind::BannerRemove => "banner.remove",
            Kind::PopupAdd => "popup.add",
            Kind::PopupChange => "popup.change",
            Kind::PopupRemove => "popup.remove",
            Kind::DiscountAdd => "discount.add",
            Kind::DiscountChange => "discount.change",
            Kind::DiscountDelete => "discount.delete",
            Kind::ReviewChange => "review.change",
            Kind::TicketChange => "ticket.change",
            Kind::TicketReply => "ticket.reply",
            Kind::OrderBooked => "order.booked",
            Kind::OrderDelivered => "order.delivered",
            Kind::OrderReturned => "order.returned",
            Kind::OrderRestocked => "stock.restock",
            Kind::CourierChange => "couriers.edit",
            Kind::AdsRate => "ads.rate",
            Kind::ProductImport => "product.import",
            Kind::ProductPageDetails => "product.page",
            Kind::DisplayChange => "display.change",
            Kind::SaleAdd => "autosale.add",
            Kind::SaleChange => "autosale.edit",
            Kind::SaleDelete => "autosale.delete",
            Kind::LoyaltySettings => "loyalty.settings",
            Kind::LoyaltyAdjust => "loyalty.adjust",
            Kind::LoyaltyRedeem => "loyalty.redeem",
            Kind::MessageWording => "message.wording",
            Kind::MessageRetry => "message.retry",
            Kind::CrmSettings => "crm.settings",
            Kind::ProductLasts => "product.lasts",
            Kind::CrmSms => "crm.sms",
            Kind::CrmWhatsapp => "crm.whatsapp",
            Kind::CrmCall => "crm.call",
            Kind::CrmNote => "crm.note",
            Kind::CrmStop => "crm.stop",
            Kind::CrmResume => "crm.resume",
            Kind::CrmFollowup => "crm.followup",
            Kind::SaleDiscount => "sale.discount",
            Kind::SaleCredit => "sale.credit",
            Kind::SalePayment => "sale.payment",
            Kind::SaleReturn => "sale.return",
            Kind::DueCollect => "due.collect",
            Kind::ClosingAdd => "closing.add",
            Kind::ClosingEdit => "closing.edit",
            Kind::RulesChange => "rules.change",
            Kind::BundleAdd => "bundle.add",
            Kind::BundleChange => "bundle.edit",
            Kind::BundleDelete => "bundle.delete",
            Kind::CollectionAdd => "collection.add",
            Kind::CollectionChange => "collection.edit",
            Kind::CollectionDelete => "collection.delete",
            Kind::BarcodeMade => "barcode.made",
            Kind::CourierPaid => "courier.paid",
        }
    }

    pub fn area(self) -> &'static str {
        match self {
            Kind::ReviewChange | Kind::TicketChange | Kind::TicketReply
            | Kind::LoyaltySettings
            | Kind::LoyaltyAdjust
            | Kind::LoyaltyRedeem
            | Kind::MessageRetry
            | Kind::CrmSms
            | Kind::CrmWhatsapp
            | Kind::CrmCall
            | Kind::CrmNote
            | Kind::CrmStop
            | Kind::CrmResume
            | Kind::CrmFollowup => "customers",
            Kind::OrderConfirmed | Kind::OrderCancelled | Kind::OrderEntered | Kind::OrderAdvance
            | Kind::OrderBooked
            | Kind::OrderDelivered
            | Kind::OrderReturned
            | Kind::DiscountAdd
            | Kind::DiscountChange
            | Kind::DiscountDelete
            | Kind::SaleDiscount
            | Kind::SaleCredit
            | Kind::SalePayment
            | Kind::SaleReturn
            | Kind::DueCollect
            | Kind::CourierPaid
            | Kind::ClosingAdd
            | Kind::ClosingEdit => "sales",
            Kind::ProductAdd
            | Kind::ProductChange
            | Kind::ProductRemove
            | Kind::VariantAdd
            | Kind::VariantChange
            | Kind::VariantRemove
            | Kind::StockCount
            | Kind::StockWriteOff
            | Kind::StockWriteOffUndo
            | Kind::ExpiryChange
            | Kind::CategoryAdd
            | Kind::CategoryChange
            | Kind::CategoryDelete
            | Kind::CategoryProducts
            | Kind::SizeGuideChange
            | Kind::OrderRestocked
            | Kind::ProductImport
            | Kind::ProductPageDetails
            | Kind::SaleAdd
            | Kind::SaleChange
            | Kind::SaleDelete
            | Kind::BundleAdd
            | Kind::BundleChange
            | Kind::BundleDelete
            | Kind::CollectionAdd
            | Kind::CollectionChange
            | Kind::CollectionDelete
            | Kind::BarcodeMade
            | Kind::ProductLasts => "stock",
            Kind::ExpenseAdd
            | Kind::ExpenseEdit
            | Kind::ExpenseDelete
            | Kind::PurchaseAdd
            | Kind::PurchaseChange
            | Kind::PurchaseDelete
            | Kind::SupplierPay => "buying",
            Kind::StaffAdd
            | Kind::StaffChange
            | Kind::StaffPassword
            | Kind::DeliveryChange
            | Kind::ShopChange
            | Kind::TaxChange
            | Kind::TaxProduct
            // the old admin's `medusa.blog-posts` is in settings (spec/06 H2)
            | Kind::BlogAdd
            | Kind::BlogChange
            | Kind::BlogPublish
            | Kind::BlogDelete
            | Kind::BannerAdd
            | Kind::BannerChange
            | Kind::BannerRemove
            | Kind::PopupAdd
            | Kind::PopupChange
            | Kind::PopupRemove
            | Kind::CourierChange
            | Kind::AdsRate
            | Kind::DisplayChange
            | Kind::MessageWording
            | Kind::CrmSettings
            | Kind::RulesChange => "settings",
        }
    }
}
