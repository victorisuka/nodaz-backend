module.exports = (req, res, next) => {
    if (!req.session.isLoggedIn || !req.user) {
        return res.status(401).json({
            message: 'Authentication required.'
        });
    }

    if (req.user.status && req.user.status !== 'active') {
        req.session.destroy(() => {
            res.status(403).json({
                message: 'This account is not active.'
            });
        });

        return;
    }

    next();
};