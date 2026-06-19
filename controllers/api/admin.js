const bcrypt = require('bcryptjs');
const Sequelize = require('sequelize');

const Product = require('../../models/product');
const Category = require('../../models/category');
const Banner = require('../../models/banner');
const Order = require('../../models/order');
const SellerOrder = require('../../models/seller-order');
const StockMovement = require('../../models/stock-movement');
const User = require('../../models/user');
const Cart = require('../../models/cart');
const SellerProfile = require('../../models/seller-profile');
const realtime = require('../../util/realtime');
const { serializeOrder, serializeProduct, serializeStockMovement, serializeUser } = require('../../util/api-serializers');
const { orderInclude, parseJsonArray } = require('../../util/order-workflow');
const { ProductImageProcessingError, optimizeProductImages } = require('../../util/product-images');

const MAX_PRODUCT_IMAGES = 4;
const MAX_PRODUCT_VARIANTS = 20;
const LOW_STOCK_THRESHOLD = 5;
const MAX_STOCK_IMPORT_ROWS = 250;
const PRODUCT_MODERATION_STATUSES = ['pending', 'approved', 'changes_requested', 'rejected'];
const ADMIN_MANAGED_USER_ROLES = ['buyer', 'seller', 'moderator'];
const ADMIN_MANAGED_USER_STATUSES = ['active', 'suspended', 'blocked'];
const ADMIN_MANAGED_SELLER_APPROVAL_STATUSES = ['pending', 'approved', 'rejected', 'suspended'];
const { Op } = Sequelize;
const normalizeEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const normalizeText = value => typeof value === 'string' ? value.trim() : '';
const normalizeHexColor = value => {
    const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';

    return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(normalized) ? normalized : '';
};
const slugifyCategoryName = value => normalizeText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `category-${Date.now()}`;

const serializeBanner = banner => ({
    id: banner.id,
    title: banner.title,
    promotionText: banner.promotionText || '',
    buttonLabel: banner.buttonLabel || '',
    linkUrl: banner.linkUrl || '',
    imageUrl: banner.imageUrl || '',
    startDate: banner.startDate,
    endDate: banner.endDate,
    gradientFromColor: banner.gradientFromColor || '#0e9bce',
    gradientToColor: banner.gradientToColor || '#7dd3fc',
    sortOrder: Number(banner.sortOrder ?? 0),
    isActive: banner.isActive !== false,
    createdAt: banner.createdAt,
    updatedAt: banner.updatedAt
});

const parseBannerPayload = body => ({
    title: normalizeText(body.title),
    promotionText: normalizeText(body.promotionText),
    buttonLabel: normalizeText(body.buttonLabel),
    linkUrl: normalizeText(body.linkUrl),
    imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '',
    startDate: body.startDate ? new Date(body.startDate) : null,
    endDate: body.endDate ? new Date(body.endDate) : null,
    gradientFromColor: normalizeHexColor(body.gradientFromColor) || '#0e9bce',
    gradientToColor: normalizeHexColor(body.gradientToColor) || '#7dd3fc',
    sortOrder: body.sortOrder === undefined || body.sortOrder === null || body.sortOrder === '' ? 0 : Number(body.sortOrder),
    isActive: body.isActive === undefined ? undefined : body.isActive === true || body.isActive === 'true'
});

const validateBannerPayload = payload => {
    if (!payload.title) {
        return 'Banner title is required.';
    }

    if (!payload.imageUrl) {
        return 'Banner image is required.';
    }

    if (payload.startDate && Number.isNaN(payload.startDate.getTime())) {
        return 'Banner start date is invalid.';
    }

    if (payload.endDate && Number.isNaN(payload.endDate.getTime())) {
        return 'Banner end date is invalid.';
    }

    if (payload.startDate && payload.endDate && payload.startDate > payload.endDate) {
        return 'Banner end date must be after the start date.';
    }

    if (!payload.gradientFromColor || !payload.gradientToColor) {
        return 'Two banner gradient colors are required.';
    }

    if (!Number.isInteger(payload.sortOrder) || payload.sortOrder < 0) {
        return 'Banner order must be a non-negative integer.';
    }

    if (payload.linkUrl && !payload.linkUrl.startsWith('/') && !/^https?:\/\//i.test(payload.linkUrl)) {
        return 'Banner link must be a relative path or an absolute URL.';
    }

    return null;
};

const countOtherActiveAdmins = userId => User.count({
    where: {
        role: 'admin',
        status: 'active',
        id: { [Op.ne]: userId }
    }
});

const buildUniqueCategorySlug = async (name, excludedCategoryId = null) => {
    const baseSlug = slugifyCategoryName(name);
    let nextSlug = baseSlug;
    let suffix = 1;

    while (true) {
        const existingCategory = await Category.findOne({ where: { slug: nextSlug } });

        if (!existingCategory || Number(existingCategory.id) === Number(excludedCategoryId)) {
            return nextSlug;
        }

        suffix += 1;
        nextSlug = `${baseSlug}-${suffix}`;
    }
};

const getAccountStatusNotification = status => {
    if (status === 'blocked') {
        return {
            level: 'error',
            title: 'Compte bloque',
            message: 'Votre compte a ete bloque par un administrateur. Contactez le support pour plus de details.'
        };
    }

    if (status === 'suspended') {
        return {
            level: 'warning',
            title: 'Compte suspendu',
            message: 'Votre compte a ete suspendu par un administrateur. Contactez le support pour plus de details.'
        };
    }

    return {
        level: 'success',
        title: 'Compte reactivé',
        message: 'Votre compte est de nouveau actif.'
    };
};

const getSellerApprovalNotification = ({ status, note }) => {
    if (status === 'approved') {
        return {
            level: 'success',
            title: 'Boutique approuvee',
            message: 'Votre espace vendeur est maintenant actif. Vous pouvez gerer vos produits et vos commandes.'
        };
    }

    if (status === 'rejected') {
        return {
            level: 'error',
            title: 'Demande vendeur refusee',
            message: note
                ? `Votre demande vendeur a ete refusee. Motif: ${note}`
                : 'Votre demande vendeur a ete refusee. Consultez votre espace vendeur pour plus de details.'
        };
    }

    if (status === 'suspended') {
        return {
            level: 'warning',
            title: 'Boutique suspendue',
            message: note
                ? `Votre espace vendeur a ete suspendu. Motif: ${note}`
                : 'Votre espace vendeur a ete suspendu. Consultez votre espace vendeur pour plus de details.'
        };
    }

    return {
        level: 'info',
        title: 'Validation vendeur en attente',
        message: 'Votre demande vendeur est en cours de verification par un administrateur.'
    };
};

