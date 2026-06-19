const { parseJsonArray, readOrderTimeline } = require('./order-workflow');

const buildReviewSummary = reviews => {
    const items = Array.isArray(reviews) ? reviews.filter(Boolean) : [];

    if (!items.length) {
        return {
            reviewCount: 0,
            averageRating: 0
        };
    }

    const averageRating = items.reduce((sum, review) => sum + Number(review.rating || 0), 0) / items.length;

    return {
        reviewCount: items.length,
        averageRating: Math.round(averageRating * 10) / 10
    };
};

const MAX_PRODUCT_IMAGES = 4;
exports.serializeReviewSummary = buildReviewSummary;

exports.serializeReview = review => {
    if (!review) {
        return null;
    }

    return {
        id: review.id,
        rating: Number(review.rating),
        title: review.title,
        comment: review.comment,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
        author: review.user ? {
            id: review.user.id,
            name: review.user.name
        } : null
    };
};

const getProductImageUrls = product => {
    if (Array.isArray(product.imageUrls)) {
        return product.imageUrls.filter(Boolean).slice(0, MAX_PRODUCT_IMAGES);
    }

    if (typeof product.imageUrls === 'string' && product.imageUrls.trim()) {
        try {
            const parsed = JSON.parse(product.imageUrls);

            if (Array.isArray(parsed)) {
                return parsed.filter(Boolean).slice(0, MAX_PRODUCT_IMAGES);
            }
        } catch (error) {
            return product.imageUrl ? [product.imageUrl].filter(Boolean).slice(0, MAX_PRODUCT_IMAGES) : [];
        }
    }

    return product.imageUrl ? [product.imageUrl].filter(Boolean).slice(0, MAX_PRODUCT_IMAGES) : [];
};

const getProductVariants = product => {
    const rawVariants = Array.isArray(product.variants)
        ? product.variants
        : typeof product.variants === 'string' && product.variants.trim()
            ? (() => {
                try {
                    const parsed = JSON.parse(product.variants);
                    return Array.isArray(parsed) ? parsed : [];
                } catch (error) {
                    return [];
                }
            })()
            : [];

    return rawVariants
        .filter(Boolean)
        .map((variant, index) => ({
            id: variant.id || `variant-${index + 1}`,
            color: typeof variant.color === 'string' ? variant.color : ''
        }));
};

exports.serializeProduct = product => {
    if (!product) {
        return null;
    }

    const productReviews = Array.isArray(product.reviews) ? product.reviews : [];
    const sellerReviews = product.user && product.user.sellerProfile && Array.isArray(product.user.sellerProfile.sellerReviews)
        ? product.user.sellerProfile.sellerReviews
        : [];
    const sellerSummary = buildReviewSummary(sellerReviews);
    const imageUrls = getProductImageUrls(product);
    const variants = getProductVariants(product);

    return {
        id: product.id,
        title: product.title,
        price: Number(product.price),
        stock: product.stock,
        description: product.description,
        imageUrl: imageUrls[0] || product.imageUrl,
        imageUrls,
        isActive: product.isActive !== false,
        moderationStatus: product.moderationStatus || 'approved',
        moderationNote: product.moderationNote || '',
        userId: product.userId,
        categoryId: product.categoryId,
        subcategoryId: product.subcategoryId,
        createdAt: product.createdAt,
        updatedAt: product.updatedAt,
        seller: product.user && product.user.sellerProfile ? {
            ...exports.serializeSellerProfile(product.user.sellerProfile),
            userId: product.user.id,
            ownerName: product.user.name,
            reviewSummary: sellerSummary
        } : null,
        category: product.category ? {
            id: product.category.id,
            name: product.category.name,
            slug: product.category.slug,
            imageUrl: product.category.imageUrl || '',
            parentId: product.category.parentId ?? null
        } : null,
        subcategory: product.subcategory ? {
            id: product.subcategory.id,
            name: product.subcategory.name,
            slug: product.subcategory.slug,
            imageUrl: product.subcategory.imageUrl || '',
            parentId: product.subcategory.parentId ?? null
        } : null,
        variants,
        reviewSummary: buildReviewSummary(productReviews),
        reviews: productReviews.map(exports.serializeReview),
        sellerReviewSummary: sellerSummary,
        sellerReviews: sellerReviews.map(exports.serializeReview)
    };
};

exports.serializeSellerProfile = profile => {
    if (!profile) {
        return null;
    }

    return {
        id: profile.id,
        storeName: profile.storeName,
        legalName: profile.legalName,
        legalForm: profile.legalForm,
        rccm: profile.rccm,
        nif: profile.nif,
        identityDocumentName: profile.identityDocumentName,
        identityDocumentNumber: profile.identityDocumentNumber,
        physicalAddress: profile.physicalAddress,
        phoneNumber: profile.phoneNumber,
        professionalEmail: profile.professionalEmail,
        productCategories: profile.productCategories,
        deliveryTerms: profile.deliveryTerms,
        deliveryTermsDetails: profile.deliveryTermsDetails,
        returnPolicy: profile.returnPolicy,
        acceptedPaymentMethods: profile.acceptedPaymentMethods,
        slug: profile.slug,
        logoUrl: profile.logoUrl,
        description: profile.description,
        approvalStatus: profile.approvalStatus,
        approvalNote: profile.approvalNote || '',
        approvalHistory: parseJsonArray(profile.approvalHistory),
        createdAt: profile.createdAt,
        updatedAt: profile.updatedAt
    };
};

