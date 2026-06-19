const express = require('express');

const apiIsAuth = require('../../middleware/api-is-auth');
const shopController = require('../../controllers/api/shop');

const router = express.Router();

router.get('/categories', shopController.getCategories);
router.get('/banners', shopController.getBanners);
router.get('/products', shopController.getProducts);
router.get('/products/:productId', shopController.getProduct);
router.post('/products/:productId/reviews', apiIsAuth, shopController.postProductReview);
router.post('/seller-profiles/:sellerProfileId/reviews', apiIsAuth, shopController.postSellerReview);
router.get('/cart', apiIsAuth, shopController.getCart);
router.post('/cart', apiIsAuth, shopController.postCart);
router.delete('/cart/items/:productId', apiIsAuth, shopController.deleteCartItem);
router.post('/orders', apiIsAuth, shopController.postOrder);
router.get('/orders', apiIsAuth, shopController.getOrders);
router.post('/orders/:orderId/cancel', apiIsAuth, shopController.cancelOrder);
router.post('/orders/:orderId/confirm-delivery', apiIsAuth, shopController.confirmOrderDelivery);
router.post('/orders/:orderId/return-request', apiIsAuth, shopController.requestOrderReturn);

module.exports = router;