import path from 'node:path'
import fs from 'node:fs'
import { DataTypes, Model, Sequelize } from 'sequelize'
import nodeSqliteDialectModule from '../lib/nodeSqliteDialectModule'

const storagePath = process.env.DB_STORAGE || path.join(process.cwd(), 'data', 'secureshop.sqlite')
if (storagePath !== ':memory:') {
  fs.mkdirSync(path.dirname(path.resolve(storagePath)), { recursive: true })
}

export const sequelize = new Sequelize({
  dialect: 'sqlite',
  dialectModule: nodeSqliteDialectModule,
  storage: storagePath,
  logging: false
})

export class User extends Model {
  declare id: number
  declare email: string
  declare passwordHash: string
  declare name: string
  declare role: 'customer' | 'admin'
  declare isVerified: boolean
  declare isActive: boolean
  declare failedLoginAttempts: number
  declare lockedUntil: Date | null
  declare avatarUrl: string | null
  declare tokenVersion: number
}

User.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    email: { type: DataTypes.STRING(180), allowNull: false, unique: true },
    passwordHash: { type: DataTypes.STRING(255), allowNull: false },
    name: { type: DataTypes.STRING(80), allowNull: false },
    role: { type: DataTypes.ENUM('customer', 'admin'), allowNull: false, defaultValue: 'customer' },
    isVerified: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    failedLoginAttempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    lockedUntil: { type: DataTypes.DATE, allowNull: true },
    avatarUrl: { type: DataTypes.STRING(255), allowNull: true },
    tokenVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
  },
  { sequelize, modelName: 'User', tableName: 'Users' }
)

export class EmailConfirmationToken extends Model {
  declare id: number
  declare userId: number
  declare tokenHash: string
  declare expiresAt: Date
  declare usedAt: Date | null
}

EmailConfirmationToken.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    usedAt: { type: DataTypes.DATE, allowNull: true }
  },
  { sequelize, modelName: 'EmailConfirmationToken', tableName: 'EmailConfirmationTokens' }
)

export class PasswordResetToken extends Model {
  declare id: number
  declare userId: number
  declare tokenHash: string
  declare expiresAt: Date
  declare usedAt: Date | null
}

PasswordResetToken.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    usedAt: { type: DataTypes.DATE, allowNull: true }
  },
  { sequelize, modelName: 'PasswordResetToken', tableName: 'PasswordResetTokens' }
)

export class RevokedToken extends Model {
  declare jti: string
  declare userId: number
  declare expiresAt: Date
}

RevokedToken.init(
  {
    jti: { type: DataTypes.STRING(64), primaryKey: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    expiresAt: { type: DataTypes.DATE, allowNull: false }
  },
  { sequelize, modelName: 'RevokedToken', tableName: 'RevokedTokens' }
)

export class Product extends Model {
  declare id: number
  declare name: string
  declare description: string
  declare price: number
  declare category: string
  declare imageUrl: string
  declare isDeleted: boolean
}

Product.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING(120), allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: false },
    price: { type: DataTypes.FLOAT, allowNull: false },
    category: { type: DataTypes.STRING(60), allowNull: false },
    imageUrl: { type: DataTypes.STRING(255), allowNull: false, defaultValue: '' },
    isDeleted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }
  },
  { sequelize, modelName: 'Product', tableName: 'Products' }
)

export class Quantity extends Model {
  declare id: number
  declare productId: number
  declare quantity: number
}

Quantity.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    productId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
    quantity: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
  },
  { sequelize, modelName: 'Quantity', tableName: 'Quantities' }
)

export class Review extends Model {
  declare id: number
  declare productId: number
  declare userId: number
  declare authorName: string
  declare rating: number
  declare message: string
}

Review.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    productId: { type: DataTypes.INTEGER, allowNull: false },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    authorName: { type: DataTypes.STRING(80), allowNull: false },
    rating: { type: DataTypes.INTEGER, allowNull: false },
    message: { type: DataTypes.STRING(500), allowNull: false }
  },
  { sequelize, modelName: 'Review', tableName: 'Reviews' }
)

