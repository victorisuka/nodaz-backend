const path = require('path');
const http = require('http');

const bcrypt = require('bcryptjs');
const express = require('express');
const bodyParser = require('body-parser');
const session = require('express-session');
const Sequelize = require('sequelize');
const SequelizeStore = require('connect-session-sequelize')(session.Store);

const sequelize = require('./util/database');
const Product = require('./models/product');
const User = require('./models/user');
const SellerProfile = require('./models/seller-profile');
const Category = require('./models/category');
const Banner = require('./models/banner');
const Review = require('./models/review');
const Cart = require('./models/cart');
const CartItem = require('./models/cart-item');
const Order = require('./models/order');
const OrderItem = require('./models/order-item');
const SellerOrder = require('./models/seller-order');
const StockMovement = require('./models/stock-movement');
const realtime = require('./util/realtime');
const { seedSellerProfileOptions } = require('./util/seller-profile-options');


const app = express();
const server = http.createServer(app);
const sessionStore = new SequelizeStore({
    db: sequelize
});
const apiAuthRoutes = require('./routes/api/auth');
const apiShopRoutes = require('./routes/api/shop');
const apiAdminRoutes = require('./routes/api/admin');
const apiSellerRoutes = require('./routes/api/seller');
const requestBodyLimit = process.env.REQUEST_BODY_LIMIT || '10mb';


app.use(bodyParser.json({ limit: requestBodyLimit }));

app.use(bodyParser.urlencoded({ extended: false, limit: requestBodyLimit }));
app.use(express.static(path.join(__dirname, 'public')));

