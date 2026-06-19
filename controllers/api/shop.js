const Product = require('../../models/product');
const Category = require('../../models/category');
const Banner = require('../../models/banner');
const Cart = require('../../models/cart');
const Review = require('../../models/review');
const SellerOrder = require('../../models/seller-order');
const SellerProfile = require('../../models/seller-profile');
const User = require('../../models/user');
const realtime = require('../../util/realtime');
const {
    aggregateSellerOrderStatus,
    appendOrderTimeline,
    buildOrderTimelineEvent,
    orderInclude
} = require('../../util/order-workflow');
const { serializeCartProduct, serializeOrder, serializeProduct, serializeReview, serializeReviewSummary, serializeSellerProfile } = require('../../util/api-serializers');

const RESPONSE_SENT = Symbol('response-sent');
const MARKETPLACE_COMMISSION_RATE = 0.1;

const productListInclude = [
    { model: Category, as: 'category' },
    { model: Category, as: 'subcategory' },
    {
        model: User,
        attributes: ['id', 'name'],
        include: [{ model: SellerProfile, as: 'sellerProfile' }]
    }
];

const productDetailInclude = [
    { model: Category, as: 'category' },
    { model: Category, as: 'subcategory' },
    {
        model: User,
        attributes: ['id', 'name'],
        include: [{
            model: SellerProfile,
            as: 'sellerProfile',
            include: [{
                model: Review,
                as: 'sellerReviews',
                include: [{ model: User, attributes: ['id', 'name'] }]
            }]
        }]
    },
    {
        model: Review,
        as: 'reviews',
        include: [{ model: User, attributes: ['id', 'name'] }]
    }
];

const sortReviewsDescending = reviews => reviews.sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));

const hydrateProductDetails = product => {
    if (!product) {
        return null;
    }

    if (Array.isArray(product.reviews)) {
        sortReviewsDescending(product.reviews);
    }

    if (product.user && product.user.sellerProfile && Array.isArray(product.user.sellerProfile.sellerReviews)) {
        sortReviewsDescending(product.user.sellerProfile.sellerReviews);
    }

    return product;
};

const loadProductDetails = productId => Product.findByPk(productId, { include: productDetailInclude })
    .then(hydrateProductDetails);

const loadActiveProductDetails = productId => Product.findOne({ where: { id: productId, isActive: true, moderationStatus: 'approved' }, include: productDetailInclude })
    .then(hydrateProductDetails);

const parseReviewPayload = body => ({
    rating: Number(body.rating),
    title: body.title ? body.title.trim() : '',
    comment: body.comment ? body.comment.trim() : ''
});

const validateReviewPayload = payload => {
    if (!payload.title || !payload.comment || Number.isNaN(payload.rating)) {
        return 'Rating, title, and comment are required.';
    }

    if (payload.rating < 1 || payload.rating > 5) {
        return 'Rating must be between 1 and 5.';
    }

    return null;
};

const ensureUserCart = user => user.getCart()
    .then(cart => {
        if (cart) {
            return cart;
        }

        return Cart.create({ userId: user.id });
    });

const loadCartProducts = user => ensureUserCart(user)
    .then(cart => cart.getProducts())
    .then(products => products.map(serializeCartProduct));

const normalizeEmail = value => value ? value.trim().toLowerCase() : '';

const parseCheckoutPayload = (body, user) => ({
    buyerName: body.buyerName ? body.buyerName.trim() : user.name,
    buyerEmail: normalizeEmail(body.buyerEmail) || normalizeEmail(user.email),
    buyerPhoneNumber: body.buyerPhoneNumber ? body.buyerPhoneNumber.trim() : (user.phoneNumber || ''),
    shippingAddress: body.shippingAddress ? body.shippingAddress.trim() : '',
    shippingContactName: body.shippingContactName ? body.shippingContactName.trim() : '',
    shippingContactPhone: body.shippingContactPhone ? body.shippingContactPhone.trim() : '',
    paymentMethod: body.paymentMethod ? body.paymentMethod.trim() : ''
});