export class Coupon extends Model {
  declare id: number
  declare code: string
  declare discountPercent: number
  declare maxUses: number
  declare usedCount: number
  declare expiresAt: Date
  declare isActive: boolean
}

Coupon.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    code: { type: DataTypes.STRING(32), allowNull: false, unique: true },
    discountPercent: { type: DataTypes.INTEGER, allowNull: false },
    maxUses: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    usedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
  },
  { sequelize, modelName: 'Coupon', tableName: 'Coupons' }
)

export class Basket extends Model {
  declare id: number
  declare userId: number
  declare couponId: number | null
}

Basket.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
    couponId: { type: DataTypes.INTEGER, allowNull: true }
  },
  { sequelize, modelName: 'Basket', tableName: 'Baskets' }
)

export class BasketItem extends Model {
  declare id: number
  declare basketId: number
  declare productId: number
  declare quantity: number
}

BasketItem.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    basketId: { type: DataTypes.INTEGER, allowNull: false },
    productId: { type: DataTypes.INTEGER, allowNull: false },
    quantity: { type: DataTypes.INTEGER, allowNull: false }
  },
  {
    sequelize,
    modelName: 'BasketItem',
    tableName: 'BasketItems',
    indexes: [{ unique: true, fields: ['basketId', 'productId'] }]
  }
)

export class Wallet extends Model {
  declare id: number
  declare userId: number
  declare balance: number
}

Wallet.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
    balance: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 0 }
  },
  { sequelize, modelName: 'Wallet', tableName: 'Wallets' }
)

export class GiftCard extends Model {
  declare id: number
  declare code: string
  declare amount: number
  declare purchasedByUserId: number
  declare redeemedByUserId: number | null
  declare status: 'active' | 'redeemed' | 'void'
  declare purchasedAt: Date
  declare redeemedAt: Date | null
  declare expiresAt: Date
}

GiftCard.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    code: { type: DataTypes.STRING(18), allowNull: false, unique: true },
    amount: { type: DataTypes.INTEGER, allowNull: false, validate: { isIn: [[25, 50, 100]] } },
    purchasedByUserId: { type: DataTypes.INTEGER, allowNull: false },
    redeemedByUserId: { type: DataTypes.INTEGER, allowNull: true },
    status: { type: DataTypes.ENUM('active', 'redeemed', 'void'), allowNull: false, defaultValue: 'active' },
    purchasedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    redeemedAt: { type: DataTypes.DATE, allowNull: true },
    expiresAt: { type: DataTypes.DATE, allowNull: false }
  },
  {
    sequelize,
    modelName: 'GiftCard',
    tableName: 'GiftCards',
    indexes: [
      { unique: true, fields: ['code'] },
      { fields: ['purchasedByUserId', 'purchasedAt'] },
      { fields: ['redeemedByUserId', 'redeemedAt'] }
    ]
  }
)

export class NewsletterSubscription extends Model {
  declare id: number
  declare email: string
  declare couponId: number
  declare subscribedAt: Date
}

NewsletterSubscription.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    email: { type: DataTypes.STRING(180), allowNull: false, unique: true },
    couponId: { type: DataTypes.INTEGER, allowNull: false },
    subscribedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
  },
  { sequelize, modelName: 'NewsletterSubscription', tableName: 'NewsletterSubscriptions' }
)

export class Order extends Model {
  declare id: number
  declare orderNumber: string
  declare userId: number
  declare subtotal: number
  declare discountAmount: number
  declare totalPaid: number
  declare couponId: number | null
  declare shippingAddress: string
  declare status: string
  declare createdAt: Date
}