app.use((req, res, next) => {
    const defaultOrigins = ['http://localhost:3000', 'http://127.0.0.1:3000'];
    const configuredOrigins = process.env.FRONTEND_URL
        ? process.env.FRONTEND_URL.split(',').map(origin => origin.trim()).filter(Boolean)
        : defaultOrigins;
    const requestOrigin = req.headers.origin;

    if (requestOrigin && configuredOrigins.includes(requestOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    }

    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');

    if (req.method === 'OPTIONS') {
        return res.sendStatus(204);
    }

    next();
});

app.use(
    session({
        secret: 'my secret auth session',
        resave: false,
        saveUninitialized: false,
        store: sessionStore,
        cookie: {
            httpOnly: true,
            maxAge: 24 * 60 * 60 * 1000,
            sameSite: 'lax'
        }
    })
);

app.use((req, res, next) => {
    if (!req.session.user) {
        return next();
    }

    User.findByPk(req.session.user.id)
        .then(user => {
            if (!user) {
                return next();
            }

            req.user = user;
            next();
        })
        .catch(err => console.log(err));
});

app.use('/api/auth', apiAuthRoutes);
app.use('/api', apiShopRoutes);
app.use('/api/admin', apiAdminRoutes);
app.use('/api/seller', apiSellerRoutes);

app.use((req, res, next) => {
    res.status(404).json({
        message: 'Route not found.'
    });
});

app.use((err, req, res, next) => {
    console.log(err);

    if (err.type === 'entity.too.large') {
        return res.status(413).json({
            message: `Request payload is too large. Reduce image sizes or increase REQUEST_BODY_LIMIT (current: ${requestBodyLimit}).`
        });
    }

    res.status(err.statusCode || 500).json({
        message: err.message || 'Internal server error.'
    });
});

Product.belongsTo(User, { constraints: true, onDelete: 'CASCADE' });
User.hasMany(Product);
User.hasOne(SellerProfile, { as: 'sellerProfile', foreignKey: 'userId' });
SellerProfile.belongsTo(User, { foreignKey: 'userId' });
Category.hasMany(Product);
Product.belongsTo(Category, { as: 'category' });
Category.hasMany(Product, { as: 'subcategoryProducts', foreignKey: 'subcategoryId' });
Product.belongsTo(Category, { as: 'subcategory', foreignKey: 'subcategoryId' });
Category.hasMany(Category, { as: 'children', foreignKey: 'parentId' });
Category.belongsTo(Category, { as: 'parent', foreignKey: 'parentId' });
User.hasMany(Review);
Review.belongsTo(User);
Product.hasMany(Review, { as: 'reviews', foreignKey: 'productId' });
Review.belongsTo(Product, { foreignKey: 'productId' });
SellerProfile.hasMany(Review, { as: 'sellerReviews', foreignKey: 'sellerProfileId' });
Review.belongsTo(SellerProfile, { as: 'sellerProfile', foreignKey: 'sellerProfileId' });
User.hasOne(Cart);
Cart.belongsTo(User);
Cart.belongsToMany(Product, { through: CartItem });
Product.belongsToMany(Cart, { through: CartItem });
Order.belongsTo(User);
User.hasMany(Order);
Order.belongsToMany(Product, { through: OrderItem });
Product.belongsToMany(Order, { through: OrderItem });
Order.hasMany(SellerOrder, { as: 'sellerOrders', foreignKey: 'orderId', constraints: true, onDelete: 'CASCADE' });
SellerOrder.belongsTo(Order, { as: 'order', foreignKey: 'orderId' });
User.hasMany(SellerOrder, { as: 'sellerOrders', foreignKey: 'sellerUserId' });
SellerOrder.belongsTo(User, { as: 'sellerUser', foreignKey: 'sellerUserId' });
Product.hasMany(StockMovement, { as: 'stockMovements', foreignKey: 'productId', constraints: true, onDelete: 'CASCADE' });
StockMovement.belongsTo(Product, { as: 'product', foreignKey: 'productId' });
User.hasMany(StockMovement, { as: 'stockActions', foreignKey: 'actorUserId' });
StockMovement.belongsTo(User, { as: 'actor', foreignKey: 'actorUserId' });

const ensureSellerProfileColumns = () => {
    const queryInterface = sequelize.getQueryInterface();
    const sellerProfileTable = SellerProfile.getTableName();

    return queryInterface.describeTable(sellerProfileTable)
        .then(columns => {
            const tasks = [];

            if (!columns.approvalStatus) {
                tasks.push(queryInterface.addColumn(sellerProfileTable, 'approvalStatus', {
                    type: Sequelize.STRING,
                    allowNull: false,
                    defaultValue: 'approved'
                }));
            }

            if (!columns.approvalNote) {
                tasks.push(queryInterface.addColumn(sellerProfileTable, 'approvalNote', {
                    type: Sequelize.TEXT,
                    allowNull: true
                }));
            }

            if (!columns.approvalHistory) {
                tasks.push(queryInterface.addColumn(sellerProfileTable, 'approvalHistory', {
                    type: Sequelize.TEXT('long'),
                    allowNull: true
                }));
            }

            if (!columns.deliveryTermsDetails) {
                tasks.push(queryInterface.addColumn(sellerProfileTable, 'deliveryTermsDetails', {
                    type: Sequelize.TEXT,
                    allowNull: true
                }));
            }

            if (columns.logoUrl && !String(columns.logoUrl.type || '').toLowerCase().includes('text')) {
                tasks.push(queryInterface.changeColumn(sellerProfileTable, 'logoUrl', {
                    type: Sequelize.TEXT('long'),
                    allowNull: true
                }));
            }

            return Promise.all(tasks);
        });
};

const ensureProductImageColumns = () => {
    const queryInterface = sequelize.getQueryInterface();
    const productTable = Product.getTableName();

    return queryInterface.describeTable(productTable)
        .then(columns => {
            const tasks = [];

            if (columns.imageUrl && !String(columns.imageUrl.type || '').toLowerCase().includes('text')) {
                tasks.push(queryInterface.changeColumn(productTable, 'imageUrl', {
                    type: Sequelize.TEXT('long'),
                    allowNull: false
                }));
            }

            if (!columns.imageUrls) {
                tasks.push(queryInterface.addColumn(productTable, 'imageUrls', {
                    type: Sequelize.TEXT('long'),
                    allowNull: true
                }));
            }

            if (!columns.isActive) {
                tasks.push(queryInterface.addColumn(productTable, 'isActive', {
                    type: Sequelize.BOOLEAN,
                    allowNull: false,
                    defaultValue: true
                }));
            }

            if (!columns.moderationStatus) {
                tasks.push(queryInterface.addColumn(productTable, 'moderationStatus', {
                    type: Sequelize.STRING,
                    allowNull: false,
                    defaultValue: 'approved'
                }));
            }

            if (!columns.moderationNote) {
                tasks.push(queryInterface.addColumn(productTable, 'moderationNote', {
                    type: Sequelize.STRING,
                    allowNull: true
                }));
            }

            if (!columns.variants) {
                tasks.push(queryInterface.addColumn(productTable, 'variants', {
                    type: Sequelize.TEXT('long'),
                    allowNull: true
                }));
            }

            if (!columns.subcategoryId) {
                tasks.push(queryInterface.addColumn(productTable, 'subcategoryId', {
                    type: Sequelize.INTEGER,
                    allowNull: true
                }));
            }

            return Promise.all(tasks);
        });
};

const ensureCategoryColumns = () => {
    const queryInterface = sequelize.getQueryInterface();
    const categoryTable = Category.getTableName();

    return queryInterface.describeTable(categoryTable)
        .then(columns => {
            const tasks = [];

            if (!columns.parentId) {
                tasks.push(queryInterface.addColumn(categoryTable, 'parentId', {
                    type: Sequelize.INTEGER,
                    allowNull: true
                }));
            }

            if (!columns.imageUrl) {
                tasks.push(queryInterface.addColumn(categoryTable, 'imageUrl', {
                    type: Sequelize.TEXT('long'),
                    allowNull: true
                }));
            }

            if (!columns.isActive) {
                tasks.push(queryInterface.addColumn(categoryTable, 'isActive', {
                    type: Sequelize.BOOLEAN,
                    allowNull: false,
                    defaultValue: true
                }));
            }

            return Promise.all(tasks);
        });
};

const ensureBannerColumns = () => {
    const queryInterface = sequelize.getQueryInterface();
    const bannerTable = Banner.getTableName();

    return queryInterface.describeTable(bannerTable)
        .then(columns => {
            const tasks = [];
            const addColumnIfMissing = (name, definition) => {
                if (!columns[name]) {
                    tasks.push(queryInterface.addColumn(bannerTable, name, definition));
                }
            };

            addColumnIfMissing('promotionText', {
                type: Sequelize.STRING,
                allowNull: true
            });
            addColumnIfMissing('buttonLabel', {
                type: Sequelize.STRING,
                allowNull: true
            });
            addColumnIfMissing('linkUrl', {
                type: Sequelize.STRING,
                allowNull: true
            });
            addColumnIfMissing('imageUrl', {
                type: Sequelize.TEXT('long'),
                allowNull: false,
                defaultValue: ''
            });
            addColumnIfMissing('startDate', {
                type: Sequelize.DATE,
                allowNull: true
            });
            addColumnIfMissing('endDate', {
                type: Sequelize.DATE,
                allowNull: true
            });
            addColumnIfMissing('gradientFromColor', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: '#0e9bce'
            });
            addColumnIfMissing('gradientToColor', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: '#7dd3fc'
            });
            addColumnIfMissing('sortOrder', {
                type: Sequelize.INTEGER,
                allowNull: false,
                defaultValue: 0
            });
            addColumnIfMissing('isActive', {
                type: Sequelize.BOOLEAN,
                allowNull: false,
                defaultValue: true
            });

            if (columns.imageUrl && !String(columns.imageUrl.type || '').toLowerCase().includes('text')) {
                tasks.push(queryInterface.changeColumn(bannerTable, 'imageUrl', {
                    type: Sequelize.TEXT('long'),
                    allowNull: false
                }));
            }

            return Promise.all(tasks);
        });
};