const buildSellerApprovalHistoryEntry = ({ status, note = '', actorRole = 'admin', actorName = 'Administration', title, message, createdAt }) => ({
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    status,
    note,
    actorRole,
    actorName,
    title,
    message,
    createdAt: createdAt || new Date().toISOString()
});

const appendSellerApprovalHistory = ({ sellerProfile, entry }) => {
    const history = [...parseJsonArray(sellerProfile.approvalHistory), entry];
    sellerProfile.approvalHistory = JSON.stringify(history);
    return history;
};

const normalizeProductImageInputs = (imageUrls, imageUrl) => {
    const rawItems = Array.isArray(imageUrls)
        ? imageUrls
        : imageUrls
            ? [imageUrls]
            : imageUrl
                ? [imageUrl]
                : [];

    return rawItems
        .map(item => typeof item === 'string' ? item.trim() : '')
        .filter(Boolean);
};

const normalizeProductVariants = variants => {
    const rawVariants = Array.isArray(variants)
        ? variants
        : typeof variants === 'string' && variants.trim()
            ? (() => {
                try {
                    const parsed = JSON.parse(variants);
                    return Array.isArray(parsed) ? parsed : [];
                } catch (error) {
                    return [];
                }
            })()
            : [];

    return rawVariants
        .filter(Boolean)
        .map((variant, index) => ({
            id: typeof variant.id === 'string' && variant.id.trim() ? variant.id.trim() : `variant-${index + 1}`,
            color: typeof variant.color === 'string' ? variant.color.trim() : ''
        }));
};

const adminProductInclude = [
    'category',
    'subcategory',
    {
        model: User,
        attributes: ['id', 'name'],
        include: [{ model: SellerProfile, as: 'sellerProfile' }]
    }
];

const sellerProductInclude = ['category', 'subcategory'];

const getProductIncludeForActor = user => user && user.role === 'admin' ? adminProductInclude : sellerProductInclude;

const parseProductPayload = body => ({
    title: body.title ? body.title.trim() : '',
    imageUrls: normalizeProductImageInputs(body.imageUrls, body.imageUrl),
    variants: normalizeProductVariants(body.variants),
    description: body.description ? body.description.trim() : '',
    price: Number(body.price),
    stock: Number(body.stock),
    isActive: body.isActive === undefined ? true : body.isActive === true || body.isActive === 'true',
    categoryId: Number(body.categoryId),
    subcategoryId: body.subcategoryId === undefined || body.subcategoryId === null || body.subcategoryId === ''
        ? null
        : Number(body.subcategoryId)
});

const parseProductModerationPayload = body => ({
    moderationStatus: typeof body.moderationStatus === 'string' ? body.moderationStatus.trim() : '',
    moderationNote: typeof body.moderationNote === 'string' ? body.moderationNote.trim() : ''
});

const validateProductPayload = payload => {
    if (!payload.title || !payload.description || Number.isNaN(payload.price) || Number.isNaN(payload.stock) || Number.isNaN(payload.categoryId)) {
        return 'All product fields are required.';
    }

    if (payload.subcategoryId !== null && Number.isNaN(payload.subcategoryId)) {
        return 'Subcategory is invalid.';
    }

    if (!payload.imageUrls.length) {
        return 'At least one product photo is required.';
    }

    if (payload.imageUrls.length > MAX_PRODUCT_IMAGES) {
        return `A product can have at most ${MAX_PRODUCT_IMAGES} photos.`;
    }

    if (payload.price <= 0) {
        return 'Price must be greater than 0.';
    }

    if (payload.stock < 0) {
        return 'Stock cannot be negative.';
    }

    if (payload.variants.length > MAX_PRODUCT_VARIANTS) {
        return `A product can have at most ${MAX_PRODUCT_VARIANTS} variants.`;
    }

    for (const variant of payload.variants) {
        if (!variant.color) {
            return 'Each color variant must define a color.';
        }

    }

    return null;
};

const validateProductModerationPayload = payload => {
    if (!PRODUCT_MODERATION_STATUSES.includes(payload.moderationStatus)) {
        return 'Product moderation status is invalid.';
    }

    if (['changes_requested', 'rejected'].includes(payload.moderationStatus) && !payload.moderationNote) {
        return 'Add a moderation note when requesting changes or rejecting a product.';
    }

    return null;
};

const validateCategorySelection = ({ category, subcategory }) => {
    if (!category) {
        return 'Category not found.';
    }

    if (subcategory === undefined) {
        return null;
    }

    if (subcategory === null) {
        return 'Subcategory not found.';
    }

    if (Number(subcategory.parentId) !== Number(category.id)) {
        return 'Subcategory does not belong to the selected category.';
    }

    return null;
};

const loadCategorySelection = payload => Promise.all([
    Category.findByPk(payload.categoryId),
    payload.subcategoryId === null ? Promise.resolve(undefined) : Category.findByPk(payload.subcategoryId)
])
    .then(([category, subcategory]) => {
        const errorMessage = validateCategorySelection({ category, subcategory });

        if (errorMessage) {
            const error = new Error(errorMessage);
            error.statusCode = errorMessage === 'Category not found.' || errorMessage === 'Subcategory not found.' ? 404 : 422;
            throw error;
        }

        return {
            category,
            subcategory: subcategory === undefined ? null : subcategory
        };
    });

const handleProductWriteError = (error, next, res) => {
    if (error instanceof ProductImageProcessingError) {
        return res.status(422).json({
            message: error.message
        });
    }

    return next(error);
};

const includeStockMovement = [
    { model: Product, as: 'product' },
    { model: require('../../models/user'), as: 'actor', attributes: ['id', 'name', 'role'] }
];

const toStockReason = delta => {
    if (delta > 0) {
        return 'increase';
    }

    if (delta < 0) {
        return 'decrease';
    }

    return 'adjustment';
};

