const express = require('express');

const apiIsAuth = require('../../middleware/api-is-auth');
const hasRole = require('../../middleware/api-has-role');
const apiSellerApproved = require('../../middleware/api-seller-approved');
const sellerController = require('../../controllers/api/seller');
const productController = require('../../controllers/api/admin');

const router = express.Router();

router.get('/options', sellerController.getProfileOptions);

router.use(apiIsAuth, hasRole('seller'));

router.get('/profile', sellerController.getProfile);
router.put('/profile', sellerController.putProfile);

router.use(apiSellerApproved);

router.get('/orders', sellerController.getOrders);
router.patch('/orders/:orderId/status', sellerController.patchOrderStatus);
router.get('/products', productController.getProducts);
router.get('/stock-movements', productController.getStockMovements);
router.post('/products', productController.postProduct);
router.post('/products/stock-import', productController.postStockImport);
router.put('/products/:productId', productController.putProduct);
router.patch('/products/:productId/activation', productController.patchProductActivation);
router.patch('/products/:productId/stock', productController.patchProductStock);
router.delete('/products/:productId', productController.deleteProduct);

module.exports = router;