const ensureUserBuyerColumns = () => {
    const queryInterface = sequelize.getQueryInterface();
    const userTable = User.getTableName();

    return queryInterface.describeTable(userTable)
        .then(columns => {
            const tasks = [];

            if (!columns.phoneNumber) {
                tasks.push(queryInterface.addColumn(userTable, 'phoneNumber', {
                    type: Sequelize.STRING,
                    allowNull: true
                }));
            }

            if (!columns.whatsappNumber) {
                tasks.push(queryInterface.addColumn(userTable, 'whatsappNumber', {
                    type: Sequelize.STRING,
                    allowNull: true
                }));
            }

            if (!columns.mailingAddress) {
                tasks.push(queryInterface.addColumn(userTable, 'mailingAddress', {
                    type: Sequelize.TEXT,
                    allowNull: true
                }));
            }

            return Promise.all(tasks);
        });
};

const ensureOrderColumns = () => {
    const queryInterface = sequelize.getQueryInterface();
    const orderTable = Order.getTableName();

    return queryInterface.describeTable(orderTable)
        .then(columns => {
            const tasks = [];
            const addColumnIfMissing = (name, definition) => {
                if (!columns[name]) {
                    tasks.push(queryInterface.addColumn(orderTable, name, definition));
                }
            };

            addColumnIfMissing('status', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: 'confirmed'
            });
            addColumnIfMissing('paymentStatus', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: 'verified'
            });
            addColumnIfMissing('paymentMethod', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: 'mobile-money'
            });
            addColumnIfMissing('buyerName', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: ''
            });
            addColumnIfMissing('buyerEmail', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: ''
            });
            addColumnIfMissing('buyerPhoneNumber', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: ''
            });
            addColumnIfMissing('shippingAddress', {
                type: Sequelize.TEXT,
                allowNull: false,
                defaultValue: ''
            });
            addColumnIfMissing('shippingContactName', {
                type: Sequelize.STRING,
                allowNull: true
            });
            addColumnIfMissing('shippingContactPhone', {
                type: Sequelize.STRING,
                allowNull: true
            });
            addColumnIfMissing('trackingNumber', {
                type: Sequelize.STRING,
                allowNull: true
            });
            addColumnIfMissing('receiptReference', {
                type: Sequelize.STRING,
                allowNull: true
            });
            addColumnIfMissing('receiptChannels', {
                type: Sequelize.TEXT,
                allowNull: true
            });
            addColumnIfMissing('timeline', {
                type: Sequelize.TEXT('long'),
                allowNull: true
            });
            addColumnIfMissing('returnStatus', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: 'none'
            });
            addColumnIfMissing('returnReason', {
                type: Sequelize.TEXT,
                allowNull: true
            });
            addColumnIfMissing('returnRequestedAt', {
                type: Sequelize.DATE,
                allowNull: true
            });
            addColumnIfMissing('receiptSentAt', {
                type: Sequelize.DATE,
                allowNull: true
            });
            addColumnIfMissing('sellerNotifiedAt', {
                type: Sequelize.DATE,
                allowNull: true
            });
            addColumnIfMissing('preparationStartedAt', {
                type: Sequelize.DATE,
                allowNull: true
            });
            addColumnIfMissing('shippedAt', {
                type: Sequelize.DATE,
                allowNull: true
            });
            addColumnIfMissing('deliveredAt', {
                type: Sequelize.DATE,
                allowNull: true
            });

            return Promise.all(tasks);
        });
};

