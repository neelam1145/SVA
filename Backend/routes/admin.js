import { Router } from 'express';
import {
  createCourse,
  createFeeInstallment,
  createNotice,
  createUser,
  downloadBackupSnapshot,
  getOperationalReadiness,
  listEnquiries,
  listScholarships,
  listUsers,
  pruneLogsMaintenance,
  toggleUserActive,
  updateEnquiryStatus,
  updateScholarshipStatus,
} from '../controllers/adminController.js';
import { authenticate, optionalAuth, requireRole, requireRecentAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

// Off-site backup pull supports either admin cookie session or X-Backup-Token
router.get('/backup/download', optionalAuth, requireRecentAuth, downloadBackupSnapshot);

router.use(authenticate, requireRole('admin'));

router.get('/readiness', getOperationalReadiness);
router.post('/maintenance/prune-logs', requireRecentAuth, pruneLogsMaintenance);

router.get('/users', listUsers);
router.post('/users', requireRecentAuth, asyncHandler(createUser));
router.patch('/users/:id/toggle-active', requireRecentAuth, toggleUserActive);
router.post('/notices', createNotice);
router.post('/courses', createCourse);
router.post('/fees', requireRecentAuth, createFeeInstallment);
router.get('/enquiries', listEnquiries);
router.patch('/enquiries/:id', updateEnquiryStatus);
router.get('/scholarships', listScholarships);
router.patch('/scholarships/:id', updateScholarshipStatus);

export default router;
