import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { changePassword, forgotPassword, reauthenticate, revokeSession, verifyMfa, login, logout, me, resetPassword, session } from '../controllers/authController.js';
import { authenticate, optionalAuth, listSessions } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: 'Too many authentication attempts, please try again later.' },
});

router.post('/mfa', authLimiter, verifyMfa);
router.post('/reauthenticate', authLimiter, authenticate, asyncHandler(reauthenticate));
router.get('/sessions', authenticate, listSessions);
router.delete('/sessions/:id', authenticate, revokeSession);
router.post('/login', authLimiter, asyncHandler(login));
router.post('/logout', optionalAuth, logout);
router.get('/me', authenticate, me);
router.get('/session', optionalAuth, session);
router.post('/change-password', authLimiter, authenticate, asyncHandler(changePassword));
router.post('/forgot-password', authLimiter, asyncHandler(forgotPassword));
router.post('/reset-password', authLimiter, asyncHandler(resetPassword));

export default router;