const ensureOrderItemColumns = () => {
    const queryInterface = sequelize.getQueryInterface();
    const orderItemTable = OrderItem.getTableName();

    return queryInterface.describeTable(orderItemTable)
        .then(columns => {
            const tasks = [];
            const addColumnIfMissing = (name, definition) => {
                if (!columns[name]) {
                    tasks.push(queryInterface.addColumn(orderItemTable, name, definition));
                }
            };

            addColumnIfMissing('unitPrice', {
                type: Sequelize.DECIMAL(10, 2),
                allowNull: false,
                defaultValue: 0
            });
            addColumnIfMissing('titleSnapshot', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: ''
            });
            addColumnIfMissing('imageUrlSnapshot', {
                type: Sequelize.TEXT('long'),
                allowNull: true
            });
            addColumnIfMissing('sellerUserId', {
                type: Sequelize.INTEGER,
                allowNull: true
            });
            addColumnIfMissing('sellerStoreName', {
                type: Sequelize.STRING,
                allowNull: true
            });

            return Promise.all(tasks);
        });
};

const ensureStockMovementColumns = () => {
    const queryInterface = sequelize.getQueryInterface();
    const stockMovementTable = StockMovement.getTableName();

    return queryInterface.describeTable(stockMovementTable)
        .then(columns => {
            const tasks = [];
            const addColumnIfMissing = (name, definition) => {
                if (!columns[name]) {
                    tasks.push(queryInterface.addColumn(stockMovementTable, name, definition));
                }
            };

            addColumnIfMissing('previousStock', {
                type: Sequelize.INTEGER,
                allowNull: false,
                defaultValue: 0
            });
            addColumnIfMissing('newStock', {
                type: Sequelize.INTEGER,
                allowNull: false,
                defaultValue: 0
            });
            addColumnIfMissing('delta', {
                type: Sequelize.INTEGER,
                allowNull: false,
                defaultValue: 0
            });
            addColumnIfMissing('reason', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: 'adjustment'
            });
            addColumnIfMissing('source', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: 'manual_update'
            });
            addColumnIfMissing('notes', {
                type: Sequelize.TEXT,
                allowNull: true
            });
            addColumnIfMissing('productOwnerUserId', {
                type: Sequelize.INTEGER,
                allowNull: false,
                defaultValue: 0
            });
            addColumnIfMissing('actorUserId', {
                type: Sequelize.INTEGER,
                allowNull: true
            });

            return Promise.all(tasks);
        });
};

