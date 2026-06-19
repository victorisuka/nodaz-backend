const bcrypt = require('bcryptjs');
const Sequelize = require('sequelize');

const User = require('../../models/user');
const Cart = require('../../models/cart');
const SellerProfile = require('../../models/seller-profile');
const sequelize = require('../../util/database');
const { serializeUser } = require('../../util/api-serializers');
const { SellerLogoProcessingError, optimizeSellerLogo } = require('../../util/product-images');
const realtime = require('../../util/realtime');
const {
    getSellerProfileOptions
} = require('../../util/seller-profile-options');

const allowedRoles = ['buyer', 'seller'];
const RESPONSE_SENT = Symbol('response-sent');
const normalizeEmail = value => value ? value.trim().toLowerCase() : '';
const normalizeText = value => value ? value.trim() : '';
const countAdminUsers = () => User.count({ where: { role: 'admin' } });

const getInactiveAccountMessage = status => {
    if (status === 'blocked') {
        return 'This account has been blocked. Please contact support.';
    }

    if (status === 'suspended') {
        return 'This account has been suspended. Please contact support.';
    }

    return 'This account is not active.';
};

const getSellerApprovalLoginMessage = approvalStatus => {
    if (approvalStatus === 'approved') {
        return null;
    }

    if (approvalStatus === 'rejected') {
        return 'Your seller account was rejected. Please contact an administrator.';
    }

    if (approvalStatus === 'suspended') {
        return 'Your seller account has been suspended. Please contact an administrator.';
    }

    return 'Your seller account is pending admin approval.';
};

const buildSellerApprovalHistoryEntry = ({ status, note = '', actorRole = 'system', actorName = 'Marketplace', title, message, createdAt }) => ({
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    status,
    note,
    actorRole,
    actorName,
    title,
    message,
    createdAt: createdAt || new Date().toISOString()
});

const normalizeBuyerProfileInput = body => ({
    phoneNumber: normalizeText(body.buyerPhoneNumber),
    whatsappNumber: normalizeText(body.buyerWhatsappNumber)
});

const normalizeSellerProfileInput = body => ({
    storeName: normalizeText(body.storeName),
    legalName: normalizeText(body.legalName),
    legalForm: normalizeText(body.legalForm),
    rccm: normalizeText(body.rccm),
    nif: normalizeText(body.nif),
    identityDocumentName: normalizeText(body.identityDocumentName),
    identityDocumentNumber: normalizeText(body.identityDocumentNumber),
    physicalAddress: normalizeText(body.physicalAddress),
    phoneNumber: normalizeText(body.phoneNumber),
    professionalEmail: normalizeEmail(body.professionalEmail),
    productCategories: normalizeText(body.productCategories),
    deliveryTerms: normalizeText(body.deliveryTerms),
    deliveryTermsDetails: normalizeText(body.deliveryTermsDetails),
    returnPolicy: normalizeText(body.returnPolicy),
    acceptedPaymentMethods: normalizeText(body.acceptedPaymentMethods),
    logoUrl: normalizeText(body.logoUrl),
    description: normalizeText(body.description)
});

const validateSellerProfileInput = profile => {
    const requiredFieldMessages = [
        ['storeName', 'Store name is required for seller accounts.'],
        ['legalName', 'Legal name is required for seller accounts.'],
        ['legalForm', 'Legal form is required for seller accounts.'],
        ['rccm', 'RCCM is required for seller accounts.'],
        ['nif', 'NIF is required for seller accounts.'],
        ['identityDocumentName', 'Identity document name is required for seller accounts.'],
        ['identityDocumentNumber', 'Identity document number is required for seller accounts.'],
        ['physicalAddress', 'Physical address is required for seller accounts.'],
        ['phoneNumber', 'Phone number is required for seller accounts.'],
        ['professionalEmail', 'Professional email is required for seller accounts.'],
        ['productCategories', 'Product categories are required for seller accounts.'],
        ['deliveryTerms', 'Delivery terms are required for seller accounts.'],
        ['returnPolicy', 'Return policy is required for seller accounts.']
    ];

    const missingField = requiredFieldMessages.find(([field]) => !profile[field]);
    if (missingField) {
        return Promise.resolve(missingField[1]);
    }

    return getSellerProfileOptions()
        .then(({ legalForms, identityDocumentNames, productCategories, deliveryTerms }) => {
            if (!legalForms.includes(profile.legalForm)) {
                return 'Legal form is invalid for seller accounts.';
            }

            if (!identityDocumentNames.includes(profile.identityDocumentName)) {
                return 'Identity document name is invalid for seller accounts.';
            }

            if (!productCategories.includes(profile.productCategories)) {
                return 'Product category is invalid for seller accounts.';
            }

            if (!deliveryTerms.includes(profile.deliveryTerms)) {
                return 'Delivery terms are invalid for seller accounts.';
            }

            return null;
        });
};

