import { Router } from 'express';
import {
  getAttendanceSheet,
  getDoubts,
  getMarks,
  getOverview,
  getTimetable,
  listStudents,
  markAttendance,
  replyDoubt,
  uploadMarks,
  uploadMaterial,
} from '../controllers/facultyController.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { uploadStudyMaterial, verifyUploadedMagicBytes } from '../middleware/upload.js';

const router = Router();
router.use(authenticate, requireRole('faculty', 'admin'));

router.get('/overview', getOverview);
router.get('/students', listStudents);
router.get('/attendance', getAttendanceSheet);
router.post('/attendance', markAttendance);
router.get('/marks', getMarks);
router.post('/marks', uploadMarks);
router.get('/doubts', getDoubts);
router.post('/doubts/:id/reply', replyDoubt);
router.get('/timetable', getTimetable);
router.post('/materials', uploadStudyMaterial.single('file'), verifyUploadedMagicBytes, uploadMaterial);

export default router;
