import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  createFeeOrder,
  createProductOrder,
  downloadFulfillment,
  downloadReceipt,
  getStoreCatalog,
  testCompletePayment,
  verifyPayment,
} from '../controllers/paymentController.js';
import { authenticate, optionalAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { perMinute } from '../middleware/rateLimits.js';

const router = Router();

const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: 'Too many payment requests, please try again shortly.' },
});

router.get('/catalog', asyncHandler(getStoreCatalog));
router.post('/fee-order', paymentLimiter, authenticate, requireRole('student', 'admin'), asyncHandler(createFeeOrder));
router.post('/product-order', paymentLimiter, optionalAuth, asyncHandler(createProductOrder));
router.post('/verify', paymentLimiter, optionalAuth, asyncHandler(verifyPayment));
router.post('/test-complete', paymentLimiter, optionalAuth, asyncHandler(testCompletePayment));
const downloadLimiter = perMinute(30);
router.get('/receipt/:orderId', downloadLimiter, optionalAuth, asyncHandler(downloadReceipt));
router.get('/fulfillment/:orderId', downloadLimiter, optionalAuth, asyncHandler(downloadFulfillment));

export default router;
