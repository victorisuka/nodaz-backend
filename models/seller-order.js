const Sequelize = require('sequelize');

const sequelize = require('../util/database');

const SellerOrder = sequelize.define('sellerOrder', {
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
    trackingNumber: {
        type: Sequelize.STRING,
        allowNull: true
    },
    timeline: {
        type: Sequelize.TEXT('long'),
        allowNull: true
    },
    sellerStoreName: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: ''
    },
    sellerTotal: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
    },
    commissionAmount: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
    },
    payoutAmount: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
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

module.exports = SellerOrder;