const notifyLowStockIfNeeded = ({ product, actor, previousStock, source }) => {
    if (previousStock > LOW_STOCK_THRESHOLD && product.stock <= LOW_STOCK_THRESHOLD) {
        realtime.broadcast({
            type: 'stock.low',
            level: 'warning',
            title: 'Stock bas',
            message: `${product.title} est presque en rupture avec ${product.stock} article(s) restant(s).`,
            entity: {
                kind: 'product',
                id: product.id
            },
            visibleToUserIds: [product.userId],
            meta: {
                source,
                productId: product.id,
                ownerUserId: product.userId,
                actorUserId: actor.id,
                stock: product.stock,
                threshold: LOW_STOCK_THRESHOLD
            }
        });
    }
};

const applyStockChange = ({ product, actor, nextStock, source, notes }) => {
    const previousStock = Number(product.stock || 0);

    if (previousStock === nextStock) {
        return product.save()
            .then(savedProduct => ({
                product: savedProduct,
                movement: null
            }));
    }

    product.stock = nextStock;

    return product.save()
        .then(savedProduct => StockMovement.create({
            productId: savedProduct.id,
            actorUserId: actor.id,
            productOwnerUserId: savedProduct.userId,
            previousStock,
            newStock: nextStock,
            delta: nextStock - previousStock,
            reason: toStockReason(nextStock - previousStock),
            source,
            notes: notes || null
        }).then(movement => {
            notifyLowStockIfNeeded({
                product: savedProduct,
                actor,
                previousStock,
                source
            });

            return {
                product: savedProduct,
                movement
            };
        }));
};

const resolveImportProduct = ({ user, row }) => {
    const byId = Number(row.productId);
    const where = user.role === 'admin'
        ? undefined
        : { userId: user.id };

    if (Number.isInteger(byId) && byId > 0) {
        return Product.findOne({
            where: {
                ...(where || {}),
                id: byId
            },
            include: ['category', 'subcategory']
        });
    }

    if (typeof row.title === 'string' && row.title.trim()) {
        return Product.findOne({
            where: {
                ...(where || {}),
                title: row.title.trim()
            },
            include: ['category', 'subcategory']
        });
    }

    return Promise.resolve(null);
};

const normalizeImportedTitle = value => typeof value === 'string' ? value.trim() : '';

const normalizeImportedPrice = value => {
    if (value === undefined || value === null || value === '') {
        return null;
    }

    const parsedValue = Number(value);

    if (Number.isNaN(parsedValue) || parsedValue <= 0) {
        return Number.NaN;
    }

    return parsedValue;
};

const parseUserManagementPayload = body => ({
    name: normalizeText(body.name),
    email: normalizeEmail(body.email),
    phoneNumber: normalizeText(body.phoneNumber),
    whatsappNumber: normalizeText(body.whatsappNumber),
    role: typeof body.role === 'string' ? body.role.trim() : '',
    status: typeof body.status === 'string' ? body.status.trim() : '',
    sellerApprovalStatus: typeof body.sellerApprovalStatus === 'string' ? body.sellerApprovalStatus.trim() : '',
    sellerApprovalNote: typeof body.sellerApprovalNote === 'string' ? body.sellerApprovalNote.trim() : ''
});

const parseAdminCreatePayload = body => ({
    name: normalizeText(body.name),
    email: normalizeEmail(body.email),
    phoneNumber: normalizeText(body.phoneNumber),
    whatsappNumber: normalizeText(body.whatsappNumber),
    password: normalizeText(body.password),
    confirmPassword: normalizeText(body.confirmPassword)
});

const parseAdminPasswordPayload = body => ({
    password: normalizeText(body.password),
    confirmPassword: normalizeText(body.confirmPassword)
});

const handleUserWriteError = (error, res, next) => {
    if (error instanceof Sequelize.UniqueConstraintError) {
        const duplicatedFields = Array.isArray(error.errors)
            ? error.errors.map(item => item.path).filter(Boolean)
            : [];

        if (duplicatedFields.includes('email')) {
            return res.status(409).json({
                message: 'An account with this email already exists.'
            });
        }

        return res.status(409).json({
            message: 'A record with the same unique value already exists.'
        });
    }

    if (error instanceof Sequelize.ValidationError) {
        return res.status(422).json({
            message: error.errors?.[0]?.message || 'Validation error.'
        });
    }

    return next(error);
};

exports.getOverview = (req, res, next) => {
    Promise.all([
        User.count(),
        User.count({ where: { status: 'suspended' } }),
        User.count({ where: { status: 'blocked' } }),
        SellerProfile.count(),
        SellerProfile.count({ where: { approvalStatus: 'pending' } }),
        SellerProfile.count({ where: { approvalStatus: 'approved' } }),
        SellerProfile.count({ where: { approvalStatus: 'rejected' } }),
        SellerProfile.count({ where: { approvalStatus: 'suspended' } }),
        Category.count({ where: { parentId: null } }),
        Category.count({ where: { parentId: { [Op.not]: null } } }),
        Product.count(),
        Product.count({ where: { isActive: true } }),
        Product.count({ where: { isActive: false } }),
        Product.count({ where: { isActive: true, stock: { [Op.lte]: LOW_STOCK_THRESHOLD } } }),
        Order.count(),
        Order.count({ where: { status: 'confirmed' } }),
        Order.count({ where: { status: 'delivered' } }),
        Order.count({ where: { status: 'cancelled' } }),
        Order.count({ where: { returnStatus: { [Op.not]: 'none' } } }),
        SellerOrder.count(),
        SellerOrder.sum('sellerTotal'),
        SellerOrder.sum('commissionAmount'),
        SellerOrder.sum('payoutAmount'),
    ])
        .then(([
            totalUsers,
            suspendedAccounts,
            blockedAccounts,
            totalSellerProfiles,
            pendingSellerProfiles,
            approvedSellerProfiles,
            rejectedSellerProfiles,
            suspendedSellerProfiles,
            topLevelCategories,
            subcategories,
            totalProducts,
            activeProducts,
            inactiveProducts,
            lowStockProducts,
            totalOrders,
            confirmedOrders,
            deliveredOrders,
            cancelledOrders,
            returnRequestedOrders,
            totalSellerOrders,
            grossSellerTotal,
            grossCommissionTotal,
            grossPayoutTotal,
        ]) => {
            res.json({
                overview: {
                    users: {
                        total: totalUsers,
                        suspended: suspendedAccounts,
                        blocked: blockedAccounts,
                    },
                    sellerProfiles: {
                        total: totalSellerProfiles,
                        pending: pendingSellerProfiles,
                        approved: approvedSellerProfiles,
                        rejected: rejectedSellerProfiles,
                        suspended: suspendedSellerProfiles,
                    },
                    categories: {
                        topLevel: topLevelCategories,
                        subcategories,
                    },
                    products: {
                        total: totalProducts,
                        active: activeProducts,
                        inactive: inactiveProducts,
                        lowStock: lowStockProducts,
                    },
                    orders: {
                        total: totalOrders,
                        confirmed: confirmedOrders,
                        delivered: deliveredOrders,
                        cancelled: cancelledOrders,
                        returnRequested: returnRequestedOrders,
                        sellerOrders: totalSellerOrders,
                    },
                    finance: {
                        sellerGross: Number(grossSellerTotal || 0),
                        commissions: Number(grossCommissionTotal || 0),
                        payouts: Number(grossPayoutTotal || 0),
                    },
                }
            });
        })
        .catch(next);
};