const ensureSellerOrderColumns = () => {
    const queryInterface = sequelize.getQueryInterface();
    const sellerOrderTable = SellerOrder.getTableName();

    return queryInterface.describeTable(sellerOrderTable)
        .then(columns => {
            const tasks = [];
            const addColumnIfMissing = (name, definition) => {
                if (!columns[name]) {
                    tasks.push(queryInterface.addColumn(sellerOrderTable, name, definition));
                }
            };

            addColumnIfMissing('status', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: 'confirmed'
            });
            addColumnIfMissing('paymentStatus', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: 'verified'
            });
            addColumnIfMissing('paymentMethod', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: 'mobile-money'
            });
            addColumnIfMissing('trackingNumber', {
                type: Sequelize.STRING,
                allowNull: true
            });
            addColumnIfMissing('timeline', {
                type: Sequelize.TEXT('long'),
                allowNull: true
            });
            addColumnIfMissing('sellerStoreName', {
                type: Sequelize.STRING,
                allowNull: false,
                defaultValue: ''
            });
            addColumnIfMissing('sellerTotal', {
                type: Sequelize.DECIMAL(10, 2),
                allowNull: false,
                defaultValue: 0
            });
            addColumnIfMissing('commissionAmount', {
                type: Sequelize.DECIMAL(10, 2),
                allowNull: false,
                defaultValue: 0
            });
            addColumnIfMissing('payoutAmount', {
                type: Sequelize.DECIMAL(10, 2),
                allowNull: false,
                defaultValue: 0
            });
            addColumnIfMissing('sellerNotifiedAt', {
                type: Sequelize.DATE,
                allowNull: true
            });
            addColumnIfMissing('preparationStartedAt', {
                type: Sequelize.DATE,
                allowNull: true
            });
            addColumnIfMissing('shippedAt', {
                type: Sequelize.DATE,
                allowNull: true
            });
            addColumnIfMissing('deliveredAt', {
                type: Sequelize.DATE,
                allowNull: true
            });
            addColumnIfMissing('sellerUserId', {
                type: Sequelize.INTEGER,
                allowNull: false,
                defaultValue: 0
            });

            return Promise.all(tasks);
        });
};

const getInitialAdminSeedConfig = () => {
    const isProduction = process.env.NODE_ENV === 'production';
    const email = (process.env.ADMIN_EMAIL || 'admin@nodaz.local').trim().toLowerCase();
    const name = (process.env.ADMIN_NAME || 'Nodaz Admin').trim();
    const password = (process.env.ADMIN_PASSWORD || (isProduction ? '' : 'admin123')).trim();

    if (!email || !name || !password) {
        return null;
    }

    return {
        email,
        name,
        password,
        usesDefaultPassword: !process.env.ADMIN_PASSWORD
    };
};

const ensureInitialAdminAccount = () => User.count({ where: { role: 'admin' } })
    .then(adminCount => {
        if (adminCount > 0) {
            return null;
        }

        const adminSeed = getInitialAdminSeedConfig();

        if (!adminSeed) {
            console.log('No admin account exists and ADMIN_EMAIL or ADMIN_PASSWORD is missing.');
            return null;
        }

        return bcrypt.hash(adminSeed.password, 12)
            .then(hashedPassword => sequelize.transaction(async transaction => {
                const adminUser = await User.create({
                    name: adminSeed.name,
                    email: adminSeed.email,
                    password: hashedPassword,
                    role: 'admin',
                    status: 'active'
                }, { transaction });

                await Cart.create({ userId: adminUser.id }, { transaction });

                return adminSeed;
            }))
            .then((createdAdminSeed) => {
                const passwordHint = createdAdminSeed.usesDefaultPassword
                    ? 'default local password: admin123'
                    : 'password loaded from ADMIN_PASSWORD';

                console.log(`Initial admin account created for ${createdAdminSeed.email} (${passwordHint}).`);
            });
    });

