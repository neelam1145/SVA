(function () {
  const params = new URLSearchParams(window.location.search);
  if (params.get("scholarship") === "1") {
    const sec = document.getElementById("scholarshipSection");
    if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const showStatus = (el, message, isError) => {
    if (!el) return;
    el.style.display = "block";
    el.style.background = isError ? "#fef2f2" : "#f0fdf4";
    el.style.color = isError ? "#991b1b" : "#166534";
    el.style.border = isError ? "1px solid #fecaca" : "1px solid #86efac";
    el.textContent = message;
  };

  const contactForm = document.getElementById("contactForm");
  contactForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const statusEl = document.getElementById("enquiryStatus");
    const firstName = document.getElementById("firstName").value.trim();
    const lastName = document.getElementById("lastName").value.trim();
    const email = document.getElementById("email").value.trim();
    const phone = document.getElementById("phone").value.replace(/\D/g, "");
    const course = document.getElementById("course").value;
    const message = document.getElementById("message").value.trim();

    if (firstName.length < 2 || !email.includes("@") || phone.length !== 10 || !course || message.length < 5) {
      showStatus(statusEl, "Please fill all required fields with a valid email and 10-digit phone number.", true);
      return;
    }

    await window.SVA.withSubmitLock(contactForm, async () => {
      try {
        const res = await window.SVA.apiFetch("/api/public/enquiry", {
          method: "POST",
          body: JSON.stringify({ firstName, lastName, email, phone, course, message }),
        });
        showStatus(statusEl, res.message || "Thank you! Your enquiry has been submitted.", false);
        contactForm.reset();
      } catch (err) {
        showStatus(statusEl, err.message, true);
      }
    });
  });

  const schForm = document.getElementById("scholarshipForm");
  const scholarshipSubmit = schForm?.querySelector('button[type="submit"]');
  if (scholarshipSubmit) {
    window.SVA.apiFetch("/api/public/config")
      .then((cfg) => {
        scholarshipSubmit.disabled = cfg?.scholarshipOpen !== true;
        scholarshipSubmit.textContent = scholarshipSubmit.disabled ? "Registration Closed" : "Register for Scholarship";
        if (scholarshipSubmit.disabled) {
          showStatus(document.getElementById("scholarshipStatus"),
            cfg.scholarshipMessage || "Scholarship registration is currently closed.", true);
        }
      })
      .catch(() => {
        scholarshipSubmit.textContent = "Registration Unavailable";
        showStatus(document.getElementById("scholarshipStatus"),
          "Could not verify registration availability. Reload this page or contact the academy.", true);
      });
  }

  schForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (scholarshipSubmit.disabled) return;
    const statusEl = document.getElementById("scholarshipStatus");
    const studentName = document.getElementById("schName").value.trim();
    const phone = document.getElementById("schPhone").value.replace(/\D/g, "");
    const email = document.getElementById("schEmail").value.trim();
    const currentClass = document.getElementById("schClass").value;
    const schoolName = document.getElementById("schSchool").value.trim();

    if (studentName.length < 2 || phone.length !== 10 || !email.includes("@") || !currentClass) {
      showStatus(statusEl, "Please enter student name, email, 10-digit mobile, and current class.", true);
      return;
    }

    await window.SVA.withSubmitLock(schForm, async () => {
      try {
        const res = await window.SVA.apiFetch("/api/public/scholarship", {
          method: "POST",
          body: JSON.stringify({ studentName, email, phone, currentClass, schoolName }),
        });
        showStatus(
          statusEl,
          `Registered! Your Scholarship Roll Number is ${res.scholarship.roll_number}. Exam Date: ${res.scholarship.exam_date}.`,
          false
        );
        schForm.reset();
      } catch (err) {
        showStatus(statusEl, err.message, true);
      }
    });
  });
})();
