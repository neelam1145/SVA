const state = {
  user: null,
  activeTab: 'desk',
  users: [],
  loginLogs: [],
  entryLogs: [],
  enquiries: [],
  scholarships: [],
  fees: [],
  timetable: [],
  calendar: [],
  notices: [],
  courses: [],
};

const TAB_TITLES = {
  desk: "Today's Desk",
  accounts: 'Login & Account Control',
  gate: 'Gate Entry Register',
  admissions: 'Admissions & Enquiries',
  fees: 'Fee Counter & Receipts',
  academics: 'Timetable, Notices & Courses',
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatINR(amount) {
  return '₹' + Number(amount || 0).toLocaleString('en-IN');
}

function getTodayIstDate(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(Date.now() + offsetDays * 86400000));
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

async function withSubmitLock(form, task) {
  const btn = form?.querySelector('[type="submit"]');
  if (btn?.disabled) return;
  if (btn) btn.disabled = true;
  try {
    return await task();
  } finally {
    if (btn) btn.disabled = false;
  }
}

function formatDateTime(value) {
  if (!value) return '—';
  const normalized = String(value).includes('T') ? String(value) : String(value).replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function sanitizeCsvCell(value) {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function showToast(message, type = 'info') {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

async function apiFetch(url, options = {}, retried = false) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers,
  });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (data?.code === 'REAUTH_REQUIRED' && !retried && await window.SVASecurity.reauthenticate()) {
    return apiFetch(url, options, true);
  }
  if (res.status === 401) {
    window.location.href = '/reception/login.html';
    throw new Error('Session expired');
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

const modalBackdrop = document.getElementById('modalBackdrop');
const modalTitle = document.getElementById('modalTitle');
const modalBody = document.getElementById('modalBody');
let lastFocus = null;

function openModal(title, html) {
  lastFocus = document.activeElement;
  modalTitle.textContent = title;
  modalBody.innerHTML = html;
  modalBackdrop.classList.remove('hidden');
  const focusable = modalBody.querySelector('input, select, button');
  focusable?.focus();
}

function closeModal() {
  modalBackdrop.classList.add('hidden');
  modalBody.innerHTML = '';
  lastFocus?.focus?.();
}

document.getElementById('modalCloseBtn')?.addEventListener('click', closeModal);
modalBackdrop?.addEventListener('click', (e) => {
  if (e.target === modalBackdrop) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !modalBackdrop.classList.contains('hidden')) {
    closeModal();
    return;
  }
  if (
    e.key === '/' &&
    !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) &&
    modalBackdrop.classList.contains('hidden')
  ) {
    e.preventDefault();
    const searchMap = {
      desk: 'quickRegNo',
      accounts: 'userSearchInput',
      gate: 'gateSearchInput',
      fees: 'feeSearchInput',
    };
    const targetId = searchMap[state.activeTab] || 'quickRegNo';
    document.getElementById(targetId)?.focus();
  }
});

function switchTab(tab) {
  state.activeTab = tab;
  document.getElementById('activeTabTitle').textContent = TAB_TITLES[tab] || "Today's Desk";
  document.querySelectorAll('.nav-btn[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tab}`);
  });
  document.getElementById('deskSidebar')?.classList.remove('open');
}

function showCredentialSlipModal(title, details) {
  openModal(
    title,
    `
      <div class="slip-box">
        <div style="text-align:center;margin-bottom:10px;">
          <strong style="color:#0a2463;">SCIENCE VISION ACADEMY</strong><br>
          <span style="font-size:0.78rem;color:#64748b;">One-Time Portal Credential Slip (Change password on first sign-in)</span>
        </div>
        <div class="slip-row"><span>Name</span><strong>${escapeHtml(details.name)}</strong></div>
        <div class="slip-row"><span>Registration / Staff ID</span><span class="mono-code">${escapeHtml(details.regNo)}</span></div>
        <div class="slip-row"><span>Role</span><span>${escapeHtml(String(details.role || '').toUpperCase())}</span></div>
        ${details.batch ? `<div class="slip-row"><span>Batch</span><span>${escapeHtml(details.batch)}</span></div>` : ''}
        <div class="slip-row"><span>Temporary Password</span><span class="mono-code" id="slipTempPass">${escapeHtml(details.tempPassword)}</span></div>
        <div class="slip-row"><span>Portal Login URL</span><span>${escapeHtml(details.loginUrl || '/pages/student-login.html')}</span></div>
      </div>
      <div class="action-row no-print" style="justify-content:flex-end;">
        <button type="button" id="printSlipBtn" class="btn btn-navy btn-sm"><i class="fas fa-print"></i> Print Slip</button>
        <button type="button" id="doneSlipBtn" class="btn btn-primary btn-sm">Done</button>
      </div>
    `
  );
  modalBody.querySelector('#printSlipBtn')?.addEventListener('click', () => window.print());
  modalBody.querySelector('#doneSlipBtn')?.addEventListener('click', closeModal);
}

function openChangeOwnPasswordModal() {
  openModal(
    'Change My Password',
    `
      <form id="changeOwnPassForm">
        <div class="form-field">
          <label for="ownCurrentPass">Current Password</label>
          <input type="password" id="ownCurrentPass" class="form-control" required>
        </div>
        <div class="form-field">
          <label for="ownNewPass">New Password (min 12 chars)</label>
          <input type="password" id="ownNewPass" class="form-control" minlength="12" required>
        </div>
        <div id="ownPassErr" class="alert-error hidden"></div>
        <div class="action-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline btn-sm" id="cancelOwnPassBtn">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Update Password</button>
        </div>
      </form>
    `
  );
  modalBody.querySelector('#cancelOwnPassBtn')?.addEventListener('click', closeModal);
  modalBody.querySelector('#changeOwnPassForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = modalBody.querySelector('#ownPassErr');
    errEl.classList.add('hidden');
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: modalBody.querySelector('#ownCurrentPass').value,
          newPassword: modalBody.querySelector('#ownNewPass').value,
        }),
      });
      state.user = res.user;
      document.getElementById('mustChangeBanner')?.classList.add('hidden');
      closeModal();
      showToast('Password updated successfully.', 'success');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });
}