const validateCheckoutPayload = payload => {
    if (!payload.buyerName || !payload.buyerEmail || !payload.buyerPhoneNumber) {
        return 'Buyer name, email, and phone are required.';
    }

    if (!payload.shippingAddress) {
        return 'Delivery address is required.';
    }

    if (!['visa', 'mobile-money'].includes(payload.paymentMethod)) {
        return 'Payment method must be Visa or Mobile Money.';
    }

    return null;
};

const loadUserOrders = user => user.getOrders({ include: orderInclude, order: [['createdAt', 'DESC']] });

const loadSingleUserOrder = (user, orderId) => user.getOrders({
    where: { id: orderId },
    include: orderInclude,
    order: [['createdAt', 'DESC']]
}).then(orders => orders[0] || null);

exports.getProducts = (req, res, next) => {
    Product.findAll({ where: { isActive: true, moderationStatus: 'approved' }, include: productListInclude, order: [['createdAt', 'DESC']] })
        .then(products => {
            res.json({
                products: products.map(serializeProduct)
            });
        })
        .catch(next);
};

exports.getProduct = (req, res, next) => {
    loadActiveProductDetails(req.params.productId)
        .then(product => {
            if (!product) {
                return res.status(404).json({
                    message: 'Product not found.'
                });
            }

            res.json({
                product: serializeProduct(product)
            });
        })
        .catch(next);
};

exports.getCategories = (req, res, next) => {
    Category.findAll({ where: { isActive: true }, order: [['name', 'ASC']] })
        .then(categories => {
            res.json({
                categories: categories.map(category => ({
                    id: category.id,
                    name: category.name,
                    slug: category.slug,
                    description: category.description,
                    imageUrl: category.imageUrl || '',
                    isActive: category.isActive !== false,
                    parentId: category.parentId ?? null
                }))
            });
        })
        .catch(next);
};

exports.getBanners = (req, res, next) => {
    const now = new Date();

    Banner.findAll({ where: { isActive: true }, order: [['sortOrder', 'ASC'], ['createdAt', 'DESC']] })
        .then(banners => {
            res.json({
                banners: banners.filter(banner => {
                    if (banner.startDate && new Date(banner.startDate) > now) {
                        return false;
                    }

                    if (banner.endDate && new Date(banner.endDate) < now) {
                        return false;
                    }

                    return true;
                }).map(banner => ({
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
                }))
            });
        })
        .catch(next);
};

exports.getCart = (req, res, next) => {
    loadCartProducts(req.user)
        .then(products => {
            res.json({
                products: products,
                total: products.reduce((sum, product) => sum + product.subtotal, 0)
            });
        })
        .catch(next);
};

exports.postCart = (req, res, next) => {
    const productId = req.body.productId;
    const requestedQuantity = Number.parseInt(req.body.quantity, 10);
    const quantity = Number.isInteger(requestedQuantity) && requestedQuantity > 0 ? requestedQuantity : null;
    let fetchedCart;

    if (quantity === null) {
        return res.status(400).json({
            message: 'Quantity must be a positive integer.'
        });
    }

    ensureUserCart(req.user)
        .then(cart => {
            fetchedCart = cart;
            return cart.getProducts({ where: { id: productId } });
        })
        .then(products => {
            if (products.length > 0) {
                const product = products[0];
                return product.cartItem.update({
                    quantity: product.cartItem.quantity + quantity
                });
            }

            return Product.findByPk(productId)
                .then(product => {
                    if (!product || product.isActive === false || product.moderationStatus !== 'approved') {
                        return null;
                    }

                    if (product.userId === req.user.id) {
                        return res.status(403).json({
                            message: 'You cannot buy your own product.'
                        });
                    }

                    return fetchedCart.addProduct(product, { through: { quantity: quantity } });
                });
        })
        .then(result => {
            if (result === null) {
                return res.status(404).json({
                    message: 'Product not found.'
                });
            }

            return loadCartProducts(req.user)
                .then(products => {
                    res.status(201).json({
                        message: 'Product added to cart.',
                        products: products,
                        total: products.reduce((sum, product) => sum + product.subtotal, 0)
                    });
                });
        })
        .catch(next);
};

