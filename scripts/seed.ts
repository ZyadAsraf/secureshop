import 'dotenv/config'
import {
  Basket,
  BasketItem,
  Coupon,
  Order,
  OrderItem,
  Product,
  Quantity,
  Review,
  User,
  Wallet,
  initDatabase
} from '../models'
import { hashPassword } from '../lib/security'

export async function seedDatabase (force = false): Promise<void> {
  await initDatabase(force)

  const existingAdmin = await User.findOne({ where: { email: 'admin@secureshop.local' } })
  if (existingAdmin && !force) {
    console.log('Database already seeded. Skipping duplicate seed.')
    return
  }

  const [customerHash, bobHash, adminHash] = await Promise.all([
    hashPassword('DemoCustomer#2026!'),
    hashPassword('DemoBob#2026!'),
    hashPassword('DemoAdmin#2026!')
  ])

  const customer = await User.create({
    email: 'customer@secureshop.local',
    passwordHash: customerHash,
    name: 'Alice Customer',
    role: 'customer',
    isVerified: true,
    isActive: true
  })

  const bob = await User.create({
    email: 'bob@secureshop.local',
    passwordHash: bobHash,
    name: 'Bob Shopper',
    role: 'customer',
    isVerified: true,
    isActive: true
  })

  const admin = await User.create({
    email: 'admin@secureshop.local',
    passwordHash: adminHash,
    name: 'SecureShop Admin',
    role: 'admin',
    isVerified: true,
    isActive: true
  })

  await Wallet.bulkCreate([
    { userId: customer.id, balance: 250.0 },
    { userId: bob.id, balance: 100.0 },
    { userId: admin.id, balance: 500.0 }
  ])

  const customerBasket = await Basket.create({ userId: customer.id })
  const bobBasket = await Basket.create({ userId: bob.id })
  await Basket.create({ userId: admin.id })

  const productData = [
    {
      name: 'FIDO2 Hardware Security Key',
      description: 'USB-C and NFC phishing-resistant multi-factor security key.',
      price: 45.0,
      category: 'Electronics',
      stock: 25
    },
    {
      name: 'Encrypted NVMe SSD 1TB',
      description: 'Hardware AES-256 self-encrypting portable solid state drive.',
      price: 80.0,
      category: 'Electronics',
      stock: 15
    },
    {
      name: 'Faraday Signal-Blocking Pouch',
      description: 'Blocks RFID, NFC, and cellular tracking signals for phones and keys.',
      price: 20.0,
      category: 'Accessories',
      stock: 40
    },
    {
      name: 'Webcam Privacy Shutter (3-Pack)',
      description: 'Ultra-thin sliding camera cover for laptops and tablets.',
      price: 10.0,
      category: 'Accessories',
      stock: 100
    },
    {
      name: 'USB-C Data Blocker Adapter',
      description: 'Power-only charging adapter preventing juice-jacking data access.',
      price: 15.0,
      category: 'Accessories',
      stock: 50
    },
    {
      name: 'OWASP Cheat Sheet Hoodie',
      description: 'Heavyweight cotton hoodie printed with secure coding principles.',
      price: 55.0,
      category: 'Apparel',
      stock: 18
    },
    {
      name: 'Zero-Trust Laptop Sleeve 15"',
      description: 'Water-resistant padded sleeve with hidden accessory pocket.',
      price: 35.0,
      category: 'Apparel',
      stock: 30
    },
    {
      name: 'SecureShop Mechanical Keycap Set',
      description: 'PBT keycaps featuring lock and shield legends.',
      price: 25.0,
      category: 'Electronics',
      stock: 20
    }
  ]

  const products: Product[] = []
  for (const item of productData) {
    const p = await Product.create({
      name: item.name,
      description: item.description,
      price: item.price,
      category: item.category,
      imageUrl: ''
    })
    await Quantity.create({ productId: p.id, quantity: item.stock })
    products.push(p)
  }

  await Review.bulkCreate([
    {
      productId: products[0].id,
      userId: customer.id,
      authorName: customer.name,
      rating: 5,
      message: 'Works seamlessly with browser WebAuthn and stops credential phishing.'
    },
    {
      productId: products[2].id,
      userId: bob.id,
      authorName: bob.name,
      rating: 4,
      message: 'Solid stitching and reliably blocks NFC badge reads.'
    }
  ])

  await BasketItem.bulkCreate([
    { basketId: customerBasket.id, productId: products[2].id, quantity: 1 },
    { basketId: bobBasket.id, productId: products[1].id, quantity: 1 }
  ])

  const futureDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)
  const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000)

  await Coupon.bulkCreate([
    {
      code: 'WELCOME10',
      discountPercent: 10,
      maxUses: 100,
      usedCount: 0,
      expiresAt: futureDate,
      isActive: true
    },
    {
      code: 'SAVE20',
      discountPercent: 20,
      maxUses: 50,
      usedCount: 0,
      expiresAt: futureDate,
      isActive: true
    },
    {
      code: 'EXPIRED50',
      discountPercent: 50,
      maxUses: 10,
      usedCount: 0,
      expiresAt: pastDate,
      isActive: true
    }
  ])

  const aliceOrder = await Order.create({
    orderNumber: 'ORD-2026-1001',
    userId: customer.id,
    subtotal: 45.0,
    discountAmount: 0,
    totalPaid: 45.0,
    couponId: null,
    shippingAddress: '10 University Ave, Cairo, Egypt',
    status: 'Confirmed'
  })

  await OrderItem.create({
    orderId: aliceOrder.id,
    productId: products[0].id,
    productName: products[0].name,
    unitPriceAtPurchase: products[0].price,
    quantity: 1
  })

  const bobOrder = await Order.create({
    orderNumber: 'ORD-2026-1002',
    userId: bob.id,
    subtotal: 20.0,
    discountAmount: 0,
    totalPaid: 20.0,
    couponId: null,
    shippingAddress: '22 Nile Corniche, Giza, Egypt',
    status: 'Confirmed'
  })

  await OrderItem.create({
    orderId: bobOrder.id,
    productId: products[2].id,
    productName: products[2].name,
    unitPriceAtPurchase: products[2].price,
    quantity: 1
  })

  console.log('SecureShop database seeded successfully.')
}

if (require.main === module) {
  seedDatabase(false)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Seed failed:', err)
      process.exit(1)
    })
}