exports.getOrders = (req, res, next) => {
    Order.findAll({
        include: orderInclude,
        order: [['createdAt', 'DESC']]
    })
        .then(orders => {
            res.json({
                orders: orders.map(serializeOrder)
            });
        })
        .catch(next);
};

exports.getUsers = (req, res, next) => {
    User.findAll({
        include: [{ model: SellerProfile, as: 'sellerProfile' }],
        order: [['createdAt', 'DESC']]
    })
        .then(users => {
            res.json({
                users: users.map(serializeUser)
            });
        })
        .catch(next);
};

exports.getUser = (req, res, next) => {
    User.findByPk(req.params.userId, {
        include: [{ model: SellerProfile, as: 'sellerProfile' }]
    })
        .then(user => {
            if (!user) {
                return res.status(404).json({
                    message: 'User not found.'
                });
            }

            res.json({
                user: serializeUser(user)
            });
        })
        .catch(next);
};

exports.createAdminUser = (req, res, next) => {
    const payload = parseAdminCreatePayload(req.body);

    if (!payload.name || !payload.email || !payload.password || !payload.confirmPassword) {
        return res.status(422).json({
            message: 'All fields are required.'
        });
    }

    if (payload.password !== payload.confirmPassword) {
        return res.status(422).json({
            message: 'Passwords do not match.'
        });
    }

    if (payload.password.length < 8) {
        return res.status(422).json({
            message: 'Password must contain at least 8 characters.'
        });
    }

    bcrypt.hash(payload.password, 12)
        .then(hashedPassword => User.create({
            name: payload.name,
            email: payload.email,
            phoneNumber: payload.phoneNumber || null,
            whatsappNumber: payload.whatsappNumber || null,
            password: hashedPassword,
            role: 'admin',
            status: 'active'
        }))
        .then(createdUser => Promise.all([
            createdUser,
            Cart.create({ userId: createdUser.id })
        ]).then(([user]) => user))
        .then(createdUser => User.findByPk(createdUser.id, { include: [{ model: SellerProfile, as: 'sellerProfile' }] }))
        .then(user => {
            res.status(201).json({
                user: serializeUser(user)
            });
        })
        .catch(error => handleUserWriteError(error, res, next));
};

