const Product = require('../models/product');
const SellerOrder = require('../models/seller-order');
const User = require('../models/user');
const SellerProfile = require('../models/seller-profile');

const parseJsonArray = value => {
    if (Array.isArray(value)) {
        return value.filter(Boolean);
    }

    if (typeof value !== 'string' || !value.trim()) {
        return [];
    }

    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch (error) {
        return [];
    }
};

const orderInclude = [{
    model: Product,
    include: [{
        model: User,
        attributes: ['id', 'name'],
        include: [{ model: SellerProfile, as: 'sellerProfile' }]
    }]
}, {
    model: SellerOrder,
    as: 'sellerOrders'
}];

const buildOrderTimelineEvent = ({ status, title, message, actorRole = 'system', actorName = 'Marketplace', createdAt }) => ({
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    status,
    title,
    message,
    actorRole,
    actorName,
    createdAt: createdAt || new Date().toISOString()
});

const readOrderTimeline = order => parseJsonArray(order && order.timeline);

const appendOrderTimeline = (order, event) => {
    const timeline = [...readOrderTimeline(order), event];
    order.timeline = JSON.stringify(timeline);
    return timeline;
};

const generateTrackingNumber = orderId => `TRK-${String(orderId).padStart(6, '0')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

const aggregateSellerOrderStatus = sellerOrders => {
    const statuses = (Array.isArray(sellerOrders) ? sellerOrders : []).map(sellerOrder => sellerOrder.status).filter(Boolean);

    if (!statuses.length) {
        return 'confirmed';
    }

    if (statuses.every(status => status === 'cancelled')) {
        return 'cancelled';
    }

    if (statuses.every(status => status === 'delivered')) {
        return 'delivered';
    }

    if (statuses.some(status => status === 'in_transit')) {
        return 'in_transit';
    }

    if (statuses.some(status => status === 'preparing')) {
        return 'preparing';
    }

    return 'confirmed';
};

module.exports = {
    aggregateSellerOrderStatus,
    appendOrderTimeline,
    buildOrderTimelineEvent,
    generateTrackingNumber,
    orderInclude,
    parseJsonArray,
    readOrderTimeline
};