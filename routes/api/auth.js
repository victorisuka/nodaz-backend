const express = require('express');

const authController = require('../../controllers/api/auth');

const router = express.Router();

router.get('/session', authController.getSession);
router.get('/admin-bootstrap-status', authController.getAdminBootstrapStatus);
router.post('/admin-bootstrap', authController.postAdminBootstrap);
router.post('/signup', authController.postSignup);
router.post('/login', authController.postLogin);
router.post('/logout', authController.postLogout);

module.exports = router;