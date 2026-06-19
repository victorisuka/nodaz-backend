module.exports = (req, res, next) => {
    req.user.getSellerProfile()
        .then(profile => {
            if (!profile) {
                return res.status(403).json({
                    message: 'Your seller profile is not available yet.'
                });
            }

            req.user.sellerProfile = profile;

            if (profile.approvalStatus !== 'approved') {
                return res.status(403).json({
                    message: 'Your seller account is pending admin approval.'
                });
            }

            next();
        })
        .catch(next);
};