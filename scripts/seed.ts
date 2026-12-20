import 'dotenv/config'
import {
  Basket,
  BasketItem,
  Coupon,
  Order,
  OrderItem,
  ShippingAddress,
  Notification,
  SupportMessage,
  SupportTicket,
  WishlistItem,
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
      name: 'FIDO2 Security Key',
      description: 'USB-C and NFC phishing-resistant multi-factor security key.',
      price: 45.0,
      category: 'Electronics',
      slug: 'fido2-security-key',
      stock: 25
    },
    {
      name: 'Encrypted NVMe SSD 1TB',
      description: 'Hardware AES-256 self-encrypting portable solid state drive.',
      price: 80.0,
      category: 'Electronics',
      slug: 'encrypted-nvme-ssd',
      stock: 15
    },
    {
      name: 'Faraday Signal-Blocking Pouch',
      description: 'Blocks RFID, NFC, and cellular tracking signals for phones and keys.',
      price: 20.0,
      category: 'Accessories',
      slug: 'faraday-pouch',
      stock: 40
    },
    {
      name: 'Webcam Privacy Shutter (3-Pack)',
      description: 'Ultra-thin sliding camera cover for laptops and tablets.',
      price: 10.0,
      category: 'Accessories',
      slug: 'webcam-privacy-shutter',
      stock: 100
    },
    {
      name: 'USB-C Data Blocker Adapter',
      description: 'Power-only charging adapter preventing juice-jacking data access.',
      price: 15.0,
      category: 'Accessories',
      slug: 'usb-c-data-blocker',
      stock: 50
    },
    {
      name: 'OWASP Cheat Sheet Hoodie',
      description: 'Heavyweight cotton hoodie printed with secure coding principles.',
      price: 55.0,
      category: 'Apparel',
      slug: 'owasp-hoodie',
      stock: 18
    },
    {
      name: 'Zero-Trust Laptop Sleeve 15"',
      description: 'Water-resistant padded sleeve with hidden accessory pocket.',
      price: 35.0,
      category: 'Apparel',
      slug: 'zero-trust-laptop-sleeve',
      stock: 30
    },
    {
      name: 'Mechanical Keycap Set',
      description: 'PBT keycaps featuring lock and shield legends.',
      price: 25.0,
      category: 'Electronics',
      slug: 'mechanical-keycap-set',
      stock: 20
    },
    {
      name: 'Braided Cable Clip Pack',
      description: 'Reusable low-profile cable clips that keep charging and data cables tidy.',
      price: 4.0,
      category: 'Accessories',
      slug: 'braided-cable-clip-pack',
      stock: 120
    },
    {
      name: 'Anti-Static Screen Wipe Kit',
      description: 'A soft, reusable anti-static cloth and screen-safe cleaning kit.',
      price: 6.0,
      category: 'Accessories',
      slug: 'anti-static-screen-wipe-kit',
      stock: 90
    },
    {
      name: 'USB-C Dust Plug Set',
      description: 'A set of snug-fitting plugs to keep dust out of USB-C ports.',
      price: 5.0,
      category: 'Accessories',
      slug: 'usb-c-dust-plug-set',
      stock: 110
    },
    {
      name: 'Thunderbolt USB-C Security Hub',
      description: 'A compact, shielded multi-port hub for a cleaner secure workstation.',
      price: 110.0,
      category: 'Electronics',
      slug: 'thunderbolt-security-hub',
      stock: 16
    },
    {
      name: 'Mechanical Split Keyboard',
      description: 'A configurable split keyboard built for comfortable focused work.',
      price: 145.0,
      category: 'Electronics',
      slug: 'mechanical-split-keyboard',
      stock: 12
    },
    {
      name: 'Portable Hardware Backup Drive',
      description: 'Rugged portable backup storage for keeping an offline copy close by.',
      price: 195.0,
      category: 'Electronics',
      slug: 'portable-hardware-backup-drive',
      stock: 9
    },
    {
      name: 'Enterprise Hardware Token Kit',
      description: 'A coordinated set of phishing-resistant hardware tokens for teams.',
      price: 320.0,
      category: 'Security Gear',
      slug: 'enterprise-hardware-token-kit',
      stock: 5
    },
    {
      name: 'Limited Collector Edition Workbench Vault',
      description: 'A numbered collector case for safeguarding small hardware essentials.',
      price: 500.0,
      category: 'Collector Editions',
      slug: 'collector-workbench-vault',
      stock: 2
    }
  ]

  const products: Product[] = []
  for (const item of productData) {
    const p = await Product.create({
      name: item.name,
      description: item.description,
      price: item.price,
      category: item.category,
      imageUrl: `/assets/products/${item.slug}.svg`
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
    productName: 'FIDO2 Hardware Security Key',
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

  const mixedOrder = await Order.create({
    orderNumber: 'ORD-2026-1003',
    userId: admin.id,
    subtotal: 118.0,
    discountAmount: 0,
    totalPaid: 118.0,
    couponId: null,
    shippingAddress: 'CircuitBay Demo Warehouse, Cairo, Egypt',
    status: 'Confirmed'
  })

  await OrderItem.bulkCreate([
    {
      orderId: mixedOrder.id,
      productId: products[8].id,
      productName: products[8].name,
      unitPriceAtPurchase: products[8].price,
      quantity: 2
    },
    {
      orderId: mixedOrder.id,
      productId: products[11].id,
      productName: products[11].name,
      unitPriceAtPurchase: products[11].price,
      quantity: 1
    }
  ])

  await ShippingAddress.bulkCreate([
    {
      userId: customer.id,
      label: 'Home',
      recipientName: customer.name,
      streetLine: '10 University Ave',
      city: 'Cairo',
      postalCode: '11511',
      country: 'Egypt',
      isDefault: true
    },
    {
      userId: bob.id,
      label: 'Office',
      recipientName: bob.name,
      streetLine: '22 Nile Corniche',
      city: 'Giza',
      postalCode: '12512',
      country: 'Egypt',
      isDefault: true
    }
  ])

  await WishlistItem.bulkCreate([
    { userId: customer.id, productId: products[0].id },
    { userId: customer.id, productId: products[2].id },
    { userId: bob.id, productId: products[1].id }
  ])

  const sampleTicket = await SupportTicket.create({
    ticketNumber: 'CB-DEMO-1001',
    userId: customer.id,
    subject: 'Help setting up my security key',
    category: 'product',
    status: 'pending',
    orderId: aliceOrder.id
  })
  await SupportMessage.create({
    ticketId: sampleTicket.id,
    senderUserId: customer.id,
    senderRole: 'customer',
    body: 'Could you share the setup guide for my new security key?'
  })
  await SupportMessage.create({
    ticketId: sampleTicket.id,
    senderUserId: admin.id,
    senderRole: 'admin',
    body: 'Absolutely. The quick-start guide is included with your order details.'
  })

  await Notification.bulkCreate([
    { userId: customer.id, title: 'Order placed', message: `Order ${aliceOrder.orderNumber} has been confirmed.`, type: 'order', isRead: false },
    { userId: customer.id, title: 'Support replied', message: `There is a reply on ${sampleTicket.ticketNumber}.`, type: 'support', isRead: false },
    { userId: bob.id, title: 'Account security', message: 'Your account is protected with a verified email address.', type: 'security', isRead: false },
    { userId: customer.id, title: 'CircuitBay updates', message: 'Your notification center is ready.', type: 'promo', isRead: true }
  ])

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
