const Sequelize = require('sequelize');

const sequelize = require('../util/database');

const SellerProfileOption = sequelize.define('sellerProfileOption', {
    id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        allowNull: false,
        primaryKey: true
    },
    type: {
        type: Sequelize.STRING,
        allowNull: false
    },
    value: {
        type: Sequelize.STRING,
        allowNull: false
    },
    sortOrder: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    isActive: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true
    }
}, {
    indexes: [
        {
            unique: true,
            fields: ['type', 'value']
        }
    ]
});

module.exports = SellerProfileOption;