Order.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    orderNumber: { type: DataTypes.STRING(32), allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    subtotal: { type: DataTypes.FLOAT, allowNull: false },
    discountAmount: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 0 },
    totalPaid: { type: DataTypes.FLOAT, allowNull: false },
    couponId: { type: DataTypes.INTEGER, allowNull: true },
    shippingAddress: { type: DataTypes.STRING(255), allowNull: false },
    status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'Confirmed' }
  },
  { sequelize, modelName: 'Order', tableName: 'Orders' }
)

export class OrderItem extends Model {
  declare id: number
  declare orderId: number
  declare productId: number
  declare productName: string
  declare unitPriceAtPurchase: number
  declare quantity: number
}

OrderItem.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    orderId: { type: DataTypes.INTEGER, allowNull: false },
    productId: { type: DataTypes.INTEGER, allowNull: false },
    productName: { type: DataTypes.STRING(120), allowNull: false },
    unitPriceAtPurchase: { type: DataTypes.FLOAT, allowNull: false },
    quantity: { type: DataTypes.INTEGER, allowNull: false }
  },
  { sequelize, modelName: 'OrderItem', tableName: 'OrderItems' }
)

export class CouponRedemption extends Model {
  declare id: number
  declare couponId: number
  declare userId: number
  declare orderId: number
  declare redeemedAt: Date
}

CouponRedemption.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    couponId: { type: DataTypes.INTEGER, allowNull: false },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    orderId: { type: DataTypes.INTEGER, allowNull: false },
    redeemedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
  },
  {
    sequelize,
    modelName: 'CouponRedemption',
    tableName: 'CouponRedemptions',
    indexes: [{ unique: true, fields: ['couponId', 'userId'] }]
  }
)

export class WishlistItem extends Model {
  declare id: number
  declare userId: number
  declare productId: number
}

WishlistItem.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    productId: { type: DataTypes.INTEGER, allowNull: false }
  },
  {
    sequelize,
    modelName: 'WishlistItem',
    tableName: 'WishlistItems',
    indexes: [{ unique: true, fields: ['userId', 'productId'] }]
  }
)

export class ShippingAddress extends Model {
  declare id: number
  declare userId: number
  declare label: string
  declare recipientName: string
  declare streetLine: string
  declare city: string
  declare postalCode: string
  declare country: string
  declare isDefault: boolean
}

ShippingAddress.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    label: { type: DataTypes.STRING(40), allowNull: false },
    recipientName: { type: DataTypes.STRING(80), allowNull: false },
    streetLine: { type: DataTypes.STRING(180), allowNull: false },
    city: { type: DataTypes.STRING(80), allowNull: false },
    postalCode: { type: DataTypes.STRING(20), allowNull: false },
    country: { type: DataTypes.STRING(80), allowNull: false },
    isDefault: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }
  },
  {
    sequelize,
    modelName: 'ShippingAddress',
    tableName: 'ShippingAddresses',
    indexes: [{ fields: ['userId'] }]
  }
)

export class Notification extends Model {
  declare id: number
  declare userId: number
  declare title: string
  declare message: string
  declare type: 'order' | 'security' | 'promo' | 'support'
  declare isRead: boolean
  declare createdAt: Date
}

Notification.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    title: { type: DataTypes.STRING(120), allowNull: false },
    message: { type: DataTypes.STRING(500), allowNull: false },
    type: { type: DataTypes.ENUM('order', 'security', 'promo', 'support'), allowNull: false },
    isRead: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }
  },
  { sequelize, modelName: 'Notification', tableName: 'Notifications', indexes: [{ fields: ['userId', 'isRead', 'createdAt'] }] }
)

export class SupportTicket extends Model {
  declare id: number
  declare ticketNumber: string
  declare userId: number
  declare subject: string
  declare category: string
  declare status: 'open' | 'pending' | 'resolved' | 'closed'
  declare orderId: number | null
  declare createdAt: Date
  declare updatedAt: Date
}

