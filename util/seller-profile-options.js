const SellerProfileOption = require('../models/seller-profile-option');

const OPTION_TYPES = {
    LEGAL_FORM: 'legal_form',
    IDENTITY_DOCUMENT_NAME: 'identity_document_name',
    PRODUCT_CATEGORY: 'product_category',
    DELIVERY_TERM: 'delivery_term'
};

const defaultSellerProfileOptions = [
    { type: OPTION_TYPES.LEGAL_FORM, value: 'Établissement individual', sortOrder: 10 },
    { type: OPTION_TYPES.LEGAL_FORM, value: 'Société à Responsabilité Limitée (SARL)', sortOrder: 20 },
    { type: OPTION_TYPES.LEGAL_FORM, value: 'Société Anonyme (SA)', sortOrder: 30 },
    { type: OPTION_TYPES.LEGAL_FORM, value: 'Société par Actions Simplifiée (SAS)', sortOrder: 40 },
    { type: OPTION_TYPES.LEGAL_FORM, value: 'Société en Nom Collectif (SNC)', sortOrder: 50 },
    { type: OPTION_TYPES.LEGAL_FORM, value: 'Société en Commandite Simple (SCS)', sortOrder: 60 },
    { type: OPTION_TYPES.LEGAL_FORM, value: 'Groupement d’Intérêt Économique (GIE)', sortOrder: 70 },
    { type: OPTION_TYPES.IDENTITY_DOCUMENT_NAME, value: 'Carte d’électeur', sortOrder: 10 },
    { type: OPTION_TYPES.IDENTITY_DOCUMENT_NAME, value: 'Passeport', sortOrder: 20 },
    { type: OPTION_TYPES.IDENTITY_DOCUMENT_NAME, value: 'Carte d’identité nationale', sortOrder: 30 },
    { type: OPTION_TYPES.IDENTITY_DOCUMENT_NAME, value: 'Permis de conduire', sortOrder: 40 },
    { type: OPTION_TYPES.IDENTITY_DOCUMENT_NAME, value: 'Carte de resident', sortOrder: 50 },
    { type: OPTION_TYPES.PRODUCT_CATEGORY, value: 'Mode et accessoires', sortOrder: 10 },
    { type: OPTION_TYPES.PRODUCT_CATEGORY, value: 'Électronique et high-tech', sortOrder: 20 },
    { type: OPTION_TYPES.PRODUCT_CATEGORY, value: 'Maison et decoration', sortOrder: 30 },
    { type: OPTION_TYPES.PRODUCT_CATEGORY, value: 'Alimentation et boissons', sortOrder: 40 },
    { type: OPTION_TYPES.PRODUCT_CATEGORY, value: 'Beauté et soins', sortOrder: 50 },
    { type: OPTION_TYPES.PRODUCT_CATEGORY, value: 'Loisirs et divertissement', sortOrder: 60 },
    { type: OPTION_TYPES.PRODUCT_CATEGORY, value: 'Automobile et mobilité', sortOrder: 70 },
    { type: OPTION_TYPES.PRODUCT_CATEGORY, value: 'Enfants et bébé', sortOrder: 80 },
    { type: OPTION_TYPES.DELIVERY_TERM, value: 'Livraison le jour même en ville', sortOrder: 10 },
    { type: OPTION_TYPES.DELIVERY_TERM, value: 'Livraison en 24 à 48 heures', sortOrder: 20 },
    { type: OPTION_TYPES.DELIVERY_TERM, value: 'Retrait en boutique ou point relais', sortOrder: 30 },
    { type: OPTION_TYPES.DELIVERY_TERM, value: 'Livraison sur commande selon disponibilité', sortOrder: 40 }
];

const getOptionsByType = type => SellerProfileOption.findAll({
    where: {
        type,
        isActive: true
    },
    order: [['sortOrder', 'ASC'], ['value', 'ASC']]
}).then(options => options.map(option => option.value));

const getSellerProfileOptions = () => Promise.all([
    getOptionsByType(OPTION_TYPES.LEGAL_FORM),
    getOptionsByType(OPTION_TYPES.IDENTITY_DOCUMENT_NAME),
    getOptionsByType(OPTION_TYPES.PRODUCT_CATEGORY),
    getOptionsByType(OPTION_TYPES.DELIVERY_TERM)
]).then(([legalForms, identityDocumentNames, productCategories, deliveryTerms]) => ({
    legalForms,
    identityDocumentNames,
    productCategories,
    deliveryTerms
}));

const seedSellerProfileOptions = () => Promise.all(defaultSellerProfileOptions.map(option => SellerProfileOption.findOrCreate({
    where: {
        type: option.type,
        value: option.value
    },
    defaults: option
})));

module.exports = {
    OPTION_TYPES,
    getSellerProfileOptions,
    seedSellerProfileOptions
};