exports.patchUser = (req, res, next) => {
    const payload = parseUserManagementPayload(req.body);

    User.findByPk(req.params.userId, { include: [{ model: SellerProfile, as: 'sellerProfile' }] })
        .then(user => {
            if (!user) {
                return res.status(404).json({
                    message: 'User not found.'
                });
            }

            if (user.id === req.user.id && ((payload.role && payload.role !== 'admin') || (payload.status && payload.status !== 'active'))) {
                return res.status(422).json({
                    message: 'You cannot demote, suspend, or block your own admin account.'
                });
            }

            const sellerProfile = user.sellerProfile || null;
            const previousStatus = user.status;
            const previousSellerApprovalStatus = sellerProfile ? sellerProfile.approvalStatus : '';
            const previousSellerApprovalNote = sellerProfile ? (sellerProfile.approvalNote || '') : '';

            if (payload.name) {
                user.name = payload.name;
            }

            if (payload.email) {
                user.email = payload.email;
            }

            if (payload.phoneNumber || payload.phoneNumber === '') {
                user.phoneNumber = payload.phoneNumber || null;
            }

            if (payload.whatsappNumber || payload.whatsappNumber === '') {
                user.whatsappNumber = payload.whatsappNumber || null;
            }

            if (payload.role && user.role !== 'admin') {
                if (!ADMIN_MANAGED_USER_ROLES.includes(payload.role)) {
                    return res.status(422).json({
                        message: 'Role is invalid.'
                    });
                }

                user.role = payload.role;
            }

            if (payload.status) {
                if (!ADMIN_MANAGED_USER_STATUSES.includes(payload.status)) {
                    return res.status(422).json({
                        message: 'Status is invalid.'
                    });
                }

                user.status = payload.status;
            }

            if (payload.sellerApprovalStatus) {
                if (!sellerProfile) {
                    return res.status(422).json({
                        message: 'This user has no seller profile to validate.'
                    });
                }

                if (!ADMIN_MANAGED_SELLER_APPROVAL_STATUSES.includes(payload.sellerApprovalStatus)) {
                    return res.status(422).json({
                        message: 'Seller approval status is invalid.'
                    });
                }

                if (['rejected', 'suspended'].includes(payload.sellerApprovalStatus) && !payload.sellerApprovalNote) {
                    return res.status(422).json({
                        message: 'A reason is required when rejecting or suspending a seller.'
                    });
                }

                sellerProfile.approvalStatus = payload.sellerApprovalStatus;
                sellerProfile.approvalNote = ['rejected', 'suspended'].includes(payload.sellerApprovalStatus)
                    ? payload.sellerApprovalNote
                    : '';

                if (payload.sellerApprovalStatus !== previousSellerApprovalStatus || sellerProfile.approvalNote !== previousSellerApprovalNote) {
                    const notification = getSellerApprovalNotification({
                        status: sellerProfile.approvalStatus,
                        note: sellerProfile.approvalNote || ''
                    });

                    appendSellerApprovalHistory({
                        sellerProfile,
                        entry: buildSellerApprovalHistoryEntry({
                            status: sellerProfile.approvalStatus,
                            note: sellerProfile.approvalNote || '',
                            actorRole: 'admin',
                            actorName: req.user.name,
                            title: notification.title,
                            message: notification.message
                        })
                    });
                }
            } else if (payload.sellerApprovalNote && sellerProfile) {
                sellerProfile.approvalNote = payload.sellerApprovalNote;
            }

            const saveTasks = [user.save()];

            if (sellerProfile) {
                saveTasks.push(sellerProfile.save());
            }

            const adminAvailabilityCheck = user.role === 'admin' && payload.status && payload.status !== 'active'
                ? countOtherActiveAdmins(user.id).then(otherActiveAdmins => {
                    if (otherActiveAdmins === 0) {
                        return res.status(422).json({
                            message: 'At least one active admin account must remain available.'
                        });
                    }

                    return null;
                })
                : Promise.resolve(null);

            return adminAvailabilityCheck
                .then(result => {
                    if (result) {
                        return result;
                    }

                    return Promise.all(saveTasks)
                .then(() => User.findByPk(user.id, { include: [{ model: SellerProfile, as: 'sellerProfile' }] }))
                .then(updatedUser => {
                    if (updatedUser.status !== previousStatus) {
                        const notification = getAccountStatusNotification(updatedUser.status);

                        realtime.broadcast({
                            type: 'user.account.updated',
                            level: notification.level,
                            title: notification.title,
                            message: notification.message,
                            entity: {
                                kind: 'user',
                                id: updatedUser.id
                            },
                            visibleToUserIds: [updatedUser.id],
                            meta: {
                                status: updatedUser.status
                            }
                        });
                    }

                    if (updatedUser.sellerProfile && (
                        updatedUser.sellerProfile.approvalStatus !== previousSellerApprovalStatus
                        || (updatedUser.sellerProfile.approvalNote || '') !== previousSellerApprovalNote
                    )) {
                        const notification = getSellerApprovalNotification({
                            status: updatedUser.sellerProfile.approvalStatus,
                            note: updatedUser.sellerProfile.approvalNote || ''
                        });

                        realtime.broadcast({
                            type: 'seller.approval.updated',
                            level: notification.level,
                            title: notification.title,
                            message: notification.message,
                            entity: {
                                kind: 'seller-profile',
                                id: updatedUser.sellerProfile.id
                            },
                            visibleToUserIds: [updatedUser.id],
                            meta: {
                                approvalStatus: updatedUser.sellerProfile.approvalStatus,
                                approvalNote: updatedUser.sellerProfile.approvalNote || ''
                            }
                        });
                    }

                    res.json({
                        message: 'User updated successfully.',
                        user: serializeUser(updatedUser)
                    });
                });
                });
        })
        .catch(error => handleUserWriteError(error, res, next));
};

exports.updateAdminUserPassword = (req, res, next) => {
    const payload = parseAdminPasswordPayload(req.body);

    if (!payload.password || !payload.confirmPassword) {
        return res.status(422).json({
            message: 'Password and confirmation are required.'
        });
    }

    if (payload.password !== payload.confirmPassword) {
        return res.status(422).json({
            message: 'Passwords do not match.'
        });
    }

    if (payload.password.length < 8) {
        return res.status(422).json({
            message: 'Password must contain at least 8 characters.'
        });
    }

    User.findByPk(req.params.userId, { include: [{ model: SellerProfile, as: 'sellerProfile' }] })
        .then(user => {
            if (!user) {
                return res.status(404).json({
                    message: 'User not found.'
                });
            }

            if (user.role !== 'admin') {
                return res.status(422).json({
                    message: 'Only admin accounts can be updated from this password action.'
                });
            }

            return bcrypt.hash(payload.password, 12)
                .then(hashedPassword => {
                    user.password = hashedPassword;
                    return user.save();
                })
                .then(() => User.findByPk(user.id, { include: [{ model: SellerProfile, as: 'sellerProfile' }] }))
                .then(updatedUser => {
                    res.json({
                        message: 'Admin password updated successfully.',
                        user: serializeUser(updatedUser)
                    });
                });
        })
        .catch(error => handleUserWriteError(error, res, next));
};

exports.getProducts = (req, res, next) => {
    Product.findAll({
        where: req.user.role === 'admin' ? undefined : { userId: req.user.id },
        include: getProductIncludeForActor(req.user),
        order: [['createdAt', 'DESC']]
    })
        .then(products => {
            res.json({
                products: products.map(serializeProduct)
            });
        })
        .catch(next);
};

exports.getProduct = (req, res, next) => {
    Product.findByPk(req.params.productId, { include: getProductIncludeForActor(req.user) })
        .then(product => {
            if (!product) {
                return res.status(404).json({
                    message: 'Product not found.'
                });
            }

            if (req.user.role !== 'admin' && product.userId !== req.user.id) {
                return res.status(403).json({
                    message: 'You can only access your own products.'
                });
            }

            res.json({
                product: serializeProduct(product)
            });
        })
        .catch(next);
};