function canManageTarget(target) {
  if (!state.user || !target) return false;
  if (state.user.role === 'admin') return true;
  return !['admin', 'reception'].includes(target.role);
}

function renderSummary(summary) {
  document.getElementById('kpiCheckedIn').textContent = String(summary.checkedInToday ?? 0);
  document.getElementById('kpiInsideNow').textContent = String(summary.currentlyInside ?? 0);
  document.getElementById('kpiLoginsToday').textContent = String(summary.recentLoginsToday ?? 0);
  document.getElementById('kpiFailedToday').textContent = String(summary.failedLoginsToday ?? 0);
  document.getElementById('kpiPendingFees').textContent = formatINR(summary.pendingFeesTotal ?? 0);
  document.getElementById('kpiPendingCount').textContent = String(summary.pendingFeesCount ?? 0);
  document.getElementById('kpiNewEnquiries').textContent = String(summary.newEnquiries ?? 0);
  document.getElementById('kpiTotalEnquiries').textContent = String(summary.totalEnquiries ?? 0);
}

function renderDeskInside(logs) {
  const inside = (logs || []).filter((l) => !l.check_out_at).slice(0, 10);
  const body = document.getElementById('deskInsideBody');
  if (!inside.length) {
    body.innerHTML = '<tr><td colspan="4" style="color:#64748b;">No members currently checked in.</td></tr>';
    return;
  }
  body.innerHTML = inside
    .map(
      (row) => `
      <tr>
        <td><strong>${escapeHtml(row.visitor_name)}</strong>${row.user_reg_no ? ` <span class="badge badge-muted">${escapeHtml(row.user_reg_no)}</span>` : ''}</td>
        <td>${escapeHtml(String(row.entry_type).toUpperCase())}</td>
        <td>${escapeHtml(formatDateTime(row.check_in_at))}</td>
        <td><button type="button" class="btn btn-outline btn-sm" data-action="check-out" data-id="${row.id}">Check Out</button></td>
      </tr>`
    )
    .join('');
}

function eventBadge(event) {
  const map = {
    login_success: ['badge-success', 'Login OK'],
    login_failed: ['badge-danger', 'Login Failed'],
    login_blocked: ['badge-danger', 'Blocked'],
    force_logout: ['badge-warn', 'Force Logout'],
    password_reset: ['badge-warn', 'Password Reset'],
    password_changed: ['badge-info', 'Password Changed'],
    account_toggled: ['badge-info', 'Status Toggled'],
    logout: ['badge-muted', 'Logout'],
  };
  const [cls, label] = map[event] || ['badge-muted', event];
  return `<span class="badge ${cls}">${escapeHtml(label)}</span>`;
}

function renderDeskSecurity(logs) {
  const body = document.getElementById('deskSecurityBody');
  const recent = (logs || []).slice(0, 10);
  if (!recent.length) {
    body.innerHTML = '<tr><td colspan="4" style="color:#64748b;">No recent login events.</td></tr>';
    return;
  }
  body.innerHTML = recent
    .map(
      (l) => `
      <tr>
        <td>${escapeHtml(formatDateTime(l.created_at))}</td>
        <td><strong>${escapeHtml(l.reg_no || l.identifier)}</strong>${l.user_name ? `<br><span style="font-size:0.78rem;color:#64748b;">${escapeHtml(l.user_name)}</span>` : ''}</td>
        <td>${eventBadge(l.event)}</td>
        <td>${escapeHtml(l.role || '—')}</td>
      </tr>`
    )
    .join('');
}

function renderUsers(users, total) {
  document.getElementById('usersCountLabel').textContent = `${total} accounts`;
  const body = document.getElementById('accountsTableBody');
  if (!users.length) {
    body.innerHTML = '<tr><td colspan="8" style="color:#64748b;">No matching accounts found.</td></tr>';
    return;
  }
  body.innerHTML = users
    .map((u) => {
      const manageable = canManageTarget(u);
      const isSelf = u.id === state.user?.id;
      return `
        <tr>
          <td><span class="mono-code">${escapeHtml(u.reg_no)}</span></td>
          <td>
            <strong>${escapeHtml(u.name)}</strong>
            <div style="font-size:0.76rem;color:#64748b;">${escapeHtml(u.phone || 'No phone')} • ${escapeHtml(u.email || 'No email')}</div>
          </td>
          <td><span class="badge badge-info">${escapeHtml(String(u.role).toUpperCase())}</span></td>
          <td>${escapeHtml(u.batch || u.subject || '—')}</td>
          <td>${escapeHtml(formatDateTime(u.last_login_at))}</td>
          <td>${Number(u.due_amount || 0) > 0 ? `<strong style="color:#b91c1c;">${formatINR(u.due_amount)}</strong>` : '<span class="badge badge-success">Clear</span>'}</td>
          <td>${u.is_active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-danger">Blocked</span>'}</td>
          <td>
            ${
              manageable
                ? `<div class="action-row">
                    ${
                      !isSelf
                        ? `<button type="button" class="btn btn-sm ${u.is_active ? 'btn-danger' : 'btn-success'}" data-action="toggle-user" data-id="${u.id}">${u.is_active ? 'Block' : 'Unblock'}</button>`
                        : ''
                    }
                    <button type="button" class="btn btn-outline btn-sm" data-action="reset-pass" data-id="${u.id}">Reset Pass</button>
                    ${
                      !isSelf
                        ? `<button type="button" class="btn btn-outline btn-sm" data-action="force-logout" data-id="${u.id}">Force Logout</button>`
                        : ''
                    }
                    <button type="button" class="btn btn-navy btn-sm" data-action="edit-user" data-id="${u.id}">Edit</button>
                  </div>`
                : '<span class="badge badge-muted">Admin Protected</span>'
            }
          </td>
        </tr>`;
    })
    .join('');

  const studentOptions = users
    .filter((u) => u.role === 'student')
    .map((s) => `<option value="${s.id}">${escapeHtml(s.reg_no)} — ${escapeHtml(s.name)}</option>`)
    .join('');
  if (studentOptions && !document.getElementById('feeStudentSelect').innerHTML) {
    document.getElementById('feeStudentSelect').innerHTML = studentOptions;
  }
}

