(function () {
  const esc = window.SVA.escapeHtml;

  async function refreshAll() {
    const [usersRes, enqRes, schRes, coursesRes] = await Promise.all([
      window.SVA.apiFetch("/api/admin/users"),
      window.SVA.apiFetch("/api/admin/enquiries"),
      window.SVA.apiFetch("/api/admin/scholarships"),
      window.SVA.apiFetch("/api/public/courses"),
    ]);

    const users = usersRes.users || [];
    const students = users.filter((u) => u.role === "student");
    const enquiries = enqRes.enquiries || [];
    const scholarships = schRes.scholarships || [];
    const courses = coursesRes.courses || [];

    document.getElementById("statUsers").textContent = String(users.length);
    document.getElementById("statStudents").textContent = String(students.length);
    document.getElementById("statEnquiries").textContent = String(enquiries.length);
    document.getElementById("statScholarships").textContent = String(scholarships.length);

    const usersBody = document.getElementById("usersTableBody");
    usersBody.innerHTML = users
      .map(
        (u) => `
      <tr>
        <td><strong>${esc(u.reg_no)}</strong></td>
        <td>${esc(u.name)}</td>
        <td>${esc(u.role.toUpperCase())}</td>
        <td>${esc(u.batch || u.subject || "—")}</td>
        <td>${esc(u.email || "—")}</td>
        <td><strong style="color:${u.is_active ? "#16a34a" : "#dc2626"};">${u.is_active ? "Active" : "Disabled"}</strong></td>
        <td><button type="button" class="btn-secondary toggle-user-btn" data-id="${u.id}" style="padding:5px 10px;font-size:0.8rem;">${u.is_active ? "Disable" : "Activate"}</button></td>
      </tr>`
      )
      .join("");

    usersBody.querySelectorAll(".toggle-user-btn").forEach((btn) => {
      btn.onclick = async () => {
        await window.SVA.withSubmitLock(btn, async () => {
          try {
            const res = await window.SVA.apiFetch(`/api/admin/users/${btn.dataset.id}/toggle-active`, { method: "PATCH" });
            window.SVA.showToast(res.message, "success");
            await refreshAll();
          } catch (err) {
            window.SVA.showToast(err.message, "error");
          }
        });
      };
    });

    document.getElementById("coursesTableBody").innerHTML = courses.length
      ? courses
          .map(
            (c) => `
        <tr>
          <td>${esc(c.slug)}</td>
          <td><strong>${esc(c.title)}</strong></td>
          <td>${esc(c.category)}</td>
          <td>${esc(c.batch_timing)}</td>
          <td>${window.SVA.formatINR(c.fee_amount)}</td>
          <td>${esc(c.duration)}</td>
        </tr>`
          )
          .join("")
      : `<tr><td colspan="6">No courses configured.</td></tr>`;

    document.getElementById("feeStudentId").innerHTML = students
      .map((s) => `<option value="${s.id}">${esc(s.reg_no)} — ${esc(s.name)}</option>`)
      .join("");

    const enqBody = document.getElementById("enquiriesTableBody");
    enqBody.innerHTML = enquiries.length
      ? enquiries
          .map(
            (e) => `
        <tr>
          <td>${esc(e.first_name)} ${esc(e.last_name || "")}</td>
          <td>${esc(e.course)}</td>
          <td>${esc(e.phone)}</td>
          <td>${esc(e.email)}</td>
          <td>${esc(e.message)}</td>
          <td>
            <select class="enq-status-sel" data-id="${e.id}" style="padding:4px 8px;font-size:0.82rem;">
              <option value="new" ${e.status === "new" ? "selected" : ""}>New</option>
              <option value="contacted" ${e.status === "contacted" ? "selected" : ""}>Contacted</option>
              <option value="enrolled" ${e.status === "enrolled" ? "selected" : ""}>Enrolled</option>
            </select>
          </td>
        </tr>`
          )
          .join("")
      : `<tr><td colspan="6">No enquiries yet.</td></tr>`;

    enqBody.querySelectorAll(".enq-status-sel").forEach((sel) => {
      sel.onchange = async () => {
        try {
          await window.SVA.apiFetch(`/api/admin/enquiries/${sel.dataset.id}`, {
            method: "PATCH",
            body: JSON.stringify({ status: sel.value }),
          });
          window.SVA.showToast("Enquiry status updated.", "success");
        } catch (err) {
          window.SVA.showToast(err.message, "error");
        }
      };
    });

    const schBody = document.getElementById("scholarshipsTableBody");
    schBody.innerHTML = scholarships.length
      ? scholarships
          .map(
            (s) => `
        <tr>
          <td><strong>${esc(s.roll_number)}</strong></td>
          <td>${esc(s.student_name)}</td>
          <td>${esc(s.current_class)}</td>
          <td>${esc(s.school_name || "—")}</td>
          <td>${esc(s.phone)}</td>
          <td>
            <select class="sch-status-sel" data-id="${s.id}" style="padding:4px 8px;font-size:0.82rem;">
              <option value="registered" ${s.status === "registered" ? "selected" : ""}>Registered</option>
              <option value="appeared" ${s.status === "appeared" ? "selected" : ""}>Appeared</option>
              <option value="awarded" ${s.status === "awarded" ? "selected" : ""}>Awarded</option>
            </select>
          </td>
        </tr>`
          )
          .join("")
      : `<tr><td colspan="6">No scholarship registrations yet.</td></tr>`;

    schBody.querySelectorAll(".sch-status-sel").forEach((sel) => {
      sel.onchange = async () => {
        try {
          await window.SVA.apiFetch(`/api/admin/scholarships/${sel.dataset.id}`, {
            method: "PATCH",
            body: JSON.stringify({ status: sel.value }),
          });
          window.SVA.showToast("Scholarship status updated.", "success");
        } catch (err) {
          window.SVA.showToast(err.message, "error");
        }
      };
    });
  }

  document.addEventListener("DOMContentLoaded", async () => {
    document.getElementById("adminLogout")?.addEventListener("click", (e) => {
      e.preventDefault();
      window.SVA.logout("../student-login.html");
    });

    const user = await window.SVA.requireAuth("admin");
    if (!user) return;
    document.getElementById("adminName").textContent = user.name;
    document.getElementById("adminReg").textContent = `ID: ${user.reg_no}`;

    document.querySelectorAll(".nav-menu button[data-section]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".nav-menu button[data-section]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const target = btn.dataset.section;
        ["overview", "courses", "notices", "fees", "enquiries"].forEach((id) => {
          const el = document.getElementById(`sec-${id}`);
          if (el) el.style.display = id === target ? "block" : "none";
        });
      });
    });

    document.getElementById("createUserForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      await window.SVA.withSubmitLock(e.target, async () => {
        try {
          await window.SVA.apiFetch("/api/admin/users", {
            method: "POST",
            body: JSON.stringify({
              regNo: document.getElementById("newRegNo").value.trim(),
              name: document.getElementById("newName").value.trim(),
              email: document.getElementById("newEmail").value.trim(),
              phone: document.getElementById("newPhone").value.trim(),
              role: document.getElementById("newRole").value,
              batch: document.getElementById("newBatch").value.trim(),
              subject: document.getElementById("newSubject").value.trim(),
              password: document.getElementById("newPassword").value,
            }),
          });
          window.SVA.showToast("Account provisioned!", "success");
          e.target.reset();
          await refreshAll();
        } catch (err) {
          window.SVA.showToast(err.message, "error");
        }
      });
    });

    document.getElementById("createCourseForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      await window.SVA.withSubmitLock(e.target, async () => {
        try {
          await window.SVA.apiFetch("/api/admin/courses", {
            method: "POST",
            body: JSON.stringify({
              slug: document.getElementById("courseSlug").value.trim(),
              title: document.getElementById("courseTitle").value.trim(),
              category: document.getElementById("courseCategory").value,
              batchTiming: document.getElementById("courseTiming").value.trim(),
              feeAmount: Number(document.getElementById("courseFee").value),
              duration: document.getElementById("courseDuration").value.trim(),
              description: document.getElementById("courseDesc").value.trim(),
            }),
          });
          window.SVA.showToast("Course created!", "success");
          e.target.reset();
          await refreshAll();
        } catch (err) {
          window.SVA.showToast(err.message, "error");
        }
      });
    });

    document.getElementById("createNoticeForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      await window.SVA.withSubmitLock(e.target, async () => {
        try {
          await window.SVA.apiFetch("/api/admin/notices", {
            method: "POST",
            body: JSON.stringify({
              title: document.getElementById("noticeTitle").value.trim(),
              category: document.getElementById("noticeCategory").value,
              priority: document.getElementById("noticePriority").value,
              targetRole: document.getElementById("noticeTarget").value,
              body: document.getElementById("noticeBody").value.trim(),
            }),
          });
          window.SVA.showToast("Notice published!", "success");
          e.target.reset();
        } catch (err) {
          window.SVA.showToast(err.message, "error");
        }
      });
    });

    document.getElementById("createFeeForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      await window.SVA.withSubmitLock(e.target, async () => {
        try {
          await window.SVA.apiFetch("/api/admin/fees", {
            method: "POST",
            body: JSON.stringify({
              studentId: Number(document.getElementById("feeStudentId").value),
              installmentNo: Number(document.getElementById("feeInstNo").value),
              label: document.getElementById("feeLabel").value.trim(),
              amountInr: Number(document.getElementById("feeAmount").value),
              dueDate: document.getElementById("feeDueDate").value,
            }),
          });
          window.SVA.showToast("Fee installment added!", "success");
          e.target.reset();
        } catch (err) {
          window.SVA.showToast(err.message, "error");
        }
      });
    });

    await refreshAll();
  });
})();