exports.postProduct = (req, res, next) => {
    const payload = parseProductPayload(req.body);
    const validationError = validateProductPayload(payload);

    if (validationError) {
        return res.status(422).json({
            message: validationError
        });
    }

    loadCategorySelection(payload)
        .then(({ subcategory }) => {
            return optimizeProductImages(payload.imageUrls)
                .then(optimizedImageUrls => req.user.createProduct({
                    ...payload,
                    moderationStatus: req.user.role === 'admin' ? 'approved' : 'pending',
                    moderationNote: null,
                    subcategoryId: subcategory ? subcategory.id : null,
                    imageUrl: optimizedImageUrls[0],
                    imageUrls: JSON.stringify(optimizedImageUrls),
                    variants: JSON.stringify(payload.variants)
                }));
        })
        .then(product => {
            if (!product) {
                return null;
            }

            return Product.findByPk(product.id, { include: getProductIncludeForActor(req.user) });
        })
        .then(product => {
            if (!product) {
                return;
            }

            const initialStock = Number(product.stock || 0);

            const movementTask = initialStock > 0
                ? StockMovement.create({
                    productId: product.id,
                    actorUserId: req.user.id,
                    productOwnerUserId: product.userId,
                    previousStock: 0,
                    newStock: initialStock,
                    delta: initialStock,
                    reason: 'increase',
                    source: 'product_create',
                    notes: 'Initial product stock.'
                })
                : Promise.resolve(null);

            return movementTask.then(movement => ({ product, movement }));
        })
        .then(result => {
            if (!result || !result.product) {
                return;
            }

            const { product, movement } = result;

            realtime.broadcast({
                type: 'product.created',
                level: 'success',
                title: 'New product listed',
                message: `${req.user.name} published ${product.title}.`,
                entity: {
                    kind: 'product',
                    id: product.id
                }
            });

            res.status(201).json({
                message: 'Product created successfully.',
                product: serializeProduct(product),
                movement: serializeStockMovement(movement)
            });
        })
        .catch(error => handleProductWriteError(error, next, res));
};

exports.putProduct = (req, res, next) => {
    const payload = parseProductPayload(req.body);
    const validationError = validateProductPayload(payload);

    if (validationError) {
        return res.status(422).json({
            message: validationError
        });
    }

    Product.findByPk(req.params.productId)
        .then(product => {
            if (!product) {
                return res.status(404).json({
                    message: 'Product not found.'
                });
            }

            if (req.user.role !== 'admin' && product.userId !== req.user.id) {
                return res.status(403).json({
                    message: 'You can only edit your own products.'
                });
            }

            return loadCategorySelection(payload)
                .then(({ subcategory }) => optimizeProductImages(payload.imageUrls)
                    .then(optimizedImageUrls => {
                    const nextStock = payload.stock;

                    product.title = payload.title;
                    product.imageUrl = optimizedImageUrls[0];
                    product.imageUrls = JSON.stringify(optimizedImageUrls);
                    product.variants = JSON.stringify(payload.variants);
                    product.description = payload.description;
                    product.price = payload.price;
                    product.isActive = payload.isActive;
                    if (req.user.role !== 'admin') {
                        product.moderationStatus = 'pending';
                        product.moderationNote = null;
                    }
                    product.categoryId = payload.categoryId;
                    product.subcategoryId = subcategory ? subcategory.id : null;

                    return applyStockChange({
                        product,
                        actor: req.user,
                        nextStock,
                        source: 'product_edit',
                        notes: 'Updated from product form.'
                    });
                }))
                .then(({ product: updatedProduct, movement }) => Product.findByPk(updatedProduct.id, { include: getProductIncludeForActor(req.user) })
                    .then(freshProduct => ({ updatedProduct: freshProduct, movement })))
                .then(({ updatedProduct, movement }) => {
                    realtime.broadcast({
                        type: 'product.updated',
                        level: 'info',
                        title: 'Product updated',
                        message: `${req.user.name} updated ${updatedProduct.title}.`,
                        entity: {
                            kind: 'product',
                            id: updatedProduct.id
                        }
                    });

                    res.json({
                        message: 'Product updated successfully.',
                        product: serializeProduct(updatedProduct),
                        movement: serializeStockMovement(movement)
                    });
                });
        })
        .catch(error => handleProductWriteError(error, next, res));
};

exports.patchProductModeration = (req, res, next) => {
    const payload = parseProductModerationPayload(req.body);
    const validationError = validateProductModerationPayload(payload);

    if (validationError) {
        return res.status(422).json({
            message: validationError
        });
    }

    Product.findByPk(req.params.productId, { include: adminProductInclude })
        .then(product => {
            if (!product) {
                return res.status(404).json({
                    message: 'Product not found.'
                });
            }

            product.moderationStatus = payload.moderationStatus;
            product.moderationNote = ['changes_requested', 'rejected'].includes(payload.moderationStatus)
                ? payload.moderationNote
                : null;

            return product.save()
                .then(updatedProduct => {
                    realtime.broadcast({
                        type: 'product.moderation.updated',
                        level: payload.moderationStatus === 'approved' ? 'success' : 'warning',
                        title: 'Product moderation updated',
                        message: `${req.user.name} reviewed ${updatedProduct.title}.`,
                        entity: {
                            kind: 'product',
                            id: updatedProduct.id
                        }
                    });

                    res.json({
                        message: 'Product moderation updated successfully.',
                        product: serializeProduct(updatedProduct)
                    });
                });
        })
        .catch(next);
};

exports.patchProductActivation = (req, res, next) => {
    const isActive = req.body.isActive === true || req.body.isActive === 'true';

    Product.findByPk(req.params.productId, { include: getProductIncludeForActor(req.user) })
        .then(product => {
            if (!product) {
                return res.status(404).json({
                    message: 'Product not found.'
                });
            }

            if (req.user.role !== 'admin' && product.userId !== req.user.id) {
                return res.status(403).json({
                    message: 'You can only update your own products.'
                });
            }

            product.isActive = isActive;

            return product.save()
                .then(updatedProduct => {
                    realtime.broadcast({
                        type: 'product.updated',
                        level: 'info',
                        title: isActive ? 'Product activated' : 'Product deactivated',
                        message: `${req.user.name} ${isActive ? 'activated' : 'deactivated'} ${updatedProduct.title}.`,
                        entity: {
                            kind: 'product',
                            id: updatedProduct.id
                        }
                    });

                    res.json({
                        message: `Product ${isActive ? 'activated' : 'deactivated'} successfully.`,
                        product: serializeProduct(updatedProduct)
                    });
                });
        })
        .catch(next);
};