const slugify = value => value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `seller-${Date.now()}`;

const handleSignupWriteError = (error, res, next) => {
    if (error instanceof SellerLogoProcessingError) {
        return res.status(422).json({
            message: error.message
        });
    }

    if (error instanceof Sequelize.UniqueConstraintError) {
        const duplicatedFields = Array.isArray(error.errors)
            ? error.errors.map(item => item.path).filter(Boolean)
            : [];

        if (duplicatedFields.includes('email')) {
            return res.status(409).json({
                message: 'An account with this email already exists.'
            });
        }

        if (duplicatedFields.includes('slug')) {
            return res.status(409).json({
                message: 'This store name is already in use.'
            });
        }

        return res.status(409).json({
            message: 'A record with the same unique value already exists.'
        });
    }

    if (error instanceof Sequelize.ValidationError) {
        return res.status(422).json({
            message: error.errors?.[0]?.message || 'Validation error.'
        });
    }

    return next(error);
};

exports.getSession = (req, res, next) => {
    if (!req.session.isLoggedIn || !req.user) {
        return res.json({
            isAuthenticated: false,
            user: null
        });
    }

    if (req.user.status && req.user.status !== 'active') {
        return req.session.destroy(() => {
            res.json({
                isAuthenticated: false,
                user: null
            });
        });
    }

    req.user.getSellerProfile()
        .then(profile => {
            req.user.sellerProfile = profile;

            res.json({
                isAuthenticated: true,
                user: serializeUser(req.user)
            });
        })
        .catch(next);
};

exports.getAdminBootstrapStatus = (req, res, next) => {
    countAdminUsers()
        .then(adminCount => {
            res.json({
                canBootstrap: adminCount === 0,
                hasAdmin: adminCount > 0
            });
        })
        .catch(next);
};

exports.postAdminBootstrap = (req, res, next) => {
    const name = normalizeText(req.body.name);
    const email = normalizeEmail(req.body.email);
    const password = normalizeText(req.body.password);
    const confirmPassword = normalizeText(req.body.confirmPassword);

    if (!name || !email || !password || !confirmPassword) {
        return res.status(422).json({
            message: 'All fields are required.'
        });
    }

    if (password !== confirmPassword) {
        return res.status(422).json({
            message: 'Passwords do not match.'
        });
    }

    countAdminUsers()
        .then(adminCount => {
            if (adminCount > 0) {
                return res.status(409).json({
                    message: 'An admin account already exists.'
                });
            }

            return User.findOne({ where: { email } })
                .then(existingUser => {
                    if (existingUser) {
                        return res.status(409).json({
                            message: 'An account with this email already exists.'
                        });
                    }

                    return bcrypt.hash(password, 12)
                        .then(hashedPassword => sequelize.transaction(async transaction => {
                            const createdUser = await User.create({
                                name,
                                email,
                                password: hashedPassword,
                                role: 'admin',
                                status: 'active'
                            }, { transaction });

                            await Cart.create({ userId: createdUser.id }, { transaction });

                            return createdUser;
                        }))
                        .then(createdUser => {
                            req.session.isLoggedIn = true;
                            req.session.user = {
                                id: createdUser.id,
                                name: createdUser.name,
                                email: createdUser.email,
                                role: createdUser.role
                            };

                            req.session.save(err => {
                                if (err) {
                                    return next(err);
                                }

                                res.status(201).json({
                                    message: 'Admin account created successfully.',
                                    user: serializeUser(createdUser)
                                });
                            });
                        });
                });
        })
        .catch(next);
};

