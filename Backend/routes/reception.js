import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  checkInEntry,
  checkOutEntry,
  convertEnquiry,
  createCalendarEvent,
  createCourse,
  createFeeInstallment,
  createNotice,
  createTimetableSlot,
  createUser,
  createWalkInEnquiry,
  deleteCalendarEvent,
  deleteTimetableSlot,
  forceLogoutUser,
  getSummary,
  listCalendarEvents,
  listCourses,
  listEnquiries,
  listEntryLogs,
  listFees,
  listLoginLogs,
  listNotices,
  listScholarships,
  listTimetable,
  listUsers,
  recordOfflineFee,
  resetUserPassword,
  toggleUserActive,
  updateCalendarEvent,
  updateCourse,
  updateEnquiryStatus,
  updateScholarshipStatus,
  updateTimetableSlot,
  updateUser,
} from '../controllers/receptionController.js';
import { authenticate, requireRole, requireRecentAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

const deskLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: 'Too many desk requests, please slow down.' },
});

const sensitiveActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: 'Too many credential reset or session revocation attempts, please wait.' },
});

router.use(deskLimiter, authenticate, requireRole('admin', 'reception'));

router.get('/summary', getSummary);

// User & Portal Login Control
router.get('/users', listUsers);
router.post('/users', requireRecentAuth, asyncHandler(createUser));
router.patch('/users/:id', requireRecentAuth, updateUser);
router.patch('/users/:id/toggle-active', requireRecentAuth, toggleUserActive);
router.post('/users/:id/reset-password', requireRecentAuth, sensitiveActionLimiter, asyncHandler(resetUserPassword));
router.post('/users/:id/force-logout', requireRecentAuth, sensitiveActionLimiter, forceLogoutUser);
router.get('/login-logs', listLoginLogs);

// Gate / Campus Entry Logs
router.get('/entry-logs', listEntryLogs);
router.post('/entry-logs/check-in', checkInEntry);
router.patch('/entry-logs/:id/check-out', checkOutEntry);

// Enquiries & Scholarships
router.get('/enquiries', listEnquiries);
router.post('/enquiries', createWalkInEnquiry);
router.patch('/enquiries/:id', updateEnquiryStatus);
router.post('/enquiries/:id/convert', requireRecentAuth, asyncHandler(convertEnquiry));
router.get('/scholarships', listScholarships);
router.patch('/scholarships/:id', updateScholarshipStatus);

// Fees & Offline Counter Receipts
router.get('/fees', listFees);
router.post('/fees', requireRecentAuth, createFeeInstallment);
router.post('/fees/:id/record-offline', requireRecentAuth, asyncHandler(recordOfflineFee));

// Timetable, Calendar, Notices & Courses
router.get('/timetable', listTimetable);
router.post('/timetable', createTimetableSlot);
router.patch('/timetable/:id', updateTimetableSlot);
router.delete('/timetable/:id', deleteTimetableSlot);

router.get('/calendar', listCalendarEvents);
router.post('/calendar', createCalendarEvent);
router.patch('/calendar/:id', updateCalendarEvent);
router.delete('/calendar/:id', deleteCalendarEvent);

router.get('/notices', listNotices);
router.post('/notices', createNotice);

router.get('/courses', listCourses);
router.post('/courses', requireRole('admin'), createCourse);
router.patch('/courses/:id', requireRole('admin'), updateCourse);

export default router;
