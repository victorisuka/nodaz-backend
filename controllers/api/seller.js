const SellerProfile = require('../../models/seller-profile');
const Order = require('../../models/order');
const SellerOrder = require('../../models/seller-order');
const realtime = require('../../util/realtime');
const { serializeOrder, serializeSellerOrder, serializeSellerProfile } = require('../../util/api-serializers');
const { SellerLogoProcessingError, optimizeSellerLogo } = require('../../util/product-images');
const {
    aggregateSellerOrderStatus,
    parseJsonArray,
    appendOrderTimeline,
    buildOrderTimelineEvent,
    generateTrackingNumber,
    orderInclude
} = require('../../util/order-workflow');
const {
    getSellerProfileOptions
} = require('../../util/seller-profile-options');

const RESPONSE_SENT = Symbol('response-sent');
const normalizeEmail = value => value ? value.trim().toLowerCase() : '';
const normalizeSellerProfileInput = body => ({
    storeName: body.storeName ? body.storeName.trim() : '',
    legalName: body.legalName ? body.legalName.trim() : '',
    legalForm: body.legalForm ? body.legalForm.trim() : '',
    rccm: body.rccm ? body.rccm.trim() : '',
    nif: body.nif ? body.nif.trim() : '',
    identityDocumentName: body.identityDocumentName ? body.identityDocumentName.trim() : '',
    identityDocumentNumber: body.identityDocumentNumber ? body.identityDocumentNumber.trim() : '',
    physicalAddress: body.physicalAddress ? body.physicalAddress.trim() : '',
    phoneNumber: body.phoneNumber ? body.phoneNumber.trim() : '',
    professionalEmail: normalizeEmail(body.professionalEmail),
    productCategories: body.productCategories ? body.productCategories.trim() : '',
    deliveryTerms: body.deliveryTerms ? body.deliveryTerms.trim() : '',
    deliveryTermsDetails: body.deliveryTermsDetails ? body.deliveryTermsDetails.trim() : '',
    returnPolicy: body.returnPolicy ? body.returnPolicy.trim() : '',
    acceptedPaymentMethods: body.acceptedPaymentMethods ? body.acceptedPaymentMethods.trim() : '',
    logoUrl: body.logoUrl ? body.logoUrl.trim() : '',
    description: body.description ? body.description.trim() : ''
});

const validateSellerProfileInput = profile => {
    const requiredFieldMessages = [
        ['storeName', 'Store name is required.'],
        ['legalName', 'Legal name is required.'],
        ['legalForm', 'Legal form is required.'],
        ['rccm', 'RCCM is required.'],
        ['nif', 'NIF is required.'],
        ['identityDocumentName', 'Identity document name is required.'],
        ['identityDocumentNumber', 'Identity document number is required.'],
        ['physicalAddress', 'Physical address is required.'],
        ['phoneNumber', 'Phone number is required.'],
        ['professionalEmail', 'Professional email is required.'],
        ['productCategories', 'Product categories are required.'],
        ['deliveryTerms', 'Delivery terms are required.'],
        ['returnPolicy', 'Return policy is required.']
    ];

    const missingField = requiredFieldMessages.find(([field]) => !profile[field]);
    if (missingField) {
        return Promise.resolve(missingField[1]);
    }

    return getSellerProfileOptions()
        .then(({ legalForms, identityDocumentNames, productCategories, deliveryTerms }) => {
            if (!legalForms.includes(profile.legalForm)) {
                return 'Legal form is invalid.';
            }

            if (!identityDocumentNames.includes(profile.identityDocumentName)) {
                return 'Identity document name is invalid.';
            }

            if (!productCategories.includes(profile.productCategories)) {
                return 'Product category is invalid.';
            }

            if (!deliveryTerms.includes(profile.deliveryTerms)) {
                return 'Delivery terms are invalid.';
            }

            return null;
        });
};

const slugify = value => value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `seller-${Date.now()}`;

const buildSellerApprovalHistoryEntry = ({ status, note = '', actorRole = 'seller', actorName, title, message, createdAt }) => ({
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    status,
    note,
    actorRole,
    actorName,
    title,
    message,
    createdAt: createdAt || new Date().toISOString()
});

