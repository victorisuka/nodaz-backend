const Sequelize = require('sequelize');

const sequelize = require('../util/database');

const StockMovement = sequelize.define('stockMovement', {
    id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        allowNull: false,
        primaryKey: true
    },
    previousStock: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    newStock: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    delta: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    reason: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'adjustment'
    },
    source: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'manual_update'
    },
    notes: {
        type: Sequelize.TEXT,
        allowNull: true
    },
    productOwnerUserId: {
        type: Sequelize.INTEGER,
        allowNull: false
    }
});

module.exports = StockMovement;