exports.patchProductStock = (req, res, next) => {
    const stock = Number(req.body.stock);

    if (!Number.isInteger(stock) || stock < 0) {
        return res.status(422).json({
            message: 'Stock must be a non-negative integer.'
        });
    }

    Product.findByPk(req.params.productId, { include: getProductIncludeForActor(req.user) })
        .then(product => {
            if (!product) {
                return res.status(404).json({
                    message: 'Product not found.'
                });
            }

            if (req.user.role !== 'admin' && product.userId !== req.user.id) {
                return res.status(403).json({
                    message: 'You can only update your own products.'
                });
            }

            return applyStockChange({
                product,
                actor: req.user,
                nextStock: stock,
                source: 'manual_update',
                notes: req.body.notes || 'Updated from seller dashboard.'
            })
                .then(({ product: updatedProduct, movement }) => {
                    realtime.broadcast({
                        type: 'product.updated',
                        level: 'info',
                        title: 'Stock updated',
                        message: `${req.user.name} updated stock for ${updatedProduct.title}.`,
                        entity: {
                            kind: 'product',
                            id: updatedProduct.id
                        }
                    });

                    res.json({
                        message: 'Stock updated successfully.',
                        product: serializeProduct(updatedProduct),
                        movement: serializeStockMovement(movement)
                    });
                });
        })
        .catch(next);
};

exports.getStockMovements = (req, res, next) => {
    const productId = Number(req.query.productId);
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 250);
    const where = req.user.role === 'admin'
        ? {}
        : { productOwnerUserId: req.user.id };

    if (Number.isInteger(productId) && productId > 0) {
        where.productId = productId;
    }

    StockMovement.findAll({
        where,
        include: includeStockMovement,
        order: [['createdAt', 'DESC']],
        limit
    })
        .then(movements => {
            res.json({
                movements: movements.map(serializeStockMovement)
            });
        })
        .catch(next);
};

exports.postStockImport = async (req, res, next) => {
    try {
        const rows = Array.isArray(req.body.rows) ? req.body.rows : [];

        if (!rows.length) {
            return res.status(422).json({
                message: 'No stock rows were provided.'
            });
        }

        if (rows.length > MAX_STOCK_IMPORT_ROWS) {
            return res.status(422).json({
                message: `A stock import can contain at most ${MAX_STOCK_IMPORT_ROWS} rows.`
            });
        }

        const results = [];
        const importedMovementIds = [];

        for (const [index, row] of rows.entries()) {
            const stock = Number(row.stock);
            const importedTitle = normalizeImportedTitle(row.title);
            const importedPrice = normalizeImportedPrice(row.price);

            if (!Number.isInteger(stock) || stock < 0) {
                results.push({
                    row: index + 1,
                    status: 'failed',
                    message: 'Stock must be a non-negative integer.'
                });
                continue;
            }

            if (!importedTitle) {
                results.push({
                    row: index + 1,
                    status: 'failed',
                    message: 'Title is required for each imported row.'
                });
                continue;
            }

            if (Number.isNaN(importedPrice)) {
                results.push({
                    row: index + 1,
                    status: 'failed',
                    message: 'Price must be greater than 0 when provided.'
                });
                continue;
            }

            const product = await resolveImportProduct({ user: req.user, row });

            if (!product) {
                results.push({
                    row: index + 1,
                    status: 'failed',
                    message: 'Product not found for this row.'
                });
                continue;
            }

            product.title = importedTitle;

            if (importedPrice !== null) {
                product.price = importedPrice;
            }

            const { product: updatedProduct, movement } = await applyStockChange({
                product,
                actor: req.user,
                nextStock: stock,
                source: 'excel_import',
                notes: typeof row.notes === 'string' ? row.notes.trim() : 'Imported from Excel file.'
            });

            if (movement) {
                importedMovementIds.push(movement.id);
            }

            results.push({
                row: index + 1,
                status: 'updated',
                product: serializeProduct(updatedProduct),
                message: 'Product imported successfully.'
            });
        }

        const updatedCount = results.filter(item => item.status === 'updated').length;
        const failedCount = results.length - updatedCount;

        realtime.broadcast({
            type: 'stock.imported',
            level: 'info',
            title: 'Import de stock termine',
            message: `${req.user.name} a traite ${updatedCount} mise(s) a jour de stock${failedCount ? `, ${failedCount} ligne(s) en echec` : ''}.`,
            visibleToUserIds: [req.user.id]
        });

        return res.json({
            message: 'Stock import processed successfully.',
            summary: {
                totalRows: results.length,
                updatedCount,
                failedCount
            },
            results,
            movements: (await StockMovement.findAll({
                where: {
                    id: importedMovementIds
                },
                include: includeStockMovement,
                order: [['createdAt', 'DESC']],
                limit: importedMovementIds.length || 1
            })).map(serializeStockMovement)
        });
    } catch (error) {
        return next(error);
    }
};

exports.deleteProduct = (req, res, next) => {
    Product.findByPk(req.params.productId)
        .then(product => {
            if (!product) {
                return res.status(404).json({
                    message: 'Product not found.'
                });
            }

            if (req.user.role !== 'admin' && product.userId !== req.user.id) {
                return res.status(403).json({
                    message: 'You can only delete your own products.'
                });
            }

            const deletedProductTitle = product.title;

            return product.destroy()
                .then(() => {
                    realtime.broadcast({
                        type: 'product.deleted',
                        level: 'warning',
                        title: 'Product removed',
                        message: `${req.user.name} removed ${deletedProductTitle}.`,
                        entity: {
                            kind: 'product',
                            id: Number(req.params.productId)
                        }
                    });

                    res.json({
                        message: 'Product deleted successfully.'
                    });
                });
        })
        .catch(next);
};

const serializeCategory = category => ({
    id: category.id,
    name: category.name,
    slug: category.slug,
    description: category.description,
    imageUrl: category.imageUrl || '',
    isActive: category.isActive !== false,
    parentId: category.parentId ?? null,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt
});

const parseCategoryPayload = body => ({
    name: normalizeText(body.name),
    description: normalizeText(body.description),
    imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '',
    isActive: body.isActive === undefined ? undefined : body.isActive === true || body.isActive === 'true',
    parentId: body.parentId === undefined || body.parentId === null || body.parentId === '' ? undefined : Number(body.parentId)
});

const validateCategoryPayload = async (payload, currentCategoryId = null) => {
    if (!payload.name) {
        return 'Category name is required.';
    }

    if (payload.parentId !== undefined && payload.parentId !== null && (!Number.isInteger(payload.parentId) || payload.parentId <= 0)) {
        return 'Parent category is invalid.';
    }

    if (payload.parentId !== undefined && payload.parentId !== null) {
        const parentCategory = await Category.findByPk(payload.parentId);

        if (!parentCategory) {
            return 'Parent category not found.';
        }

        if (currentCategoryId && Number(parentCategory.id) === Number(currentCategoryId)) {
            return 'A category cannot be its own parent.';
        }

        if (parentCategory.parentId) {
            return 'Only top-level categories can be used as parents.';
        }
    }

    return null;
};

