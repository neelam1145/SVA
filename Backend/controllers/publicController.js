import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { getDb } from '../config/db.js';
import { getAcademicYear } from '../config/env.js';
import { CourseModel } from '../models/Course.js';
import { EnquiryModel } from '../models/Enquiry.js';
import { NoticeModel } from '../models/Notice.js';
import { getScholarshipStatus, ScholarshipModel } from '../models/Scholarship.js';
import { StudyMaterialModel } from '../models/StudyMaterial.js';
import { sendMail } from '../utils/mailer.js';
import { listStoreProducts } from '../utils/productCatalog.js';

const enquirySchema = z.object({
  firstName: z.string().trim().min(2, 'First name is required'),
  lastName: z.string().trim().optional().default(''),
  email: z.string().trim().email('Valid email is required'),
  phone: z.string().trim().regex(/^[0-9]{10}$/, 'Phone number must be 10 digits'),
  course: z.string().trim().min(2, 'Please select a course'),
  message: z.string().trim().min(5, 'Message must be at least 5 characters'),
});

const scholarshipSchema = z.object({
  studentName: z.string().trim().min(2, 'Student name is required'),
  email: z.string().trim().email('Valid email is required'),
  phone: z.string().trim().regex(/^[0-9]{10}$/, 'Phone number must be 10 digits'),
  currentClass: z.string().trim().min(2, 'Current class is required'),
  schoolName: z.string().trim().optional().default(''),
});

const conceptSchema = z.object({
  question: z.string().trim().min(3, 'Please enter a science or math question (at least 3 characters)').max(300),
});

const CONCEPT_KB = [
  {
    keywords: ['gauss', 'shell', 'electric field', 'electrostatics', 'coulomb'],
    subject: 'Physics (Electrostatics)',
    title: "Gauss's Law & Spherical Shell",
    formula: '∮ E · dA = q_enclosed / ε₀',
    explanation:
      'For a uniformly charged spherical shell of radius R, any concentric Gaussian sphere of radius r < R encloses zero net charge (q_enclosed = 0). By spherical symmetry E · 4πr² = 0, so the electric field inside the shell is 0. Outside (r > R), it behaves as if all charge is concentrated at the center: E = kQ / r².',
  },
  {
    keywords: ['sn1', 'sn2', 'substitution', 'organic', 'alkyl', 'nucleophilic'],
    subject: 'Chemistry (Organic)',
    title: 'SN1 vs SN2 Reaction Mechanisms',
    formula: 'SN1: Rate = k[R-X] (2-step)  |  SN2: Rate = k[R-X][Nu⁻] (1-step)',
    explanation:
      'SN1 proceeds in two steps via a carbocation intermediate, favors 3° substrates and polar protic solvents, and gives racemization. SN2 is a concerted one-step backside attack favoring 1°/methyl substrates and polar aprotic solvents, giving 100% inversion of configuration (Walden inversion).',
  },
  {
    keywords: ['integrat', 'calculus', '1+x', 'derivative', 'x^2', 'quadratic', 'solve'],
    subject: 'Mathematics (Calculus & Algebra)',
    title: 'Standard Integrals & Quadratic Factoring',
    formula: '∫ dx / (1 + x²) = tan⁻¹(x) + C   |   x = [-b ± √(b² - 4ac)] / 2a',
    explanation:
      'For ∫ 1/(1 + x²) dx, substitute x = tan(θ) so dx = sec²(θ)dθ, simplifying to ∫ dθ = θ + C = tan⁻¹(x) + C. For quadratics like x² + 5x + 6 = 0, factor into (x + 2)(x + 3) = 0 to get roots x = -2 and x = -3.',
  },
  {
    keywords: ['current', 'ohm', 'kirchhoff', 'circuit', 'resistor', 'voltage'],
    subject: 'Physics (Current Electricity)',
    title: 'Electric Current, Drift Velocity & Kirchhoff Laws',
    formula: 'I = n e A v_d   |   V = I R   |   ΣI = 0,  ΣΔV = 0',
    explanation:
      'Current flows when an electric field accelerates free electrons across a potential difference, producing a steady drift velocity v_d. Use Kirchhoff Junction Rule (conservation of charge) and Loop Rule (conservation of energy) to solve multi-loop resistor networks.',
  },
  {
    keywords: ['acid', 'base', 'ph', 'buffer', 'nernst', 'electrochemistry'],
    subject: 'Chemistry (Physical)',
    title: 'Acids, Bases & Electrochemical Cells',
    formula: 'pH = -log[H⁺]   |   E_cell = E°_cell - (0.0591 / n) log Q',
    explanation:
      'Brønsted-Lowry acids donate protons (H⁺) while bases accept protons; Lewis acids accept electron pairs. For galvanic cells at 298 K, the Nernst equation adjusts electrode potential based on reaction quotient Q.',
  },
  {
    keywords: ['biology', 'mitosis', 'meiosis', 'dna', 'cell', 'photosynthesis', 'genetics'],
    subject: 'Biology',
    title: 'Core Cell Division & Molecular Genetics',
    formula: 'Mitosis: 2n → 2n (2 identical cells)  |  Meiosis: 2n → n (4 gametes)',
    explanation:
      'Mitosis preserves chromosome number for growth and tissue repair, whereas Meiosis halves chromosome count via crossing-over in Prophase I to create genetic variation in gametes.',
  },
];