exports.deleteCartItem = (req, res, next) => {
    const productId = req.params.productId;

    ensureUserCart(req.user)
        .then(cart => cart.getProducts({ where: { id: productId } }))
        .then(products => {
            if (!products.length) {
                return res.status(404).json({
                    message: 'Cart item not found.'
                });
            }

            return products[0].cartItem.destroy()
                .then(() => loadCartProducts(req.user))
                .then(updatedProducts => {
                    res.json({
                        message: 'Item removed from cart.',
                        products: updatedProducts,
                        total: updatedProducts.reduce((sum, product) => sum + product.subtotal, 0)
                    });
                });
        })
        .catch(next);
};

exports.postOrder = (req, res, next) => {
    const payload = parseCheckoutPayload(req.body, req.user);
    const validationError = validateCheckoutPayload(payload);
    let createdOrder;

    if (validationError) {
        return res.status(422).json({
            message: validationError
        });
    }

    ensureUserCart(req.user)
        .then(cart => cart.getProducts({
            include: [{
                model: User,
                attributes: ['id', 'name'],
                include: [{ model: SellerProfile, as: 'sellerProfile' }]
            }]
        })
            .then(products => ({ cart, products })))
        .then(({ cart, products }) => {
            if (!products.length) {
                res.status(422).json({
                    message: 'Your cart is empty.'
                });

                return RESPONSE_SENT;
            }

            if (products.some(product => product.userId === req.user.id)) {
                res.status(403).json({
                    message: 'You cannot order your own products.'
                });

                return RESPONSE_SENT;
            }

            const receiptChannels = ['email'];
            if (payload.buyerPhoneNumber) {
                receiptChannels.push('sms');
            }

            const now = new Date();
            const timeline = [
                buildOrderTimelineEvent({
                    status: 'confirmed',
                    title: 'Buyer confirmed personal details',
                    message: `${payload.buyerName} confirmed name, email, phone, and delivery address.`,
                    actorRole: 'buyer',
                    actorName: payload.buyerName,
                    createdAt: now.toISOString()
                }),
                buildOrderTimelineEvent({
                    status: 'paid',
                    title: 'Payment verified',
                    message: `Payment via ${payload.paymentMethod === 'visa' ? 'Visa' : 'Mobile Money'} was verified successfully.`,
                    actorRole: 'payment',
                    actorName: 'Payment gateway',
                    createdAt: now.toISOString()
                }),
                buildOrderTimelineEvent({
                    status: 'receipt-sent',
                    title: 'Receipt sent',
                    message: `Receipt issued over ${receiptChannels.join(' and ')}.`,
                    actorRole: 'system',
                    actorName: 'Marketplace',
                    createdAt: now.toISOString()
                }),
                buildOrderTimelineEvent({
                    status: 'seller-notified',
                    title: 'Seller notified',
                    message: 'The seller has been notified to prepare the order.',
                    actorRole: 'system',
                    actorName: 'Marketplace',
                    createdAt: now.toISOString()
                })
            ];

            return req.user.createOrder({
                ...payload,
                status: 'confirmed',
                paymentStatus: 'verified',
                receiptReference: `RCT-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
                receiptChannels: JSON.stringify(receiptChannels),
                timeline: JSON.stringify(timeline),
                receiptSentAt: now,
                sellerNotifiedAt: now
            })
                .then(order => {
                    createdOrder = order;

                    return order.addProducts(products.map(product => {
                        product.orderItem = {
                            quantity: product.cartItem.quantity,
                            unitPrice: Number(product.price),
                            titleSnapshot: product.title,
                            imageUrlSnapshot: product.imageUrl,
                            sellerUserId: product.userId,
                            sellerStoreName: product.user && product.user.sellerProfile
                                ? product.user.sellerProfile.storeName
                                : product.user
                                    ? product.user.name
                                    : 'Seller'
                        };
                        return product;
                    }));
                })
                .then(() => {
                    const sellerGroups = products.reduce((accumulator, product) => {
                        const sellerUserId = product.userId;
                        const existingGroup = accumulator[sellerUserId] || {
                            sellerUserId,
                            sellerStoreName: product.user && product.user.sellerProfile
                                ? product.user.sellerProfile.storeName
                                : product.user
                                    ? product.user.name
                                    : 'Seller',
                            total: 0,
                            timeline: []
                        };

                        existingGroup.total += Number(product.price) * product.cartItem.quantity;
                        accumulator[sellerUserId] = existingGroup;
                        return accumulator;
                    }, {});

                    return Promise.all(Object.values(sellerGroups).map(group => {
                        const commissionAmount = Number((group.total * MARKETPLACE_COMMISSION_RATE).toFixed(2));
                        const payoutAmount = Number((group.total - commissionAmount).toFixed(2));

                        return SellerOrder.create({
                            orderId: createdOrder.id,
                            sellerUserId: group.sellerUserId,
                            sellerStoreName: group.sellerStoreName,
                            status: 'confirmed',
                            paymentStatus: 'verified',
                            paymentMethod: payload.paymentMethod,
                            sellerTotal: Number(group.total.toFixed(2)),
                            commissionAmount,
                            payoutAmount,
                            sellerNotifiedAt: now,
                            timeline: JSON.stringify([
                                buildOrderTimelineEvent({
                                    status: 'confirmed',
                                    title: 'Seller order created',
                                    message: `A seller-specific order was created for ${group.sellerStoreName}.`,
                                    actorRole: 'system',
                                    actorName: 'Marketplace',
                                    createdAt: now.toISOString()
                                }),
                                buildOrderTimelineEvent({
                                    status: 'seller-notified',
                                    title: 'Seller notified',
                                    message: `${group.sellerStoreName} has been notified to prepare this shipment.`,
                                    actorRole: 'system',
                                    actorName: 'Marketplace',
                                    createdAt: now.toISOString()
                                })
                            ])
                        });
                    }));
                })
                .then(() => cart.setProducts([]));
        })
        .then(result => {
            if (result === RESPONSE_SENT) {
                return RESPONSE_SENT;
            }

            return loadUserOrders(req.user);
        })
        .then(orders => {
            if (orders === RESPONSE_SENT) {
                return null;
            }

            const order = orders.find(item => item.id === createdOrder.id);
            const serializedOrder = serializeOrder(order);

            realtime.broadcast({
                type: 'order.created',
                level: 'success',
                title: 'New order placed',
                message: `${payload.buyerName} placed order #${order.id} for $${Number(serializedOrder.total ?? 0).toFixed(2)}.`,
                entity: {
                    kind: 'order',
                    id: order.id
                }
            });

            res.status(201).json({
                message: 'Order created successfully.',
                order: serializedOrder
            });
        })
        .catch(next);
};