sequelize
    .sync()
    .then(() => ensureSellerProfileColumns())
    .then(() => ensureProductImageColumns())
    .then(() => ensureCategoryColumns())
    .then(() => ensureBannerColumns())
    .then(() => ensureUserBuyerColumns())
    .then(() => ensureOrderColumns())
    .then(() => ensureOrderItemColumns())
    .then(() => ensureSellerOrderColumns())
    .then(() => ensureStockMovementColumns())
    .then(() => {
        return sessionStore.sync();
    })
    .then(() => ensureInitialAdminAccount())
    .then(() => {
        const defaultCategories = [
            {
                name: 'Fresh Picks',
                slug: 'fresh-picks',
                description: 'Fruit, vegetables, and fresh essentials.',
                imageUrl: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1200&q=80'
            },
            {
                name: 'Pantry Staples',
                slug: 'pantry-staples',
                description: 'Shelf-stable daily products.',
                imageUrl: 'https://images.unsplash.com/photo-1514996937319-344454492b37?auto=format&fit=crop&w=1200&q=80'
            },
            {
                name: 'Home Rituals',
                slug: 'home-rituals',
                description: 'Home, office, and lifestyle products.',
                imageUrl: 'https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?auto=format&fit=crop&w=1200&q=80'
            },
            {
                name: 'Wellness Shelf',
                slug: 'wellness-shelf',
                description: 'Care, calm, and self-care products.',
                imageUrl: 'https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9?auto=format&fit=crop&w=1200&q=80'
            }
        ];

        return Promise.all(defaultCategories.map(category => Category.findOrCreate({
            where: { slug: category.slug },
            defaults: category
        })))
            .then(async parentEntries => {
                for (const [category, created] of parentEntries) {
                    const source = defaultCategories.find(item => item.slug === category.slug);

                    if (!created && source && !category.imageUrl) {
                        await category.update({ imageUrl: source.imageUrl });
                    }
                }

                const categoryBySlug = Object.fromEntries(parentEntries.map(([category]) => [category.slug, category]));
                const defaultSubcategories = [
                    {
                        name: 'Fresh Fruit',
                        slug: 'fresh-fruit',
                        parentSlug: 'fresh-picks',
                        description: 'Whole fruits and ready-to-sell assortments.',
                        imageUrl: 'https://images.unsplash.com/photo-1619566636858-adf3ef46400b?auto=format&fit=crop&w=1200&q=80'
                    },
                    {
                        name: 'Leafy Greens',
                        slug: 'leafy-greens',
                        parentSlug: 'fresh-picks',
                        description: 'Salads, herbs, and greens.',
                        imageUrl: 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=1200&q=80'
                    },
                    {
                        name: 'Dry Goods',
                        slug: 'dry-goods',
                        parentSlug: 'pantry-staples',
                        description: 'Rice, flour, grains, and pantry basics.',
                        imageUrl: 'https://images.unsplash.com/photo-1573246123716-6b1782bfc499?auto=format&fit=crop&w=1200&q=80'
                    },
                    {
                        name: 'Kitchen Tools',
                        slug: 'kitchen-tools',
                        parentSlug: 'home-rituals',
                        description: 'Utensils and practical kitchen accessories.',
                        imageUrl: 'https://images.unsplash.com/photo-1517705008128-361805f42e86?auto=format&fit=crop&w=1200&q=80'
                    },
                    {
                        name: 'Body Care',
                        slug: 'body-care',
                        parentSlug: 'wellness-shelf',
                        description: 'Soaps, oils, and body care essentials.',
                        imageUrl: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&w=1200&q=80'
                    }
                ];

                for (const subcategory of defaultSubcategories) {
                    const parent = categoryBySlug[subcategory.parentSlug];

                    if (!parent) {
                        continue;
                    }

                    const [entry, created] = await Category.findOrCreate({
                        where: { slug: subcategory.slug },
                        defaults: {
                            name: subcategory.name,
                            slug: subcategory.slug,
                            description: subcategory.description,
                            imageUrl: subcategory.imageUrl,
                            parentId: parent.id
                        }
                    });

                    if (!created && !entry.imageUrl) {
                        await entry.update({ imageUrl: subcategory.imageUrl });
                    }
                }

                await Banner.findOrCreate({
                    where: { title: 'Offres du moment' },
                    defaults: {
                        title: 'Offres du moment',
                        promotionText: 'Jusqu a 25% sur une selection de produits mis en avant.',
                        buttonLabel: 'Explorer',
                        linkUrl: '/products',
                        imageUrl: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1600&q=80',
                        startDate: null,
                        endDate: null,
                        gradientFromColor: '#0e9bce',
                        gradientToColor: '#7dd3fc',
                        sortOrder: 1,
                        isActive: true
                    }
                });
            });
    })
    .then(() => seedSellerProfileOptions())
    .then(() => {
        realtime.init(server);
        server.listen(process.env.PORT || 8000);
    })
    .catch(err => {
        console.log(err);
    });

