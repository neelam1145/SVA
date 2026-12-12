import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { aiAssistantChat } from '../controllers/aiController.js';
import { optionalAuth } from '../middleware/auth.js';
import { perMinute } from '../middleware/rateLimits.js';
import {
  askConceptHelper,
  downloadPublicResource,
  getCourses,
  getPublicConfig,
  getPublicMaterials,
  getPublicNotices,
  registerScholarship,
  submitEnquiry,
  trackPublicEvent,
} from '../controllers/publicController.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

const formLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: 'Too many submissions, please try again later.' },
});

router.post('/enquiry', formLimiter, asyncHandler(submitEnquiry));
router.post('/scholarship', formLimiter, asyncHandler(registerScholarship));
router.get('/courses', getCourses);
router.get('/config', asyncHandler(getPublicConfig));
router.get('/notices', getPublicNotices);
router.get('/materials', getPublicMaterials);
router.get('/resources/:slug', perMinute(20), downloadPublicResource);
router.post('/concept-helper', formLimiter, askConceptHelper);
router.post('/ai-chat', optionalAuth, formLimiter, asyncHandler(aiAssistantChat));
router.post('/track', perMinute(60), trackPublicEvent);

export default router;