exports.getOrders = (req, res, next) => {
    loadUserOrders(req.user)
        .then(orders => {
            res.json({
                orders: orders.map(serializeOrder)
            });
        })
        .catch(next);
};

exports.cancelOrder = (req, res, next) => {
    loadSingleUserOrder(req.user, req.params.orderId)
        .then(order => {
            if (!order) {
                res.status(404).json({
                    message: 'Order not found.'
                });

                return RESPONSE_SENT;
            }

            if (['in_transit', 'delivered', 'cancelled'].includes(order.status)) {
                res.status(422).json({
                    message: 'Only confirmed or preparing orders can be cancelled.'
                });

                return RESPONSE_SENT;
            }

            order.status = 'cancelled';
            (order.sellerOrders || []).forEach(sellerOrder => {
                sellerOrder.status = 'cancelled';
                appendOrderTimeline(sellerOrder, buildOrderTimelineEvent({
                    status: 'cancelled',
                    title: 'Seller order cancelled',
                    message: `${req.user.name} cancelled the shipment before it left the seller.`,
                    actorRole: 'buyer',
                    actorName: req.user.name
                }));
            });
            appendOrderTimeline(order, buildOrderTimelineEvent({
                status: 'cancelled',
                title: 'Order cancelled',
                message: `${req.user.name} cancelled the order before shipment.`,
                actorRole: 'buyer',
                actorName: req.user.name
            }));

            return Promise.all([
                order.save(),
                ...((order.sellerOrders || []).map(sellerOrder => sellerOrder.save()))
            ]).then(() => order);
        })
        .then(order => {
            if (!order || order === RESPONSE_SENT) {
                return null;
            }

            return loadSingleUserOrder(req.user, order.id);
        })
        .then(order => {
            if (!order) {
                return null;
            }

            realtime.broadcast({
                type: 'order.updated',
                level: 'warning',
                title: 'Order cancelled',
                message: `Order #${order.id} has been cancelled by the buyer.`,
                entity: {
                    kind: 'order',
                    id: order.id
                }
            });

            res.json({
                message: 'Order cancelled successfully.',
                order: serializeOrder(order)
            });
        })
        .catch(next);
};

