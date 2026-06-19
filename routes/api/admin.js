const express = require('express');

const apiIsAuth = require('../../middleware/api-is-auth');
const hasRole = require('../../middleware/api-has-role');
const adminController = require('../../controllers/api/admin');

const router = express.Router();

router.use(apiIsAuth, hasRole('admin'));

router.get('/overview', adminController.getOverview);
router.get('/orders', adminController.getOrders);
router.post('/admins', adminController.createAdminUser);
router.get('/products', adminController.getProducts);
router.get('/products/:productId', adminController.getProduct);
router.get('/users', adminController.getUsers);
router.get('/users/:userId', adminController.getUser);
router.get('/banners', adminController.getBanners);
router.post('/banners', adminController.postBanner);
router.get('/categories', adminController.getCategories);
router.post('/categories', hasRole('admin'), adminController.postCategory);
router.get('/stock-movements', adminController.getStockMovements);
router.post('/products/stock-import', adminController.postStockImport);
router.put('/products/:productId', adminController.putProduct);
router.patch('/products/:productId/moderation', adminController.patchProductModeration);
router.patch('/products/:productId/activation', adminController.patchProductActivation);
router.patch('/products/:productId/stock', adminController.patchProductStock);
router.patch('/users/:userId', adminController.patchUser);
router.patch('/admins/:userId/password', adminController.updateAdminUserPassword);
router.patch('/banners/:bannerId', adminController.patchBanner);
router.patch('/categories/:categoryId', hasRole('admin'), adminController.patchCategory);
router.delete('/products/:productId', adminController.deleteProduct);
router.delete('/banners/:bannerId', adminController.deleteBanner);
router.delete('/categories/:categoryId', hasRole('admin'), adminController.deleteCategory);

module.exports = router;