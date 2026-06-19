const Sequelize = require('sequelize');

const sequelize = require('../util/database');

const OrderItem = sequelize.define('orderItem', {
    id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        allowNull: false,
        primaryKey: true
    },
    quantity: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 1
    },
    unitPrice: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
    },
    titleSnapshot: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: ''
    },
    imageUrlSnapshot: {
        type: Sequelize.TEXT('long'),
        allowNull: true
    },
    sellerUserId: {
        type: Sequelize.INTEGER,
        allowNull: true
    },
    sellerStoreName: {
        type: Sequelize.STRING,
        allowNull: true
    }
});

module.exports = OrderItem;