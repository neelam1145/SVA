import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { closeDb, getDb } from '../config/db.js';
import { assertStrongBootstrapPassword, isDeployedEnv } from '../config/env.js';
import { UserModel } from '../models/User.js';
import { CourseModel } from '../models/Course.js';
import { AttendanceModel } from '../models/Attendance.js';
import { TestReportModel } from '../models/TestReport.js';
import { StudyMaterialModel } from '../models/StudyMaterial.js';
import { DoubtModel } from '../models/Doubt.js';
import { NoticeModel } from '../models/Notice.js';
import { FeeModel } from '../models/Fee.js';
import { ScheduleModel } from '../models/Schedule.js';

export function ensureSeeded() {
  const db = getDb();
  const existing = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (Number(existing?.count || 0) > 0) {
    return false;
  }

  if (isDeployedEnv()) {
    const adminPassRaw = process.env.BOOTSTRAP_ADMIN_PASS || process.env.SEED_ADMIN_PASS;
    if (!adminPassRaw) {
      if (process.env.SEED_ALLOW_EMPTY_PROD === 'true') {
        return false;
      }
      throw new Error(
        'FATAL: Refusing to seed predictable demo accounts in production. Set BOOTSTRAP_ADMIN_PASS (>= 16 chars) for initial admin provisioning, or ensure users already exist.'
      );
    }
    assertStrongBootstrapPassword(adminPassRaw, 'BOOTSTRAP_ADMIN_PASS');

    const admin = UserModel.create({
      regNo: String(process.env.BOOTSTRAP_ADMIN_REG || 'ADM001').trim(),
      name: String(process.env.BOOTSTRAP_ADMIN_NAME || 'Academy Administrator').trim(),
      email: String(process.env.BOOTSTRAP_ADMIN_EMAIL || 'support@sciencevisionacademy.com').trim(),
      phone: String(process.env.BOOTSTRAP_ADMIN_PHONE || '9669608490').trim(),
      passwordHash: bcrypt.hashSync(adminPassRaw, 10),
      role: 'admin',
      subject: 'Administration',
      qualification: 'Director',
    });

    // Seed non-sensitive initial courses & upcoming schedule without any demo students/faculty
    const courses = [
      {
        slug: 'class-6-10-foundation',
        title: 'Foundation (Class 6-10)',
        category: 'school',
        batchTiming: 'Morning 7:00 AM - 10:00 AM / Evening 3:30 PM - 6:00 PM',
        feeAmount: 24000,
        duration: '12 Months',
        description: 'Strong conceptual foundation in Science & Mathematics for NCERT/CG Board students.',
        syllabus: ['Physics Basics', 'Chemical Reactions', 'Algebra & Geometry', 'Life Sciences'],
      },
      {
        slug: 'class-12-science-pcm',
        title: '12th Science (PCM)',
        category: 'school',
        batchTiming: 'Morning 7:00 AM - 10:00 AM',
        feeAmount: 60000,
        duration: '12 Months',
        description: 'Board + Competitive preparation for Physics, Chemistry, and Mathematics.',
        syllabus: ['Electrostatics & Current', 'Magnetism & Optics', 'Electrochemistry & Kinetics', 'Calculus & Vectors'],
      },
      {
        slug: 'cuet-ug',
        title: 'CUET (UG) Special Batch',
        category: 'competitive',
        batchTiming: 'Evening 4:00 PM - 7:30 PM',
        feeAmount: 32000,
        duration: '6 Months',
        description: 'Targeted domain + general test + mock test series for central universities.',
        syllabus: ['Domain Physics/Chem/Math/Bio', 'General Aptitude', 'Speed Mock Tests'],
      },
      {
        slug: 'pre-nursing-pat-pet',
        title: 'Pre-Nursing / PAT / PET / PPT / PPHT',
        category: 'competitive',
        batchTiming: 'Evening 3:00 PM - 7:00 PM',
        feeAmount: 36000,
        duration: '8 Months',
        description: 'Focused entrance test preparation for CG Vyapam state technical & nursing exams.',
        syllabus: ['Previous 10 Years Papers', 'OMR Practice', 'Weekly Rank Tests'],
      },
    ];
    for (const c of courses) {
      CourseModel.create(c);
    }
    NoticeModel.create({
      title: 'Admissions Open for Academic Session 2026–27',
      body: 'Morning & Evening offline batches open at Gandhinagar, Ambikapur. Contact 9669608490 for demo class.',
      category: 'batch',
      priority: 'important',
      targetRole: 'all',
      publishedBy: admin.id,
    });
    ScheduleModel.addCalendarEvent({
      title: 'Scholarship & Merit Screening',
      eventDate: '2027-01-10',
      eventType: 'scholarship',
      description: 'Up to 50% fee waiver for 2027-28 batches',
    });
    return true;
  }

  const studentPass = bcrypt.hashSync(process.env.SEED_STUDENT_PASS || 'sva@2026', 10);
  const facultyPass = bcrypt.hashSync(process.env.SEED_FACULTY_PASS || 'faculty@2026', 10);
  const receptionPass = bcrypt.hashSync(process.env.SEED_RECEPTION_PASS || 'reception@2026', 10);
  const adminPass = bcrypt.hashSync(process.env.SEED_ADMIN_PASS || 'admin@2026', 10);

  const admin = UserModel.create({
    regNo: 'ADM001',
    name: 'Mr. Ravindra Kumar Sahu (Director)',
    email: 'support@sciencevisionacademy.com',
    phone: '9669608490',
    passwordHash: adminPass,
    role: 'admin',
    subject: 'Chemistry & Administration',
    qualification: 'M.Sc (Chemistry)',
  });

  const faculty1 = UserModel.create({
    regNo: 'FAC001',
    name: 'Mr. Bhupesh Kumar Sahu',
    email: 'bhupesh@sciencevisionacademy.com',
    phone: '9165425161',
    passwordHash: facultyPass,
    role: 'faculty',
    subject: 'Mathematics & Physics',
    qualification: 'B.Tech & M.Sc (Mathematics)',
    batch: '12th Science (PCM)',
  });

  const faculty2 = UserModel.create({
    regNo: 'FAC002',
    name: 'Ms. Priya Singh Rajput',
    email: 'priya@sciencevisionacademy.com',
    phone: '9399248499',
    passwordHash: facultyPass,
    role: 'faculty',
    subject: 'Biology',
    qualification: 'M.Sc (Zoology)',
    batch: '12th Science (PCB)',
  });

  const student1 = UserModel.create({
    regNo: 'SVA2026001',
    name: 'Rahul Sharma',
    email: 'rahul.sharma@student.sva.in',
    phone: '9876543210',
    passwordHash: studentPass,
    role: 'student',
    batch: '12th Science (PCM)',
  });

  const student2 = UserModel.create({
    regNo: 'SVA2026002',
    name: 'Ananya Gupta',
    email: 'ananya.gupta@student.sva.in',
    phone: '9876543211',
    passwordHash: studentPass,
    role: 'student',
    batch: '12th Science (PCM)',
  });

  const student3 = UserModel.create({
    regNo: 'SVA2026003',
    name: 'Aman Verma',
    email: 'aman.verma@student.sva.in',
    phone: '9876543212',
    passwordHash: studentPass,
    role: 'student',
    batch: '11th Science (PCM)',
  });

  UserModel.create({
    regNo: 'REC001',
    name: 'Ms. Neha Tiwari (Front Desk)',
    email: 'reception@sciencevisionacademy.com',
    phone: '9669608491',
    passwordHash: receptionPass,
    role: 'reception',
    subject: 'Front Desk & Admissions',
    qualification: 'Reception Coordinator',
  });

  // Courses
  const courses = [
    {
      slug: 'class-6-10-foundation',
      title: 'Foundation (Class 6-10)',
      category: 'school',
      batchTiming: 'Morning 7:00 AM - 10:00 AM / Evening 3:30 PM - 6:00 PM',
      feeAmount: 24000,
      duration: '12 Months',
      description: 'Strong conceptual foundation in Science & Mathematics for NCERT/CG Board students.',
      syllabus: ['Physics Basics', 'Chemical Reactions', 'Algebra & Geometry', 'Life Sciences'],
    },
    {
      slug: 'class-12-science-pcm',
      title: '12th Science (PCM)',
      category: 'school',
      batchTiming: 'Morning 7:00 AM - 10:00 AM',
      feeAmount: 60000,
      duration: '12 Months',
      description: 'Board + Competitive preparation for Physics, Chemistry, and Mathematics.',
      syllabus: ['Electrostatics & Current', 'Magnetism & Optics', 'Electrochemistry & Kinetics', 'Calculus & Vectors'],
    },
    {
      slug: 'cuet-ug',
      title: 'CUET (UG) Special Batch',
      category: 'competitive',
      batchTiming: 'Evening 4:00 PM - 7:30 PM',
      feeAmount: 32000,
      duration: '6 Months',
      description: 'Targeted domain + general test + mock test series for central universities.',
      syllabus: ['Domain Physics/Chem/Math/Bio', 'General Aptitude', 'Speed Mock Tests'],
    },
    {
      slug: 'pre-nursing-pat-pet',
      title: 'Pre-Nursing / PAT / PET / PPT / PPHT',
      category: 'competitive',
      batchTiming: 'Evening 3:00 PM - 7:00 PM',
      feeAmount: 36000,
      duration: '8 Months',
      description: 'Focused entrance test preparation for CG Vyapam state technical & nursing exams.',
      syllabus: ['Previous 10 Years Papers', 'OMR Practice', 'Weekly Rank Tests'],
    },
  ];
  for (const c of courses) {
    CourseModel.create(c);
  }

  // Attendance
  AttendanceModel.upsertMany(
    [
      { studentId: student1.id, batch: '12th Science (PCM)', subject: 'Physics', date: '2026-12-01', status: 'present' },
      { studentId: student1.id, batch: '12th Science (PCM)', subject: 'Chemistry', date: '2026-12-02', status: 'present' },
      { studentId: student1.id, batch: '12th Science (PCM)', subject: 'Mathematics', date: '2026-12-03', status: 'present' },
      { studentId: student1.id, batch: '12th Science (PCM)', subject: 'Physics', date: '2026-12-04', status: 'absent', remarks: 'Medical leave' },
      { studentId: student1.id, batch: '12th Science (PCM)', subject: 'Physics', date: '2026-12-05', status: 'present' },
      { studentId: student2.id, batch: '12th Science (PCM)', subject: 'Physics', date: '2026-12-05', status: 'present' },
      { studentId: student3.id, batch: '11th Science (PCM)', subject: 'Physics', date: '2026-12-05', status: 'present' },
    ],
    faculty1.id
  );

  // Test Reports
  TestReportModel.createMany(
    [
      {
        studentId: student1.id,
        title: 'Unit Test 1: Electrostatics',
        subject: 'Physics',
        batch: '12th Science (PCM)',
        testDate: '2026-11-15',
        maxMarks: 100,
        obtainedMarks: 91,
        rank: 2,
        remarks: 'Strong numerical accuracy',
      },
      {
        studentId: student1.id,
        title: 'Unit Test 2: Solutions & Electrochemistry',
        subject: 'Chemistry',
        batch: '12th Science (PCM)',
        testDate: '2026-11-24',
        maxMarks: 100,
        obtainedMarks: 86,
        rank: 3,
        remarks: 'Revise Nernst equation derivations',
      },
      {
        studentId: student1.id,
        title: 'Full Syllabus Mock: Calculus',
        subject: 'Mathematics',
        batch: '12th Science (PCM)',
        testDate: '2026-12-01',
        maxMarks: 100,
        obtainedMarks: 95,
        rank: 1,
        remarks: 'Top score in batch',
      },
      {
        studentId: student2.id,
        title: 'Unit Test 1: Electrostatics',
        subject: 'Physics',
        batch: '12th Science (PCM)',
        testDate: '2026-11-15',
        maxMarks: 100,
        obtainedMarks: 88,
        rank: 3,
      },
    ],
    faculty1.id
  );

  // Study Materials
  StudyMaterialModel.create({
    title: 'Electrostatics & Capacitance Complete Notes',
    subject: 'Physics',
    batch: '12th Science (PCM)',
    type: 'pdf',
    description: 'Board + CUET derivations and solved numericals',
    fileUrl: '/api/public/resources/physics-notes.pdf',
    isPublic: 1,
    uploadedBy: faculty1.id,
  });
  StudyMaterialModel.create({
    title: 'PCM Quick Revision Formula Sheet',
    subject: 'Mathematics',
    batch: 'all',
    type: 'formula',
    description: 'High-yield formulas for Physics, Chemistry & Maths',
    fileUrl: '/api/public/resources/formula-sheet.pdf',
    isPublic: 1,
    uploadedBy: faculty1.id,
  });
  StudyMaterialModel.create({
    title: 'Previous Year Board & Entrance Question Bank',
    subject: 'Chemistry',
    batch: '12th Science (PCM)',
    type: 'practice',
    description: 'Chapter-wise practice problems with answer keys',
    fileUrl: '/api/public/resources/question-papers.pdf',
    isPublic: 1,
    uploadedBy: admin.id,
  });

  // Doubts
  const doubt1 = DoubtModel.create({
    studentId: student1.id,
    subject: 'Physics',
    topic: "Gauss's Law Applications",
    question: 'Why does electric field inside a uniformly charged spherical shell equal zero?',
  });
  DoubtModel.reply(doubt1.id, {
    reply: 'By Gauss Law, a concentric Gaussian sphere inside the shell encloses zero net charge (q_in = 0), so by symmetry E * 4*pi*r^2 = 0, hence E = 0.',
    facultyId: faculty1.id,
    status: 'replied',
  });
  DoubtModel.create({
    studentId: student1.id,
    subject: 'Chemistry',
    topic: 'Electrochemistry',
    question: 'How does molar conductivity change with dilution for weak electrolytes?',
  });

  // Notices
  NoticeModel.create({
    title: 'Pre-Board Revision Test Series Schedule',
    body: 'Weekly full-syllabus tests for Class 10 and 12 begin every Sunday at 8:00 AM. Reporting time is 7:45 AM.',
    category: 'exam',
    priority: 'important',
    targetRole: 'all',
    publishedBy: admin.id,
  });
  NoticeModel.create({
    title: '4th Installment Fee Reminder',
    body: 'Students are requested to clear pending fee installments before the due date via the Fee Payment portal.',
    category: 'fee',
    priority: 'normal',
    targetRole: 'student',
    publishedBy: admin.id,
  });
  NoticeModel.create({
    title: 'CUET & CG Vyapam Special Doubt Clinic',
    body: 'Extra doubt-clearing session every Saturday 4:00 PM - 6:00 PM in Room 102.',
    category: 'batch',
    priority: 'normal',
    targetRole: 'all',
    publishedBy: faculty1.id,
  });

  // Fees for student1
  FeeModel.createInstallment({
    studentId: student1.id,
    installmentNo: 1,
    label: '1st Installment (Admission & Tuition)',
    amountInr: 15000,
    dueDate: '2026-04-15',
    status: 'paid',
    paidAt: '2026-04-12',
    receiptNo: 'SVA-RCP-00101',
  });
  FeeModel.createInstallment({
    studentId: student1.id,
    installmentNo: 2,
    label: '2nd Installment',
    amountInr: 15000,
    dueDate: '2026-07-15',
    status: 'paid',
    paidAt: '2026-07-10',
    receiptNo: 'SVA-RCP-00214',
  });
  FeeModel.createInstallment({
    studentId: student1.id,
    installmentNo: 3,
    label: '3rd Installment',
    amountInr: 15000,
    dueDate: '2026-10-15',
    status: 'paid',
    paidAt: '2026-10-14',
    receiptNo: 'SVA-RCP-00389',
  });
  FeeModel.createInstallment({
    studentId: student1.id,
    installmentNo: 4,
    label: '4th Installment (Final Term)',
    amountInr: 15000,
    dueDate: '2026-12-31',
    status: 'pending',
  });

  // Timetable
  const slots = [
    ['12th Science (PCM)', 'Monday', '07:00 AM', '08:00 AM', 'Physics', faculty1.id, faculty1.name, 'Room 101'],
    ['12th Science (PCM)', 'Monday', '08:00 AM', '09:00 AM', 'Chemistry', admin.id, 'Mr. Ravindra Kumar Sahu', 'Room 101'],
    ['12th Science (PCM)', 'Monday', '09:00 AM', '10:00 AM', 'Mathematics', faculty1.id, faculty1.name, 'Room 101'],
    ['12th Science (PCM)', 'Tuesday', '07:00 AM', '08:00 AM', 'Mathematics', faculty1.id, faculty1.name, 'Room 101'],
    ['12th Science (PCM)', 'Tuesday', '08:00 AM', '09:00 AM', 'Physics', faculty1.id, faculty1.name, 'Room 101'],
    ['12th Science (PCM)', 'Wednesday', '07:00 AM', '08:00 AM', 'Chemistry', admin.id, 'Mr. Ravindra Kumar Sahu', 'Lab 1'],
    ['12th Science (PCM)', 'Thursday', '07:00 AM', '08:00 AM', 'Physics', faculty1.id, faculty1.name, 'Room 101'],
    ['12th Science (PCM)', 'Friday', '08:00 AM', '09:00 AM', 'Mathematics', faculty1.id, faculty1.name, 'Room 101'],
    ['12th Science (PCM)', 'Saturday', '08:00 AM', '10:00 AM', 'Weekly Test & Doubt Clinic', faculty1.id, faculty1.name, 'Hall A'],
  ];
  for (const [batch, dayOfWeek, startTime, endTime, subject, facultyId, facultyName, room] of slots) {
    ScheduleModel.addTimetableSlot({ batch, dayOfWeek, startTime, endTime, subject, facultyId, facultyName, room });
  }

  // Calendar events
  ScheduleModel.addCalendarEvent({
    title: 'Physics Full Mock Test',
    eventDate: '2026-12-13',
    eventType: 'exam',
    description: 'Unit 1 to 6 combined board + CUET pattern test',
  });
  ScheduleModel.addCalendarEvent({
    title: 'Parent-Teacher Progress Meet',
    eventDate: '2026-12-20',
    eventType: 'batch',
    description: '10:00 AM - 1:00 PM at Gandhinagar Campus',
  });
  ScheduleModel.addCalendarEvent({
    title: 'Scholarship & Merit Screening',
    eventDate: '2027-01-10',
    eventType: 'scholarship',
    description: 'Up to 50% fee waiver for 2027-28 batches',
  });

  return true;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
  try {
    const created = ensureSeeded();
    console.log(created ? 'Database seeded successfully.' : 'Database already contains data.');
  } finally {
    closeDb();
  }
}