exports.confirmOrderDelivery = (req, res, next) => {
    loadSingleUserOrder(req.user, req.params.orderId)
        .then(order => {
            if (!order) {
                res.status(404).json({
                    message: 'Order not found.'
                });

                return RESPONSE_SENT;
            }

            if (order.status !== 'in_transit') {
                res.status(422).json({
                    message: 'Only orders in transit can be confirmed as delivered.'
                });

                return RESPONSE_SENT;
            }

            order.status = 'delivered';
            order.deliveredAt = new Date();
            (order.sellerOrders || []).forEach(sellerOrder => {
                sellerOrder.status = 'delivered';
                sellerOrder.deliveredAt = new Date();
                appendOrderTimeline(sellerOrder, buildOrderTimelineEvent({
                    status: 'delivered',
                    title: 'Seller shipment delivered',
                    message: `${req.user.name} confirmed the reception for this seller shipment.`,
                    actorRole: 'buyer',
                    actorName: req.user.name
                }));
            });
            appendOrderTimeline(order, buildOrderTimelineEvent({
                status: 'delivered',
                title: 'Order delivered',
                message: `${req.user.name} confirmed the package reception.`,
                actorRole: 'buyer',
                actorName: req.user.name
            }));

            return Promise.all([
                order.save(),
                ...((order.sellerOrders || []).map(sellerOrder => sellerOrder.save()))
            ]).then(() => order);
        })
        .then(order => {
            if (!order || order === RESPONSE_SENT) {
                return null;
            }

            return loadSingleUserOrder(req.user, order.id);
        })
        .then(order => {
            if (!order) {
                return null;
            }

            realtime.broadcast({
                type: 'order.updated',
                level: 'success',
                title: 'Order delivered',
                message: `Order #${order.id} has been marked as delivered.`,
                entity: {
                    kind: 'order',
                    id: order.id
                }
            });

            res.json({
                message: 'Delivery confirmed successfully.',
                order: serializeOrder(order)
            });
        })
        .catch(next);
};

exports.requestOrderReturn = (req, res, next) => {
    const reason = req.body.reason ? req.body.reason.trim() : '';

    if (!reason) {
        return res.status(422).json({
            message: 'Return or refund reason is required.'
        });
    }

    loadSingleUserOrder(req.user, req.params.orderId)
        .then(order => {
            if (!order) {
                res.status(404).json({
                    message: 'Order not found.'
                });

                return RESPONSE_SENT;
            }

            if (order.returnStatus === 'requested') {
                res.status(422).json({
                    message: 'A return request is already pending for this order.'
                });

                return RESPONSE_SENT;
            }

            order.returnStatus = 'requested';
            order.returnReason = reason;
            order.returnRequestedAt = new Date();
            appendOrderTimeline(order, buildOrderTimelineEvent({
                status: 'return-requested',
                title: 'Return or refund requested',
                message: `${req.user.name} requested support for this order: ${reason}`,
                actorRole: 'buyer',
                actorName: req.user.name
            }));

            return order.save();
        })
        .then(order => {
            if (!order || order === RESPONSE_SENT) {
                return null;
            }

            return loadSingleUserOrder(req.user, order.id);
        })
        .then(order => {
            if (!order) {
                return null;
            }

            realtime.broadcast({
                type: 'order.return-requested',
                level: 'warning',
                title: 'Return request created',
                message: `Order #${order.id} now has a return or refund request pending.`,
                entity: {
                    kind: 'order',
                    id: order.id
                }
            });

            res.json({
                message: 'Return request submitted successfully.',
                order: serializeOrder(order)
            });
        })
        .catch(next);
};