SupportTicket.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    ticketNumber: { type: DataTypes.STRING(32), allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    subject: { type: DataTypes.STRING(160), allowNull: false },
    category: { type: DataTypes.STRING(40), allowNull: false },
    status: { type: DataTypes.ENUM('open', 'pending', 'resolved', 'closed'), allowNull: false, defaultValue: 'open' },
    orderId: { type: DataTypes.INTEGER, allowNull: true }
  },
  { sequelize, modelName: 'SupportTicket', tableName: 'SupportTickets', indexes: [{ fields: ['userId', 'status'] }] }
)

export class SupportMessage extends Model {
  declare id: number
  declare ticketId: number
  declare senderUserId: number
  declare senderRole: 'customer' | 'admin'
  declare body: string
  declare createdAt: Date
}

SupportMessage.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    ticketId: { type: DataTypes.INTEGER, allowNull: false },
    senderUserId: { type: DataTypes.INTEGER, allowNull: false },
    senderRole: { type: DataTypes.ENUM('customer', 'admin'), allowNull: false },
    body: { type: DataTypes.TEXT, allowNull: false }
  },
  { sequelize, modelName: 'SupportMessage', tableName: 'SupportMessages', indexes: [{ fields: ['ticketId', 'createdAt'] }] }
)

export class AuditLog extends Model {
  declare id: number
  declare actorUserId: number
  declare action: string
  declare targetType: string
  declare targetId: number | null
  declare summary: string
  declare createdAt: Date
}

AuditLog.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    actorUserId: { type: DataTypes.INTEGER, allowNull: false },
    action: { type: DataTypes.STRING(80), allowNull: false },
    targetType: { type: DataTypes.STRING(80), allowNull: false },
    targetId: { type: DataTypes.INTEGER, allowNull: true },
    summary: { type: DataTypes.STRING(500), allowNull: false }
  },
  { sequelize, modelName: 'AuditLog', tableName: 'AuditLogs', indexes: [{ fields: ['createdAt'] }, { fields: ['actorUserId', 'createdAt'] }] }
)

export class ReturnRequest extends Model {
  declare id: number
  declare rmaNumber: string
  declare orderId: number
  declare userId: number
  declare settlementMethod: 'original_wallet' | 'store_credit'
  declare status: string
  declare baseRefund: number
  declare discountOffsetApplied: number
  declare bonusAmount: number
  declare creditedAmount: number
  declare reconciliationCode: string
  declare auditReference: string | null
  declare treasuryReference: string | null
  declare createdAt: Date
}

ReturnRequest.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    rmaNumber: { type: DataTypes.STRING(32), allowNull: false, unique: true },
    orderId: { type: DataTypes.INTEGER, allowNull: false },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    settlementMethod: { type: DataTypes.ENUM('original_wallet', 'store_credit'), allowNull: false },
    status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'Processed' },
    baseRefund: { type: DataTypes.FLOAT, allowNull: false },
    discountOffsetApplied: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 0 },
    bonusAmount: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 0 },
    creditedAmount: { type: DataTypes.FLOAT, allowNull: false },
    reconciliationCode: { type: DataTypes.STRING(128), allowNull: false },
    auditReference: { type: DataTypes.STRING(128), allowNull: true },
    treasuryReference: { type: DataTypes.STRING(128), allowNull: true }
  },
  {
    sequelize,
    modelName: 'ReturnRequest',
    tableName: 'ReturnRequests',
    indexes: [
      { fields: ['orderId', 'createdAt'] },
      { fields: ['userId', 'createdAt'] }
    ]
  }
)

export class ReturnItem extends Model {
  declare id: number
  declare returnRequestId: number
  declare orderItemId: number
  declare quantity: number
  declare reason: string
  declare unitPrice: number
}

ReturnItem.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    returnRequestId: { type: DataTypes.INTEGER, allowNull: false },
    orderItemId: { type: DataTypes.INTEGER, allowNull: false },
    quantity: { type: DataTypes.INTEGER, allowNull: false },
    reason: { type: DataTypes.STRING(40), allowNull: false },
    unitPrice: { type: DataTypes.FLOAT, allowNull: false }
  },
  {
    sequelize,
    modelName: 'ReturnItem',
    tableName: 'ReturnItems',
    indexes: [
      { fields: ['returnRequestId'] },
      { fields: ['orderItemId'] }
    ]
  }
)