async function loadStudentOptions() {
  const res = await apiFetch('/api/reception/users?role=student&status=active&limit=200');
  const students = res.users || [];
  const sel = document.getElementById('feeStudentSelect');
  if (!sel) return;
  const prevVal = sel.value;
  sel.innerHTML = students.length
    ? students.map((s) => `<option value="${s.id}">${escapeHtml(s.reg_no)} — ${escapeHtml(s.name)}</option>`).join('')
    : '<option value="">No active students found</option>';
  if (prevVal && students.some((s) => String(s.id) === String(prevVal))) {
    sel.value = prevVal;
  }
}

function renderAuditLogs(logs) {
  const body = document.getElementById('auditTableBody');
  if (!logs.length) {
    body.innerHTML = '<tr><td colspan="6" style="color:#64748b;">No audit records match your filters.</td></tr>';
    return;
  }
  body.innerHTML = logs
    .map(
      (l) => `
      <tr>
        <td>${escapeHtml(formatDateTime(l.created_at))}</td>
        <td><strong>${escapeHtml(l.reg_no || l.identifier)}</strong>${l.user_name ? ` — ${escapeHtml(l.user_name)}` : ''}</td>
        <td>${escapeHtml(l.role || '—')}</td>
        <td>${eventBadge(l.event)}</td>
        <td>${escapeHtml(l.actor_reg_no ? `${l.actor_reg_no} (${l.actor_name || ''})` : 'Self')}</td>
        <td style="font-size:0.78rem;color:#64748b;">${escapeHtml(l.ip_address || '—')}</td>
      </tr>`
    )
    .join('');
}

function renderEntryLogs(logs) {
  const body = document.getElementById('gateTableBody');
  if (!logs.length) {
    body.innerHTML = '<tr><td colspan="7" style="color:#64748b;">No campus entry records found.</td></tr>';
    return;
  }
  body.innerHTML = logs
    .map(
      (row) => `
      <tr>
        <td>
          <strong>${escapeHtml(row.visitor_name)}</strong>
          <div style="font-size:0.76rem;color:#64748b;">${escapeHtml(row.user_reg_no || row.phone || 'Walk-in')}</div>
        </td>
        <td><span class="badge badge-info">${escapeHtml(String(row.entry_type).toUpperCase())}</span></td>
        <td>${escapeHtml([row.batch, row.purpose].filter(Boolean).join(' • ') || '—')}</td>
        <td>${escapeHtml(formatDateTime(row.check_in_at))}</td>
        <td>${row.check_out_at ? escapeHtml(formatDateTime(row.check_out_at)) : '<span class="badge badge-warn">Inside</span>'}</td>
        <td>${escapeHtml(row.logged_by_name || '—')}</td>
        <td>
          ${
            row.check_out_at
              ? '<span style="color:#64748b;">Completed</span>'
              : `<button type="button" class="btn btn-navy btn-sm" data-action="check-out" data-id="${row.id}">Check Out</button>`
          }
        </td>
      </tr>`
    )
    .join('');
}

function renderEnquiries(enquiries) {
  const body = document.getElementById('enquiriesTableBody');
  if (!enquiries.length) {
    body.innerHTML = '<tr><td colspan="6" style="color:#64748b;">No enquiries yet.</td></tr>';
    return;
  }
  body.innerHTML = enquiries
    .map(
      (e) => `
      <tr>
        <td><strong>${escapeHtml(e.first_name)} ${escapeHtml(e.last_name || '')}</strong></td>
        <td>${escapeHtml(e.course)}</td>
        <td>${escapeHtml(e.phone)}<br><span style="font-size:0.76rem;color:#64748b;">${escapeHtml(e.email)}</span></td>
        <td>${escapeHtml(e.message)}</td>
        <td>
          <select class="form-control enq-status-sel" data-action="enq-status" data-id="${e.id}" style="padding:4px 8px;">
            <option value="new" ${e.status === 'new' ? 'selected' : ''}>New</option>
            <option value="contacted" ${e.status === 'contacted' ? 'selected' : ''}>Contacted</option>
            <option value="enrolled" ${e.status === 'enrolled' ? 'selected' : ''}>Enrolled</option>
          </select>
        </td>
        <td>
          ${
            e.status === 'enrolled'
              ? '<span class="badge badge-success">Enrolled</span>'
              : `<button type="button" class="btn btn-primary btn-sm" data-action="convert-enquiry" data-id="${e.id}">Convert → Student</button>`
          }
        </td>
      </tr>`
    )
    .join('');
}

function renderScholarships(scholarships) {
  const body = document.getElementById('scholarshipsTableBody');
  if (!scholarships.length) {
    body.innerHTML = '<tr><td colspan="6" style="color:#64748b;">No scholarship registrations yet.</td></tr>';
    return;
  }
  body.innerHTML = scholarships
    .map(
      (s) => `
      <tr>
        <td><span class="mono-code">${escapeHtml(s.roll_number)}</span></td>
        <td><strong>${escapeHtml(s.student_name)}</strong></td>
        <td>${escapeHtml(s.current_class)}</td>
        <td>${escapeHtml(s.school_name || '—')}</td>
        <td>${escapeHtml(s.phone)}</td>
        <td>
          <select class="form-control" data-action="sch-status" data-id="${s.id}" style="padding:4px 8px;">
            <option value="registered" ${s.status === 'registered' ? 'selected' : ''}>Registered</option>
            <option value="appeared" ${s.status === 'appeared' ? 'selected' : ''}>Appeared</option>
            <option value="awarded" ${s.status === 'awarded' ? 'selected' : ''}>Awarded</option>
          </select>
        </td>
      </tr>`
    )
    .join('');
}