exports.getCategories = (req, res, next) => {
    Category.findAll({ order: [['parentId', 'ASC'], ['name', 'ASC']] })
        .then(categories => {
            res.json({
                categories: categories.map(serializeCategory)
            });
        })
        .catch(next);
};

exports.postCategory = async (req, res, next) => {
    try {
        const payload = parseCategoryPayload(req.body);
        const validationError = await validateCategoryPayload({
            ...payload,
            parentId: payload.parentId === undefined ? null : payload.parentId
        });

        if (validationError) {
            return res.status(422).json({
                message: validationError
            });
        }

        const category = await Category.create({
            name: payload.name,
            slug: await buildUniqueCategorySlug(payload.name),
            description: payload.description || null,
            imageUrl: payload.imageUrl || null,
            isActive: payload.isActive === undefined ? true : payload.isActive,
            parentId: payload.parentId === undefined ? null : payload.parentId
        });

        res.status(201).json({
            message: 'Category created successfully.',
            category: serializeCategory(category)
        });
    } catch (error) {
        next(error);
    }
};

exports.patchCategory = async (req, res, next) => {
    try {
        const payload = parseCategoryPayload(req.body);
        const category = await Category.findByPk(req.params.categoryId);

        if (!category) {
            return res.status(404).json({
                message: 'Category not found.'
            });
        }

        const nextPayload = {
            name: payload.name || category.name,
            description: payload.description === undefined ? category.description : payload.description,
            imageUrl: payload.imageUrl === undefined ? category.imageUrl : payload.imageUrl,
            isActive: payload.isActive === undefined ? category.isActive : payload.isActive,
            parentId: payload.parentId === undefined ? category.parentId : payload.parentId
        };

        const validationError = await validateCategoryPayload(nextPayload, category.id);

        if (validationError) {
            return res.status(422).json({
                message: validationError
            });
        }

        category.name = nextPayload.name;
        category.slug = await buildUniqueCategorySlug(nextPayload.name, category.id);
        category.description = nextPayload.description || null;
        category.imageUrl = nextPayload.imageUrl || null;
        category.isActive = nextPayload.isActive;
        category.parentId = nextPayload.parentId;

        const savedCategory = await category.save();

        res.json({
            message: 'Category updated successfully.',
            category: serializeCategory(savedCategory)
        });
    } catch (error) {
        next(error);
    }
};

exports.deleteCategory = async (req, res, next) => {
    try {
        const category = await Category.findByPk(req.params.categoryId);

        if (!category) {
            return res.status(404).json({
                message: 'Category not found.'
            });
        }

        const childCount = await Category.count({ where: { parentId: category.id } });

        if (childCount > 0) {
            return res.status(422).json({
                message: 'Delete subcategories before removing this category.'
            });
        }

        const linkedProducts = await Product.count({
            where: {
                [Op.or]: [
                    { categoryId: category.id },
                    { subcategoryId: category.id }
                ]
            }
        });

        if (linkedProducts > 0) {
            return res.status(422).json({
                message: 'This category is linked to existing products and cannot be deleted.'
            });
        }

        await category.destroy();

        res.json({
            message: 'Category deleted successfully.'
        });
    } catch (error) {
        next(error);
    }
};

exports.getBanners = (req, res, next) => {
    Banner.findAll({ order: [['sortOrder', 'ASC'], ['createdAt', 'DESC']] })
        .then(banners => {
            res.json({
                banners: banners.map(serializeBanner)
            });
        })
        .catch(next);
};

exports.postBanner = async (req, res, next) => {
    try {
        const payload = parseBannerPayload(req.body);
        const validationError = validateBannerPayload(payload);

        if (validationError) {
            return res.status(422).json({ message: validationError });
        }

        const banner = await Banner.create({
            title: payload.title,
            promotionText: payload.promotionText || null,
            buttonLabel: payload.buttonLabel || null,
            linkUrl: payload.linkUrl || null,
            imageUrl: payload.imageUrl,
            startDate: payload.startDate,
            endDate: payload.endDate,
            gradientFromColor: payload.gradientFromColor,
            gradientToColor: payload.gradientToColor,
            sortOrder: payload.sortOrder,
            isActive: payload.isActive === undefined ? true : payload.isActive
        });

        return res.status(201).json({
            message: 'Banner created successfully.',
            banner: serializeBanner(banner)
        });
    } catch (error) {
        return next(error);
    }
};

exports.patchBanner = async (req, res, next) => {
    try {
        const banner = await Banner.findByPk(req.params.bannerId);

        if (!banner) {
            return res.status(404).json({ message: 'Banner not found.' });
        }

        const payload = parseBannerPayload({
            ...banner.get({ plain: true }),
            ...req.body
        });
        const validationError = validateBannerPayload(payload);

        if (validationError) {
            return res.status(422).json({ message: validationError });
        }

        banner.title = payload.title;
        banner.promotionText = payload.promotionText || null;
        banner.buttonLabel = payload.buttonLabel || null;
        banner.linkUrl = payload.linkUrl || null;
        banner.imageUrl = payload.imageUrl;
        banner.startDate = payload.startDate;
        banner.endDate = payload.endDate;
        banner.gradientFromColor = payload.gradientFromColor;
        banner.gradientToColor = payload.gradientToColor;
        banner.sortOrder = payload.sortOrder;
        banner.isActive = payload.isActive === undefined ? banner.isActive : payload.isActive;

        await banner.save();

        return res.json({
            message: 'Banner updated successfully.',
            banner: serializeBanner(banner)
        });
    } catch (error) {
        return next(error);
    }
};

exports.deleteBanner = async (req, res, next) => {
    try {
        const banner = await Banner.findByPk(req.params.bannerId);

        if (!banner) {
            return res.status(404).json({ message: 'Banner not found.' });
        }

        await banner.destroy();

        return res.json({
            message: 'Banner deleted successfully.'
        });
    } catch (error) {
        return next(error);
    }
};