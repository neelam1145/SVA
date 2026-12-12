(function () {
  function switchTab(type) {
    const stuCard = document.getElementById("student-login");
    const facCard = document.getElementById("faculty-login");
    if (stuCard) stuCard.style.display = "none";
    if (facCard) facCard.style.display = "none";

    const selectedCard = document.getElementById(`${type}-login`);
    if (selectedCard) selectedCard.style.display = "block";

    document.querySelectorAll(".login-tabs .tab-btn").forEach((tab) => {
      if ((tab.dataset.role || "").toLowerCase() === type || tab.textContent.toLowerCase().includes(type)) {
        tab.classList.add("active");
      } else {
        tab.classList.remove("active");
      }
    });
  }

  function togglePassword(inputId, btnEl) {
    const input = document.getElementById(inputId);
    const icon = btnEl?.querySelector("i") || btnEl;
    if (!input || !icon) return;
    if (input.type === "password") {
      input.type = "text";
      icon.classList.remove("fa-eye");
      icon.classList.add("fa-eye-slash");
      btnEl?.setAttribute?.("aria-label", "Hide password");
    } else {
      input.type = "password";
      icon.classList.remove("fa-eye-slash");
      icon.classList.add("fa-eye");
      btnEl?.setAttribute?.("aria-label", "Show password");
    }
  }

  async function handleLogin(event, type) {
    event.preventDefault();
    const isStudent = type === "student";
    const identifier = document.getElementById(isStudent ? "studentId" : "facultyId")?.value.trim();
    const password = document.getElementById(isStudent ? "studentPassword" : "facultyPassword")?.value;
    const rememberMe = Boolean(document.getElementById(isStudent ? "studentRemember" : "facultyRemember")?.checked);
    const errorBox = document.getElementById(isStudent ? "studentLoginError" : "facultyLoginError");
    const submitBtn = document.getElementById(isStudent ? "studentSubmitBtn" : "facultySubmitBtn");

    if (errorBox) errorBox.style.display = "none";
    if (!identifier || !password) {
      if (errorBox) {
        errorBox.textContent = "Please enter your ID and password.";
        errorBox.style.display = "block";
      }
      return false;
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      const login = await window.SVA.apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password, role: type, rememberMe }),
      });
      const res = await window.SVASecurity.completeLogin(login);
      if (!res) return false;
      if (res.user.role === "admin") {
        window.location.href = "admin-dashboard/index.html";
      } else if (res.user.role === "reception") {
        window.location.href = "/reception/index.html";
      } else if (res.user.role === "faculty") {
        window.location.href = "faculty-dashboard/index.html";
      } else {
        window.location.href = "dashboard/index.html";
      }
    } catch (err) {
      if (errorBox) {
        errorBox.textContent = err.message || "Invalid credentials.";
        errorBox.style.display = "block";
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
    return false;
  }

  function openResetModal(role) {
    const prevFocus = document.activeElement;
    const modal = document.createElement("div");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "resetModalTitle");
    modal.style.cssText =
      "position:fixed;inset:0;background:rgba(10,36,99,0.72);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px;";
    modal.innerHTML = `
      <div style="background:#fff;border-radius:16px;max-width:420px;width:100%;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,0.3);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h3 id="resetModalTitle" style="color:#0a2463;margin:0;">Reset ${window.SVA.escapeHtml(role)} Password</h3>
          <button type="button" id="closeResetModal" aria-label="Close password reset dialog" style="background:none;border:none;font-size:1.5rem;cursor:pointer;color:#4a5568;">&times;</button>
        </div>
        <form id="forgotReqForm" style="display:flex;flex-direction:column;gap:10px;">
          <label for="resetIdentifier" style="font-size:0.85rem;font-weight:600;color:#0a2463;">Registration / Employee ID or Email</label>
          <input type="text" id="resetIdentifier" required placeholder="e.g. SVA2026001 or email" style="padding:10px 12px;border:2px solid #cbd5e1;border-radius:8px;font-family:inherit;">
          <button type="submit" style="background:#0a2463;color:#fff;border:none;padding:10px;border-radius:8px;font-weight:600;cursor:pointer;">Request Reset Token</button>
        </form>
        <form id="resetConfirmForm" style="display:none;flex-direction:column;gap:10px;margin-top:12px;">
          <label for="resetTokenInput" style="font-size:0.85rem;font-weight:600;color:#0a2463;">Reset Token</label>
          <input type="text" id="resetTokenInput" required placeholder="Paste reset token" style="padding:10px 12px;border:2px solid #cbd5e1;border-radius:8px;font-family:inherit;">
          <label for="newPasswordInput" style="font-size:0.85rem;font-weight:600;color:#0a2463;">New Password (min 12 chars)</label>
          <input type="password" id="newPasswordInput" required minlength="12" style="padding:10px 12px;border:2px solid #cbd5e1;border-radius:8px;font-family:inherit;">
          <button type="submit" style="background:#c83e11;color:#fff;border:none;padding:10px;border-radius:8px;font-weight:600;cursor:pointer;">Update Password</button>
        </form>
        <div id="resetStatus" role="status" aria-live="polite" style="display:none;margin-top:12px;padding:10px;border-radius:8px;font-size:0.85rem;"></div>
      </div>
    `;
    document.body.appendChild(modal);
    const closeReset = () => {
      document.removeEventListener("keydown", onEsc);
      modal.remove();
      prevFocus?.focus?.();
    };
    const onEsc = (e) => {
      if (e.key === "Escape") closeReset();
    };
    document.addEventListener("keydown", onEsc);
    modal.querySelector("#closeResetModal").onclick = closeReset;
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeReset();
    });
    modal.querySelector("#resetIdentifier")?.focus();
    const statusBox = modal.querySelector("#resetStatus");

    modal.querySelector("#forgotReqForm").onsubmit = async (e) => {
      e.preventDefault();
      const identifier = modal.querySelector("#resetIdentifier").value.trim();
      try {
        const res = await window.SVA.apiFetch("/api/auth/forgot-password", {
          method: "POST",
          body: JSON.stringify({ identifier }),
        });
        statusBox.style.display = "block";
        statusBox.style.background = "#f0fdf4";
        statusBox.style.color = "#166534";
        statusBox.textContent =
          res.message + " Check your registered email for the reset token (or contact the reception desk).";
        modal.querySelector("#resetConfirmForm").style.display = "flex";
      } catch (err) {
        statusBox.style.display = "block";
        statusBox.style.background = "#fef2f2";
        statusBox.style.color = "#991b1b";
        statusBox.textContent = err.message;
      }
    };

    modal.querySelector("#resetConfirmForm").onsubmit = async (e) => {
      e.preventDefault();
      const token = modal.querySelector("#resetTokenInput").value.trim();
      const newPassword = modal.querySelector("#newPasswordInput").value;
      try {
        const res = await window.SVA.apiFetch("/api/auth/reset-password", {
          method: "POST",
          body: JSON.stringify({ token, newPassword }),
        });
        statusBox.style.display = "block";
        statusBox.style.background = "#f0fdf4";
        statusBox.style.color = "#166534";
        statusBox.textContent = res.message;
        setTimeout(closeReset, 1200);
      } catch (err) {
        statusBox.style.display = "block";
        statusBox.style.background = "#fef2f2";
        statusBox.style.color = "#991b1b";
        statusBox.textContent = err.message;
      }
    };
  }

  document.querySelectorAll(".login-tabs .tab-btn[data-role]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.role));
  });

  document.getElementById("studentForm")?.addEventListener("submit", (e) => handleLogin(e, "student"));
  document.getElementById("facultyForm")?.addEventListener("submit", (e) => handleLogin(e, "faculty"));

  document.querySelectorAll(".password-toggle[data-target]").forEach((btn) => {
    btn.addEventListener("click", () => togglePassword(btn.dataset.target, btn));
  });

  document.querySelectorAll(".forgot-link[data-role]").forEach((btn) => {
    btn.addEventListener("click", () => openResetModal(btn.dataset.role));
  });

  window.switchTab = switchTab;

  try {
    const params = new URLSearchParams(window.location.search);
    const resetToken = (params.get("resetToken") || "").trim();
    if (resetToken) {
      params.delete("resetToken");
      const qs = params.toString();
      const cleanUrl = window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
      window.history.replaceState({}, document.title, cleanUrl);
      openResetModal("student");
      const confirmForm = document.getElementById("resetConfirmForm");
      const tokenInput = document.getElementById("resetTokenInput");
      const passInput = document.getElementById("newPasswordInput");
      if (confirmForm) confirmForm.style.display = "flex";
      if (tokenInput) tokenInput.value = resetToken;
      passInput?.focus();
    }
  } catch {
    // ignore query parse errors
  }
})();