function renderFees(fees) {
  const body = document.getElementById('feesTableBody');
  if (!fees.length) {
    body.innerHTML = '<tr><td colspan="7" style="color:#64748b;">No fee installments found.</td></tr>';
    return;
  }
  body.innerHTML = fees
    .map(
      (f) => `
      <tr>
        <td>
          <strong>${escapeHtml(f.student_name)}</strong>
          <div style="font-size:0.76rem;color:#64748b;">${escapeHtml(f.student_reg_no)} • ${escapeHtml(f.student_batch || '—')}</div>
        </td>
        <td>#${escapeHtml(f.installment_no)} — ${escapeHtml(f.label)}</td>
        <td><strong>${formatINR(f.amount_inr)}</strong></td>
        <td>${escapeHtml(f.due_date)}</td>
        <td>
          ${
            f.status === 'paid'
              ? '<span class="badge badge-success">Paid</span>'
              : `<span class="badge badge-warn">${escapeHtml(String(f.status).toUpperCase())}</span>`
          }
        </td>
        <td>
          ${
            f.receipt_no
              ? `<span class="mono-code">${escapeHtml(f.receipt_no)}</span><div style="font-size:0.74rem;color:#64748b;">${escapeHtml(String(f.payment_method || '').toUpperCase())}</div>`
              : '—'
          }
        </td>
        <td>
          ${
            f.status === 'paid'
              ? f.order_id
                ? `<a class="btn btn-outline btn-sm" href="/api/payments/receipt/${encodeURIComponent(f.order_id)}" target="_blank" rel="noopener"><i class="fas fa-file-pdf"></i> Receipt PDF</a>`
                : '<span class="badge badge-muted">Recorded</span>'
              : `<button type="button" class="btn btn-primary btn-sm" data-action="collect-fee" data-id="${f.id}">Collect Counter Payment</button>`
          }
        </td>
      </tr>`
    )
    .join('');
}

function renderTimetable(slots) {
  const body = document.getElementById('timetableBody');
  if (!slots.length) {
    body.innerHTML = '<tr><td colspan="7" style="color:#64748b;">No timetable slots configured.</td></tr>';
    return;
  }
  body.innerHTML = slots
    .map(
      (s) => `
      <tr>
        <td><strong>${escapeHtml(s.batch)}</strong></td>
        <td>${escapeHtml(s.day_of_week)}</td>
        <td>${escapeHtml(s.start_time)} – ${escapeHtml(s.end_time)}</td>
        <td>${escapeHtml(s.subject)}</td>
        <td>${escapeHtml(s.faculty_name)}</td>
        <td>${escapeHtml(s.room)}</td>
        <td><button type="button" class="btn btn-danger btn-sm" data-action="delete-slot" data-id="${s.id}">Delete</button></td>
      </tr>`
    )
    .join('');
}

function renderCalendar(events) {
  const body = document.getElementById('calendarBody');
  if (!events.length) {
    body.innerHTML = '<tr><td colspan="6" style="color:#64748b;">No calendar events scheduled.</td></tr>';
    return;
  }
  body.innerHTML = events
    .map(
      (ev) => `
      <tr>
        <td><strong>${escapeHtml(ev.event_date)}</strong></td>
        <td>${escapeHtml(ev.title)}</td>
        <td><span class="badge badge-info">${escapeHtml(String(ev.event_type).toUpperCase())}</span></td>
        <td>${escapeHtml(ev.batch || 'all')}</td>
        <td>${escapeHtml(ev.description || '—')}</td>
        <td><button type="button" class="btn btn-danger btn-sm" data-action="delete-event" data-id="${ev.id}">Remove</button></td>
      </tr>`
    )
    .join('');
}

function renderCourses(courses) {
  const body = document.getElementById('coursesBody');
  if (!courses.length) {
    body.innerHTML = '<tr><td colspan="6" style="color:#64748b;">No courses available.</td></tr>';
    return;
  }
  body.innerHTML = courses
    .map(
      (c) => `
      <tr>
        <td><span class="mono-code">${escapeHtml(c.slug)}</span></td>
        <td><strong>${escapeHtml(c.title)}</strong></td>
        <td>${escapeHtml(c.category)}</td>
        <td>${escapeHtml(c.batch_timing)}</td>
        <td>${formatINR(c.fee_amount)}</td>
        <td>${escapeHtml(c.duration)}</td>
      </tr>`
    )
    .join('');
}

function renderNotices(notices) {
  const body = document.getElementById('noticesBody');
  if (!body) return;
  if (!notices.length) {
    body.innerHTML = '<tr><td colspan="6" style="color:#64748b;">No notices published yet.</td></tr>';
    return;
  }
  body.innerHTML = notices
    .map(
      (n) => `
      <tr>
        <td>${escapeHtml(formatDateTime(n.published_at))}</td>
        <td><strong>${escapeHtml(n.title)}</strong></td>
        <td><span class="badge badge-info">${escapeHtml(String(n.category || 'general').toUpperCase())}</span></td>
        <td><span class="badge ${n.priority === 'urgent' ? 'badge-danger' : n.priority === 'important' ? 'badge-warn' : 'badge-muted'}">${escapeHtml(String(n.priority || 'normal').toUpperCase())}</span></td>
        <td>${escapeHtml(String(n.target_role || 'all').toUpperCase())}</td>
        <td>${escapeHtml(n.body)}</td>
      </tr>`
    )
    .join('');
}

async function loadUsers() {
  const params = new URLSearchParams({
    search: document.getElementById('userSearchInput').value.trim(),
    role: document.getElementById('userRoleFilter').value,
    status: document.getElementById('userStatusFilter').value,
    limit: '100',
  });
  const res = await apiFetch(`/api/reception/users?${params.toString()}`);
  state.users = res.users || [];
  renderUsers(state.users, res.total ?? state.users.length);
}

async function loadAuditLogs() {
  const params = new URLSearchParams({
    search: document.getElementById('auditSearchInput').value.trim(),
    event: document.getElementById('auditEventFilter').value,
    date: document.getElementById('auditDateFilter').value,
    limit: '50',
  });
  const res = await apiFetch(`/api/reception/login-logs?${params.toString()}`);
  state.loginLogs = res.logs || [];
  renderAuditLogs(state.loginLogs);
  renderDeskSecurity(state.loginLogs);
}

