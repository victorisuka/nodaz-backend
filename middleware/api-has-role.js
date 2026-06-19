module.exports = (...allowedRoles) => (req, res, next) => {
    if (!req.session.isLoggedIn || !req.user) {
        return res.status(401).json({
            message: 'Authentication required.'
        });
    }

    if (!allowedRoles.includes(req.user.role)) {
        return res.status(403).json({
            message: 'You do not have access to this resource.'
        });
    }

    next();
};