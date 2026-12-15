import { z } from 'zod';
import { getScholarshipStatus } from '../models/Scholarship.js';
import { listStoreProducts } from '../utils/productCatalog.js';
import { trySolveMath } from '../services/mathSolverService.js';
import {
  buildSystemPromptContext,
  getAcademyDatabaseSnapshot,
  searchKnowledgeCorpus,
  tokenize,
} from '../services/aiKnowledgeService.js';

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Please enter a message').max(800),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(2000),
      })
    )
    .max(12)
    .optional()
    .default([]),
});

const DAYS_OF_WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const SUBJECTS = ['physics', 'chemistry', 'mathematics', 'maths', 'math', 'biology', 'bio'];

function normalizeSubject(raw) {
  if (!raw) return null;
  const s = raw.toLowerCase();
  if (s === 'maths' || s === 'math') return 'Mathematics';
  if (s === 'bio') return 'Biology';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Resolve pronouns / follow-up context across recent chat turns
function resolveConversationContext(message, history, snapshot) {
  const recentTexts = [
    ...history.slice(-4).map((m) => m.content || ''),
    message,
  ];
  const combinedReversed = [...recentTexts].reverse();

  let activeCourse = null;
  let activeDay = null;
  let activeSubject = null;
  let activeFaculty = null;

  for (const txt of combinedReversed) {
    const low = txt.toLowerCase();

    if (!activeCourse) {
      activeCourse =
        snapshot.courses.find((c) => {
          const t = c.title.toLowerCase();
          return (
            low.includes(t) ||
            (low.includes('cuet') && t.includes('cuet')) ||
            ((low.includes('nursing') || low.includes('pat') || low.includes('pet') || low.includes('ppt') || low.includes('ppht')) && t.includes('nursing')) ||
            ((low.includes('12th') || low.includes('pcm')) && t.includes('12th')) ||
            ((low.includes('foundation') || /\bclass\s*(6|7|8|9|10)\b/.test(low)) && t.includes('foundation'))
          );
        }) || null;
    }

    if (!activeDay) {
      const foundDay = DAYS_OF_WEEK.find((d) => low.includes(d));
      if (foundDay) activeDay = foundDay.charAt(0).toUpperCase() + foundDay.slice(1);
    }

    if (!activeSubject) {
      const foundSub = SUBJECTS.find((s) => new RegExp(`\\b${s}\\b`, 'i').test(low));
      if (foundSub) activeSubject = normalizeSubject(foundSub);
    }

    if (!activeFaculty) {
      activeFaculty =
        snapshot.faculty.find((f) => {
          const parts = f.name
            .toLowerCase()
            .replace(/^(mr\.|ms\.|mrs\.|dr\.)\s*/i, '')
            .split(/\s+/)
            .filter((p) => p.length > 3 && p !== 'kumar' && p !== 'sahu' && p !== 'singh');
          return parts.some((p) => low.includes(p)) || (low.includes('director') && f.role === 'admin');
        }) || null;
    }
  }

  // Detect elliptical / follow-up queries ("what is its fee?", "who teaches it?", "tell me more", "syllabus?")
  const lowMsg = message.toLowerCase();
  const isFollowUp =
    /\b(it|its|that|those|same|more|details|timing|fee|cost|syllabus|duration|teacher|who teaches|room|when)\b/i.test(lowMsg) &&
    message.trim().split(/\s+/).length <= 12;

  let effectiveQuery = message;
  if (isFollowUp && history.length > 0) {
    const contextTags = [];
    if (activeCourse && !lowMsg.includes(activeCourse.title.toLowerCase())) contextTags.push(activeCourse.title);
    if (activeSubject && !lowMsg.includes(activeSubject.toLowerCase())) contextTags.push(activeSubject);
    if (activeDay && !lowMsg.includes(activeDay.toLowerCase())) contextTags.push(activeDay);
    if (activeFaculty && !lowMsg.includes(activeFaculty.name.toLowerCase())) contextTags.push(activeFaculty.name);
    if (!contextTags.length) {
      const prevUserTurn = [...history].reverse().find((h) => h.role === 'user');
      if (prevUserTurn) contextTags.push(prevUserTurn.content.slice(0, 120));
    }
    if (contextTags.length) {
      effectiveQuery = `${message} ${contextTags.join(' ')}`;
    }
  }

  return {
    activeCourse,
    activeDay,
    activeSubject,
    activeFaculty,
    effectiveQuery,
  };
}

// Strict RBAC-aware live personal database query handler
function tryAnswerPersonalDatabase(message, snapshot, ctx) {
  const q = message.toLowerCase();
  const asksPersonal =
    /\b(my|mera|meri|mujhe|i scored|my score|am i|do i owe|have i paid)\b/i.test(q) &&
    /\b(attendance|present|absent|mark|marks|score|rank|test|report|result|fee|fees|installment|due|pending|paid|receipt|doubt|doubts|timetable|schedule|batch|profile|status|summary)\b/i.test(q);
  const asksAdminStats =
    /\b(how many|total|count|summary|overview)\b.*\b(student|students|faculty|enquir|scholarship|pending doubts|pending fees)\b/i.test(q);

  if (!asksPersonal && !asksAdminStats) return null;

  if (!snapshot.personal) {
    if (asksAdminStats) {
      return (
        `Live student enrollment, enquiry, and pending fee statistics are restricted to signed-in staff accounts. ` +
        `Our public database currently lists **${snapshot.courses.length} active batches/courses**, **${snapshot.faculty.length} faculty/director profiles**, **${snapshot.notices.length} notices**, and **${snapshot.calendarEvents.length} upcoming calendar events**.\n\n` +
        `Staff & students can sign in at [Login](/pages/student-login.html).`
      );
    }
    return (
      `To check **your personal attendance, test marks, rank, pending fee installments, doubts, or batch timetable** from our database, please sign in first at [Login](/pages/student-login.html) using your Registration Number.\n\n` +
      `Once logged in, ask me again right here and I will read your live records!`
    );
  }

  const p = snapshot.personal;

  if (p.role === 'admin' && asksAdminStats) {
    const c = p.counts;
    return (
      `**Live Academy Database Summary (Admin):**\n` +
      `- **Active Students:** ${c.students} | **Active Faculty:** ${c.faculty} | **Active Courses:** ${c.courses}\n` +
      `- **Enquiries:** ${c.enquiriesNew} new out of ${c.enquiriesTotal} total\n` +
      `- **Scholarship Registrations:** ${c.scholarships}\n` +
      `- **Pending Student Doubts:** ${c.pendingDoubts}\n` +
      `- **Total Pending/Overdue Fees:** ₹${c.pendingFeesTotal.toLocaleString('en-IN')}`
    );
  }

  if (p.role === 'faculty') {
    if (/(timetable|schedule|class|classes|room)/i.test(q)) {
      const slots = ctx.activeDay
        ? p.timetable.filter((s) => s.day_of_week.toLowerCase() === ctx.activeDay.toLowerCase())
        : p.timetable;
      const list = slots.length
        ? slots.map((s) => `- **${s.day_of_week}** (${s.start_time}–${s.end_time}): ${s.subject} — ${s.batch} (${s.room})`).join('\n')
        : 'No scheduled slots found for that filter.';
      return `**Your Teaching Schedule (${p.user.name}):**\n${list}`;
    }
    if (/(doubt|student)/i.test(q)) {
      const pending = p.pendingDoubts.length
        ? p.pendingDoubts.map((d) => `- **${d.subject} (${d.topic}):** ${d.question}`).join('\n')
        : 'No pending student doubts right now!';
      return `**Faculty Desk (${p.user.name}):**\n- **Active Batch Students:** ${p.studentCount}\n- **Pending Student Doubts (${p.pendingDoubts.length}):**\n${pending}`;
    }
  }

  if (p.role === 'student') {
    const blocks = [];

    if (/(attendance|present|absent|percentage)/i.test(q)) {
      const a = p.attendance;
      const absents = a.records.filter((r) => r.status === 'absent').slice(0, 3);
      const absentNote = absents.length
        ? `\n- Recent absences: ${absents.map((r) => `${r.date} (${r.subject}${r.remarks ? `: ${r.remarks}` : ''})`).join(', ')}`
        : '';
      blocks.push(
        `**Your Attendance (${p.user.name} — ${p.user.batch}):**\n` +
          `- Overall: **${a.percentage}%** (${a.presentCount} present, ${a.lateCount} late, ${a.absentCount} absent out of ${a.totalClasses} classes)${absentNote}`
      );
    }

    if (/(mark|marks|score|rank|test|report|result|exam)/i.test(q)) {
      const tr = p.testReports;
      if (!tr.records.length) {
        blocks.push(`**Your Test Reports:** No test scores have been uploaded yet for ${p.user.reg_no}.`);
      } else {
        const list = tr.records
          .map(
            (r) =>
              `- **${r.title}** (${r.subject}, ${r.test_date}): **${r.obtained_marks}/${r.max_marks}**` +
              `${r.rank ? ` • Rank #${r.rank}` : ''}${r.remarks ? ` — _${r.remarks}_` : ''}`
          )
          .join('\n');
        blocks.push(`**Your Test Reports (Average: ${tr.avgPercentage}%):**\n${list}`);
      }
    }

    if (/(fee|fees|installment|due|pending|paid|receipt|owe)/i.test(q)) {
      const f = p.fees;
      const instList = f.installments
        .map(
          (i) =>
            `- **${i.label}**: ₹${Number(i.amount_inr).toLocaleString('en-IN')} — **${i.status.toUpperCase()}**` +
            (i.receipt_no ? ` (Receipt: \`${i.receipt_no}\`)` : ` (Due: ${i.due_date})`)
        )
        .join('\n');
      blocks.push(
        `**Your Fee Status (${p.user.reg_no}):**\n` +
          `- Paid: **₹${f.paidAmount.toLocaleString('en-IN')}** | Pending Due: **₹${f.dueAmount.toLocaleString('en-IN')}**\n${instList}`
      );
    }

    if (/(doubt|doubts|question)/i.test(q)) {
      const list = p.doubts.length
        ? p.doubts
            .map(
              (d) =>
                `- **${d.subject} — ${d.topic}** [${d.status.toUpperCase()}]: ${d.question}` +
                (d.reply ? `\n  ↳ *Reply:* ${d.reply}` : '')
            )
            .join('\n')
        : 'You have not submitted any doubts in the portal yet.';
      blocks.push(`**Your Submitted Doubts:**\n${list}`);
    }

    if (/(timetable|schedule|routine|class)/i.test(q)) {
      const slots = ctx.activeDay
        ? p.timetable.filter((s) => s.day_of_week.toLowerCase() === ctx.activeDay.toLowerCase())
        : p.timetable;
      const list = slots.length
        ? slots.map((s) => `- **${s.day_of_week}** (${s.start_time}–${s.end_time}): **${s.subject}** by ${s.faculty_name} (${s.room})`).join('\n')
        : `No classes scheduled${ctx.activeDay ? ` on ${ctx.activeDay}` : ''}.`;
      blocks.push(`**Your Batch Timetable (${p.user.batch}):**\n${list}`);
    }

    if (blocks.length > 0) return blocks.join('\n\n');

    // General "my profile / summary / status"
    return (
      `**Student Summary — ${p.user.name} (\`${p.user.reg_no}\`, ${p.user.batch}):**\n` +
      `- **Attendance:** ${p.attendance.percentage}% (${p.attendance.presentCount}/${p.attendance.totalClasses} classes)\n` +
      `- **Tests:** ${p.testReports.count} recorded (Avg: ${p.testReports.avgPercentage}%)\n` +
      `- **Fees:** Paid ₹${p.fees.paidAmount.toLocaleString('en-IN')} | Pending ₹${p.fees.dueAmount.toLocaleString('en-IN')}\n` +
      `- **Doubts:** ${p.doubts.length} submitted\n\nOpen your [Student Dashboard](/pages/dashboard/index.html) for full charts & receipts.`
    );
  }

  return null;
}

// Structured query responder over ALL live public SQLite database tables
async function tryAnswerPublicDatabase(message, snapshot, ctx) {
  const q = message.toLowerCase();

  // 1. Live Timetable / Schedule / Room queries
  if (
    /(timetable|time table|routine|class timing|schedule|when is .* class|which room|room 101|lab 1|monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i.test(q) &&
    !/(test series|fee|scholarship exam)/i.test(q)
  ) {
    let slots = snapshot.timetable;
    if (ctx.activeDay) {
      slots = slots.filter((s) => s.day_of_week.toLowerCase() === ctx.activeDay.toLowerCase());
    }
    if (ctx.activeSubject) {
      const subMatched = slots.filter((s) => s.subject.toLowerCase().includes(ctx.activeSubject.toLowerCase()));
      if (subMatched.length) slots = subMatched;
    }
    if (ctx.activeCourse) {
      const batchMatched = slots.filter((s) => s.batch.toLowerCase().includes('12th') && ctx.activeCourse.title.toLowerCase().includes('12th'));
      if (batchMatched.length) slots = batchMatched;
    }

    if (slots.length) {
      const headingParts = [ctx.activeSubject, ctx.activeDay].filter(Boolean).join(' • ');
      const list = slots
        .slice(0, 10)
        .map(
          (s) =>
            `- **${s.day_of_week}** (${s.start_time} – ${s.end_time}): **${s.subject}** (${s.batch}) — *${s.faculty_name}*, ${s.room}`
        )
        .join('\n');
      return (
        `**Live Batch Timetable${headingParts ? ` (${headingParts})` : ''}:**\n${list}\n\n` +
        `General campus batch hours: **Morning (7:00 AM – 10:00 AM)** & **Evening (3:00 PM – 8:30 PM)**. Full batch schedules are available in the [Student Portal](/pages/student-login.html).`
      );
    }
  }

  // 2. Upcoming Calendar Events / Exams / PTM / Holidays / Notices
  if (/(calendar|upcoming|next exam|next test|mock test|ptm|parent|event|date|notice|announcement|news|update)/i.test(q)) {
    const eventsList = snapshot.calendarEvents
      .map((e) => `- **${e.event_date} — ${e.title}** (${e.event_type}): ${e.description || 'See portal details'}`)
      .join('\n');
    const noticesList = snapshot.notices
      .slice(0, 5)
      .map((n) => `- **${n.title}** [${n.category.toUpperCase()}]: ${n.body}`)
      .join('\n');

    return (
      `**Upcoming Academy Events & Exam Calendar:**\n${eventsList || '- No upcoming calendar events.'}\n\n` +
      `**Latest Notice Board Updates:**\n${noticesList || '- No active notices.'}\n\n` +
      `Enrolled students can view batch-specific updates inside the [Student Portal](/pages/student-login.html).`
    );
  }

  // 3. Specific Course / Batch / Fee / Syllabus queries (including follow-ups like "what is its fee?")
  const asksFeeOrCourse = /(fee|fees|cost|price|tuition|installment|course|courses|batch|batches|syllabus|duration|program|curriculum|enrollment)/i.test(q);
  const asksStoreProducts = /(product|notes|booklet|bundle|razorpay|buy|soft copy|printed)/i.test(q);

  if (asksStoreProducts && (!asksFeeOrCourse || /bundle|booklet|printed notes|practice papers/i.test(q))) {
    const products = await listStoreProducts();
    const catalog = products.map(
      (product) => `- ${product.name}: **₹${product.priceInr}** — ${product.available ? 'Available' : 'Currently unavailable'}`
    ).join('\n');
    return (
      `**Study Material Store (Online Checkout on [Home](/)):**\n${catalog}\n\n` +
      `Free PDF downloads are also available in Study Resources and the [Student Portal](/pages/student-login.html).`
    );
  }

  if (asksFeeOrCourse) {
    // If conversation context or current query targets one specific course, show rich tailored info for it
    const targetCourse = ctx.activeCourse;
    if (targetCourse && !/\b(all|list|courses|programs|offer|available|compare)\b/i.test(q)) {
      const syllabus = Array.isArray(targetCourse.syllabus) && targetCourse.syllabus.length
        ? targetCourse.syllabus.join(', ')
        : 'Complete NCERT & Competitive syllabus';
      return (
        `**${targetCourse.title}** (${targetCourse.category === 'competitive' ? 'Competitive Entrance' : 'School Program'}):\n` +
        `- **Batch Timing:** ${targetCourse.batch_timing}\n` +
        `- **Duration:** ${targetCourse.duration}\n` +
        `- **Course Fee:** ₹${Number(targetCourse.fee_amount).toLocaleString('en-IN')}\n` +
        `- **Key Syllabus:** ${syllabus}\n` +
        `- **Overview:** ${targetCourse.description || 'Structured classroom coaching with weekly tests and doubt clinics.'}\n\n` +
        `Eligible students can get up to **50% fee waiver** via the [Scholarship Exam](/pages/contact.html?scholarship=1) or book a **free demo class** at [Contact Us](/pages/contact.html).`
      );
    }

    const coursesList = snapshot.courses
      .map(
        (c) =>
          `- **${c.title}** (${c.duration}): **₹${Number(c.fee_amount).toLocaleString('en-IN')}** • ${c.batch_timing}` +
          (c.syllabus?.length ? `\n  *Topics:* ${c.syllabus.join(', ')}` : '')
      )
      .join('\n');

    return (
      `**Science Vision Academy — Programs, Batch Timings & Fees (Live Database):**\n${coursesList}\n` +
      `- **Standard Daily Slots:** Morning (**7:00 AM – 10:00 AM**) & Evening (**3:00 PM – 8:30 PM**)\n` +
      `- **All Covered Classes & Exams:** Class 6, 7, 8, 9, 10, 11th & 12th Science (PCM & PCB), CUET (UG), Pre-Nursing, PAT, PET, PPT & PPHT.\n\n` +
      `Explore [Courses](/pages/courses.html) or register for up to **50% Scholarship** at [Scholarship Registration](/pages/contact.html?scholarship=1).`
    );
  }

  // 4. Faculty & Teaching Staff queries from live users table (+ website roster)
  if (
    /(faculty|teacher|teaches|teach|instructor|mentor|director|sir|mam|ma'am|bhupesh|ravindra|ritesh|priya|who takes)/i.test(q)
  ) {
    const dbFaculty = snapshot.faculty;
    // Check if they asked about a specific person or subject
    const matched = dbFaculty.filter((f) => {
      if (ctx.activeFaculty && f.id === ctx.activeFaculty.id) return true;
      if (ctx.activeSubject && f.subject && f.subject.toLowerCase().includes(ctx.activeSubject.toLowerCase())) return true;
      return false;
    });

    const rowsToShow = matched.length ? matched : dbFaculty;
    const list = rowsToShow
      .map(
        (f) =>
          `- **${f.name}** — ${f.subject || 'Science'} (${f.qualification || 'M.Sc'}${f.batch ? `, Batch: ${f.batch}` : ''})`
      )
      .join('\n');

    // Also include Mr. Ritesh Paul from website faculty page if showing full roster or Chemistry
    const extraRitesh =
      (!matched.length || ctx.activeSubject === 'Chemistry' || q.includes('ritesh')) &&
      !rowsToShow.some((r) => r.name.toLowerCase().includes('ritesh'))
        ? `\n- **Mr. Ritesh Paul** — Chemistry (M.Sc Chemistry, 7+ years teaching experience)`
        : '';

    return (
      `**Science Vision Academy Faculty Roster:**\n${list}${extraRitesh}\n\n` +
      `- **Faculty Desk Phone:** \`91654 25161\`\n` +
      `View full mentor profiles on the [Faculty Page](/pages/faculty.html).`
    );
  }

  // 5. Location, Contact, Free Demo, Udaipur Expansion
  if (/(where|address|location|visit|direction|holy cross|gandhinagar|ambikapur|udaipur|contact|phone|call|email|open|hours|demo|trial)/i.test(q)) {
    return (
      `**Science Vision Academy — Campus, Contact & Demo Class:**\n` +
      `- **Campus Address:** Back Gate of Holy Cross College, Banaras Road, Gandhinagar, Ambikapur, Chhattisgarh - **497001** *(Classes also expanding soon to Udaipur)*\n` +
      `- **Admissions & Counselling:** \`9669608490\` | \`9399248499\` | **Faculty:** \`91654 25161\`\n` +
      `- **Email:** \`support@sciencevisionacademy.com\`\n` +
      `- **Open Hours:** Monday–Sunday, **7:00 AM – 9:00 PM**\n` +
      `- **Free Demo:** Yes! Every student can attend **1 free trial class** before enrolling. Request a callback at [Contact Us](/pages/contact.html).`
    );
  }

  // 7. Study Materials & Free PDFs from live study_materials table
  if (/(study material|pdf|notes|formula sheet|question paper|video|youtube|download|resource)/i.test(q)) {
    const matList = snapshot.materials
      .map(
        (m) =>
          `- **${m.title}** (${m.subject}, ${m.type.toUpperCase()}): ${m.description || ''}` +
          (m.file_url ? ` — [Download](${m.file_url})` : '')
      )
      .join('\n');
    return (
      `**Available Study Materials & Resources:**\n${matList}\n- **Video Lectures:** [SVA YouTube Channel](https://www.youtube.com/@sciencevisionacademy7202)\n\nSign in at [Login](/pages/student-login.html) to access batch-exclusive PDFs and formula sheets.`
    );
  }

  // 8. Password Reset / Portal Login Help
  if (/(forgot|reset password|cant login|can't login|portal|login|dashboard)/i.test(q)) {
    return (
      `**SVA Portal & Password Help:**\n` +
      `- Sign in at [Login](/pages/student-login.html) using your Registration Number (e.g., \`SVA2026001\`) or Employee ID.\n` +
      `- **Students** can check Attendance, Weekly Timetable, Academic Calendar, Test Reports & Class Rank, Syllabus, Study Materials, Notices, submit Doubts, and pay fees via Razorpay with instant PDF receipts.\n` +
      `- Forgot password? Click **"Forgot password?"** on the login page to reset it.`
    );
  }

  return null;
}

// Open-ended RAG synthesis across DB tables + solved doubts + website HTML pages + broad academic corpus
function synthesizeRagResponse(effectiveQuery, rawMessage, snapshot) {
  const hits = searchKnowledgeCorpus(effectiveQuery, snapshot, { topK: 5 });
  if (!hits.length) return null;

  const top = hits[0];
  const secondary = hits.slice(1, 3).filter((h) => h.score >= Math.max(2.0, top.score * 0.58));

  // If the user is asking an academic study concept / doubt from our faculty-solved DB, NCERT corpus, or PDF notes
  if (top.source === 'db-doubt' || top.source === 'study' || top.source === 'resource-pdf') {
    const labelMap = {
      'db-doubt': 'Verified from SVA Doubt Clinic Database',
      'resource-pdf': 'SVA Study Material PDF',
      study: 'Academic Concept Explainer',
    };
    const label = labelMap[top.source] || 'Academic Concept Explainer';
    let out = `**${top.title}** _(${label})_\n${top.text}`;
    if (top.url) {
      out += `\n\nSource: [Download / View Resource](${top.url})`;
    }
    if (secondary.length) {
      out += `\n\n**Related Topic:** ${secondary.map((s) => `**${s.title}** — ${s.text.slice(0, 180)}...`).join(' ')}`;
    }
    return out;
  }

  // Website / DB general open-ended question (e.g., toppers, results, labs, library, history, gallery)
  const parts = [top, ...secondary].map((h) => `**${h.title}:**\n${h.text}`);
  const links = [...new Set([top, ...secondary].map((h) => h.url).filter(Boolean))]
    .slice(0, 2)
    .map((u) => `[View Page](${u})`)
    .join(' • ');

  return `${parts.join('\n\n')}${links ? `\n\n${links}` : ''}`;
}

async function localSmartAssistant(message, history, snapshot) {
  const q = message.trim();
  const low = q.toLowerCase();

  // 1. Live math, algebra & calculus solver
  const mathAns = trySolveMath(q);
  if (mathAns) {
    return { reply: mathAns, provider: 'sva-assistant' };
  }

  // 2. Conversational greetings / thanks / capabilities
  if (/^(hi|hello|hey|namaste|hii+|good\s*(morning|afternoon|evening)|who are you|what can you do)\b[!.? ]*$/i.test(low)) {
    const userNote = snapshot.personal
      ? `\n\nSigned in as **${snapshot.personal.user.name}** — you can also ask *"Show my attendance"*, *"What is my pending fee?"*, *"Show my test marks"*, or *"What is my Monday timetable?"*`
      : '';
    return {
      reply:
        `Namaste! I'm the **Science Vision Academy AI Assistant**. I read our live academy database, website pages, and NCERT/competitive study library to help with:\n` +
        `- **Study Doubts & Math Solving:** Ask any concept (Physics, Chemistry, Maths, Biology) or math problems like \`Solve 2x + 5 = 15\`, \`x^2 - 5x + 6 = 0\`, \`differentiate 3x^2 + 5x\`\n` +
        `- **Live Academy & Website Info:** Courses, fees, daily timetable & rooms, faculty, 2025 toppers & results, campus labs, upcoming exams, scholarship exam, and portal help${userNote}`,
      provider: 'sva-assistant',
    };
  }

  if (/^(thanks|thank you|thx|ok|okay|got it|great|nice|bye|goodbye)[!.? ]*$/i.test(low)) {
    return {
      reply: `You're welcome! Let me know anytime if you have another study doubt or question about **Science Vision Academy**.`,
      provider: 'sva-assistant',
    };
  }

  // 3. Resolve multi-turn conversation context from chat history
  const ctx = resolveConversationContext(q, history, snapshot);

  // 4. Personal authenticated portal DB records (strict RBAC)
  const personalReply = tryAnswerPersonalDatabase(q, snapshot, ctx);
  if (personalReply) {
    return { reply: personalReply, provider: 'sva-assistant' };
  }

  // 5. Academic study doubt check when user clearly asks a concept question (e.g. "Why...", "Explain...", "Difference between...")
  const looksLikeConceptQuestion =
    /\b(law|theorem|equation|formula|reaction|principle|rule|process|mechanism|effect|difference between|what is|why does|how does|define|explain)\b/i.test(low) &&
    !/(academy|sva|coaching|ambikapur|udaipur|fee|course|batch|faculty|scholarship|portal|admission|topper|result|lab|hostel|timing|contact|email|phone|call|address|location|hours|open|demo|trial|store|booklet|bundle)/i.test(low);

  if (looksLikeConceptQuestion) {
    const studyHits = searchKnowledgeCorpus(ctx.effectiveQuery, snapshot, {
      topK: 3,
      sources: ['study', 'db-doubt', 'resource-pdf'],
    });
    if (studyHits.length && studyHits[0].score >= 1.8) {
      const top = studyHits[0];
      const sourceNote =
        top.source === 'db-doubt'
          ? '\n\n_Source: SVA Doubt Clinic Database_'
          : top.source === 'resource-pdf'
            ? `\n\n_Source: SVA Study Material PDF_${top.url ? ` ([Download Resource](${top.url}))` : ''}`
            : '\n\n_Source: Built-in NCERT/JEE/NEET Concept Library_';
      return {
        reply: `**${top.title}**\n${top.text}${sourceNote}`,
        provider: 'sva-assistant',
      };
    }
  }

  // 6. Structured live public SQLite database handlers (Timetable, Events, Courses, Faculty, Location, Scholarship, Materials)
  const publicDbReply = await tryAnswerPublicDatabase(q, snapshot, ctx);
  if (publicDbReply) {
    return { reply: publicDbReply, provider: 'sva-assistant' };
  }

  // 7. General open-ended BM25 RAG retrieval across ALL DB tables + Website HTML pages + Solved Doubts + Academic Study Corpus
  const ragReply = synthesizeRagResponse(ctx.effectiveQuery, q, snapshot);
  if (ragReply) {
    return { reply: ragReply, provider: 'sva-assistant' };
  }

  // 8. Honest fallback when an unsupported topic/facility isn't present in DB or study library
  const tokens = tokenize(q);
  return {
    reply:
      `I searched our Science Vision Academy database, website pages, and built-in study library, and couldn't find an exact match for **${tokens.length ? q : 'your question'}**.\n\n` +
      `- If this is an **academy question** (like transport, hostel, custom batch discounts, or admission availability), please call **9669608490 / 9399248499** or message us on [Contact Us](/pages/contact.html).\n` +
      `- If this is a **detailed textbook/numerical doubt**, signed-in students can submit it straight to our subject faculty via the **Doubt Section** in [Student Portal](/pages/student-login.html).`,
    provider: 'sva-assistant',
  };
}

// Keep likely student contact, credential and registration details local even in free text.
function containsSensitiveDetails(text) {
  return /[^\s@]+@[^\s@]+\.[^\s@]+/u.test(text)
    || /(?:^|\D)(?:\d[ .()-]?){9,15}\d(?:$|\D)/u.test(text)
    || /\b(?:SVA|ADM|REC|FAC)[- ]?\d{3,}\b|\bSVA-RCP-|\b(?:password|OTP|recovery code|reset token)\s*(?:is\b|[:=]|\d)/i.test(text);
}

async function providerJson(response) {
  const limit = 256 * 1024;
  if (!response.body) throw new Error('No provider response.');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > limit) throw new Error('Provider response exceeds the size limit.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function fetchWithTimeoutAndRetry(url, init, { retryOnHttpError = true } = {}) {
  const timeoutMs = Math.min(15000, Math.max(1000, Math.floor(Number(process.env.AI_TIMEOUT_MS)) || 12000));
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (retryOnHttpError && (res.status === 429 || res.status >= 500) && attempt === 0) {
        await res.body?.cancel();
        lastErr = new Error(`Provider HTTP ${res.status}`);
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt === 0 && (err?.name === 'TimeoutError' || err?.name === 'AbortError' || err?.code === 'ECONNRESET')) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr || new Error('Provider request failed');
}

function normalizeGeminiContents(history, message) {
  const rawTurns = [
    ...history
      .filter((m) => m && typeof m.content === 'string' && m.content.trim())
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        text: m.content.trim(),
      })),
    { role: 'user', text: String(message || '').trim() },
  ];

  // Gemini generateContent requires contents to begin with 'user' and strictly alternate user/model
  while (rawTurns.length > 1 && rawTurns[0].role !== 'user') {
    rawTurns.shift();
  }

  const contents = [];
  for (const turn of rawTurns) {
    const prev = contents[contents.length - 1];
    if (prev && prev.role === turn.role) {
      prev.parts[0].text = `${prev.parts[0].text}\n\n${turn.text}`;
    } else {
      contents.push({ role: turn.role, parts: [{ text: turn.text }] });
    }
  }
  return contents;
}

const GEMINI_MODEL_CACHE_TTL_MS = 5 * 60 * 1000;
let preferredGeminiModel = null;
let preferredGeminiUntil = 0;

async function callGeminiModel(apiKey, model, systemPrompt, contents, { retryOnHttpError = true } = {}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const res = await fetchWithTimeoutAndRetry(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 1200,
        },
      }),
    },
    { retryOnHttpError }
  );

  if (!res.ok) {
    await res.body?.cancel();
    const err = new Error(`Gemini API error (${res.status})`);
    err.httpStatus = res.status;
    throw err;
  }
  const data = await providerJson(res);
  const reply = data?.candidates?.[0]?.content?.parts
    ?.filter((p) => !p.thought && p.text)
    .map((p) => p.text)
    .join('\n')
    .trim();
  if (!reply) throw new Error(`Empty response from Gemini [${model}]`);
  return { reply, provider: 'gemini' };
}

