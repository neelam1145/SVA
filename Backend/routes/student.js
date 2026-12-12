import { Router } from 'express';
import {
  askDoubt,
  downloadStudyMaterial,
  getAttendance,
  getCalendar,
  getDoubts,
  getFees,
  getNotices,
  getOverview,
  getStudyMaterial,
  getSyllabus,
  getTestReports,
  getTimetable,
  updateAvatar,
} from '../controllers/studentController.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { uploadProfilePic, verifyUploadedMagicBytes } from '../middleware/upload.js';

const router = Router();
router.use(authenticate);

router.get('/study-material/:id/download', requireRole('student', 'faculty', 'admin'), downloadStudyMaterial);

router.use(requireRole('student', 'admin'));

router.get('/overview', getOverview);
router.get('/attendance', getAttendance);
router.get('/timetable', getTimetable);
router.get('/calendar', getCalendar);
router.get('/test-reports', getTestReports);
router.get('/study-material', getStudyMaterial);
router.get('/syllabus', getSyllabus);
router.get('/doubts', getDoubts);
router.post('/doubts', askDoubt);
router.get('/notices', getNotices);
router.get('/fees', getFees);
router.post('/avatar', uploadProfilePic.single('avatar'), verifyUploadedMagicBytes, updateAvatar);

export default router;