const appendSellerApprovalHistory = (sellerProfile, entry) => {
    const history = [...parseJsonArray(sellerProfile.approvalHistory), entry];
    sellerProfile.approvalHistory = JSON.stringify(history);
    return history;
};

const handleSellerProfileWriteError = (error, res, next) => {
    if (error instanceof SellerLogoProcessingError) {
        return res.status(422).json({
            message: error.message
        });
    }

    return next(error);
};

const serializeOrderForSeller = sellerOrder => serializeSellerOrder(sellerOrder.order, sellerOrder, serializeOrder(sellerOrder.order).products);

const loadSellerOrders = userId => SellerOrder.findAll({
    where: { sellerUserId: userId },
    include: [{ model: Order, as: 'order', include: orderInclude }],
    order: [['createdAt', 'DESC']]
});

exports.getProfileOptions = (req, res, next) => {
    getSellerProfileOptions()
        .then(options => {
            res.json(options);
        })
        .catch(next);
};

exports.getProfile = (req, res, next) => {
    req.user.getSellerProfile()
        .then(profile => {
            if (!profile) {
                return res.status(404).json({
                    message: 'Seller profile not found.'
                });
            }

            res.json({
                sellerProfile: serializeSellerProfile(profile)
            });
        })
        .catch(next);
};

exports.putProfile = (req, res, next) => {
    const sellerProfileInput = normalizeSellerProfileInput(req.body);

    validateSellerProfileInput(sellerProfileInput)
        .then(validationMessage => {
            if (validationMessage) {
                res.status(422).json({
                    message: validationMessage
                });

                return RESPONSE_SENT;
            }

            return req.user.getSellerProfile();
        })
        .then(profile => {
            if (profile === RESPONSE_SENT) {
                return RESPONSE_SENT;
            }

            const previousApprovalStatus = profile ? profile.approvalStatus : 'pending';

            const logoPromise = sellerProfileInput.logoUrl
                ? optimizeSellerLogo(sellerProfileInput.logoUrl)
                : Promise.resolve('');

            return logoPromise.then(optimizedLogoUrl => {
                const nextSellerProfileInput = {
                    ...sellerProfileInput,
                    logoUrl: optimizedLogoUrl
                };

                if (!profile) {
                    return SellerProfile.create({
                        ...nextSellerProfileInput,
                        slug: slugify(nextSellerProfileInput.storeName),
                        approvalStatus: 'pending',
                        approvalNote: '',
                        approvalHistory: JSON.stringify([
                            buildSellerApprovalHistoryEntry({
                                status: 'pending',
                                actorRole: 'seller',
                                actorName: req.user.name,
                                title: 'Dossier vendeur complete',
                                message: 'Le vendeur a complete son dossier et attend une validation admin.'
                            })
                        ]),
                        userId: req.user.id
                    });
                }

                Object.assign(profile, nextSellerProfileInput);
                profile.slug = slugify(nextSellerProfileInput.storeName);

                if (previousApprovalStatus === 'rejected') {
                    profile.approvalStatus = 'pending';
                    profile.approvalNote = '';
                    appendSellerApprovalHistory(profile, buildSellerApprovalHistoryEntry({
                        status: 'pending',
                        actorRole: 'seller',
                        actorName: req.user.name,
                        title: 'Dossier vendeur mis a jour',
                        message: 'Le vendeur a mis a jour son dossier apres un refus et demande une nouvelle revue admin.'
                    }));
                }

                if (previousApprovalStatus === 'suspended') {
                    const error = new Error('Your seller account is suspended. Please contact an administrator before updating your dossier.');
                    error.statusCode = 403;
                    throw error;
                }

                return profile.save().then(() => ({ profile, previousApprovalStatus }));
            });
        })
        .then(result => {
            if (!result || result === RESPONSE_SENT) {
                return null;
            }

            const profile = result.profile || result;
            const previousApprovalStatus = result.previousApprovalStatus || profile.approvalStatus;

            if (previousApprovalStatus === 'rejected' && profile.approvalStatus === 'pending') {
                realtime.broadcast({
                    type: 'seller.approval.resubmitted',
                    level: 'info',
                    title: 'Dossier vendeur mis a jour',
                    message: `${profile.storeName || req.user.name} a mis a jour son dossier apres un refus et attend une nouvelle revue.`,
                    entity: {
                        kind: 'seller-profile',
                        id: profile.id
                    },
                    visibleToRoles: ['admin'],
                    meta: {
                        userId: req.user.id,
                        sellerProfileId: profile.id,
                        approvalStatus: profile.approvalStatus
                    }
                });
            }

            res.json({
                message: previousApprovalStatus === 'rejected' && profile.approvalStatus === 'pending'
                    ? 'Seller profile updated successfully. Your dossier has been resubmitted for admin review.'
                    : 'Seller profile updated successfully.',
                sellerProfile: serializeSellerProfile(profile)
            });
        })
            .catch(error => handleSellerProfileWriteError(error, res, next));
};