async function callGemini(systemPrompt, history, message) {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  const primaryModel = String(process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  const fallbackList = String(process.env.GEMINI_FALLBACK_MODELS || 'gemini-3.6-flash')
    .split(',')
    .map((m) => m.trim())
    .filter((m) => m && m !== primaryModel);

  const contents = normalizeGeminiContents(history, message);
  const baseModels = [primaryModel, ...fallbackList.slice(0, 1)];
  const modelsToTry =
    process.env.NODE_ENV !== 'test' &&
    preferredGeminiModel &&
    Date.now() < preferredGeminiUntil &&
    baseModels.includes(preferredGeminiModel)
      ? [preferredGeminiModel, ...baseModels.filter((m) => m !== preferredGeminiModel)]
      : baseModels;

  let lastErr;
  for (let i = 0; i < modelsToTry.length; i += 1) {
    const model = modelsToTry[i];
    const hasNextModel = i < modelsToTry.length - 1;
    try {
      const result = await callGeminiModel(apiKey, model, systemPrompt, contents, {
        retryOnHttpError: !hasNextModel,
      });
      if (process.env.NODE_ENV !== 'test' && i > 0) {
        preferredGeminiModel = model;
        preferredGeminiUntil = Date.now() + GEMINI_MODEL_CACHE_TTL_MS;
      }
      return result;
    } catch (err) {
      lastErr = err;
      const canFallbackModel = err.httpStatus === 404 || err.httpStatus === 429 || err.httpStatus === 503;
      if (!canFallbackModel || !hasNextModel) {
        throw err;
      }
      if (process.env.NODE_ENV !== 'test') {
        console.warn(`Gemini model ${model} returned ${err.httpStatus}; trying fallback model...`);
      }
    }
  }
  throw lastErr;
}

async function callOpenAI(systemPrompt, history, message) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

  const res = await fetchWithTimeoutAndRetry('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      max_tokens: 550,
      messages: [
        { role: 'system', content: systemPrompt },
        ...history,
        { role: 'user', content: message },
      ],
    }),
  });

  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`OpenAI API error (${res.status})`);
  }
  const data = await providerJson(res);
  const reply = data?.choices?.[0]?.message?.content?.trim();
  if (!reply) throw new Error('Empty response from OpenAI');
  return { reply, provider: 'openai' };
}