exports.postProductReview = (req, res, next) => {
    const payload = parseReviewPayload(req.body);
    const validationError = validateReviewPayload(payload);
    let storedProduct;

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

            storedProduct = product;

            return Review.findOne({
                where: {
                    productId: product.id,
                    userId: req.user.id
                }
            });
        })
        .then(review => {
            if (!storedProduct) {
                return null;
            }

            if (review) {
                review.rating = payload.rating;
                review.title = payload.title;
                review.comment = payload.comment;
                return review.save();
            }

            return Review.create({
                ...payload,
                productId: storedProduct.id,
                userId: req.user.id
            });
        })
        .then(() => loadProductDetails(storedProduct.id))
        .then(product => {
            realtime.broadcast({
                type: 'review.product.upserted',
                level: 'info',
                title: 'New product review',
                message: `${req.user.name} rated ${product.title} ${payload.rating}/5.`,
                entity: {
                    kind: 'product',
                    id: product.id
                }
            });

            res.status(201).json({
                message: 'Product review saved.',
                product: serializeProduct(product)
            });
        })
        .catch(next);
};

exports.postSellerReview = (req, res, next) => {
    const payload = parseReviewPayload(req.body);
    const validationError = validateReviewPayload(payload);
    let storedSellerProfile;

    if (validationError) {
        return res.status(422).json({
            message: validationError
        });
    }

    SellerProfile.findByPk(req.params.sellerProfileId, {
        include: [
            { model: User, attributes: ['id', 'name'] },
            {
                model: Review,
                as: 'sellerReviews',
                include: [{ model: User, attributes: ['id', 'name'] }]
            }
        ]
    })
        .then(profile => {
            if (!profile) {
                return res.status(404).json({
                    message: 'Seller not found.'
                });
            }

            storedSellerProfile = profile;

            return Review.findOne({
                where: {
                    sellerProfileId: profile.id,
                    userId: req.user.id
                }
            });
        })
        .then(review => {
            if (!storedSellerProfile) {
                return null;
            }

            if (review) {
                review.rating = payload.rating;
                review.title = payload.title;
                review.comment = payload.comment;
                return review.save();
            }

            return Review.create({
                ...payload,
                sellerProfileId: storedSellerProfile.id,
                userId: req.user.id
            });
        })
        .then(() => SellerProfile.findByPk(storedSellerProfile.id, {
            include: [{
                model: Review,
                as: 'sellerReviews',
                include: [{ model: User, attributes: ['id', 'name'] }]
            }]
        }))
        .then(profile => {
            if (Array.isArray(profile.sellerReviews)) {
                sortReviewsDescending(profile.sellerReviews);
            }

            realtime.broadcast({
                type: 'review.seller.upserted',
                level: 'info',
                title: 'New seller review',
                message: `${req.user.name} rated ${storedSellerProfile.storeName} ${payload.rating}/5.`,
                entity: {
                    kind: 'seller',
                    id: storedSellerProfile.id
                }
            });

            res.status(201).json({
                message: 'Seller review saved.',
                sellerProfile: {
                    ...serializeSellerProfile(storedSellerProfile),
                    reviewSummary: serializeReviewSummary(profile.sellerReviews),
                    reviews: profile.sellerReviews.map(serializeReview)
                }
            });
        })
        .catch(next);
};