exports.getOrders = (req, res, next) => {
    loadSellerOrders(req.user.id)
        .then(sellerOrders => {
            res.json({
                orders: sellerOrders.map(serializeOrderForSeller)
            });
        })
        .catch(next);
};

exports.patchOrderStatus = (req, res, next) => {
    const nextStatus = req.body.status ? req.body.status.trim() : '';

    if (!['preparing', 'in_transit'].includes(nextStatus)) {
        return res.status(422).json({
            message: 'Status must be preparing or in_transit.'
        });
    }

    loadSellerOrders(req.user.id)
        .then(sellerOrders => {
            const sellerOrder = sellerOrders.find(entry => String(entry.id) === String(req.params.orderId));

            if (!sellerOrder) {
                return res.status(404).json({
                    message: 'Order not found.'
                });
            }

            if (nextStatus === 'preparing') {
                sellerOrder.status = 'preparing';
                sellerOrder.preparationStartedAt = new Date();
                appendOrderTimeline(sellerOrder, buildOrderTimelineEvent({
                    status: 'preparing',
                    title: 'Seller shipment in preparation',
                    message: `${req.user.name} started packaging and checking the products.`,
                    actorRole: 'seller',
                    actorName: req.user.name
                }));
            }

            if (nextStatus === 'in_transit') {
                sellerOrder.status = 'in_transit';
                sellerOrder.shippedAt = new Date();
                sellerOrder.trackingNumber = sellerOrder.trackingNumber || generateTrackingNumber(sellerOrder.id);
                appendOrderTimeline(sellerOrder, buildOrderTimelineEvent({
                    status: 'in_transit',
                    title: 'Seller shipment handed to the carrier',
                    message: `The parcel is now in delivery with tracking ${sellerOrder.trackingNumber}.`,
                    actorRole: 'seller',
                    actorName: req.user.name
                }));
            }

            const parentOrder = sellerOrder.order;
            parentOrder.status = aggregateSellerOrderStatus((parentOrder.sellerOrders || []).map(entry => String(entry.id) === String(sellerOrder.id) ? sellerOrder : entry));

            return Promise.all([
                sellerOrder.save(),
                parentOrder.save()
            ]).then(() => sellerOrder.id);
        })
        .then(sellerOrderId => {
            if (!sellerOrderId) {
                return null;
            }

            return loadSellerOrders(req.user.id)
                .then(sellerOrders => sellerOrders.find(entry => entry.id === sellerOrderId));
        })
        .then(sellerOrder => {
            if (!sellerOrder) {
                return null;
            }

            realtime.broadcast({
                type: 'order.updated',
                level: 'info',
                title: 'Order status updated',
                message: `Seller order #${sellerOrder.id} moved to ${sellerOrder.status}.`,
                entity: {
                    kind: 'seller-order',
                    id: sellerOrder.id
                }
            });

            res.json({
                message: 'Order status updated successfully.',
                order: serializeOrderForSeller(sellerOrder)
            });
        })
        .catch(next);
};