export async function aiAssistantChat(req, res) {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat message' });
  }

  const { message, history } = parsed.data;
  const snapshot = getAcademyDatabaseSnapshot(req.user || null);
  const ctx = resolveConversationContext(message, history, snapshot);

  // Keep student/faculty/admin PII and personal DB records strictly server-local; never send to external LLMs
  const personalReply = tryAnswerPersonalDatabase(message, snapshot, ctx);
  if (personalReply) {
    return res.json({ reply: personalReply, provider: 'sva-assistant' });
  }

  // Deterministic math & calculus solver runs locally at zero external API cost
  const mathAns = trySolveMath(message.trim());
  if (mathAns) {
    return res.json({ reply: mathAns, provider: 'sva-assistant' });
  }

  if (/\b(scholarship|fee waiver|roll number)\b/i.test(message)) {
    const status = getScholarshipStatus();
    const detail = status.open
      ? `Next screening: **${status.examDate}**. [Register here](/pages/contact.html?scholarship=1).`
      : status.reason;
    return res.json({
      reply: `**SVA Merit Scholarship Exam** — Classes 6–12. ${detail}`,
      provider: 'sva-assistant',
    });
  }

  if (containsSensitiveDetails(message)) {
    return res.json(await localSmartAssistant(message, history, snapshot));
  }

  let systemPrompt;
  if (process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY) {
    // Retrieve from the public corpus even when the caller has a portal session.
    const publicSnapshot = req.user ? getAcademyDatabaseSnapshot() : snapshot;
    const topRetrieved = searchKnowledgeCorpus(message, publicSnapshot, { topK: 5 });
    systemPrompt = await buildSystemPromptContext(publicSnapshot, topRetrieved);
  }

  // Never send client-controlled conversation history to external models; it may contain local-only personal records.
  if (process.env.GEMINI_API_KEY) {
    try {
      const out = await callGemini(systemPrompt, [], message);
      if (out) return res.json(out);
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.warn('Gemini fallback triggered.');
      }
    }
  }

  if (process.env.OPENAI_API_KEY) {
    try {
      const out = await callOpenAI(systemPrompt, [], message);
      if (out) return res.json(out);
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.warn('OpenAI fallback triggered.');
      }
    }
  }

  const response = await localSmartAssistant(message, history, snapshot);
  return res.json(response);
}