async function loadEntryLogs() {
  const params = new URLSearchParams({
    search: document.getElementById('gateSearchInput').value.trim(),
    entryType: document.getElementById('gateTypeFilter').value,
    date: document.getElementById('gateDateFilter').value,
    openOnly: document.getElementById('gateOpenOnlyFilter').checked ? 'true' : 'false',
    limit: '150',
  });
  const res = await apiFetch(`/api/reception/entry-logs?${params.toString()}`);
  state.entryLogs = res.logs || [];
  renderEntryLogs(state.entryLogs);
  renderDeskInside(state.entryLogs);
}

async function loadFees() {
  const params = new URLSearchParams({
    search: document.getElementById('feeSearchInput').value.trim(),
    status: document.getElementById('feeStatusFilter').value,
    limit: '100',
  });
  const res = await apiFetch(`/api/reception/fees?${params.toString()}`);
  state.fees = res.fees || [];
  renderFees(state.fees);
}

async function refreshAll() {
  const [summaryRes, enqRes, schRes, ttRes, calRes, noticeRes, courseRes] = await Promise.all([
    apiFetch('/api/reception/summary'),
    apiFetch('/api/reception/enquiries'),
    apiFetch('/api/reception/scholarships'),
    apiFetch('/api/reception/timetable'),
    apiFetch('/api/reception/calendar'),
    apiFetch('/api/reception/notices'),
    apiFetch('/api/reception/courses'),
    loadUsers(),
    loadStudentOptions(),
    loadAuditLogs(),
    loadEntryLogs(),
    loadFees(),
  ]);

  renderSummary(summaryRes.summary || {});
  state.enquiries = enqRes.enquiries || [];
  state.scholarships = schRes.scholarships || [];
  state.timetable = ttRes.timetable || [];
  state.calendar = calRes.events || [];
  state.notices = noticeRes.notices || [];
  state.courses = courseRes.courses || [];

  renderEnquiries(state.enquiries);
  renderScholarships(state.scholarships);
  renderTimetable(state.timetable);
  renderCalendar(state.calendar);
  renderNotices(state.notices);
  renderCourses(state.courses);
}