exports.postSignup = (req, res, next) => {
    const name = normalizeText(req.body.name);
    const email = normalizeEmail(req.body.email);
    const password = normalizeText(req.body.password);
    const confirmPassword = normalizeText(req.body.confirmPassword);
    const role = req.body.role && allowedRoles.includes(req.body.role.trim()) ? req.body.role.trim() : 'buyer';
    const buyerProfileInput = normalizeBuyerProfileInput(req.body);
    const sellerProfileInput = normalizeSellerProfileInput(req.body);

    if (!name || !email || !password) {
        return res.status(422).json({
            message: 'All fields are required.'
        });
    }

    if (password !== confirmPassword) {
        return res.status(422).json({
            message: 'Passwords do not match.'
        });
    }

    if (role === 'buyer' && !buyerProfileInput.phoneNumber) {
        return res.status(422).json({
            message: 'Phone number is required for buyer accounts.'
        });
    }

    const sellerValidationPromise = role === 'seller'
        ? validateSellerProfileInput(sellerProfileInput)
        : Promise.resolve(null);

    sellerValidationPromise
        .then(sellerValidationMessage => {
            if (sellerValidationMessage) {
                res.status(422).json({
                    message: sellerValidationMessage
                });

                return RESPONSE_SENT;
            }

            return Promise.all([
                User.findOne({ where: { email: email } }),
                bcrypt.hash(password, 12),
                sellerProfileInput.logoUrl ? optimizeSellerLogo(sellerProfileInput.logoUrl) : Promise.resolve('')
            ]);
        })
        .then(result => {
            if (!result || result === RESPONSE_SENT) {
                return result;
            }

            const [existingUser, hashedPassword, optimizedLogoUrl] = result;

            if (existingUser) {
                res.status(409).json({
                    message: 'An account with this email already exists.'
                });

                return RESPONSE_SENT;
            }

            return sequelize.transaction((transaction) => {
                return User.create({
                    name: name,
                    email: email,
                    phoneNumber: role === 'buyer' ? buyerProfileInput.phoneNumber : '',
                    whatsappNumber: role === 'buyer' ? buyerProfileInput.whatsappNumber : '',
                    password: hashedPassword,
                    role: role,
                    status: 'active'
                }, { transaction })
                    .then((createdUser) => {
                        const sellerProfilePromise = role === 'seller'
                            ? SellerProfile.create({
                                ...sellerProfileInput,
                                logoUrl: optimizedLogoUrl,
                                slug: slugify(sellerProfileInput.storeName),
                                approvalStatus: 'pending',
                                approvalHistory: JSON.stringify([
                                    buildSellerApprovalHistoryEntry({
                                        status: 'pending',
                                        actorRole: 'system',
                                        actorName: 'Marketplace',
                                        title: 'Demande vendeur envoyee',
                                        message: 'La demande vendeur a ete enregistree et attend une validation admin.'
                                    })
                                ]),
                                userId: createdUser.id
                            }, { transaction })
                            : Promise.resolve(null);

                        return Promise.all([
                            Promise.resolve(createdUser),
                            Cart.create({ userId: createdUser.id }, { transaction }),
                            sellerProfilePromise
                        ]);
                    });
            });
        })
        .then(result => {
            if (!result || result === RESPONSE_SENT) {
                return null;
            }

            const [createdUser, , sellerProfile] = result;

            createdUser.sellerProfile = sellerProfile;

            req.session.isLoggedIn = true;
            req.session.user = {
                id: createdUser.id,
                name: createdUser.name,
                email: createdUser.email,
                role: createdUser.role
            };

            req.session.save(err => {
                if (err) {
                    return next(err);
                }

                if (role === 'seller' && sellerProfile) {
                    realtime.broadcast({
                        type: 'seller.approval.requested',
                        level: 'info',
                        title: 'Nouvelle demande vendeur',
                        message: `${sellerProfile.storeName || createdUser.name} attend une validation admin.`,
                        entity: {
                            kind: 'seller-profile',
                            id: sellerProfile.id
                        },
                        visibleToRoles: ['admin'],
                        meta: {
                            userId: createdUser.id,
                            sellerProfileId: sellerProfile.id,
                            storeName: sellerProfile.storeName || '',
                            approvalStatus: sellerProfile.approvalStatus
                        }
                    });
                }

                res.status(201).json({
                    message: role === 'seller'
                        ? 'Seller account created successfully. It is now pending admin approval.'
                        : 'Account created successfully.',
                    user: serializeUser(createdUser)
                });
            });
        })
        .catch(error => handleSignupWriteError(error, res, next));
};

exports.postLogin = (req, res, next) => {
    const email = normalizeEmail(req.body.email);
    const password = normalizeText(req.body.password);

    User.findOne({ where: { email: email }, include: ['sellerProfile'] })
        .then(user => {
            if (!user) {
                return res.status(401).json({
                    message: 'Invalid email or password.'
                });
            }

            return bcrypt.compare(password, user.password)
                .then(doMatch => {
                    if (!doMatch) {
                        return res.status(401).json({
                            message: 'Invalid email or password.'
                        });
                    }

                    if (user.status && user.status !== 'active') {
                        return res.status(403).json({
                            message: getInactiveAccountMessage(user.status)
                        });
                    }

                    if (user.role === 'seller' && user.sellerProfile) {
                        const sellerApprovalMessage = getSellerApprovalLoginMessage(user.sellerProfile.approvalStatus);

                        if (sellerApprovalMessage) {
                            return res.status(403).json({
                                message: sellerApprovalMessage
                            });
                        }
                    }

                    req.session.isLoggedIn = true;
                    req.session.user = {
                        id: user.id,
                        name: user.name,
                        email: user.email,
                        role: user.role
                    };

                    req.session.save(err => {
                        if (err) {
                            return next(err);
                        }

                        res.json({
                            message: 'Login successful.',
                            user: serializeUser(user)
                        });
                    });
                });
        })
        .catch(next);
};

exports.postLogout = (req, res, next) => {
    req.session.destroy(err => {
        if (err) {
            return next(err);
        }

        res.json({
            message: 'Logout successful.'
        });
    });
};