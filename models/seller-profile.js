const Sequelize = require('sequelize');

const sequelize = require('../util/database');

const SellerProfile = sequelize.define('sellerProfile', {
    id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        allowNull: false,
        primaryKey: true
    },
    storeName: {
        type: Sequelize.STRING,
        allowNull: false
    },
    legalName: {
        type: Sequelize.STRING,
        allowNull: true
    },
    legalForm: {
        type: Sequelize.STRING,
        allowNull: true
    },
    rccm: {
        type: Sequelize.STRING,
        allowNull: true
    },
    nif: {
        type: Sequelize.STRING,
        allowNull: true
    },
    identityDocument: {
        type: Sequelize.STRING,
        allowNull: true
    },
    identityDocumentName: {
        type: Sequelize.STRING,
        allowNull: true
    },
    identityDocumentNumber: {
        type: Sequelize.STRING,
        allowNull: true
    },
    physicalAddress: {
        type: Sequelize.TEXT,
        allowNull: true
    },
    phoneNumber: {
        type: Sequelize.STRING,
        allowNull: true
    },
    professionalEmail: {
        type: Sequelize.STRING,
        allowNull: true
    },
    productCategories: {
        type: Sequelize.TEXT,
        allowNull: true
    },
    deliveryTerms: {
        type: Sequelize.TEXT,
        allowNull: true
    },
    deliveryTermsDetails: {
        type: Sequelize.TEXT,
        allowNull: true
    },
    returnPolicy: {
        type: Sequelize.TEXT,
        allowNull: true
    },
    acceptedPaymentMethods: {
        type: Sequelize.TEXT,
        allowNull: true
    },
    slug: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true
    },
    logoUrl: {
        type: Sequelize.TEXT('long'),
        allowNull: true
    },
    description: {
        type: Sequelize.TEXT,
        allowNull: true
    },
    approvalStatus: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'approved'
    },
    approvalNote: {
        type: Sequelize.TEXT,
        allowNull: true
    },
    approvalHistory: {
        type: Sequelize.TEXT('long'),
        allowNull: true,
        defaultValue: '[]'
    }
});

module.exports = SellerProfile;