function openEditUserModal(user) {
  const isAdmin = state.user?.role === 'admin';
  openModal(
    `Edit Account — ${user.reg_no}`,
    `
      <form id="editUserForm">
        <div class="form-field">
          <label for="editName">Full Name</label>
          <input type="text" id="editName" class="form-control" value="${escapeHtml(user.name)}" required>
        </div>
        <div class="form-field">
          <label for="editPhone">Phone</label>
          <input type="text" id="editPhone" class="form-control" value="${escapeHtml(user.phone || '')}">
        </div>
        <div class="form-field">
          <label for="editEmail">Email</label>
          <input type="email" id="editEmail" class="form-control" value="${escapeHtml(user.email || '')}">
        </div>
        <div class="form-field">
          <label for="editBatch">Batch</label>
          <input type="text" id="editBatch" class="form-control" value="${escapeHtml(user.batch || '')}">
        </div>
        <div class="form-field">
          <label for="editSubject">Subject / Department</label>
          <input type="text" id="editSubject" class="form-control" value="${escapeHtml(user.subject || '')}">
        </div>
        <div class="form-field">
          <label for="editQualification">Qualification</label>
          <input type="text" id="editQualification" class="form-control" value="${escapeHtml(user.qualification || '')}">
        </div>
        ${
          isAdmin
            ? `<div class="form-field">
                <label for="editRole">Role (Admin Only)</label>
                <select id="editRole" class="form-control">
                  <option value="student" ${user.role === 'student' ? 'selected' : ''}>Student</option>
                  <option value="faculty" ${user.role === 'faculty' ? 'selected' : ''}>Faculty</option>
                  <option value="reception" ${user.role === 'reception' ? 'selected' : ''}>Reception</option>
                  <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Admin</option>
                </select>
              </div>`
            : ''
        }
        <div class="action-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline btn-sm" id="cancelEditUserBtn">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Save Changes</button>
        </div>
      </form>
    `
  );
  modalBody.querySelector('#cancelEditUserBtn')?.addEventListener('click', closeModal);
  modalBody.querySelector('#editUserForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    withSubmitLock(e.currentTarget, async () => {
      const payload = {
        name: modalBody.querySelector('#editName').value.trim(),
        phone: modalBody.querySelector('#editPhone').value.trim(),
        email: modalBody.querySelector('#editEmail').value.trim(),
        batch: modalBody.querySelector('#editBatch').value.trim(),
        subject: modalBody.querySelector('#editSubject').value.trim(),
        qualification: modalBody.querySelector('#editQualification').value.trim(),
      };
      if (isAdmin) {
        payload.role = modalBody.querySelector('#editRole').value;
      }
      try {
        const res = await apiFetch(`/api/reception/users/${user.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        closeModal();
        showToast(res.message, 'success');
        await refreshAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function openConvertEnquiryModal(enquiry) {
  const fullName = `${enquiry.first_name} ${enquiry.last_name || ''}`.trim();
  const defaultDue = getTodayIstDate(7);
  openModal(
    `Convert Enquiry → Student`,
    `
      <form id="convertEnquiryForm">
        <div class="form-field">
          <label for="convName">Student Full Name *</label>
          <input type="text" id="convName" class="form-control" value="${escapeHtml(fullName)}" required>
        </div>
        <div class="form-field">
          <label for="convRegNo">Registration ID (leave blank to auto-assign)</label>
          <input type="text" id="convRegNo" class="form-control" placeholder="e.g. SVA2026050">
        </div>
        <div class="form-field">
          <label for="convBatch">Batch / Course *</label>
          <input type="text" id="convBatch" class="form-control" value="${escapeHtml(enquiry.course)}" required>
        </div>
        <div class="form-field">
          <label for="convEmail">Email</label>
          <input type="email" id="convEmail" class="form-control" value="${escapeHtml(enquiry.email || '')}">
        </div>
        <div class="form-field">
          <label for="convPhone">Phone</label>
          <input type="tel" id="convPhone" class="form-control" value="${escapeHtml(enquiry.phone || '')}">
        </div>
        <div style="border-top:1px solid #e2e8f0;margin:12px 0;padding-top:10px;">
          <label class="checkbox-row">
            <input type="checkbox" id="convAddFeeCheck">
            <span>Schedule 1st fee installment immediately</span>
          </label>
          <div id="convFeeFields" class="hidden">
            <div class="form-field">
              <label for="convFeeLabel">Installment Label</label>
              <input type="text" id="convFeeLabel" class="form-control" value="1st Installment (Admission & Tuition)">
            </div>
            <div class="form-field">
              <label for="convFeeAmount">Amount (INR)</label>
              <input type="number" id="convFeeAmount" class="form-control" min="1" value="15000">
            </div>
            <div class="form-field">
              <label for="convFeeDue">Due Date</label>
              <input type="date" id="convFeeDue" class="form-control" value="${escapeHtml(defaultDue)}">
            </div>
          </div>
        </div>
        <div class="action-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline btn-sm" id="cancelConvertBtn">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Convert &amp; Generate Slip</button>
        </div>
      </form>
    `
  );
  modalBody.querySelector('#cancelConvertBtn')?.addEventListener('click', closeModal);
  const feeCheck = modalBody.querySelector('#convAddFeeCheck');
  const feeFields = modalBody.querySelector('#convFeeFields');
  feeCheck?.addEventListener('change', () => {
    feeFields.classList.toggle('hidden', !feeCheck.checked);
  });
  modalBody.querySelector('#convertEnquiryForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    withSubmitLock(formEl, async () => {
      const payload = {
        name: modalBody.querySelector('#convName').value.trim(),
        regNo: modalBody.querySelector('#convRegNo').value.trim(),
        batch: modalBody.querySelector('#convBatch').value.trim(),
        email: modalBody.querySelector('#convEmail').value.trim(),
        phone: modalBody.querySelector('#convPhone').value.trim(),
      };
      if (feeCheck.checked) {
        payload.installment = {
          installmentNo: 1,
          label: modalBody.querySelector('#convFeeLabel').value.trim(),
          amountInr: Number(modalBody.querySelector('#convFeeAmount').value),
          dueDate: modalBody.querySelector('#convFeeDue').value,
        };
      }
      try {
        const res = await apiFetch(`/api/reception/enquiries/${enquiry.id}/convert`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await refreshAll();
        showCredentialSlipModal('Student Account Provisioned', {
          name: res.student.name,
          regNo: res.student.reg_no,
          role: res.student.role,
          batch: res.student.batch,
          tempPassword: res.tempPassword,
        });
        showToast('Enquiry converted to student account!', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function openCollectFeeModal(fee) {
  openModal(
    `Collect Counter Fee — ${fee.student_reg_no}`,
    `
      <div class="slip-box" style="margin-bottom:14px;">
        <div class="slip-row"><span>Student</span><strong>${escapeHtml(fee.student_name)}</strong></div>
        <div class="slip-row"><span>Installment</span><span>#${escapeHtml(fee.installment_no)} — ${escapeHtml(fee.label)}</span></div>
        <div class="slip-row"><span>Amount Due</span><strong style="color:#0a2463;">${formatINR(fee.amount_inr)}</strong></div>
      </div>
      <form id="collectOfflineFeeForm">
        <div class="form-field">
          <label for="offlineMethod">Payment Method *</label>
          <select id="offlineMethod" class="form-control" required>
            <option value="cash">Cash (Reception Counter)</option>
            <option value="upi_desk">UPI (Desk QR)</option>
            <option value="cheque">Cheque</option>
          </select>
        </div>
        <div class="form-field">
          <label for="offlineRef">UTR / Cheque / Receipt Reference (optional)</label>
          <input type="text" id="offlineRef" class="form-control" placeholder="e.g. UTR40981234 or Cheque #4512">
        </div>
        <div class="form-field">
          <label for="offlineNotes">Counter Notes (optional)</label>
          <input type="text" id="offlineNotes" class="form-control" placeholder="Collected at front desk">
        </div>
        <div class="action-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline btn-sm" id="cancelCollectBtn">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Confirm &amp; Generate Receipt</button>
        </div>
      </form>
    `
  );
  modalBody.querySelector('#cancelCollectBtn')?.addEventListener('click', closeModal);
  modalBody.querySelector('#collectOfflineFeeForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    withSubmitLock(e.currentTarget, async () => {
      try {
        const res = await apiFetch(`/api/reception/fees/${fee.id}/record-offline`, {
          method: 'POST',
          body: JSON.stringify({
            method: modalBody.querySelector('#offlineMethod').value,
            referenceNo: modalBody.querySelector('#offlineRef').value.trim(),
            notes: modalBody.querySelector('#offlineNotes').value.trim(),
          }),
        });
        await refreshAll();
        openModal(
          'Official Fee Receipt Generated',
          `
            <div class="slip-box">
              <div class="slip-row"><span>Receipt Number</span><span class="mono-code">${escapeHtml(res.receiptNo)}</span></div>
              <div class="slip-row"><span>Student</span><strong>${escapeHtml(fee.student_name)} (${escapeHtml(fee.student_reg_no)})</strong></div>
              <div class="slip-row"><span>Amount Paid</span><strong>${formatINR(fee.amount_inr)}</strong></div>
              <div class="slip-row"><span>Method</span><span>${escapeHtml(String(res.payment?.method || '').toUpperCase())}</span></div>
            </div>
            <div class="action-row" style="justify-content:flex-end;">
              <a class="btn btn-navy btn-sm" href="${escapeHtml(res.receiptUrl)}" target="_blank" rel="noopener"><i class="fas fa-file-pdf"></i> Download / Print PDF</a>
              <button type="button" class="btn btn-primary btn-sm" id="closeReceiptModalBtn">Done</button>
            </div>
          `
        );
        modalBody.querySelector('#closeReceiptModalBtn')?.addEventListener('click', closeModal);
        showToast(`Fee recorded (${res.receiptNo})`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function exportGateCsv() {
  const headers = ['ID', 'Name', 'Reg No', 'Phone', 'Type', 'Batch', 'Purpose', 'Check-In', 'Check-Out', 'Logged By'];
  const rows = (state.entryLogs || []).map((r) => [
    r.id,
    r.visitor_name,
    r.user_reg_no || '',
    r.phone || '',
    r.entry_type,
    r.batch || '',
    r.purpose || '',
    r.check_in_at || '',
    r.check_out_at || '',
    r.logged_by_name || '',
  ]);
  const csv = [headers, ...rows].map((row) => row.map(sanitizeCsvCell).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `sva_campus_entry_logs_${getTodayIstDate()}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function bindEvents() {
  document.getElementById('mobileMenuBtn')?.addEventListener('click', () => {
    document.getElementById('deskSidebar')?.classList.toggle('open');
  });

  document.querySelectorAll('.nav-btn[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('refreshAllBtn')?.addEventListener('click', () => {
    refreshAll().then(() => showToast('Desk data refreshed', 'info')).catch((e) => showToast(e.message, 'error'));
  });

  document.getElementById('openChangePassBtn')?.addEventListener('click', openChangeOwnPasswordModal);
  document.getElementById('bannerChangePassBtn')?.addEventListener('click', openChangeOwnPasswordModal);

  document.getElementById('logoutBtn')?.addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {
      // ignore
    }
    window.location.href = '/reception/login.html';
  });

  // Quick check-in
  document.getElementById('quickCheckInForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      try {
        const res = await apiFetch('/api/reception/entry-logs/check-in', {
          method: 'POST',
          body: JSON.stringify({
            regNo: document.getElementById('quickRegNo').value.trim(),
            purpose: document.getElementById('quickPurpose').value.trim(),
          }),
        });
        e.target.reset();
        showToast(res.message, 'success');
        await refreshAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Gate check-in
  document.getElementById('gateCheckInForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      try {
        const res = await apiFetch('/api/reception/entry-logs/check-in', {
          method: 'POST',
          body: JSON.stringify({
            regNo: document.getElementById('gateRegNo').value.trim() || undefined,
            visitorName: document.getElementById('gateVisitorName').value.trim() || undefined,
            phone: document.getElementById('gatePhone').value.trim(),
            entryType: document.getElementById('gateType').value,
            purpose: document.getElementById('gatePurpose').value.trim(),
          }),
        });
        e.target.reset();
        showToast(res.message, 'success');
        await refreshAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.getElementById('exportGateCsvBtn')?.addEventListener('click', exportGateCsv);

  // Provision user
  document.getElementById('provisionUserForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawPass = document.getElementById('provPassword').value;
    await withSubmitLock(e.target, async () => {
      try {
        const res = await apiFetch('/api/reception/users', {
          method: 'POST',
          body: JSON.stringify({
            regNo: document.getElementById('provRegNo').value.trim(),
            name: document.getElementById('provName').value.trim(),
            email: document.getElementById('provEmail').value.trim(),
            phone: document.getElementById('provPhone').value.trim(),
            role: document.getElementById('provRole').value,
            batch: document.getElementById('provBatch').value.trim(),
            password: rawPass || undefined,
            generateTempPassword: !rawPass,
          }),
        });
        e.target.reset();
        await refreshAll();
        if (res.tempPassword) {
          showCredentialSlipModal('New Account Credentials', {
            name: res.user.name,
            regNo: res.user.reg_no,
            role: res.user.role,
            batch: res.user.batch,
            tempPassword: res.tempPassword,
            loginUrl: res.user.role === 'reception' ? '/reception/login.html' : '/pages/student-login.html',
          });
        }
        showToast('Account created!', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Filters
  document.getElementById('applyUserFilterBtn')?.addEventListener('click', () => loadUsers().catch((e) => showToast(e.message, 'error')));
  document.getElementById('userSearchInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadUsers().catch((err) => showToast(err.message, 'error'));
  });
  document.getElementById('applyAuditFilterBtn')?.addEventListener('click', () => loadAuditLogs().catch((e) => showToast(e.message, 'error')));
  document.getElementById('applyGateFilterBtn')?.addEventListener('click', () => loadEntryLogs().catch((e) => showToast(e.message, 'error')));
  document.getElementById('applyFeeFilterBtn')?.addEventListener('click', () => loadFees().catch((e) => showToast(e.message, 'error')));

  // Walk-in enquiry
  document.getElementById('walkInEnquiryForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      try {
        const res = await apiFetch('/api/reception/enquiries', {
          method: 'POST',
          body: JSON.stringify({
            firstName: document.getElementById('enqFirstName').value.trim(),
            lastName: document.getElementById('enqLastName').value.trim(),
            email: document.getElementById('enqEmail').value.trim(),
            phone: document.getElementById('enqPhone').value.trim(),
            course: document.getElementById('enqCourse').value.trim(),
            message: document.getElementById('enqMessage').value.trim(),
          }),
        });
        e.target.reset();
        showToast(res.message, 'success');
        await refreshAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Schedule fee
  document.getElementById('scheduleFeeForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      try {
        const res = await apiFetch('/api/reception/fees', {
          method: 'POST',
          body: JSON.stringify({
            studentId: Number(document.getElementById('feeStudentSelect').value),
            installmentNo: Number(document.getElementById('feeInstallmentNo').value),
            label: document.getElementById('feeLabel').value.trim(),
            amountInr: Number(document.getElementById('feeAmount').value),
            dueDate: document.getElementById('feeDueDate').value,
          }),
        });
        e.target.reset();
        showToast(res.message, 'success');
        await refreshAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Publish notice
  document.getElementById('publishNoticeForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      try {
        const res = await apiFetch('/api/reception/notices', {
          method: 'POST',
          body: JSON.stringify({
            title: document.getElementById('noticeTitle').value.trim(),
            category: document.getElementById('noticeCategory').value,
            priority: document.getElementById('noticePriority').value,
            targetRole: document.getElementById('noticeTarget').value,
            body: document.getElementById('noticeBody').value.trim(),
          }),
        });
        e.target.reset();
        showToast(res.message, 'success');
        await refreshAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Calendar event
  document.getElementById('addCalendarForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      try {
        const res = await apiFetch('/api/reception/calendar', {
          method: 'POST',
          body: JSON.stringify({
            title: document.getElementById('calTitle').value.trim(),
            eventDate: document.getElementById('calDate').value,
            eventType: document.getElementById('calType').value,
            batch: document.getElementById('calBatch').value.trim() || 'all',
            description: document.getElementById('calDesc').value.trim(),
          }),
        });
        e.target.reset();
        showToast(res.message, 'success');
        await refreshAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Timetable slot
  document.getElementById('addTimetableForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      try {
        const res = await apiFetch('/api/reception/timetable', {
          method: 'POST',
          body: JSON.stringify({
            batch: document.getElementById('ttBatch').value.trim(),
            dayOfWeek: document.getElementById('ttDay').value,
            startTime: document.getElementById('ttStart').value.trim(),
            endTime: document.getElementById('ttEnd').value.trim(),
            subject: document.getElementById('ttSubject').value.trim(),
            facultyName: document.getElementById('ttFaculty').value.trim(),
            room: document.getElementById('ttRoom').value.trim(),
          }),
        });
        e.target.reset();
        showToast(res.message, 'success');
        await refreshAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Admin-only course form
  document.getElementById('addCourseForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      try {
        const res = await apiFetch('/api/reception/courses', {
          method: 'POST',
          body: JSON.stringify({
            slug: document.getElementById('courseSlug').value.trim(),
            title: document.getElementById('courseTitle').value.trim(),
            category: document.getElementById('courseCategory').value,
            batchTiming: document.getElementById('courseTiming').value.trim(),
            feeAmount: Number(document.getElementById('courseFee').value),
            duration: document.getElementById('courseDuration').value.trim(),
            description: document.getElementById('courseDesc').value.trim(),
          }),
        });
        e.target.reset();
        showToast(res.message, 'success');
        await refreshAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Delegated click & change handlers
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.action;
    const id = Number(btn.dataset.id);

    if (action === 'edit-user') {
      const target = state.users.find((u) => u.id === id);
      if (target) openEditUserModal(target);
      return;
    }
    if (action === 'convert-enquiry') {
      const enq = state.enquiries.find((item) => item.id === id);
      if (enq) openConvertEnquiryModal(enq);
      return;
    }
    if (action === 'collect-fee') {
      const fee = state.fees.find((f) => f.id === id);
      if (fee) openCollectFeeModal(fee);
      return;
    }

    btn.disabled = true;
    try {
      if (action === 'check-out') {
        const res = await apiFetch(`/api/reception/entry-logs/${id}/check-out`, { method: 'PATCH' });
        showToast(res.message, 'success');
        await refreshAll();
      } else if (action === 'toggle-user') {
        const res = await apiFetch(`/api/reception/users/${id}/toggle-active`, { method: 'PATCH' });
        showToast(res.message, 'success');
        await refreshAll();
      } else if (action === 'reset-pass') {
        const res = await apiFetch(`/api/reception/users/${id}/reset-password`, { method: 'POST', body: JSON.stringify({}) });
        await refreshAll();
        showCredentialSlipModal('Temporary Password Issued', {
          name: res.user.name,
          regNo: res.user.reg_no,
          role: res.user.role,
          batch: res.user.batch,
          tempPassword: res.tempPassword,
          loginUrl: res.user.role === 'reception' ? '/reception/login.html' : '/pages/student-login.html',
        });
      } else if (action === 'force-logout') {
        const res = await apiFetch(`/api/reception/users/${id}/force-logout`, { method: 'POST' });
        showToast(res.message, 'warn');
        await refreshAll();
      } else if (action === 'delete-slot') {
        const res = await apiFetch(`/api/reception/timetable/${id}`, { method: 'DELETE' });
        showToast(res.message, 'info');
        await refreshAll();
      } else if (action === 'delete-event') {
        const res = await apiFetch(`/api/reception/calendar/${id}`, { method: 'DELETE' });
        showToast(res.message, 'info');
        await refreshAll();
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });

  document.addEventListener('change', async (e) => {
    const sel = e.target.closest('select[data-action]');
    if (!sel) return;
    const action = sel.dataset.action;
    const id = Number(sel.dataset.id);
    try {
      if (action === 'enq-status') {
        await apiFetch(`/api/reception/enquiries/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: sel.value }),
        });
        showToast('Enquiry status updated', 'success');
        await refreshAll();
      } else if (action === 'sch-status') {
        await apiFetch(`/api/reception/scholarships/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: sel.value }),
        });
        showToast('Scholarship status updated', 'success');
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function init() {
  try {
    const { user } = await apiFetch('/api/auth/me');
    if (!user || !['admin', 'reception'].includes(user.role)) {
      window.location.href = '/reception/login.html';
      return;
    }
    state.user = user;
    document.getElementById('staffName').textContent = user.name;
    document.getElementById('staffRegNo').textContent = `ID: ${user.reg_no}`;
    document.getElementById('staffRoleBadge').textContent = user.role.toUpperCase();

    if (user.must_change_password) {
      document.getElementById('mustChangeBanner')?.classList.remove('hidden');
    }

    if (user.role === 'admin') {
      document.getElementById('adminPortalNavItem')?.classList.remove('hidden');
      document.getElementById('addCourseForm')?.classList.remove('hidden');
      document.getElementById('courseAdminNote').textContent = 'Admin write access enabled';
      document.getElementById('provisionScopeHint').textContent = 'All roles (Admin)';
    } else {
      document.querySelectorAll('#provRole option[data-admin-only="true"]').forEach((opt) => {
        opt.disabled = true;
      });
    }

    bindEvents();
    await refreshAll();
  } catch {
    window.location.href = '/reception/login.html';
  }
}

init();
