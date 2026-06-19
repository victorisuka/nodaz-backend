const Sequelize = require('sequelize');

const sequelize = require('../util/database');

const Banner = sequelize.define('banner', {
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
    promotionText: {
        type: Sequelize.STRING,
        allowNull: true
    },
    buttonLabel: {
        type: Sequelize.STRING,
        allowNull: true
    },
    linkUrl: {
        type: Sequelize.STRING,
        allowNull: true
    },
    imageUrl: {
        type: Sequelize.TEXT('long'),
        allowNull: false
    },
    startDate: {
        type: Sequelize.DATE,
        allowNull: true
    },
    endDate: {
        type: Sequelize.DATE,
        allowNull: true
    },
    gradientFromColor: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: '#0e9bce'
    },
    gradientToColor: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: '#7dd3fc'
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
});

module.exports = Banner;