export const SAMPLE_RESOURCES = {
  'physics-notes.pdf': {
    title: 'Class 12 Physics - Electrostatics & Capacitance Summary Notes',
    lines: [
      '1. Coulomb Law: F = (1 / 4*pi*eps0) * (q1 * q2 / r^2)',
      '2. Electric Field due to Point Charge: E = (1 / 4*pi*eps0) * (q / r^2)',
      '3. Gauss Law: Integral(E . dA) = q_enclosed / eps0',
      '4. Electric Field inside a uniformly charged spherical shell = 0',
      '5. Capacitance of Parallel Plate Capacitor: C = (K * eps0 * A) / d',
      '6. Energy Stored in a Capacitor: U = (1/2) * C * V^2',
    ],
  },
  'question-papers.pdf': {
    title: 'Science Vision Academy - Practice Question Set (PCM / CUET)',
    lines: [
      'Q1. Two point charges +4 uC and -2 uC are separated by 30 cm in air. Find the point of zero potential.',
      'Q2. Derive the expression for drift velocity and show Ohm Law in vector form (J = sigma * E).',
      'Q3. Define Kohlrausch Law of independent migration of ions with two numerical applications.',
      'Q4. Evaluate integral of (sin x) / (1 + cos^2 x) dx from 0 to pi/2.',
      'Q5. Explain Hardy-Schulze rule and gold number in surface chemistry.',
    ],
  },
  'formula-sheet.pdf': {
    title: 'PCM Quick Revision Formula Sheet - Science Vision Academy',
    lines: [
      'PHYSICS: v = u + at | F = dp/dt | K = 1/2 mv^2 | V = IR | f = 1/(2*pi*sqrt(LC))',
      'CHEMISTRY: PV = nRT | dG = dH - T*dS | E_cell = E0_cell - (0.0591/n) log Q',
      'MATHEMATICS: d/dx(sin x) = cos x | sin^2 x + cos^2 x = 1 | A^-1 = adj(A)/|A|',
    ],
  },
};

async function notifyStaffSafely(mailPayload) {
  try {
    await sendMail(mailPayload);
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('Staff email notification failed (record persisted in DB):', err.message);
    }
  }
}

export async function submitEnquiry(req, res) {
  const parsed = enquirySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid enquiry data' });
  }

  const enquiry = EnquiryModel.create(parsed.data);
  const staffEmail = process.env.STAFF_NOTIFY_EMAIL || 'support@sciencevisionacademy.com';

  await notifyStaffSafely({
    to: staffEmail,
    subject: `New Academy Enquiry: ${enquiry.first_name} (${enquiry.course})`,
    text: `Name: ${enquiry.first_name} ${enquiry.last_name}\nEmail: ${enquiry.email}\nPhone: ${enquiry.phone}\nCourse: ${enquiry.course}\nMessage: ${enquiry.message}`,
  });

  return res.status(201).json({
    message: 'Thank you! Your enquiry has been received. Our counsellor will reach out within 24 hours.',
    enquiry,
  });
}

