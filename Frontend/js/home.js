/* Homepage interactive features for Science Vision Academy */
(function () {
  const esc = window.SVA.escapeHtml;

  // 1. Hero Spotlight Slide Switcher
  const SLIDES = [
    {
      badge: "Admissions Open 2026–27",
      title: "Offline Classroom Coaching in Ambikapur",
      desc: "Focused small-batch preparation for Class 6–12 (NCERT/CG Board), CUET (UG), Pre-Nursing, PAT, PET, PPT & PPHT.",
      m1Val: "7 AM – 8:30 PM",
      m1Lbl: "Morning & Evening Slots",
      m2Val: "1 Free Demo",
      m2Lbl: "Trial Class Available",
      ctaText: "",
      ctaHref: "",
    },
    {
      badge: "SVA Merit Scholarship",
      title: "Up to 50% Tuition Fee Waiver",
      desc: "Appear for the Science Vision Academy Scholarship Exam (Class 6 to 12) and earn merit-based fee reduction on annual batches.",
      m1Val: "Up to 50%",
      m1Lbl: "Fee Waiver",
      m2Val: "Class 6–12",
      m2Lbl: "Eligible Students",
      ctaText: "View Scholarship Details",
      ctaHref: "pages/contact.html?scholarship=1",
    },
    {
      badge: "Board & Competitive Cohorts",
      title: "2023–25 Toppers & Entrance Selections",
      desc: "Published 2023–25 cohort records (office review in progress) alongside weekly OMR & subjective test series and daily faculty doubt clinics.",
      m1Val: "Weekly Tests",
      m1Lbl: "Detailed Scorecards",
      m2Val: "4 Experts",
      m2Lbl: "M.Sc / B.Tech Faculty",
      ctaText: "Explore Past Results",
      ctaHref: "pages/results.html",
    },
  ];

  let slideIdx = 0;
  function renderSlide(idx) {
    slideIdx = (idx + SLIDES.length) % SLIDES.length;
    const s = SLIDES[slideIdx];
    const body = document.getElementById("heroSlideBody");
    if (!body) return;
    body.setAttribute("aria-labelledby", `hero-tab-${slideIdx}`);
    body.innerHTML = `
      <span style="display:inline-block;color:#facc15;font-size:0.8rem;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:0.4rem;">${esc(s.badge)}</span>
      <h3>${esc(s.title)}</h3>
      <p>${esc(s.desc)}</p>
      <div class="sva-slide-metrics">
        <div class="sva-slide-metric"><strong>${esc(s.m1Val)}</strong><span>${esc(s.m1Lbl)}</span></div>
        <div class="sva-slide-metric"><strong>${esc(s.m2Val)}</strong><span>${esc(s.m2Lbl)}</span></div>
      </div>
      ${
        s.ctaText && s.ctaHref
          ? `<a href="${esc(s.ctaHref)}" class="sva-btn-orange" style="width:100%;justify-content:center;">${esc(s.ctaText)} <i class="fas fa-arrow-right" aria-hidden="true"></i></a>`
          : ""
      }
    `;
    document.querySelectorAll(".sva-slide-tab").forEach((btn, i) => {
      const selected = i === slideIdx;
      btn.classList.toggle("active", selected);
      btn.setAttribute("aria-selected", selected ? "true" : "false");
      btn.setAttribute("tabindex", selected ? "0" : "-1");
    });
  }

  // 2. Interactive Course Finder
  const COURSE_RECOMMENDATIONS = {
    "6-8": {
      title: "Foundation Batch (Class 6–8)",
      timing: "Evening 3:30 PM – 5:30 PM",
      details: "Builds strong NCERT Science & Mathematics fundamentals with regular concept tests.",
      href: "pages/courses.html#school-courses",
    },
    "9-10": {
      title: "Board Excellence Batch (Class 9–10)",
      timing: "Morning 7:00 AM – 9:30 AM / Evening 4:00 PM – 6:30 PM",
      details: "Complete Board syllabus mastery, weekly tests, and Olympiad/NTSE foundation.",
      href: "pages/courses.html#school-courses",
    },
    "11-12-board": {
      title: "11th & 12th Science (PCM / PCB)",
      timing: "Morning 7:00 AM – 10:00 AM / Evening 3:00 PM – 6:30 PM",
      details: "In-depth Physics, Chemistry, Mathematics & Biology with full Board + Practical prep.",
      href: "pages/courses.html#school-courses",
    },
    "cuet": {
      title: "CUET (UG) Domain & General Test Batch",
      timing: "Evening 4:00 PM – 7:30 PM",
      details: "MCQ speed practice, NCERT line-by-line mastery, and OMR/CBT mock series.",
      href: "pages/courses.html#competitive-courses",
    },
    "state-entrance": {
      title: "Pre-Nursing / PAT / PET / PPT / PPHT Batch",
      timing: "Evening 3:00 PM – 7:00 PM",
      details: "CG Vyapam focused coaching with 10+ years solved papers and rank tests.",
      href: "pages/courses.html#competitive-courses",
    },
  };

  function updateCourseRecommendation() {
    const classEl = document.getElementById("finderClass");
    const goalEl = document.getElementById("finderGoal");
    const box = document.getElementById("finderResult");
    if (!box) return;

    const cls = classEl?.value || "";
    const goal = goalEl?.value || "";
    if (!cls || !goal) {
      box.classList.add("visible");
      box.innerHTML = `
        <div>
          <strong style="color:#991b1b;font-size:0.98rem;">Please choose both Current Class and Primary Goal first.</strong>
          <div style="color:#475569;font-size:0.88rem;">Select your options above and click <strong>Recommend Batch</strong> to see your tailored coaching track.</div>
        </div>
      `;
      if (!cls) classEl?.focus();
      else goalEl?.focus();
      return;
    }

    let key = "11-12-board";
    if (cls === "6-8") key = "6-8";
    else if (cls === "9-10") key = "9-10";
    else if (goal === "cuet") key = "cuet";
    else if (goal === "entrance") key = "state-entrance";

    const rec = COURSE_RECOMMENDATIONS[key];
    if (!rec) return;
    box.classList.add("visible");
    box.innerHTML = `
      <div>
        <strong style="color:#0a2463;font-size:1.05rem;">Recommended: ${esc(rec.title)}</strong>
        <div style="color:#475569;font-size:0.9rem;">${esc(rec.details)} <span style="color:#c83e11;font-weight:600;">(${esc(rec.timing)})</span></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <a href="${esc(rec.href)}" class="sva-btn-orange" style="padding:0.55rem 1.1rem;font-size:0.88rem;">View Syllabus</a>
        <a href="#enquiry-form" class="sva-btn-outline" style="color:#0a2463;border-color:#0a2463;padding:0.55rem 1.1rem;font-size:0.88rem;">Book Demo</a>
      </div>
    `;
  }

  // 3. Product Checkout (Razorpay)
  window.openProductCheckout = function (btn) {
    if (btn?.disabled || btn?.dataset?.unavailable === "1") {
      window.SVA.showToast(btn?.dataset?.unavailableReason || "This item is currently unavailable for purchase.", "error");
      return;
    }
    const productSlug = btn.dataset.product;
    const productName = btn.dataset.name;
    const price = Number(btn.dataset.price || 0);

    const modal = document.createElement("div");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "prodModalTitle");
    modal.style.cssText =
      "position:fixed;inset:0;background:rgba(10,36,99,0.72);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px;";
    modal.innerHTML = `
      <div style="background:#fff;border-radius:16px;max-width:440px;width:100%;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,0.28);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h3 id="prodModalTitle" style="color:#0a2463;margin:0;">Buy Study Material</h3>
          <button type="button" id="closeProdModal" aria-label="Close purchase dialog" style="background:none;border:none;font-size:1.5rem;cursor:pointer;color:#4a5568;">&times;</button>
        </div>
        <p style="color:#4a5568;margin-bottom:16px;"><strong>${esc(productName)}</strong> — <span style="color:#c83e11;font-weight:700;">${window.SVA.formatINR(price)}</span></p>
        <form id="productOrderForm" style="display:flex;flex-direction:column;gap:12px;">
          <label for="buyerName" style="font-size:0.85rem;font-weight:600;color:#0a2463;">Full Name *</label>
          <input type="text" id="buyerName" placeholder="Full Name *" required autocomplete="name" style="padding:10px 12px;border:2px solid #cbd5e1;border-radius:8px;font-family:inherit;">
          <label for="buyerEmail" style="font-size:0.85rem;font-weight:600;color:#0a2463;">Email Address *</label>
          <input type="email" id="buyerEmail" placeholder="Email Address *" required autocomplete="email" style="padding:10px 12px;border:2px solid #cbd5e1;border-radius:8px;font-family:inherit;">
          <label for="buyerPhone" style="font-size:0.85rem;font-weight:600;color:#0a2463;">10-digit Mobile Number *</label>
          <input type="tel" id="buyerPhone" placeholder="10-digit Mobile Number *" pattern="[0-9]{10}" required autocomplete="tel" style="padding:10px 12px;border:2px solid #cbd5e1;border-radius:8px;font-family:inherit;">
          <p style="margin:2px 0 4px;font-size:0.78rem;color:#334155;line-height:1.45;">
            By continuing, you agree to our <a href="pages/terms.html" target="_blank" rel="noopener noreferrer" style="color:#c23b0d;font-weight:600;text-decoration:underline;">Terms &amp; Refund Policy</a> and <a href="pages/privacy.html" target="_blank" rel="noopener noreferrer" style="color:#c23b0d;font-weight:600;text-decoration:underline;">Privacy Policy</a>.
          </p>
          <button type="submit" style="background:#c83e11;color:#fff;border:none;padding:12px;border-radius:8px;font-weight:600;cursor:pointer;font-size:1rem;">
            Proceed to Razorpay (${window.SVA.formatINR(price)})
          </button>
        </form>
        <div id="prodReceiptBox" role="status" aria-live="polite" style="display:none;margin-top:14px;padding:12px;background:#f0fdf4;border:1px solid #86efac;border-radius:8px;color:#166534;"></div>
      </div>
    `;
    document.body.appendChild(modal);
    const closeProdModal = () => {
      document.removeEventListener("keydown", onEsc);
      modal.remove();
      btn?.focus();
    };
    const onEsc = (e) => {
      if (e.key === "Escape") closeProdModal();
    };
    document.addEventListener("keydown", onEsc);
    modal.querySelector("#closeProdModal").onclick = closeProdModal;
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeProdModal();
    });
    modal.querySelector("#buyerName")?.focus();
    modal.querySelector("#productOrderForm").onsubmit = async (e) => {
      e.preventDefault();
      const buyerName = modal.querySelector("#buyerName").value.trim();
      const buyerEmail = modal.querySelector("#buyerEmail").value.trim();
      const buyerPhone = modal.querySelector("#buyerPhone").value.trim();
      await window.SVA.withSubmitLock(e.target, async () => {
        try {
          const orderData = await window.SVA.apiFetch("/api/payments/product-order", {
            method: "POST",
            body: JSON.stringify({ productSlug, buyerName, buyerEmail, buyerPhone }),
          });
          await window.SVA.openRazorpayCheckout({
            orderData,
            prefill: { name: buyerName, email: buyerEmail, contact: buyerPhone },
            description: productName,
            onVerified: (res) => {
              const box = modal.querySelector("#prodReceiptBox");
              box.style.display = "block";
              const receiptLink = `<a href="${window.SVA.API_BASE}${esc(res.receiptUrl)}" target="_blank" rel="noopener noreferrer" style="color:#0a2463;font-weight:700;text-decoration:underline;">Download PDF Receipt</a>`;
              const packLink = res.fulfillmentUrl
                ? ` &nbsp;|&nbsp; <a href="${window.SVA.API_BASE}${esc(res.fulfillmentUrl)}" target="_blank" rel="noopener noreferrer" style="color:#c83e11;font-weight:700;text-decoration:underline;">Download Study Pack / Slip</a>`
                : "";
              box.innerHTML = `Order confirmed! ${receiptLink}${packLink}`;
            },
          });
        } catch (err) {
          window.SVA.showToast(err.message, "error");
        }
      });
    };
  };

  const onDomReady = (fn) => {
    if (document.readyState !== "loading") fn();
    else document.addEventListener("DOMContentLoaded", fn);
  };

  onDomReady(() => {
    const prefersReducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    document.querySelectorAll(".btn-buy[data-product]").forEach((btn) => {
      btn.addEventListener("click", () => window.openProductCheckout(btn));
    });

    const loadStoreCatalog = () => {
      const buttons = document.querySelectorAll(".btn-buy[data-product]");
      if (!buttons.length) return;
      const banner = document.getElementById("storeCatalogBanner");
      if (banner) {
        banner.style.display = "none";
        banner.innerHTML = "";
      }
      buttons.forEach((btn) => {
        btn.disabled = true;
        btn.textContent = "Checking availability...";
        btn.style.background = "";
        btn.style.cursor = "";
      });

      return window.SVA.apiFetch("/api/payments/catalog")
        .then((res) => {
          const bySlug = new Map((res?.products || []).map((p) => [p.slug, p]));
          buttons.forEach((btn) => {
            const p = bySlug.get(btn.dataset.product);
            const infoBox = btn.closest(".product-info");
            if (!p) {
              btn.disabled = true;
              btn.dataset.unavailable = "1";
              btn.textContent = "Currently Unavailable";
              return;
            }
            const titleEl = infoBox?.querySelector("h4");
            const priceEl = infoBox?.querySelector(".product-price");
            if (titleEl && p.name) titleEl.textContent = p.name;
            if (priceEl && typeof p.priceInr === "number") priceEl.textContent = window.SVA.formatINR(p.priceInr);
            btn.dataset.name = p.name || btn.dataset.name;
            btn.dataset.price = String(p.priceInr ?? btn.dataset.price ?? "");

            let note = infoBox?.querySelector(".sva-fulfillment-note");
            if (!note && infoBox) {
              note = document.createElement("div");
              note.className = "sva-fulfillment-note";
              note.style.cssText = "font-size:0.8rem;margin-bottom:0.7rem;font-weight:600;";
              infoBox.insertBefore(note, btn);
            }
            if (!p.available) {
              btn.disabled = true;
              btn.dataset.unavailable = "1";
              btn.dataset.unavailableReason = p.reason || "Currently unavailable";
              btn.textContent = p.fulfillmentType === "printed_pickup" ? "Out of Stock" : "Currently Unavailable";
              btn.style.background = "#475569";
              btn.style.cursor = "not-allowed";
              if (note) {
                note.style.color = "#991b1b";
                note.textContent = p.reason || "Currently unavailable";
              }
            } else {
              btn.disabled = false;
              delete btn.dataset.unavailable;
              delete btn.dataset.unavailableReason;
              btn.textContent = "Buy Now";
              btn.style.background = "";
              btn.style.cursor = "";
              if (note) {
                note.style.color = "#0a2463";
                note.textContent =
                  p.fulfillmentType === "digital_pdf"
                    ? "Instant Digital PDF Download"
                    : p.hasPdf
                      ? "Digital PDF + Office Pickup (Ambikapur)"
                      : "Printed Book • Office Pickup Slip (Ambikapur)";
              }
            }
          });
        })
        .catch(() => {
          buttons.forEach((btn) => {
            btn.disabled = true;
            btn.dataset.unavailable = "1";
            btn.dataset.unavailableReason = "Unable to verify store availability. Please retry or call 9669608490.";
            btn.textContent = "Catalog Unavailable";
            btn.style.background = "#475569";
            btn.style.cursor = "not-allowed";
          });
          if (banner) {
            banner.style.display = "block";
            banner.innerHTML =
              'Could not verify store item availability right now. Please <button type="button" id="retryCatalogBtn" style="background:#0a2463;color:#fff;border:none;padding:4px 12px;border-radius:6px;cursor:pointer;font-weight:600;margin:0 6px;">Retry</button> or call <strong>9669608490</strong>.';
            document.getElementById("retryCatalogBtn")?.addEventListener("click", loadStoreCatalog);
          }
        });
    };

    loadStoreCatalog();

    // Hero tabs + keyboard Left/Right + automatic rotation
    renderSlide(0);
    const heroTabs = Array.from(document.querySelectorAll(".sva-slide-tab"));
    heroTabs.forEach((tab, idx) => {
      tab.addEventListener("click", () => renderSlide(idx));
      tab.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          const next = (idx + 1) % SLIDES.length;
          renderSlide(next);
          heroTabs[next]?.focus();
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          const prev = (idx - 1 + SLIDES.length) % SLIDES.length;
          renderSlide(prev);
          heroTabs[prev]?.focus();
        }
      });
    });

    if (!prefersReducedMotion) {
      setInterval(() => {
        renderSlide((slideIdx + 1) % SLIDES.length);
      }, 7000);
    }

    // Course finder: keep unselected and hidden until user selects options & clicks Recommend Batch
    const clearFinderOnChange = () => {
      const box = document.getElementById("finderResult");
      if (box) {
        box.classList.remove("visible");
        box.innerHTML = "";
      }
    };
    document.getElementById("finderClass")?.addEventListener("change", clearFinderOnChange);
    document.getElementById("finderGoal")?.addEventListener("change", clearFinderOnChange);
    document.getElementById("finderBtn")?.addEventListener("click", updateCourseRecommendation);

    // Accessible Reviews slider with keyboard buttons, real dot buttons & automatic rotation
    const reviewsContainer = document.getElementById("reviewsContainer");
    const reviewDots = document.getElementById("reviewDots");
    const reviewPrevBtn = document.getElementById("reviewPrevBtn");
    const reviewNextBtn = document.getElementById("reviewNextBtn");
    const reviews = document.querySelectorAll(".review-card");
    let currentReview = 0;

    const goToReview = (idx, announce = false) => {
      if (!reviewsContainer || !reviews.length) return;
      currentReview = (idx + reviews.length) % reviews.length;
      reviewsContainer.setAttribute("aria-live", announce ? "polite" : "off");
      reviewsContainer.style.transform = `translateX(-${currentReview * 100}%)`;
      reviewDots?.querySelectorAll(".dot").forEach((d, i) => {
        const active = i === currentReview;
        d.classList.toggle("active", active);
        d.setAttribute("aria-pressed", active ? "true" : "false");
      });
    };

    if (reviewsContainer && reviews.length > 0 && reviewDots) {
      for (let i = 0; i < reviews.length; i++) {
        const dot = document.createElement("button");
        dot.type = "button";
        dot.className = "dot" + (i === 0 ? " active" : "");
        dot.setAttribute("aria-label", `Show review ${i + 1} of ${reviews.length}`);
        dot.setAttribute("aria-pressed", i === 0 ? "true" : "false");
        dot.addEventListener("click", () => goToReview(i, true));
        reviewDots.appendChild(dot);
      }
      reviewPrevBtn?.addEventListener("click", () => goToReview(currentReview - 1, true));
      reviewNextBtn?.addEventListener("click", () => goToReview(currentReview + 1, true));
      if (!prefersReducedMotion) {
        setInterval(() => {
          goToReview(currentReview + 1, false);
        }, 5000);
      }
    }

    // Inline Homepage Callback Form
    const cbForm = document.getElementById("homeCallbackForm");
    if (cbForm) {
      cbForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const statusEl = document.getElementById("homeCallbackStatus");
        const btn = document.getElementById("homeCallbackBtn");
        const firstName = document.getElementById("cbName").value.trim();
        const phone = document.getElementById("cbPhone").value.replace(/\D/g, "");
        const email = document.getElementById("cbEmail").value.trim();
        const course = document.getElementById("cbCourse").value;
        const message = document.getElementById("cbMessage").value.trim() || `Callback requested for ${course}`;

        if (firstName.length < 2 || phone.length !== 10 || !email.includes("@") || !course) {
          statusEl.style.display = "block";
          statusEl.style.background = "#fef2f2";
          statusEl.style.color = "#991b1b";
          statusEl.textContent = "Please enter your name, valid email, 10-digit mobile number, and course.";
          return;
        }
        btn.disabled = true;
        try {
          const res = await window.SVA.apiFetch("/api/public/enquiry", {
            method: "POST",
            body: JSON.stringify({ firstName, lastName: "", email, phone, course, message }),
          });
          statusEl.style.display = "block";
          statusEl.style.background = "#f0fdf4";
          statusEl.style.color = "#166534";
          statusEl.textContent = res.message || "Callback scheduled! We will contact you shortly.";
          window.SVA?.trackEvent?.("enquiry_submit");
          cbForm.reset();
        } catch (err) {
          statusEl.style.display = "block";
          statusEl.style.background = "#fef2f2";
          statusEl.style.color = "#991b1b";
          statusEl.textContent = err.message;
        } finally {
          btn.disabled = false;
        }
      });
    }
    // Sync Recent Updates with live public notices
    const updatesGrid = document.querySelector(".updates-grid");
    if (updatesGrid) {
      window.SVA.apiFetch("/api/public/notices")
        .then((res) => {
          const notices = (res.notices || []).slice(0, 3);
          if (notices.length > 0) {
            updatesGrid.innerHTML = notices
              .map(
                (n) => `
              <div class="update-card">
                <div class="update-date"><i class="far fa-calendar-alt"></i> ${esc(n.published_at.slice(0, 10))} &bull; ${esc(n.category.toUpperCase())}</div>
                <h4>${esc(n.title)}</h4>
                <p>${esc(n.body)}</p>
              </div>`
              )
              .join("");
          }
        })
        .catch(() => {
          // keep fallback static cards if API unavailable
        });
    }
  });
})();
