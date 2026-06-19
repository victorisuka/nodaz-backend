const Sequelize = require('sequelize');

const sequelize = require('../util/database');

const Product = sequelize.define('product',{
    id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        allowNull: false,
        primaryKey: true
    },
    title: {
        type: Sequelize.STRING,
        allowNull: false
    },
    price: {
        type: Sequelize.DOUBLE,
        allowNull: false
    },
    stock: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    description: {
        type: Sequelize.STRING,
        allowNull: false
    },
    isActive: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true
    },
    moderationStatus: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'approved'
    },
    moderationNote: {
        type: Sequelize.STRING,
        allowNull: true
    },
    imageUrl: {
        type: Sequelize.TEXT('long'),
        allowNull: false
    },
    imageUrls: {
        type: Sequelize.TEXT('long'),
        allowNull: false
    },
    variants: {
        type: Sequelize.TEXT('long'),
        allowNull: true
    },
    subcategoryId: {
        type: Sequelize.INTEGER,
        allowNull: true
    }
});

module.exports = Product;