export async function registerScholarship(req, res) {
  const parsed = scholarshipSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
  }

  const status = getScholarshipStatus();
  if (!status.open) {
    return res.status(409).json({
      error: status.reason || 'Scholarship registration is currently closed.',
      code: 'SCHOLARSHIP_CLOSED',
    });
  }

  const scholarship = ScholarshipModel.create({
    ...parsed.data,
    examDate: status.examDate,
  });
  const staffEmail = process.env.STAFF_NOTIFY_EMAIL || 'support@sciencevisionacademy.com';

  await notifyStaffSafely({
    to: staffEmail,
    subject: `Scholarship Registration: ${scholarship.student_name} (${scholarship.roll_number})`,
    text: `Student: ${scholarship.student_name}\nClass: ${scholarship.current_class}\nPhone: ${scholarship.phone}\nRoll No: ${scholarship.roll_number}`,
  });

  return res.status(201).json({
    message: 'Scholarship registration confirmed!',
    scholarship,
  });
}

export function getCourses(_req, res) {
  return res.json({ courses: CourseModel.list({ activeOnly: true }) });
}

export function getPublicNotices(_req, res) {
  return res.json({ notices: NoticeModel.list({ targetRole: 'all' }) });
}

export function getPublicMaterials(_req, res) {
  return res.json({ materials: StudyMaterialModel.list({ publicOnly: true }) });
}

export async function getPublicConfig(_req, res) {
  const sch = getScholarshipStatus();
  return res.json({
    scholarshipOpen: sch.open,
    scholarshipExamDate: sch.examDate,
    scholarshipMessage: sch.open ? `Next exam: ${sch.examDate}` : sch.reason,
    academicYear: getAcademicYear(),
    storeProducts: await listStoreProducts(),
  });
}

export function downloadPublicResource(req, res) {
  const slug = String(req.params.slug || '');
  const item = SAMPLE_RESOURCES[slug];
  if (!item) {
    return res.status(404).json({ error: 'Resource not found' });
  }

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${slug}"`);

  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  doc.pipe(res);

  doc.rect(0, 0, 595, 90).fill('#0a2463');
  doc.fillColor('#ffffff').fontSize(20).font('Helvetica-Bold').text('SCIENCE VISION ACADEMY', 50, 28);
  doc.fillColor('#ff6b35').fontSize(11).font('Helvetica').text('Gandhinagar, Ambikapur | Contact: 9669608490', 50, 56);

  doc.fillColor('#0a2463').fontSize(16).font('Helvetica-Bold').text(item.title, 50, 118);
  doc.moveTo(50, 145).lineTo(545, 145).strokeColor('#ff6b35').lineWidth(2).stroke();

  let y = 170;
  doc.fillColor('#1a202c').fontSize(12).font('Helvetica');
  for (const line of item.lines) {
    doc.text(line, 50, y, { width: 495 });
    y += 32;
  }

  doc.fillColor('#718096').fontSize(9).text('For complete printed notes & classroom batches, visit Science Vision Academy, Ambikapur.', 50, 760, { align: 'center', width: 495 });
  doc.end();
}

export function askConceptHelper(req, res) {
  const parsed = conceptSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid question' });
  }
  const q = parsed.data.question.toLowerCase();
  const match = CONCEPT_KB.find((item) => item.keywords.some((kw) => q.includes(kw)));
  if (match) {
    return res.json({
      subject: match.subject,
      title: match.title,
      formula: match.formula,
      explanation: match.explanation,
      cta: 'Want step-by-step classroom & 1-on-1 faculty mentoring? Join our Doubt Clinic or book a free demo class at Gandhinagar, Ambikapur.',
    });
  }
  return res.json({
    subject: 'Science & Mathematics Doubt Desk',
    title: 'Concept Breakdown & Faculty Support',
    formula: 'Identify Given Values → Select Governing Law → Check Units & Boundary Cases',
    explanation: `Great question about "${parsed.data.question}". Break the problem into known variables, write the governing principle first, and verify SI units. Our Science Vision Academy faculty cover this in detail during daily 1-on-1 doubt clinics.`,
    cta: 'Students logged into the SVA Portal can submit detailed doubts directly to Mr. Bhupesh Sahu, Mr. Ravindra Sahu, Mr. Ritesh Paul, or Ms. Priya Rajput.',
  });
}

const trackEventSchema = z.object({
  eventName: z.enum([
    'enquiry_submit',
    'scholarship_submit',
    'phone_click',
    'whatsapp_click',
    'demo_cta_click',
    'ai_open',
  ]),
  pagePath: z.string().trim().max(120).optional().default('/'),
});

export function trackPublicEvent(req, res) {
  const parsed = trackEventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid event payload' });
  }
  getDb()
    .prepare('INSERT INTO analytics_events (event_name, page_path) VALUES (?, ?)')
    .run(parsed.data.eventName, parsed.data.pagePath);
  return res.status(204).end();
}