exports.serializeUser = user => {
    if (!user) {
        return null;
    }

    return {
        id: user.id,
        name: user.name,
        email: user.email,
        phoneNumber: user.phoneNumber,
        whatsappNumber: user.whatsappNumber,
        role: user.role,
        status: user.status,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        sellerProfile: user.sellerProfile ? exports.serializeSellerProfile(user.sellerProfile) : null
    };
};

exports.serializeCartProduct = product => ({
    id: product.id,
    title: product.title,
    price: Number(product.price),
    stock: product.stock,
    description: product.description,
    imageUrl: getProductImageUrls(product)[0] || product.imageUrl,
    imageUrls: getProductImageUrls(product),
    quantity: product.cartItem ? product.cartItem.quantity : 1,
    subtotal: Number(product.price) * (product.cartItem ? product.cartItem.quantity : 1)
});

const serializeSellerOrder = (order, sellerOrder, products) => {
    if (!sellerOrder) {
        return null;
    }

    const sellerProducts = (products || []).filter(product => product.sellerUserId === sellerOrder.sellerUserId);

    return {
        id: sellerOrder.id,
        parentOrderId: order.id,
        createdAt: sellerOrder.createdAt,
        updatedAt: sellerOrder.updatedAt,
        status: sellerOrder.status,
        paymentStatus: sellerOrder.paymentStatus,
        paymentMethod: sellerOrder.paymentMethod,
        sellerUserId: sellerOrder.sellerUserId,
        sellerStoreName: sellerOrder.sellerStoreName,
        trackingNumber: sellerOrder.trackingNumber,
        timeline: readOrderTimeline(sellerOrder),
        sellerTotal: Number(sellerOrder.sellerTotal),
        commissionAmount: Number(sellerOrder.commissionAmount),
        payoutAmount: Number(sellerOrder.payoutAmount),
        itemCount: sellerProducts.reduce((total, product) => total + product.quantity, 0),
        products: sellerProducts
    };
};

exports.serializeSellerOrder = serializeSellerOrder;

exports.serializeOrder = order => {
    const products = (order.products || []).map(product => ({
        id: product.id,
        title: product.orderItem && product.orderItem.titleSnapshot ? product.orderItem.titleSnapshot : product.title,
        price: Number(product.orderItem && product.orderItem.unitPrice !== undefined ? product.orderItem.unitPrice : product.price),
        stock: product.stock,
        description: product.description,
        imageUrl: product.orderItem && product.orderItem.imageUrlSnapshot
            ? product.orderItem.imageUrlSnapshot
            : getProductImageUrls(product)[0] || product.imageUrl,
        imageUrls: getProductImageUrls(product),
        quantity: product.orderItem ? product.orderItem.quantity : 1,
        sellerUserId: product.orderItem ? product.orderItem.sellerUserId : product.userId,
        sellerStoreName: product.orderItem && product.orderItem.sellerStoreName ? product.orderItem.sellerStoreName : null,
        subtotal: Number(product.orderItem && product.orderItem.unitPrice !== undefined ? product.orderItem.unitPrice : product.price)
            * (product.orderItem ? product.orderItem.quantity : 1)
    }));

    const receiptChannels = parseJsonArray(order.receiptChannels);
    const sellerOrders = (order.sellerOrders || [])
        .map(sellerOrder => serializeSellerOrder(order, sellerOrder, products))
        .filter(Boolean);
    const derivedStatus = sellerOrders.length
        ? sellerOrders.every(sellerOrder => sellerOrder.status === 'cancelled')
            ? 'cancelled'
            : sellerOrders.every(sellerOrder => sellerOrder.status === 'delivered')
                ? 'delivered'
                : sellerOrders.some(sellerOrder => sellerOrder.status === 'in_transit')
                    ? 'in_transit'
                    : sellerOrders.some(sellerOrder => sellerOrder.status === 'preparing')
                        ? 'preparing'
                        : order.status
        : order.status;

    return {
        id: order.id,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        status: derivedStatus,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        buyer: {
            name: order.buyerName,
            email: order.buyerEmail,
            phoneNumber: order.buyerPhoneNumber
        },
        shipping: {
            address: order.shippingAddress,
            contactName: order.shippingContactName,
            contactPhone: order.shippingContactPhone
        },
        receipt: {
            reference: order.receiptReference,
            sentAt: order.receiptSentAt,
            channels: receiptChannels
        },
        trackingNumber: order.trackingNumber,
        returnRequest: {
            status: order.returnStatus,
            reason: order.returnReason,
            requestedAt: order.returnRequestedAt
        },
        timeline: readOrderTimeline(order),
        itemCount: products.reduce((total, product) => total + product.quantity, 0),
        total: products.reduce((total, product) => total + product.subtotal, 0),
        sellerOrders,
        marketplaceCommissionTotal: sellerOrders.reduce((total, sellerOrder) => total + sellerOrder.commissionAmount, 0),
        sellerPayoutTotal: sellerOrders.reduce((total, sellerOrder) => total + sellerOrder.payoutAmount, 0),
        products: products
    };
};

exports.serializeStockMovement = movement => {
    if (!movement) {
        return null;
    }

    return {
        id: movement.id,
        productId: movement.productId,
        productOwnerUserId: movement.productOwnerUserId,
        previousStock: movement.previousStock,
        newStock: movement.newStock,
        delta: movement.delta,
        reason: movement.reason,
        source: movement.source,
        notes: movement.notes,
        createdAt: movement.createdAt,
        actor: movement.actor ? {
            id: movement.actor.id,
            name: movement.actor.name,
            role: movement.actor.role
        } : null,
        product: movement.product ? {
            id: movement.product.id,
            title: movement.product.title,
            stock: movement.product.stock,
            userId: movement.product.userId
        } : null
    };
};