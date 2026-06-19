const Sequelize = require('sequelize');

const sequelize = require('../util/database');

const Order = sequelize.define('order', {
    id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        allowNull: false,
        primaryKey: true
    },
    status: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'confirmed'
    },
    paymentStatus: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'verified'
    },
    paymentMethod: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'mobile-money'
    },
    buyerName: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: ''
    },
    buyerEmail: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: ''
    },
    buyerPhoneNumber: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: ''
    },
    shippingAddress: {
        type: Sequelize.TEXT,
        allowNull: false,
        defaultValue: ''
    },
    shippingContactName: {
        type: Sequelize.STRING,
        allowNull: true
    },
    shippingContactPhone: {
        type: Sequelize.STRING,
        allowNull: true
    },
    trackingNumber: {
        type: Sequelize.STRING,
        allowNull: true
    },
    receiptReference: {
        type: Sequelize.STRING,
        allowNull: true
    },
    receiptChannels: {
        type: Sequelize.TEXT,
        allowNull: true
    },
    timeline: {
        type: Sequelize.TEXT('long'),
        allowNull: true
    },
    returnStatus: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'none'
    },
    returnReason: {
        type: Sequelize.TEXT,
        allowNull: true
    },
    returnRequestedAt: {
        type: Sequelize.DATE,
        allowNull: true
    },
    receiptSentAt: {
        type: Sequelize.DATE,
        allowNull: true
    },
    sellerNotifiedAt: {
        type: Sequelize.DATE,
        allowNull: true
    },
    preparationStartedAt: {
        type: Sequelize.DATE,
        allowNull: true
    },
    shippedAt: {
        type: Sequelize.DATE,
        allowNull: true
    },
    deliveredAt: {
        type: Sequelize.DATE,
        allowNull: true
    }
});

module.exports = Order;