export class OrderSettlementState extends Model {
  declare orderId: number
  declare discountReclaimed: boolean
  declare totalRefunded: number
}

OrderSettlementState.init(
  {
    orderId: { type: DataTypes.INTEGER, primaryKey: true },
    discountReclaimed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    totalRefunded: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 0 }
  },
  { sequelize, modelName: 'OrderSettlementState', tableName: 'OrderSettlementStates' }
)

export class AccountLedgerState extends Model {
  declare userId: number
  declare promoReinstatementCount: number
  declare cumulativeAdjustmentDelta: number
}

AccountLedgerState.init(
  {
    userId: { type: DataTypes.INTEGER, primaryKey: true },
    promoReinstatementCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    cumulativeAdjustmentDelta: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 0 }
  },
  { sequelize, modelName: 'AccountLedgerState', tableName: 'AccountLedgerStates' }
)

// Associations
User.hasOne(Wallet, { foreignKey: 'userId' })
Wallet.belongsTo(User, { foreignKey: 'userId' })

User.hasOne(Basket, { foreignKey: 'userId' })
Basket.belongsTo(User, { foreignKey: 'userId' })
Basket.belongsTo(Coupon, { foreignKey: 'couponId', as: 'coupon' })

Basket.hasMany(BasketItem, { foreignKey: 'basketId', as: 'items' })
BasketItem.belongsTo(Basket, { foreignKey: 'basketId' })
BasketItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' })

Product.hasOne(Quantity, { foreignKey: 'productId', as: 'stock' })
Quantity.belongsTo(Product, { foreignKey: 'productId' })

Product.hasMany(Review, { foreignKey: 'productId', as: 'reviews' })
Review.belongsTo(Product, { foreignKey: 'productId' })

User.hasMany(Order, { foreignKey: 'userId', as: 'orders' })
Order.belongsTo(User, { foreignKey: 'userId' })
Order.hasMany(OrderItem, { foreignKey: 'orderId', as: 'items' })
OrderItem.belongsTo(Order, { foreignKey: 'orderId' })
Order.hasMany(ReturnRequest, { foreignKey: 'orderId', as: 'returnRequests' })
ReturnRequest.belongsTo(Order, { foreignKey: 'orderId' })
ReturnRequest.hasMany(ReturnItem, { foreignKey: 'returnRequestId', as: 'items' })
ReturnItem.belongsTo(ReturnRequest, { foreignKey: 'returnRequestId' })

User.hasMany(WishlistItem, { foreignKey: 'userId', as: 'wishlistItems' })
WishlistItem.belongsTo(User, { foreignKey: 'userId' })
WishlistItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' })
Product.hasMany(WishlistItem, { foreignKey: 'productId', as: 'wishlistedBy' })

User.hasMany(ShippingAddress, { foreignKey: 'userId', as: 'addresses' })
ShippingAddress.belongsTo(User, { foreignKey: 'userId' })

User.hasMany(Notification, { foreignKey: 'userId', as: 'notifications' })
Notification.belongsTo(User, { foreignKey: 'userId' })
User.hasMany(SupportTicket, { foreignKey: 'userId', as: 'supportTickets' })
SupportTicket.belongsTo(User, { foreignKey: 'userId', as: 'customer' })
SupportTicket.hasMany(SupportMessage, { foreignKey: 'ticketId', as: 'messages' })
SupportMessage.belongsTo(SupportTicket, { foreignKey: 'ticketId' })
SupportMessage.belongsTo(User, { foreignKey: 'senderUserId', as: 'sender' })

let initialized = false

export async function initDatabase (force = false): Promise<void> {
  if (initialized && !force) return
  await sequelize.sync({ force })
  initialized = true
}
