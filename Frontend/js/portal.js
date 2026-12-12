/* Shared authenticated Student & Faculty portal controller */
(function () {
  const path = window.location.pathname;
  const isFacultyPortal = path.includes("/pages/faculty-dashboard/");
  const isStudentPortal = path.includes("/pages/dashboard/");
  if (!isFacultyPortal && !isStudentPortal) return;

  const esc = window.SVA.escapeHtml;
  const pageName = path.split("/").pop() || "index.html";

  function wireMobileSidebar() {
    const sidebar = document.querySelector(".sidebar");
    const topBar = document.querySelector(".top-bar");
    if (!sidebar || !topBar || document.getElementById("svaSidebarToggle")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "svaSidebarToggle";
    btn.className = "sva-sidebar-toggle";
    btn.setAttribute("aria-label", "Toggle Navigation Menu");
    btn.innerHTML = '<i class="fas fa-bars"></i> Menu';
    topBar.insertBefore(btn, topBar.firstChild);

    const backdrop = document.createElement("div");
    backdrop.className = "sva-sidebar-backdrop";
    document.body.appendChild(backdrop);

    const closeDrawer = () => {
      sidebar.classList.remove("sva-sidebar-open");
      backdrop.classList.remove("active");
    };

    btn.addEventListener("click", () => {
      sidebar.classList.toggle("sva-sidebar-open");
      backdrop.classList.toggle("active");
    });
    backdrop.addEventListener("click", closeDrawer);
    sidebar.querySelectorAll("a").forEach((a) => a.addEventListener("click", closeDrawer));
  }

  function wireLogout() {
    document.querySelectorAll(".logout-btn a").forEach((a) => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        window.SVA.logout("../student-login.html");
      });
    });
  }

  function populateSidebar(user) {
    const infoBox = document.querySelector(
      isFacultyPortal ? ".faculty-info" : ".student-info"
    );
    if (!infoBox) return;

    if (!isFacultyPortal && user.avatar_url) {
      const icon = infoBox.querySelector("i");
      if (icon) {
        const img = document.createElement("img");
        img.src = `${window.SVA.API_BASE}${user.avatar_url}`;
        img.alt = user.name;
        img.style.cssText =
          "width:64px;height:64px;border-radius:50%;object-fit:cover;border:2px solid #ff6b35;margin-bottom:0.5rem;";
        icon.replaceWith(img);
      }
    }

    const h4 = infoBox.querySelector("h4");
    const ps = infoBox.querySelectorAll("p");
    if (h4) h4.textContent = user.name;
    if (isFacultyPortal) {
      if (ps[0]) ps[0].textContent = user.subject || "Faculty";
      if (ps[1]) ps[1].textContent = `EMP ID: ${user.reg_no}`;
    } else {
      if (ps[0]) ps[0].textContent = `Reg No: ${user.reg_no}`;
      if (ps[1]) ps[1].textContent = user.batch || "Science Student";
    }
  }

  function showInfoModal(title, htmlBody) {
    const modal = document.createElement("div");
    modal.style.cssText =
      "position:fixed;inset:0;background:rgba(10,36,99,0.72);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px;";
    modal.innerHTML = `
      <div style="background:#fff;border-radius:16px;max-width:520px;width:100%;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,0.3);font-family:Poppins,sans-serif;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h3 style="color:#0a2463;margin:0;">${esc(title)}</h3>
          <button type="button" class="sva-modal-close" style="background:none;border:none;font-size:1.5rem;cursor:pointer;color:#4a5568;">&times;</button>
        </div>
        <div style="color:#334155;line-height:1.6;">${htmlBody}</div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector(".sva-modal-close").onclick = () => modal.remove();
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.remove();
    });
  }

  async function initStudentPage(user) {
    if (pageName === "index.html") {
      const data = await window.SVA.apiFetch("/api/student/overview");
      const welcome = document.querySelector(".top-bar p");
      if (welcome) welcome.textContent = `Welcome back, ${user.name.split(" ")[0]}!`;
      const statH3s = document.querySelectorAll(".stats-grid .stat-card h3");
      if (statH3s[0]) statH3s[0].textContent = `${data.stats.attendancePercentage}%`;
      if (statH3s[1]) statH3s[1].textContent = `${data.stats.avgScore}%`;
      if (statH3s[2]) statH3s[2].textContent = String(data.stats.testsTaken);
      if (statH3s[3]) statH3s[3].textContent = String(data.stats.pendingDoubts);

      const statPs = document.querySelectorAll(".stats-grid .stat-card p");
      if (statPs[1]) statPs[1].textContent = "Average Score";
      if (statPs[3]) statPs[3].textContent = "Pending Doubts";

      const main = document.querySelector(".main-content");
      if (main) {
        const panel = document.createElement("div");
        panel.style.cssText =
          "margin-top:2rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:1.5rem;";
        panel.innerHTML = `
          <div style="background:#fff;border-radius:15px;padding:1.5rem;box-shadow:0 5px 15px rgba(0,0,0,0.06);">
            <h3 style="color:#0a2463;margin-bottom:1rem;">Recent Notices & Fee Status</h3>
            <p style="margin-bottom:1rem;color:#4a5568;">Pending Fee Balance: <strong style="color:#ff6b35;">${window.SVA.formatINR(data.stats.dueFee)}</strong> <a href="fee-payment.html" style="color:#0a2463;font-weight:600;margin-left:8px;">Pay Now →</a></p>
            <ul style="list-style:none;display:flex;flex-direction:column;gap:8px;">
              ${(data.notices || [])
                .map(
                  (n) =>
                    `<li style="padding:10px 12px;background:#f7f9fc;border-left:4px solid #ff6b35;border-radius:6px;"><strong>${esc(n.title)}</strong><div style="font-size:0.85rem;color:#4a5568;">${esc(n.body)}</div></li>`
                )
                .join("")}
            </ul>
          </div>
          <div style="background:#fff;border-radius:15px;padding:1.5rem;box-shadow:0 5px 15px rgba(0,0,0,0.06);">
            <h3 style="color:#0a2463;margin-bottom:1rem;">Profile & Recent Tests</h3>
            <form id="avatarUploadForm" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:1rem;">
              <input type="file" id="avatarFile" accept="image/jpeg,image/png,image/webp" style="flex:1;padding:6px;border:1px solid #e2e8f0;border-radius:6px;">
              <button type="submit" style="background:#0a2463;color:#fff;border:none;padding:8px 14px;border-radius:6px;cursor:pointer;font-weight:600;">Update Photo</button>
            </form>
            <ul style="list-style:none;display:flex;flex-direction:column;gap:8px;">
              ${(data.recentTests || [])
                .map(
                  (t) =>
                    `<li style="padding:10px 12px;background:#f7f9fc;border-radius:6px;display:flex;justify-content:space-between;"><span><strong>${esc(t.subject)}</strong>: ${esc(t.title)}</span><strong style="color:#ff6b35;">${esc(t.obtained_marks)}/${esc(t.max_marks)}</strong></li>`
                )
                .join("") || "<li>No recent tests yet.</li>"}
            </ul>
          </div>
        `;
        main.appendChild(panel);

        panel.querySelector("#avatarUploadForm")?.addEventListener("submit", async (e) => {
          e.preventDefault();
          const file = panel.querySelector("#avatarFile")?.files?.[0];
          if (!file) {
            window.SVA.showToast("Please select a PNG/JPG/WebP image.", "error");
            return;
          }
          if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
            window.SVA.showToast("Only PNG, JPEG, or WebP images are allowed.", "error");
            return;
          }
          if (file.size > 3 * 1024 * 1024) {
            window.SVA.showToast("Image must be 3 MB or smaller.", "error");
            return;
          }
          await window.SVA.withSubmitLock(e.target, async () => {
            const fd = new FormData();
            fd.append("avatar", file);
            try {
              const res = await window.SVA.apiFetch("/api/student/avatar", { method: "POST", body: fd });
              window.SVA.showToast("Profile picture updated!", "success");
              populateSidebar(res.user);
            } catch (err) {
              window.SVA.showToast(err.message, "error");
            }
          });
        });
      }
      return;
    }

    if (pageName === "doubt-section.html") {
      const form = document.querySelector(".doubt-form");
      const container = document.querySelector(".doubts-container");
      const searchInput = document.querySelector(".search-box input");
      let allDoubts = [];
      let activeFilter = "all";

      const renderDoubts = () => {
        if (!container) return;
        const q = (searchInput?.value || "").trim().toLowerCase();
        const filtered = allDoubts.filter((d) => {
          if (activeFilter === "pending" && d.status !== "pending") return false;
          if (activeFilter === "answered" && d.status === "pending") return false;
          if (
            ["physics", "chemistry", "maths", "mathematics", "biology"].includes(
              activeFilter
            )
          ) {
            const subj = d.subject.toLowerCase();
            if (activeFilter === "maths" && subj !== "mathematics") return false;
            if (activeFilter !== "maths" && subj !== activeFilter) return false;
          }
          if (
            q &&
            !`${d.subject} ${d.topic} ${d.question}`.toLowerCase().includes(q)
          ) {
            return false;
          }
          return true;
        });

        const pendingCount = allDoubts.filter((d) => d.status === "pending").length;
        const answeredCount = allDoubts.length - pendingCount;

        const header = container.querySelector(".section-header");
        if (header) {
          const span = header.querySelector("span");
          if (span) span.textContent = `${pendingCount} pending · ${answeredCount} answered`;
        }

        container.querySelectorAll(".doubt-card").forEach((c) => c.remove());
        const statsGrid = container.querySelector(".stats-grid");
        if (statsGrid) {
          const nums = statsGrid.querySelectorAll(".stat-number");
          if (nums[0]) nums[0].textContent = String(allDoubts.length);
          if (nums[1]) nums[1].textContent = String(answeredCount);
          if (nums[2]) nums[2].textContent = String(pendingCount);
        }

        const frag = document.createDocumentFragment();
        if (filtered.length === 0) {
          const empty = document.createElement("div");
          empty.className = "doubt-card";
          empty.innerHTML = "<p>No doubts found matching this filter.</p>";
          frag.appendChild(empty);
        } else {
          for (const d of filtered) {
            const card = document.createElement("div");
            card.className = "doubt-card";
            card.innerHTML = `
              <div class="doubt-header">
                <span class="doubt-subject">${esc(d.subject)}</span>
                <span class="doubt-date"><i class="far fa-clock"></i> ${esc(d.created_at)}</span>
              </div>
              <div class="doubt-question">
                <h4>${esc(d.topic)}</h4>
                <p>${esc(d.question)}</p>
              </div>
              ${
                d.reply
                  ? `<div class="answer-section">
                      <div class="answer-header">
                        <div class="teacher-icon"><i class="fas fa-chalkboard-teacher"></i></div>
                        <div class="teacher-info">
                          <h5>${esc(d.replied_by_name || "Faculty")}</h5>
                          <p>Answered ${esc(d.replied_at || "")}</p>
                        </div>
                        <span class="status-badge status-answered">Answered</span>
                      </div>
                      <div class="answer-text"><p>${esc(d.reply)}</p></div>
                    </div>`
                  : `<div style="display:flex;justify-content:flex-end;"><span class="status-badge status-pending">Pending</span></div>`
              }
            `;
            frag.appendChild(card);
          }
        }
        if (statsGrid) {
          container.insertBefore(frag, statsGrid);
        } else {
          container.appendChild(frag);
        }
      };

      const loadDoubts = async () => {
        const res = await window.SVA.apiFetch("/api/student/doubts");
        allDoubts = res.doubts || [];
        renderDoubts();
      };

      document.querySelectorAll(".filter-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
          document.querySelectorAll(".filter-tab").forEach((t) => t.classList.remove("active"));
          tab.classList.add("active");
          const label = tab.textContent.trim().toLowerCase();
          activeFilter = label.includes("all") ? "all" : label;
          renderDoubts();
        });
      });

      if (searchInput) searchInput.addEventListener("input", renderDoubts);

      if (form) {
        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          const subject = form.querySelector("select")?.value;
          const topic = form.querySelector("input")?.value.trim();
          const question = form.querySelector("textarea")?.value.trim();
          if (!topic || !question) {
            window.SVA.showToast("Please enter a topic and your doubt.", "error");
            return;
          }
          await window.SVA.withSubmitLock(form, async () => {
            try {
              await window.SVA.apiFetch("/api/student/doubts", {
                method: "POST",
                body: JSON.stringify({ subject, topic, question }),
              });
              window.SVA.showToast("Doubt submitted! Faculty will reply soon.", "success");
              form.reset();
              await loadDoubts();
            } catch (err) {
              window.SVA.showToast(err.message, "error");
            }
          });
        });
      }
      await loadDoubts();
      return;
    }

    if (pageName === "fee-payment.html") {
      const loadFees = async () => {
        const data = await window.SVA.apiFetch("/api/student/fees");
        const sumH3 = document.querySelectorAll(".summary-cards .summary-card h3");
        if (sumH3[0]) sumH3[0].textContent = window.SVA.formatINR(data.totalFee);
        if (sumH3[1]) sumH3[1].textContent = window.SVA.formatINR(data.paidAmount);
        if (sumH3[2]) sumH3[2].textContent = window.SVA.formatINR(data.dueAmount);

        const dueAlert = document.querySelector(".due-alert p");
        if (dueAlert) {
          dueAlert.innerHTML = data.nextPending
            ? `Next payment due date: <span>${esc(data.nextPending.due_date)}</span> (${window.SVA.formatINR(data.nextPending.amount_inr)} pending)`
            : `All scheduled fee installments are <span>Paid in Full</span>!`;
        }

        const tbody = document.querySelector(".fee-table tbody");
        if (tbody) {
          tbody.innerHTML =
            data.installments
              .map(
                (f) => `
              <tr>
                <td>${esc(f.label)}</td>
                <td>${esc(f.due_date)}</td>
                <td>${window.SVA.formatINR(f.amount_inr)}</td>
                <td class="${f.status === "paid" ? "paid-status" : "pending-status"}">${esc(f.status.toUpperCase())}</td>
                <td>${esc(f.paid_at ? f.paid_at.slice(0, 10) : "—")}</td>
              </tr>`
              )
              .join("") +
            `<tr class="total-row"><td colspan="2"><strong>Total</strong></td><td><strong>${window.SVA.formatINR(data.totalFee)}</strong></td><td colspan="2"></td></tr>`;
        }

        const form = document.querySelector(".payment-form form");
        if (form) {
          const select = form.querySelector("select");
          const amountInput = form.querySelector('input[type="text"]');
          const payBtn = form.querySelector(".pay-btn");
          const pendingList = data.installments.filter((i) => i.status !== "paid");
          if (select) {
            select.innerHTML = pendingList.length
              ? pendingList
                  .map(
                    (f) =>
                      `<option value="${f.id}" data-amount="${f.amount_inr}">${esc(f.label)} - ${window.SVA.formatINR(f.amount_inr)} (Due: ${esc(f.due_date)})</option>`
                  )
                  .join("")
              : `<option value="">All installments paid</option>`;
          }
          const syncAmt = () => {
            const opt = select?.selectedOptions?.[0];
            const amt = opt?.dataset?.amount || 0;
            if (amountInput) amountInput.value = Number(amt).toLocaleString("en-IN");
            if (payBtn) {
              payBtn.disabled = !pendingList.length;
              payBtn.dataset.keepDisabled = !pendingList.length ? "1" : "0";
              payBtn.innerHTML = pendingList.length
                ? `<i class="fas fa-lock"></i> Pay ${window.SVA.formatINR(amt)} via Razorpay`
                : `<i class="fas fa-check-circle"></i> No Pending Dues`;
            }
          };
          if (select) select.onchange = syncAmt;
          syncAmt();

          form.onsubmit = async (e) => {
            e.preventDefault();
            const feeId = Number(select?.value);
            if (!feeId) return;
            await window.SVA.withSubmitLock(form, async () => {
              try {
                const orderData = await window.SVA.apiFetch("/api/payments/fee-order", {
                  method: "POST",
                  body: JSON.stringify({ feeId }),
                });
                await window.SVA.openRazorpayCheckout({
                  orderData,
                  prefill: { name: user.name, email: user.email, contact: user.phone },
                  description: select.selectedOptions[0]?.textContent || "Tuition Fee",
                  onVerified: async () => {
                    await loadFees();
                  },
                });
              } catch (err) {
                window.SVA.showToast(err.message, "error");
              }
            });
          };
        }

        const historyList = document.querySelector(".history-list");
        if (historyList) {
          const txns = data.transactions || [];
          historyList.innerHTML = txns.length
            ? txns
                .map(
                  (t) => `
              <li class="history-item">
                <div class="transaction-info">
                  <h4>${esc(t.item_name)}</h4>
                  <p>${esc((t.paid_at || t.created_at).slice(0, 10))} • ${esc((t.method || "Razorpay").toUpperCase())}</p>
                </div>
                <div style="text-align:right;">
                  <div class="transaction-amount">${window.SVA.formatINR(t.amount_inr)}</div>
                  <span class="transaction-status ${t.status === "paid" ? "status-success" : "status-pending"}">${esc(t.status)}</span>
                  ${
                    t.status === "paid"
                      ? `<div><a href="${window.SVA.API_BASE}/api/payments/receipt/${encodeURIComponent(t.razorpay_order_id)}" target="_blank" rel="noopener noreferrer" style="font-size:0.8rem;color:#0a2463;font-weight:600;">Download Receipt PDF</a></div>`
                      : ""
                  }
                </div>
              </li>`
                )
                .join("")
            : `<li class="history-item"><div class="transaction-info"><h4>No fee transactions recorded yet</h4><p>Online and reception counter receipts will appear here.</p></div></li>`;
        }
      };

      const viewAllLink = document.querySelector(".history-container .section-header a");
      if (viewAllLink) {
        viewAllLink.href = "#historyList";
        viewAllLink.addEventListener("click", (e) => {
          e.preventDefault();
          loadFees();
          window.SVA.showToast("Transaction history refreshed.", "info");
        });
      }

      await loadFees();
      return;
    }

    if (pageName === "test-reports.html") {
      const data = await window.SVA.apiFetch("/api/student/test-reports");
      const sumH3 = document.querySelectorAll(".summary-cards .summary-card h3");
      if (sumH3[0]) sumH3[0].textContent = String(data.summary.totalTests);
      if (sumH3[1]) sumH3[1].textContent = `${data.summary.averagePercentage}%`;
      if (sumH3[2]) sumH3[2].textContent = `${data.summary.highestPercentage}%`;
      if (sumH3[3]) sumH3[3].textContent = data.summary.bestRank ? `#${data.summary.bestRank}` : "—";

      const tbody = document.querySelector(".test-table tbody");
      const renderRows = (subject = "all") => {
        if (!tbody) return;
        const rows = (data.reports || []).filter(
          (r) => subject === "all" || r.subject.toLowerCase() === subject.toLowerCase()
        );
        tbody.innerHTML = rows.length
          ? rows
              .map((r) => {
                const pct = Math.round((r.obtained_marks / r.max_marks) * 100);
                const cls = pct >= 85 ? "score-high" : pct >= 65 ? "score-medium" : "score-low";
                return `
                  <tr>
                    <td>${esc(r.test_date)}</td>
                    <td>${esc(r.title)}</td>
                    <td>${esc(r.subject)}</td>
                    <td>${esc(r.obtained_marks)}/${esc(r.max_marks)}</td>
                    <td class="${cls}">${pct}%</td>
                    <td><button type="button" class="view-btn" data-id="${r.id}">View</button></td>
                  </tr>`;
              })
              .join("")
          : `<tr><td colspan="6">No test reports found.</td></tr>`;

        tbody.querySelectorAll(".view-btn").forEach((btn) => {
          btn.onclick = () => {
            const report = rows.find((x) => x.id === Number(btn.dataset.id));
            if (report) {
              showInfoModal(
                report.title,
                `<p><strong>Subject:</strong> ${esc(report.subject)}</p>
                 <p><strong>Date:</strong> ${esc(report.test_date)}</p>
                 <p><strong>Marks:</strong> ${esc(report.obtained_marks)} / ${esc(report.max_marks)}</p>
                 <p><strong>Batch Rank:</strong> ${report.rank ? "#" + esc(report.rank) : "N/A"}</p>
                 <p><strong>Remarks:</strong> ${esc(report.remarks || "Keep up the good work!")}</p>`
              );
            }
          };
        });
      };

      // Dynamically render Subject-wise Performance bars from real reports
      const chartContainer = document.querySelector(".chart-container");
      if (chartContainer) {
        const bySubject = {};
        for (const r of data.reports || []) {
          if (!bySubject[r.subject]) bySubject[r.subject] = [];
          bySubject[r.subject].push((r.obtained_marks / r.max_marks) * 100);
        }
        const entries = Object.entries(bySubject).map(([subj, pcts]) => ({
          subj,
          avg: Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length),
        }));
        chartContainer.innerHTML = `
          <div class="chart-title">
            <i class="fas fa-chart-bar" style="color: #ff6b35;"></i>
            <h4>Subject-wise Performance</h4>
          </div>
          ${
            entries.length
              ? entries
                  .map(
                    ({ subj, avg }) => `
                  <div class="subject-progress">
                    <div class="subject-row">
                      <span class="subject-label">${esc(subj)}</span>
                      <div class="progress-bar"><div class="progress-fill" style="width:${avg}%;"></div></div>
                      <span class="subject-percent">${avg}%</span>
                    </div>
                  </div>`
                  )
                  .join("")
              : `<p style="color:#4a5568;">Subject averages will appear once test scores are recorded.</p>`
          }
        `;
      }

      const insightsList = document.querySelector(".insights-list");
      if (insightsList) {
        const best = [...(data.reports || [])].sort(
          (a, b) => b.obtained_marks / b.max_marks - a.obtained_marks / a.max_marks
        )[0];
        insightsList.innerHTML = best
          ? `<li><i class="fas fa-check-circle" style="color:#4caf50;"></i> Highest performance in <strong>${esc(best.subject)}</strong> (${Math.round((best.obtained_marks / best.max_marks) * 100)}% in ${esc(best.title)}).</li>
             <li><i class="fas fa-chart-line" style="color:#ff6b35;"></i> Overall average across ${data.summary.totalTests} test(s): <strong>${data.summary.averagePercentage}%</strong>.</li>`
          : `<li>No test insights available yet.</li>`;
      }

      document.querySelectorAll(".filter-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          const label = btn.textContent.trim().toLowerCase();
          renderRows(label.includes("all") || label.includes("mock") ? "all" : label);
        });
      });

      const select = document.querySelector(".subject-select");
      select?.addEventListener("change", () => {
        const val = select.value.toLowerCase();
        renderRows(val.includes("all") ? "all" : val);
      });

      renderRows("all");
      return;
    }

    if (pageName === "study-material.html") {
      const data = await window.SVA.apiFetch("/api/student/study-material");
      const container = document.querySelector(".materials-container");
      if (container) {
        const renderMaterials = (subjectFilter = "all") => {
          const list = (data.materials || []).filter(
            (m) => subjectFilter === "all" || m.subject.toLowerCase() === subjectFilter
          );
          container.innerHTML = `
            <div class="section-header">
              <h3><i class="fas fa-folder-open"></i> ${subjectFilter === "all" ? "All Study Materials" : esc(subjectFilter.toUpperCase()) + " Materials"}</h3>
              <span style="color:#ff6b35;">${list.length} files</span>
            </div>
            <div class="materials-grid">
              ${list
                .map((m) => {
                  const rawHref = String(m.download_url || m.file_url || m.external_url || "").trim();
                  const isSafeUrl =
                    (rawHref.startsWith("/") && !rawHref.startsWith("//")) ||
                    rawHref.startsWith("https://") ||
                    rawHref.startsWith("http://");
                  const href = isSafeUrl
                    ? rawHref.startsWith("http")
                      ? rawHref
                      : `${window.SVA.API_BASE}${rawHref}`
                    : "#";
                  return `
                    <div class="material-card">
                      <div class="material-icon"><i class="fas ${m.type === "video" ? "fa-video" : "fa-file-pdf"}"></i></div>
                      <div class="material-info">
                        <h4>${esc(m.title)}</h4>
                        <div class="material-meta">
                          <span><i class="fas fa-book"></i> ${esc(m.subject)}</span>
                          <span><i class="fas fa-file"></i> ${esc(m.type.toUpperCase())}</span>
                        </div>
                      </div>
                      <a class="download-btn" href="${esc(href)}"${isSafeUrl ? ' target="_blank" rel="noopener noreferrer" download' : ""}>
                        <i class="fas ${m.type === "video" ? "fa-play" : "fa-download"}"></i>
                      </a>
                    </div>`;
                })
                .join("")}
            </div>
          `;
        };
        document.querySelectorAll(".subject-tab").forEach((tab) => {
          tab.addEventListener("click", () => {
            document.querySelectorAll(".subject-tab").forEach((t) => t.classList.remove("active"));
            tab.classList.add("active");
            const txt = tab.textContent.trim().toLowerCase();
            renderMaterials(txt.includes("all") ? "all" : txt);
          });
        });
        renderMaterials("all");
      }
      return;
    }

    if (pageName === "notice-board.html") {
      const data = await window.SVA.apiFetch("/api/student/notices");
      const grid = document.querySelector(".notice-grid");
      const totalSpan = document.querySelector(".notice-container .section-header span");
      const notices = data.notices || [];
      if (totalSpan) totalSpan.textContent = `Total: ${notices.length} Notices`;
      if (grid) {
        grid.innerHTML = notices
          .map(
            (n) => `
          <div class="notice-card">
            <div class="notice-header">
              <span class="notice-category category-${esc(n.category === "fee" ? "urgent" : n.category)}">${esc(n.category)}</span>
              <span class="notice-date"><i class="far fa-clock"></i> ${esc(n.published_at.slice(0, 10))}</span>
            </div>
            <h4 class="notice-title">${esc(n.title)}</h4>
            <p class="notice-description">${esc(n.body)}</p>
            <div class="notice-footer">
              <span><i class="fas fa-user" style="color:#ff6b35;"></i> ${esc(n.published_by_name || "Academy Admin")}</span>
              <button type="button" class="read-more" data-id="${n.id}" style="background:none;border:none;cursor:pointer;font:inherit;">Read More <i class="fas fa-arrow-right"></i></button>
            </div>
          </div>`
          )
          .join("");

        grid.querySelectorAll(".read-more").forEach((btn) => {
          btn.onclick = () => {
            const notice = notices.find((x) => x.id === Number(btn.dataset.id));
            if (notice) {
              showInfoModal(
                notice.title,
                `<p style="font-size:0.85rem;color:#ff6b35;margin-bottom:8px;">Category: ${esc(notice.category.toUpperCase())} • Published ${esc(notice.published_at)}</p><p>${esc(notice.body)}</p>`
              );
            }
          };
        });
      }
      return;
    }

    if (pageName === "syllabus.html") {
      const data = await window.SVA.apiFetch("/api/student/syllabus");
      const infoValues = document.querySelectorAll(".info-cards .info-details h3");
      if (infoValues[0]) infoValues[0].textContent = data.studentBatch || "Science Batch";
      if (infoValues[2]) infoValues[2].textContent = `${(data.courses || []).length} Batches`;

      const container = document.querySelector(".syllabus-container");
      if (container && data.courses?.length) {
        container.innerHTML = `
          <div class="section-header" style="margin-bottom:1.5rem;">
            <h3><i class="fas fa-book-open" style="color:#ff6b35;"></i> Course Curriculum & Study Links</h3>
          </div>
          <div style="display:grid;gap:1rem;">
            ${data.courses
              .map(
                (c) => `
              <div style="background:#f7f9fc;padding:1.2rem 1.5rem;border-radius:12px;border-left:4px solid #0a2463;">
                <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
                  <h4 style="color:#0a2463;margin:0;">${esc(c.title)}</h4>
                  <span style="color:#ff6b35;font-weight:600;font-size:0.9rem;">${esc(c.duration)} • ${esc(c.batch_timing)}</span>
                </div>
                <p style="color:#4a5568;font-size:0.9rem;margin-bottom:10px;">${esc(c.description || "")}</p>
                <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
                  ${(c.syllabus || [])
                    .map((mod) => `<span style="background:#fff;border:1px solid #cbd5e1;padding:4px 10px;border-radius:20px;font-size:0.85rem;">${esc(mod)}</span>`)
                    .join("")}
                </div>
                <div style="display:flex;gap:12px;flex-wrap:wrap;">
                  <a href="${window.SVA.API_BASE}/api/public/resources/physics-notes.pdf" download style="color:#0a2463;font-weight:600;font-size:0.85rem;"><i class="fas fa-file-pdf"></i> Notes PDF</a>
                  <a href="${window.SVA.API_BASE}/api/public/resources/question-papers.pdf" download style="color:#0a2463;font-weight:600;font-size:0.85rem;"><i class="fas fa-tasks"></i> Practice Problems</a>
                  <a href="https://www.youtube.com/@sciencevisionacademy7202" target="_blank" rel="noopener noreferrer" style="color:#ff6b35;font-weight:600;font-size:0.85rem;"><i class="fas fa-video"></i> Video Lectures</a>
                </div>
              </div>`
              )
              .join("")}
          </div>
        `;
      }
      return;
    }

    if (pageName === "timetable.html") {
      const data = await window.SVA.apiFetch("/api/student/timetable");
      const container = document.querySelector(".timetable-container");
      if (container) {
        container.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem;flex-wrap:wrap;gap:8px;">
            <h3 style="color:#0a2463;margin:0;"><i class="fas fa-clock" style="color:#ff6b35;"></i> Weekly Class Schedule</h3>
            <span style="color:#ff6b35;font-weight:600;">${esc(data.batch)}</span>
          </div>
          <div style="overflow-x:auto;">
            <table style="width:100%;border-collapse:collapse;background:#fff;">
              <thead><tr style="background:#0a2463;color:#fff;"><th style="padding:12px;text-align:left;">Day</th><th style="padding:12px;text-align:left;">Time</th><th style="padding:12px;text-align:left;">Subject</th><th style="padding:12px;text-align:left;">Faculty</th><th style="padding:12px;text-align:left;">Room</th></tr></thead>
              <tbody>
                ${(data.slots || [])
                  .map(
                    (s) =>
                      `<tr style="border-bottom:1px solid #eef2f6;"><td style="padding:12px;font-weight:600;">${esc(s.day_of_week)}</td><td style="padding:12px;">${esc(s.start_time)} - ${esc(s.end_time)}</td><td style="padding:12px;font-weight:600;color:#0a2463;">${esc(s.subject)}</td><td style="padding:12px;">${esc(s.faculty_name)}</td><td style="padding:12px;">${esc(s.room)}</td></tr>`
                  )
                  .join("") || `<tr><td colspan="5" style="padding:12px;">No classes scheduled yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        `;
      }
      return;
    }

    if (pageName === "calendar.html") {
      const data = await window.SVA.apiFetch("/api/student/calendar");
      const container = document.querySelector(".calendar-container");
      if (container) {
        const events = data.events || [];
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth();
        const monthName = now.toLocaleString("en-IN", { month: "long", year: "numeric" });
        const firstDay = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const cells = [];
        for (let i = 0; i < firstDay; i++) cells.push(`<div></div>`);
        for (let d = 1; d <= daysInMonth; d++) {
          const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
          const ev = events.find((e) => e.event_date === iso);
          const isToday = d === now.getDate();
          cells.push(
            `<div style="padding:10px 6px;border-radius:8px;text-align:center;background:${isToday ? "#0a2463" : ev ? "#fff3ed" : "#f7f9fc"};color:${isToday ? "#fff" : "#1e293b"};border:${ev ? "1px solid #ff6b35" : "1px solid #eef2f6"};">
               <div style="font-weight:700;">${d}</div>
               ${ev ? `<div style="font-size:0.68rem;color:${isToday ? "#ffd8c7" : "#ff6b35"};margin-top:2px;">${esc(ev.title.slice(0, 14))}</div>` : ""}
             </div>`
          );
        }
        container.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem;">
            <h3 style="color:#0a2463;margin:0;">${esc(monthName)}</h3>
            <span style="color:#ff6b35;font-weight:600;">${events.length} Upcoming Event(s)</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-bottom:1.5rem;">
            <div style="text-align:center;font-weight:600;color:#64748b;">Sun</div>
            <div style="text-align:center;font-weight:600;color:#64748b;">Mon</div>
            <div style="text-align:center;font-weight:600;color:#64748b;">Tue</div>
            <div style="text-align:center;font-weight:600;color:#64748b;">Wed</div>
            <div style="text-align:center;font-weight:600;color:#64748b;">Thu</div>
            <div style="text-align:center;font-weight:600;color:#64748b;">Fri</div>
            <div style="text-align:center;font-weight:600;color:#64748b;">Sat</div>
            ${cells.join("")}
          </div>
          <h4 style="color:#0a2463;margin-bottom:0.8rem;">Scheduled Academic Events</h4>
          <div style="display:grid;gap:10px;">
            ${events
              .map(
                (ev) =>
                  `<div style="padding:10px 14px;background:#f7f9fc;border-left:4px solid #ff6b35;border-radius:8px;"><strong>${esc(ev.event_date)} — ${esc(ev.title)}</strong> <span style="font-size:0.75rem;color:#64748b;text-transform:uppercase;">(${esc(ev.event_type)})</span><div style="font-size:0.85rem;color:#4a5568;">${esc(ev.description || "")}</div></div>`
              )
              .join("") || `<p>No scheduled events.</p>`}
          </div>
        `;
      }
    }
  }

  async function initFacultyPage() {
    if (pageName === "index.html") {
      const data = await window.SVA.apiFetch("/api/faculty/overview");
      const statH3 = document.querySelectorAll(".stats-grid .stat-card h3");
      if (statH3[0]) statH3[0].textContent = String(data.stats.totalStudents);
      if (statH3[1]) statH3[1].textContent = String(data.stats.repliedDoubts);
      if (statH3[2]) statH3[2].textContent = String(data.stats.weeklyClasses);
      if (statH3[3]) statH3[3].textContent = String(data.stats.pendingDoubts);

      const classList = document.querySelector(".class-list");
      if (classList) {
        classList.innerHTML = (data.slots || []).length
          ? data.slots
              .slice(0, 5)
              .map(
                (s) => `
              <li class="class-item">
                <div class="class-info">
                  <h4>${esc(s.subject)} — ${esc(s.batch)}</h4>
                  <p>${esc(s.day_of_week)} • ${esc(s.start_time)} - ${esc(s.end_time)} (${esc(s.room)})</p>
                </div>
                <div class="class-stats"><span class="present">Scheduled</span></div>
              </li>`
              )
              .join("")
          : `<li class="class-item"><div class="class-info"><h4>No assigned slots yet</h4></div></li>`;
      }

      const taskList = document.querySelector(".task-list");
      if (taskList) {
        taskList.innerHTML = (data.pendingDoubts || []).length
          ? data.pendingDoubts
              .map(
                (d) => `
              <li class="task-item">
                <div class="task-icon"><i class="fas fa-question"></i></div>
                <div class="task-info">
                  <h4>${esc(d.subject)}: ${esc(d.topic)}</h4>
                  <p>${esc(d.student_name)} (${esc(d.reg_no)}) — <a href="doubt-reply.html" style="color:#ff6b35;">Reply →</a></p>
                </div>
              </li>`
              )
              .join("")
          : `<li class="task-item"><div class="task-info"><h4>All student doubts are answered!</h4></div></li>`;
      }

      const main = document.querySelector(".main-content");
      if (main) {
        const uploadCard = document.createElement("div");
        uploadCard.style.cssText =
          "margin-top:2rem;background:#fff;border-radius:15px;padding:1.5rem;box-shadow:0 5px 15px rgba(0,0,0,0.06);";
        uploadCard.innerHTML = `
          <h3 style="color:#0a2463;margin-bottom:1rem;"><i class="fas fa-file-upload" style="color:#ff6b35;"></i> Upload Study Material (PDF / Image)</h3>
          <form id="facultyMaterialForm" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;">
            <input type="text" id="matTitle" placeholder="Title *" required style="padding:10px;border:2px solid #eef2f6;border-radius:8px;">
            <select id="matSubject" style="padding:10px;border:2px solid #eef2f6;border-radius:8px;">
              <option>Physics</option><option>Chemistry</option><option>Mathematics</option><option>Biology</option>
            </select>
            <input type="text" id="matBatch" value="12th Science (PCM)" placeholder="Batch" style="padding:10px;border:2px solid #eef2f6;border-radius:8px;">
            <input type="file" id="matFile" accept=".pdf,.png,.jpg,.jpeg,.webp" style="padding:8px;border:2px solid #eef2f6;border-radius:8px;">
            <button type="submit" style="background:#ff6b35;color:#fff;border:none;padding:10px 16px;border-radius:8px;font-weight:600;cursor:pointer;">Publish Material</button>
          </form>
        `;
        main.appendChild(uploadCard);
        uploadCard.querySelector("#facultyMaterialForm").onsubmit = async (e) => {
          e.preventDefault();
          const fd = new FormData();
          fd.append("title", uploadCard.querySelector("#matTitle").value.trim());
          fd.append("subject", uploadCard.querySelector("#matSubject").value);
          fd.append("batch", uploadCard.querySelector("#matBatch").value.trim() || "all");
          fd.append("type", "pdf");
          const file = uploadCard.querySelector("#matFile").files?.[0];
          if (!file) {
            window.SVA.showToast("Please select a PDF or image file.", "error");
            return;
          }
          fd.append("file", file);
          await window.SVA.withSubmitLock(e.target, async () => {
            try {
              await window.SVA.apiFetch("/api/faculty/materials", { method: "POST", body: fd });
              window.SVA.showToast("Study material uploaded!", "success");
              uploadCard.querySelector("#facultyMaterialForm").reset();
            } catch (err) {
              window.SVA.showToast(err.message, "error");
            }
          });
        };
      }
      return;
    }

    if (pageName === "attendance.html") {
      const selects = document.querySelectorAll(".filter-section select");
      const batchSel = selects[0];
      const subjSel = selects[1];
      const dateInput = document.querySelector(".date-picker");
      if (batchSel) {
        const overview = await window.SVA.apiFetch("/api/faculty/overview").catch(() => ({}));
        const batches = Array.isArray(overview.assignedBatches) && overview.assignedBatches.length
          ? overview.assignedBatches
          : ["12th Science (PCM)"];
        batchSel.innerHTML =
          batches.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join("") +
          '<option value="all">All Assigned Batches</option>';
      }
      if (dateInput) {
        dateInput.value = window.SVA.getTodayIstDate();
      }

      const tbody = document.querySelector(".attendance-table tbody");
      const updateCounts = () => {
        const rows = tbody?.querySelectorAll("tr") || [];
        let present = 0;
        let absent = 0;
        rows.forEach((r) => {
          const sel = r.querySelector(".status-selected");
          if (sel?.dataset.status === "absent") absent++;
          else present++;
        });
        const counts = document.querySelectorAll(".summary-cards .count");
        if (counts[0]) counts[0].textContent = String(rows.length);
        if (counts[1]) counts[1].textContent = String(present);
        if (counts[2]) counts[2].textContent = String(absent);
      };

      const loadSheet = async () => {
        const batch = batchSel?.value || "12th Science (PCM)";
        const subject = subjSel?.value || "Physics";
        const date = dateInput?.value || window.SVA.getTodayIstDate();
        const res = await window.SVA.apiFetch(
          `/api/faculty/attendance?batch=${encodeURIComponent(batch)}&subject=${encodeURIComponent(subject)}&date=${encodeURIComponent(date)}`
        );
        const classInfo = document.querySelector(".class-info");
        if (classInfo) classInfo.innerHTML = `<i class="fas fa-book"></i> ${esc(subject)} - ${esc(batch)}`;
        if (tbody) {
          tbody.innerHTML = (res.students || [])
            .map(
              (s, idx) => `
            <tr data-student-id="${s.student_id}">
              <td>${String(idx + 1).padStart(2, "0")}</td>
              <td><div class="student-name">${esc(s.name)}</div><div class="roll-no">${esc(s.reg_no)}</div></td>
              <td>
                <div class="status-toggle">
                  <button type="button" class="status-btn status-present ${s.status === "present" ? "status-selected" : ""}" data-status="present">Present</button>
                  <button type="button" class="status-btn status-absent ${s.status === "absent" ? "status-selected" : ""}" data-status="absent">Absent</button>
                  <button type="button" class="status-btn status-leave ${s.status === "late" ? "status-selected" : ""}" data-status="late">Late</button>
                </div>
              </td>
            </tr>`
            )
            .join("");

          tbody.querySelectorAll(".status-btn").forEach((btn) => {
            btn.onclick = () => {
              btn.parentElement.querySelectorAll(".status-btn").forEach((b) => b.classList.remove("status-selected"));
              btn.classList.add("status-selected");
              updateCounts();
            };
          });
          updateCounts();
        }
      };

      batchSel?.addEventListener("change", loadSheet);
      subjSel?.addEventListener("change", loadSheet);
      dateInput?.addEventListener("change", loadSheet);

      const saveAttBtn = document.querySelector(".save-btn");
      saveAttBtn?.addEventListener("click", async () => {
        const batch = batchSel?.value || "12th Science (PCM)";
        const subject = subjSel?.value || "Physics";
        const date = dateInput?.value || window.SVA.getTodayIstDate();
        const records = [];
        tbody?.querySelectorAll("tr[data-student-id]").forEach((tr) => {
          const status = tr.querySelector(".status-selected")?.dataset.status || "present";
          records.push({ studentId: Number(tr.dataset.studentId), status });
        });
        if (!records.length) {
          window.SVA.showToast("No students in this batch to mark attendance for.", "error");
          return;
        }
        await window.SVA.withSubmitLock(saveAttBtn, async () => {
          try {
            const res = await window.SVA.apiFetch("/api/faculty/attendance", {
              method: "POST",
              body: JSON.stringify({ batch, subject, date, records }),
            });
            window.SVA.showToast(res.message, "success");
          } catch (err) {
            window.SVA.showToast(err.message, "error");
          }
        });
      });

      document.querySelector(".reset-btn")?.addEventListener("click", loadSheet);
      await loadSheet();
      return;
    }

    if (pageName === "upload-marks.html") {
      const selects = document.querySelectorAll(".filter-section select");
      const batchSel = selects[0];
      const subjSel = selects[1];
      const typeSel = selects[2];
      if (batchSel) {
        const overview = await window.SVA.apiFetch("/api/faculty/overview").catch(() => ({}));
        const batches = Array.isArray(overview.assignedBatches) && overview.assignedBatches.length
          ? overview.assignedBatches
          : ["12th Science (PCM)"];
        batchSel.innerHTML = batches.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join("");
      }

      const testCard = document.querySelector(".test-info-card");
      if (testCard) {
        testCard.innerHTML = `
          <div style="display:flex;gap:12px;flex-wrap:wrap;width:100%;align-items:center;">
            <input type="text" id="marksTestTitle" value="Unit Test" placeholder="Test Title" style="flex:2;min-width:180px;padding:8px 12px;border:2px solid #eef2f6;border-radius:8px;">
            <input type="date" id="marksTestDate" value="${window.SVA.getTodayIstDate()}" style="padding:8px 12px;border:2px solid #eef2f6;border-radius:8px;">
            <label style="font-weight:600;color:#0a2463;">Max Marks: <input type="number" id="marksMaxVal" value="100" min="10" max="500" style="width:90px;padding:8px;border:2px solid #eef2f6;border-radius:8px;margin-left:4px;"></label>
            <span class="total-marks" style="margin-left:auto;"></span>
          </div>
        `;
      }

      const tbody = document.querySelector(".marks-table tbody");
      const getMax = () => Math.max(10, Number(document.getElementById("marksMaxVal")?.value || 100));

      const recalc = () => {
        const maxMarks = getMax();
        const passThreshold = Math.ceil(maxMarks * 0.35);
        const passNote = document.querySelector(".marks-container .section-header span");
        if (passNote) passNote.textContent = `Passing Marks: ${passThreshold} (35%)`;

        let pass = 0;
        let fail = 0;
        tbody?.querySelectorAll("tr").forEach((tr) => {
          const inp = tr.querySelector(".marks-input");
          if (inp) inp.max = String(maxMarks);
          const outOf = tr.querySelector(".out-of");
          if (outOf) outOf.textContent = `/ ${maxMarks}`;
          const val = Number(inp?.value || 0);
          const cell = tr.querySelector("td:last-child");
          if (val >= passThreshold) {
            pass++;
            if (cell) {
              cell.style.color = "#4caf50";
              cell.textContent = "Pass";
            }
          } else {
            fail++;
            if (cell) {
              cell.style.color = "#f44336";
              cell.textContent = "Fail";
            }
          }
        });
        const counts = document.querySelectorAll(".summary-cards .count");
        if (counts[0]) counts[0].textContent = String(pass + fail);
        if (counts[1]) counts[1].textContent = String(pass);
        if (counts[2]) counts[2].textContent = String(fail);
      };

      const loadStudents = async () => {
        const batch = batchSel?.value || "12th Science (PCM)";
        const res = await window.SVA.apiFetch(`/api/faculty/students?batch=${encodeURIComponent(batch)}`);
        const students = res.students || [];
        const totalEl = document.querySelector(".total-marks");
        if (totalEl) totalEl.innerHTML = `<i class="fas fa-star"></i> Total Students: ${students.length}`;
        const maxMarks = getMax();
        if (tbody) {
          tbody.innerHTML = students
            .map(
              (s, idx) => `
            <tr data-student-id="${s.id}">
              <td>${String(idx + 1).padStart(2, "0")}</td>
              <td><div class="student-name">${esc(s.name)}</div></td>
              <td>${esc(s.reg_no)}</td>
              <td><input type="number" class="marks-input" value="${Math.round(maxMarks * 0.8)}" min="0" max="${maxMarks}"><span class="out-of">/ ${maxMarks}</span></td>
              <td style="color:#4caf50;font-weight:600;">Pass</td>
            </tr>`
            )
            .join("");

          tbody.querySelectorAll(".marks-input").forEach((inp) => inp.addEventListener("input", recalc));
          recalc();
        }
      };

      document.getElementById("marksMaxVal")?.addEventListener("input", recalc);
      batchSel?.addEventListener("change", loadStudents);
      const saveMarksBtn = document.querySelector(".save-btn");
      saveMarksBtn?.addEventListener("click", async () => {
        const batch = batchSel?.value || "12th Science (PCM)";
        const subject = subjSel?.value || "Physics";
        const customTitle = document.getElementById("marksTestTitle")?.value.trim();
        const title = customTitle ? `${subject} - ${customTitle}` : `${subject} - ${typeSel?.value || "Unit Test"}`;
        const testDate = document.getElementById("marksTestDate")?.value || window.SVA.getTodayIstDate();
        const maxMarks = getMax();
        const entries = [];
        tbody?.querySelectorAll("tr[data-student-id]").forEach((tr) => {
          entries.push({
            studentId: Number(tr.dataset.studentId),
            obtainedMarks: Number(tr.querySelector(".marks-input")?.value || 0),
          });
        });
        if (!entries.length) {
          window.SVA.showToast("No students in this batch to upload marks for.", "error");
          return;
        }
        await window.SVA.withSubmitLock(saveMarksBtn, async () => {
          try {
            const res = await window.SVA.apiFetch("/api/faculty/marks", {
              method: "POST",
              body: JSON.stringify({ title, subject, batch, testDate, maxMarks, entries }),
            });
            window.SVA.showToast(res.message, "success");
          } catch (err) {
            window.SVA.showToast(err.message, "error");
          }
        });
      });

      await loadStudents();
      return;
    }

    if (pageName === "doubt-reply.html") {
      const container = document.querySelector(".doubts-container");
      const loadDoubts = async () => {
        const res = await window.SVA.apiFetch("/api/faculty/doubts");
        const doubts = res.doubts || [];
        const pending = doubts.filter((d) => d.status === "pending").length;
        const answered = doubts.length - pending;
        const statH3 = document.querySelectorAll(".stats-grid .stat-card h3");
        if (statH3[0]) statH3[0].textContent = String(pending);
        if (statH3[1]) statH3[1].textContent = String(answered);

        if (container) {
          container.querySelectorAll(".doubt-card").forEach((c) => c.remove());
          for (const d of doubts) {
            const card = document.createElement("div");
            card.className = "doubt-card";
            card.innerHTML = `
              <div class="doubt-header">
                <div class="student-badge">
                  <div class="student-avatar"><i class="fas fa-user"></i></div>
                  <div class="student-details">
                    <h4>${esc(d.student_name)}</h4>
                    <p>${esc(d.batch || "")} | Reg: ${esc(d.reg_no)}</p>
                  </div>
                </div>
                <div class="doubt-meta">
                  <span><i class="fas fa-clock"></i> ${esc(d.created_at)}</span>
                  <span class="doubt-subject">${esc(d.subject)}</span>
                </div>
              </div>
              <div class="doubt-question">
                <h5>${esc(d.topic)}</h5>
                <p>${esc(d.question)}</p>
              </div>
              ${
                d.reply
                  ? `<div class="previous-reply">
                      <div class="reply-header"><h5><i class="fas fa-check-circle" style="color:#4caf50;"></i> Reply (${esc(d.replied_by_name || "Faculty")})</h5></div>
                      <p class="reply-text">${esc(d.reply)}</p>
                    </div>`
                  : ""
              }
              <div class="reply-section">
                <textarea class="reply-input" rows="3" placeholder="Type your answer here..."></textarea>
                <div class="reply-actions">
                  <button type="button" class="send-btn" data-doubt-id="${d.id}"><i class="fas fa-paper-plane"></i> Send Reply</button>
                </div>
              </div>
            `;
            container.appendChild(card);
          }

          container.querySelectorAll(".send-btn").forEach((btn) => {
            btn.onclick = async () => {
              const card = btn.closest(".doubt-card");
              const reply = card.querySelector(".reply-input")?.value.trim();
              if (!reply) {
                window.SVA.showToast("Please write a reply first.", "error");
                return;
              }
              await window.SVA.withSubmitLock(btn, async () => {
                try {
                  await window.SVA.apiFetch(`/api/faculty/doubts/${btn.dataset.doubtId}/reply`, {
                    method: "POST",
                    body: JSON.stringify({ reply, status: "replied" }),
                  });
                  window.SVA.showToast("Reply sent to student!", "success");
                  await loadDoubts();
                } catch (err) {
                  window.SVA.showToast(err.message, "error");
                }
              });
            };
          });
        }
      };
      await loadDoubts();
      return;
    }

    if (pageName === "students.html") {
      const searchInput = document.querySelector(".search-box input");
      const tbody = document.querySelector(".students-table tbody");
      let currentStudents = [];

      const loadStudents = async () => {
        const q = encodeURIComponent(searchInput?.value.trim() || "");
        const res = await window.SVA.apiFetch(`/api/faculty/students?search=${q}`);
        currentStudents = res.students || [];
        const statH3 = document.querySelectorAll(".stats-grid .stat-card h3");
        if (statH3[0]) statH3[0].textContent = String(currentStudents.length);
        if (tbody) {
          tbody.innerHTML = currentStudents
            .map(
              (s) => `
            <tr>
              <td>${esc(s.reg_no)}</td>
              <td><div class="student-info-cell"><div><strong>${esc(s.name)}</strong><div style="font-size:0.8rem;color:#4a5568;">${esc(s.email || "")}</div></div></div></td>
              <td>${esc(s.batch || "—")}</td>
              <td>${esc(s.attendancePercentage)}%</td>
              <td>${esc(s.averageScore)}%</td>
              <td>${esc(s.phone || "—")}</td>
            </tr>`
            )
            .join("");
        }
      };

      document.querySelector(".export-btn")?.addEventListener("click", () => {
        const rows = [
          ["Reg No", "Name", "Batch", "Attendance %", "Avg Score %", "Phone", "Email"],
          ...currentStudents.map((s) => [
            s.reg_no,
            s.name,
            s.batch || "",
            s.attendancePercentage,
            s.averageScore,
            s.phone || "",
            s.email || "",
          ]),
        ];
        const sanitizeCsvCell = (val) => {
          const str = String(val ?? "");
          const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
          return `"${safe.replace(/"/g, '""')}"`;
        };
        const csv = rows
          .map((r) => r.map(sanitizeCsvCell).join(","))
          .join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "sva_students_roster.csv";
        a.click();
        URL.revokeObjectURL(url);
      });

      searchInput?.addEventListener("input", loadStudents);
      await loadStudents();
      return;
    }

    if (pageName === "timetable.html") {
      const data = await window.SVA.apiFetch("/api/faculty/timetable?all=1");
      const container = document.querySelector(".timetable-container");
      if (container) {
        container.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem;flex-wrap:wrap;gap:8px;">
            <h3 style="color:#0a2463;margin:0;"><i class="fas fa-clock" style="color:#ff6b35;"></i> Weekly Teaching Schedule</h3>
          </div>
          <div style="overflow-x:auto;">
            <table style="width:100%;border-collapse:collapse;background:#fff;">
              <thead><tr style="background:#0a2463;color:#fff;"><th style="padding:12px;text-align:left;">Day</th><th style="padding:12px;text-align:left;">Time</th><th style="padding:12px;text-align:left;">Batch</th><th style="padding:12px;text-align:left;">Subject</th><th style="padding:12px;text-align:left;">Room</th></tr></thead>
              <tbody>
                ${(data.slots || [])
                  .map(
                    (s) =>
                      `<tr style="border-bottom:1px solid #eef2f6;"><td style="padding:12px;font-weight:600;">${esc(s.day_of_week)}</td><td style="padding:12px;">${esc(s.start_time)} - ${esc(s.end_time)}</td><td style="padding:12px;">${esc(s.batch)}</td><td style="padding:12px;font-weight:600;color:#0a2463;">${esc(s.subject)}</td><td style="padding:12px;">${esc(s.room)}</td></tr>`
                  )
                  .join("") || `<tr><td colspan="5" style="padding:12px;">No scheduled classes yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        `;
      }
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    wireMobileSidebar();
    wireLogout();
    const expectedRole = isFacultyPortal ? "faculty" : "student";
    const user = await window.SVA.requireAuth(expectedRole);
    if (!user) return;
    populateSidebar(user);
    try {
      if (isFacultyPortal) {
        await initFacultyPage(user);
      } else {
        await initStudentPage(user);
      }
    } catch (err) {
      window.SVA.showToast(err.message || "Failed to load portal data", "error");
    } finally {
      document.querySelectorAll('[aria-busy="true"]').forEach((el) => el.removeAttribute("aria-busy"));
    }
  });
})();
