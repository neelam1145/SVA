// Mobile Menu Toggle & Navigation Helpers (accessible button + keyboard Escape + ARIA sync)
let hamburger = document.querySelector(".hamburger");
const navMenu = document.querySelector(".nav-menu");

if (hamburger && navMenu) {
  if (!navMenu.id) navMenu.id = "primary-nav";
  if (hamburger.tagName !== "BUTTON") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = hamburger.className;
    btn.innerHTML = hamburger.innerHTML;
    hamburger.replaceWith(btn);
    hamburger = btn;
  }
  hamburger.setAttribute("aria-label", "Toggle navigation menu");
  hamburger.setAttribute("aria-controls", navMenu.id);
  hamburger.setAttribute("aria-expanded", navMenu.classList.contains("active") ? "true" : "false");

  const closeMobileMenu = (restoreFocus = false) => {
    hamburger.classList.remove("active");
    navMenu.classList.remove("active");
    hamburger.setAttribute("aria-expanded", "false");
    document.querySelectorAll(".nav-dropdown.open").forEach((dd) => {
      dd.classList.remove("open");
      dd.querySelector(".nav-dropdown-toggle")?.setAttribute("aria-expanded", "false");
    });
    if (restoreFocus) hamburger.focus();
  };

  hamburger.addEventListener("click", () => {
    const navbar = hamburger.closest(".navbar");
    if (navbar) {
      const bottom = Math.max(60, Math.round(navbar.getBoundingClientRect().bottom));
      navMenu.style.top = `${bottom}px`;
      navMenu.style.maxHeight = `calc(100vh - ${bottom}px)`;
    }
    const willOpen = !navMenu.classList.contains("active");
    hamburger.classList.toggle("active", willOpen);
    navMenu.classList.toggle("active", willOpen);
    hamburger.setAttribute("aria-expanded", willOpen ? "true" : "false");
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && (navMenu.classList.contains("active") || document.querySelector(".nav-dropdown.open"))) {
      closeMobileMenu(navMenu.classList.contains("active"));
    }
  });
}

document.querySelectorAll(".nav-dropdown-toggle").forEach((toggle) => {
  toggle.setAttribute("aria-expanded", "false");
});

document.querySelectorAll(".nav-menu a").forEach((link) => {
  link.addEventListener("click", (e) => {
    const parentDropdown = link.closest(".nav-dropdown");
    if (parentDropdown && link.classList.contains("nav-dropdown-toggle") && window.innerWidth <= 900) {
      e.preventDefault();
      const open = parentDropdown.classList.toggle("open");
      link.setAttribute("aria-expanded", open ? "true" : "false");
      return;
    }
    if (hamburger && navMenu) {
      hamburger.classList.remove("active");
      navMenu.classList.remove("active");
      hamburger.setAttribute("aria-expanded", "false");
    }
  });
});

// Consent & Optional Storage/Embed Manager (Essential cookie sva_token always active when signed in; optional categories opt-in)
const SVA_CONSENT_KEY = "sva_consent_v1";
const consentStyles = document.createElement("link");
consentStyles.rel = "stylesheet";
consentStyles.href = "/css/consent.css";
document.head.appendChild(consentStyles);


function readConsentState() {
  try {
    const raw = localStorage.getItem(SVA_CONSENT_KEY);
    if (!raw) {
      return { v: 1, essential: true, preferences: false, analytics: false, maps: false, decided: false, updatedAt: null };
    }
    const parsed = JSON.parse(raw);
    return {
      v: 1,
      essential: true,
      preferences: Boolean(parsed?.preferences),
      analytics: Boolean(parsed?.analytics),
      maps: Boolean(parsed?.maps),
      decided: true,
      updatedAt: parsed?.updatedAt || null,
    };
  } catch {
    return { v: 1, essential: true, preferences: false, analytics: false, maps: false, decided: false, updatedAt: null };
  }
}

function hasConsent(category) {
  if (category === "essential") return true;
  return Boolean(readConsentState()[category]);
}

function renderDeferredMaps() {
  const host = document.getElementById("svaMapEmbedHost");
  if (!host) return;
  const mapSrc = host.dataset.mapSrc;
  const mapsTitle = host.dataset.mapTitle || "Science Vision Academy Ambikapur Location";
  if (!mapSrc) return;

  if (hasConsent("maps")) {
    if (!host.querySelector("iframe")) {
      host.innerHTML = "";
      const iframe = document.createElement("iframe");
      iframe.src = mapSrc;
      iframe.width = "100%";
      iframe.height = "350";
      iframe.style.border = "0";
      iframe.setAttribute("allowfullscreen", "");
      iframe.setAttribute("loading", "lazy");
      iframe.setAttribute("referrerpolicy", "no-referrer-when-downgrade");
      iframe.title = mapsTitle;
      host.appendChild(iframe);
    }
    return;
  }

  host.innerHTML = `
    <div class="sva-consent-map-placeholder" role="region" aria-label="Interactive Google Map blocked until consent">
      <i class="fas fa-map-marked-alt" aria-hidden="true" style="font-size:2rem;color:#c23b0d;"></i>
      <h4 style="color:#0a2463;margin:0.5rem 0 0;">Interactive Google Map (Third-Party Embed)</h4>
      <p>Loading this map connects your browser directly to Google Maps servers. Choose below to load the map or open directions directly.</p>
      <div style="display:flex;justify-content:center;gap:0.65rem;flex-wrap:wrap;">
        <button type="button" class="sva-consent-btn-accept" id="svaLoadMapOnceBtn">Load Interactive Map</button>
        <button type="button" class="sva-consent-btn-manage" data-open-cookie-prefs>Manage Preferences</button>
      </div>
    </div>
  `;
  host.querySelector("#svaLoadMapOnceBtn")?.addEventListener("click", () => {
    const cur = readConsentState();
    saveConsentState({ ...cur, maps: true });
  });
}

function saveConsentState(next) {
  const payload = {
    v: 1,
    essential: true,
    preferences: Boolean(next?.preferences),
    analytics: Boolean(next?.analytics),
    maps: Boolean(next?.maps),
    decided: true,
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(SVA_CONSENT_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
  document.getElementById("svaConsentBanner")?.remove();
  applyConsentState(payload);
  return payload;
}

function applyConsentState(state) {
  if (!state.preferences) {
    try {
      sessionStorage.removeItem("sva_ai_chat_history");
      sessionStorage.removeItem("sva_ai_chat_owner");
    } catch {
      // Storage is unavailable.
    }
  }
  renderDeferredMaps();
  window.dispatchEvent(new CustomEvent("sva:consent-change", { detail: state }));
}

window.addEventListener("storage", (event) => {
  if (event.key === SVA_CONSENT_KEY || event.key === null) applyConsentState(readConsentState());
});

// Inject floating AI Assistant across both public pages & portals (WhatsApp on desktop only; top bar trigger on mobile)
(() => {
  const pathName = window.location.pathname;
  const isDashboard =
    pathName.includes("/dashboard/") ||
    pathName.includes("/faculty-dashboard/") ||
    pathName.includes("/admin-dashboard/");

  const onDomReady = (fn) => {
    if (document.readyState !== "loading") fn();
    else document.addEventListener("DOMContentLoaded", fn);
  };

  const onConsentDomReady = (fn) => {
    if (document.readyState !== "loading") fn();
    else document.addEventListener("DOMContentLoaded", fn);
  };

  onConsentDomReady(() => {
    if (!document.querySelector('link[href*="ai-widget.css"]')) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "/css/ai-widget.css";
      document.head.appendChild(link);
    }

    if (!document.querySelector(".sva-float-actions")) {
      const wrap = document.createElement("div");
      wrap.className = "sva-float-actions" + (isDashboard ? " sva-float-visible" : "");
      const publicButtons = isDashboard
        ? ""
        : `
        <a href="https://wa.me/919669608490" target="_blank" rel="noopener noreferrer" class="sva-float-btn sva-float-wa" aria-label="Chat on WhatsApp" title="WhatsApp Counselling"><i class="fab fa-whatsapp" aria-hidden="true"></i></a>
      `;
      wrap.innerHTML = `
        <button type="button" id="svaAiToggleBtn" class="sva-float-btn sva-float-ai" aria-label="Open SVA AI Assistant" title="SVA AI Doubt & Academy Assistant"><i class="fas fa-robot" aria-hidden="true"></i></button>
        ${publicButtons}
      `;
      document.body.appendChild(wrap);

      // Reveal floating AI launcher on mobile/tablet after scrolling past above-the-fold hero
      const syncFloatVisibility = () => {
        if (isDashboard || window.innerWidth >= 1024 || window.scrollY >= 140) {
          wrap.classList.add("sva-float-visible");
        } else {
          wrap.classList.remove("sva-float-visible");
        }
      };
      syncFloatVisibility();
      window.addEventListener("scroll", syncFloatVisibility, { passive: true });
      window.addEventListener("resize", syncFloatVisibility);

      // Also inject a compact "Ask AI" button in the top utility bar so mobile visitors can open AI at y=0
      const utilLinks = document.querySelector(".sva-utility-links");
      if (utilLinks && !document.getElementById("svaTopAiBtn")) {
        const topAiBtn = document.createElement("button");
        topAiBtn.type = "button";
        topAiBtn.id = "svaTopAiBtn";
        topAiBtn.className = "sva-utility-ai-btn";
        topAiBtn.innerHTML = '<i class="fas fa-robot" aria-hidden="true"></i> Ask AI';
        utilLinks.appendChild(topAiBtn);
      }

      const starterChips = isDashboard
        ? `
          <button type="button" class="sva-ai-starter-btn" data-msg="What is my attendance, pending fees, and test marks?">My Attendance &amp; Fees</button>
          <button type="button" class="sva-ai-starter-btn" data-msg="Show my batch timetable">My Timetable</button>
          <button type="button" class="sva-ai-starter-btn" data-msg="What are the upcoming mock tests and events?">Upcoming Exams</button>
          <button type="button" class="sva-ai-starter-btn" data-msg="Explain Gauss's Law inside a spherical shell">Study Doubt</button>
          <button type="button" class="sva-ai-starter-btn" data-msg="differentiate 3x^2 + 5x">Calculus Solver</button>
        `
        : `
          <button type="button" class="sva-ai-starter-btn" data-msg="What courses, batch timings, and fees do you offer?">Courses &amp; Fees</button>
          <button type="button" class="sva-ai-starter-btn" data-msg="When is Physics class on Monday?">Timetable</button>
          <button type="button" class="sva-ai-starter-btn" data-msg="Tell me about your 2025 toppers and board pass percentage">Toppers &amp; Results</button>
          <button type="button" class="sva-ai-starter-btn" data-msg="Explain Gauss's Law inside a spherical shell">Physics Doubt</button>
          <button type="button" class="sva-ai-starter-btn" data-msg="Solve x^2 - 5x + 6 = 0">Solve Equation</button>
        `;

      const popup = document.createElement("div");
      popup.id = "svaAiPopup";
      popup.className = "sva-ai-popup";
      popup.setAttribute("role", "dialog");
      popup.setAttribute("aria-modal", "true");
      popup.setAttribute("aria-labelledby", "svaAiHeaderTitle");
      popup.innerHTML = `
        <div class="sva-ai-header">
          <div class="sva-ai-title">
            <div class="sva-ai-avatar" aria-hidden="true"><i class="fas fa-robot"></i></div>
            <div>
              <h4 id="svaAiHeaderTitle">SVA AI Assistant</h4>
              <span>Online &bull; Database &amp; Studies Help</span>
            </div>
          </div>
          <div class="sva-ai-header-actions">
            <button type="button" id="svaAiClearBtn" title="Clear Chat" aria-label="Clear Chat"><i class="fas fa-trash-alt" aria-hidden="true"></i></button>
            <button type="button" id="svaAiCloseBtn" title="Close" aria-label="Close Assistant">&times;</button>
          </div>
        </div>
        <div class="sva-ai-quick-contact">
          <a href="https://wa.me/919669608490" target="_blank" rel="noopener noreferrer"><i class="fab fa-whatsapp" aria-hidden="true"></i> WhatsApp Counselling</a>
          <a href="tel:9669608490"><i class="fas fa-phone-alt" aria-hidden="true"></i> Call 9669608490</a>
        </div>
        <div class="sva-ai-messages" id="svaAiMessages" role="log" aria-live="polite" aria-label="Chat messages"></div>
        <div class="sva-ai-starters">${starterChips}</div>
        <form class="sva-ai-input-bar" id="svaAiForm">
          <label for="svaAiInput" class="sr-only">Ask study doubts or database info</label>
          <input type="text" id="svaAiInput" placeholder="Ask study doubts or database info..." required maxlength="800" autocomplete="off">
          <button type="submit" id="svaAiSendBtn" aria-label="Send message"><i class="fas fa-paper-plane" aria-hidden="true"></i></button>
        </form>
      `;
      document.body.appendChild(popup);

      const STORAGE_KEY = "sva_ai_chat_history";
      const welcomeMsg = {
        role: "assistant",
        isWelcome: true,
        content:
          "Namaste! I'm the **Science Vision Academy AI Assistant**. Ask me any **study doubt** or math/calculus problem, OR ask naturally about **courses, fees, weekly timetable, toppers/results, notices, faculty, or your personal attendance/marks/fees** (when logged in)!",
      };

      const loadHistory = () => {
        if (!hasConsent("preferences")) return [welcomeMsg];
        try {
          const parsed = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "null");
          if (Array.isArray(parsed) && parsed.length) return parsed;
        } catch {
          // ignore storage errors
        }
        return [welcomeMsg];
      };

      let chatHistory = loadHistory();

      const formatReply = (raw) => window.SVA.formatChatReply(raw);

      const renderMessages = () => {
        const box = document.getElementById("svaAiMessages");
        if (!box) return;
        box.innerHTML = chatHistory
          .map((m) => `<div class="sva-ai-msg ${m.role === "user" ? "user" : "assistant"}">${formatReply(m.content)}</div>`)
          .join("");
        box.scrollTop = box.scrollHeight;
      };

      const saveHistory = () => {
        if (!hasConsent("preferences")) return;
        try {
          sessionStorage.setItem(STORAGE_KEY, JSON.stringify(chatHistory.slice(-14)));
        } catch {
          // ignore storage quota errors
        }
      };

      const sendToAi = async (text) => {
        const msg = text.trim();
        if (!msg) return;
        const prior = chatHistory
          .filter((m) => !m.isWelcome && !m.isError && m.content !== welcomeMsg.content)
          .slice(-10)
          .map((m) => ({ role: m.role, content: m.content }));
        chatHistory.push({ role: "user", content: msg });
        saveHistory();
        renderMessages();

        const box = document.getElementById("svaAiMessages");
        const typing = document.createElement("div");
        typing.className = "sva-ai-msg assistant";
        typing.textContent = "Thinking...";
        box?.appendChild(typing);
        if (box) box.scrollTop = box.scrollHeight;

        const sendBtn = document.getElementById("svaAiSendBtn");
        if (sendBtn) sendBtn.disabled = true;
        try {
          const data = await window.SVA.apiFetch("/api/public/ai-chat", {
            method: "POST",
            body: JSON.stringify({ message: msg, history: prior }),
          });
          typing.remove();
          chatHistory.push({ role: "assistant", content: data.reply });
          const subtitle = popup.querySelector(".sva-ai-title span");
          if (subtitle && data.provider) {
            const labelMap = {
              gemini: "Online • Gemini AI + Academy DB",
              openai: "Online • OpenAI + Academy DB",
              "sva-assistant": "Online • Local Academy DB Assistant",
            };
            subtitle.textContent = labelMap[data.provider] || "Online • Database & Studies Help";
          }
          saveHistory();
          renderMessages();
        } catch (err) {
          typing.remove();
          chatHistory.push({
            role: "assistant",
            isError: true,
            content: err.message || "Unable to reach assistant right now. Call 9669608490 for help.",
          });
          renderMessages();
        } finally {
          if (sendBtn) sendBtn.disabled = false;
        }
      };

      const toggleBtn = document.getElementById("svaAiToggleBtn");
      const topAiBtnEl = document.getElementById("svaTopAiBtn");
      let lastTriggerBtn = toggleBtn;
      toggleBtn?.setAttribute("aria-expanded", "false");
      toggleBtn?.setAttribute("aria-controls", "svaAiPopup");

      const getPopupFocusables = () =>
        Array.from(popup.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])'))
          .filter((el) => el.offsetParent !== null);

      const closePopup = (restoreFocus = false) => {
        popup.classList.remove("open");
        toggleBtn?.setAttribute("aria-expanded", "false");
        if (restoreFocus) (lastTriggerBtn || toggleBtn)?.focus();
      };
      const openPopup = (trigger) => {
        lastTriggerBtn = trigger || toggleBtn;
        popup.classList.add("open");
        toggleBtn?.setAttribute("aria-expanded", "true");
        window.SVA?.trackEvent?.("ai_open");
        renderMessages();
        document.getElementById("svaAiInput")?.focus();
      };
      toggleBtn?.addEventListener("click", () => {
        if (popup.classList.contains("open")) closePopup(true);
        else openPopup(toggleBtn);
      });
      topAiBtnEl?.addEventListener("click", () => openPopup(topAiBtnEl));
      document.getElementById("svaAiCloseBtn")?.addEventListener("click", () => closePopup(true));
      popup.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          closePopup(true);
          return;
        }
        if (e.key === "Tab" && popup.classList.contains("open")) {
          const focusables = getPopupFocusables();
          if (!focusables.length) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      });
      window.addEventListener("sva:chat-reset", () => {
        chatHistory = [welcomeMsg];
        renderMessages();
      });
      document.getElementById("svaAiClearBtn")?.addEventListener("click", () => {
        chatHistory = [welcomeMsg];
        saveHistory();
        renderMessages();
      });
      popup.querySelectorAll(".sva-ai-starter-btn").forEach((btn) => {
        btn.addEventListener("click", () => sendToAi(btn.dataset.msg || btn.textContent));
      });
      document.getElementById("svaAiForm")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const inp = document.getElementById("svaAiInput");
        const val = inp?.value || "";
        if (inp) inp.value = "";
        sendToAi(val);
      });
      renderMessages();
    }

    // Hydrate dynamically published courses on courses.html
    if (window.location.pathname.endsWith("/courses.html")) {
      const mountSec = document.getElementById("live-batch-schedule");
      const mountBody = document.getElementById("live-batch-schedule-body");
      const fallbackTarget = document.getElementById("competitive-courses");
      const renderScheduleState = (html) => {
        if (mountBody) {
          mountBody.innerHTML = html;
          return;
        }
        if (fallbackTarget && !mountSec) {
          const sec = document.createElement("section");
          sec.id = "live-batch-schedule";
          sec.style.cssText = "padding:2.5rem 5%;background:#f7f9fc;";
          sec.innerHTML = `<div style="max-width:1200px;margin:0 auto;"><h2 class="section-title" style="text-align:center;color:#0a2463;margin-bottom:1.5rem;">Active Batch &amp; <span style="color:#c23b0d;">Fee Schedule</span></h2>${html}</div>`;
          fallbackTarget.parentNode.insertBefore(sec, fallbackTarget.nextSibling);
        }
      };

      if ((mountBody || fallbackTarget) && window.SVA) {
        window.SVA.apiFetch("/api/public/courses")
          .then((res) => {
            const courses = res.courses || [];
            if (!courses.length) {
              renderScheduleState(`
                <div style="background:#fff;padding:1.5rem;border-radius:14px;border:1.5px solid #cbd5e1;text-align:center;max-width:680px;margin:0 auto;">
                  <p style="color:#0a2463;font-weight:600;margin-bottom:0.4rem;">No active batch schedule is currently published.</p>
                  <p style="color:#475569;font-size:0.9rem;margin-bottom:1rem;">Please call 9669608490 or submit an enquiry for the latest batch timings and fee details.</p>
                  <a href="contact.html" class="sva-btn-orange" style="padding:0.6rem 1.25rem;font-size:0.9rem;">Enquire About Batches</a>
                </div>
              `);
              return;
            }
            renderScheduleState(`
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:1rem;text-align:left;">
                ${courses
                  .map(
                    (c) => `
                  <div style="background:#fff;padding:1.25rem;border-radius:14px;border-top:4px solid #c23b0d;box-shadow:0 6px 18px rgba(10,36,99,0.06);display:flex;flex-direction:column;gap:6px;">
                    <span style="display:inline-block;width:fit-content;background:#fff3ed;color:#c23b0d;padding:3px 10px;border-radius:20px;font-size:0.78rem;font-weight:600;">${window.SVA.escapeHtml(c.category.toUpperCase())}</span>
                    <h3 style="color:#0a2463;margin:2px 0 4px;font-size:1.1rem;">${window.SVA.escapeHtml(c.title)}</h3>
                    <p style="color:#475569;font-size:0.88rem;margin:0 0 6px;flex:1;">${window.SVA.escapeHtml(c.description || "")}</p>
                    <div style="font-size:0.85rem;color:#0a2463;font-weight:600;">Timing: ${window.SVA.escapeHtml(c.batch_timing)}</div>
                    <div style="font-size:0.85rem;color:#475569;">Duration: ${window.SVA.escapeHtml(c.duration)} &bull; Fee: <strong style="color:#c23b0d;">${window.SVA.formatINR(c.fee_amount)}</strong></div>
                    <div style="margin-top:8px;">
                      <a href="contact.html" style="color:#0a2463;font-weight:700;font-size:0.86rem;text-decoration:underline;">Enquire / Enroll &rarr;</a>
                    </div>
                  </div>`
                  )
                  .join("")}
              </div>
            `);
          })
          .catch(() => {
            renderScheduleState(`
              <div style="background:#fff;padding:1.5rem;border-radius:14px;border:1.5px solid #fecaca;text-align:center;max-width:680px;margin:0 auto;">
                <p style="color:#991b1b;font-weight:600;margin-bottom:0.4rem;">Live batch schedule is temporarily unavailable.</p>
                <p style="color:#475569;font-size:0.9rem;margin-bottom:1rem;">You can still browse our full program details below or reach our Ambikapur office on 9669608490.</p>
                <a href="contact.html" class="sva-btn-orange" style="padding:0.6rem 1.25rem;font-size:0.9rem;">Contact Academy</a>
              </div>
            `);
          });
      }
    }

    // Hydrate configurable academy dates / session year from backend
    const schEls = document.querySelectorAll("[data-scholarship-date]");
    const schPillEls = document.querySelectorAll("[data-scholarship-pill] span");
    const schLinks = document.querySelectorAll("[data-scholarship-register]");
    const ayEls = document.querySelectorAll("[data-academic-year]");
    if ((schEls.length || schPillEls.length || ayEls.length) && window.SVA) {
      window.SVA.apiFetch("/api/public/config")
        .then((cfg) => {
          if (cfg?.scholarshipOpen === false) {
            schEls.forEach((el) => {
              el.textContent = "Registration closed (next date to be announced)";
            });
            schPillEls.forEach((el) => {
              el.textContent = "Scholarship Exam (Registration Closed)";
            });
            schLinks.forEach((el) => { el.textContent = "View Scholarship Details"; });
          } else if (cfg?.scholarshipExamDate && /^\d{4}-\d{2}-\d{2}$/.test(cfg.scholarshipExamDate)) {
            const formatted = new Intl.DateTimeFormat("en-IN", {
              timeZone: "UTC",
              day: "numeric",
              month: "long",
              year: "numeric",
            }).format(new Date(`${cfg.scholarshipExamDate}T00:00:00Z`));
            schEls.forEach((el) => {
              el.textContent = formatted;
            });
            schPillEls.forEach((el) => {
              el.textContent = `Scholarship Exam (${formatted})`;
            });
            schLinks.forEach((el) => { el.textContent = "Register for Scholarship"; });
          }
          if (cfg?.academicYear) {
            ayEls.forEach((el) => {
              el.textContent = cfg.academicYear;
            });
          }
        })
        .catch(() => {
          schEls.forEach((el) => { el.textContent = "Schedule temporarily unavailable"; });
        });
    }
  });
})();

// Highlight current page in nav
const currentPath = window.location.pathname;
document.querySelectorAll(".nav-menu a").forEach((item) => {
  try {
    const itemPath = new URL(item.href, window.location.origin).pathname;
    if (itemPath === currentPath) {
      item.classList.add("active");
    }
  } catch {
    // ignore malformed URLs
  }
});

// Smooth scroll for in-page anchor links
document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
  anchor.addEventListener("click", function (e) {
    const href = this.getAttribute("href");
    if (!href || href === "#") return;
    const target = document.querySelector(href);
    if (target) {
      e.preventDefault();
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
});

// Shared Science Vision Academy API & UI utilities
window.SVA = (() => {
  const API_BASE =
    window.location.port === "8080" ? "http://localhost:5000" : "";

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatINR(amount) {
    return "₹" + Number(amount || 0).toLocaleString("en-IN");
  }

  function showToast(message, type = "info") {
    let container = document.getElementById("sva-toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "sva-toast-container";
      container.setAttribute("role", "status");
      container.setAttribute("aria-live", "polite");
      container.setAttribute("aria-atomic", "true");
      container.style.cssText =
        "position:fixed;bottom:24px;right:24px;z-index:10000;display:flex;flex-direction:column;gap:10px;max-width:360px;";
      document.body.appendChild(container);
    }
    const colors = {
      success: "#16a34a",
      error: "#dc2626",
      warning: "#ea580c",
      info: "#0a2463",
    };
    const toast = document.createElement("div");
    toast.style.cssText = `background:${colors[type] || colors.info};color:#fff;padding:12px 16px;border-radius:10px;box-shadow:0 10px 25px rgba(0,0,0,0.2);font-family:Poppins,sans-serif;font-size:0.9rem;line-height:1.4;transition:opacity 0.25s ease;`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 250);
    }, 3600);
  }

  async function apiFetch(endpoint, options = {}, retried = false) {
    const isFormData = options.body instanceof FormData;
    const headers = { ...(options.headers || {}) };
    if (!isFormData && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const res = await fetch(`${API_BASE}${endpoint}`, {
      credentials: "include",
      ...options,
      headers,
    });
    const contentType = res.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
      ? await res.json()
      : await res.text();
    if (res.status === 401 && document.querySelector("li.logout-btn")) {
      location.replace("/pages/student-login.html");
    }
    if (data?.code === "REAUTH_REQUIRED" && !retried && await window.SVASecurity?.reauthenticate()) {
      return apiFetch(endpoint, options, true);
    }
    if (!res.ok) {
      const err = new Error(
        (data && data.error) || `Request failed (${res.status})`
      );
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function logout(redirectUrl = "/pages/student-login.html") {
    try {
      sessionStorage.removeItem("sva_ai_chat_history");
      sessionStorage.removeItem("sva_ai_chat_owner");
      window.dispatchEvent(new CustomEvent("sva:chat-reset"));
    } catch {
      // ignore storage errors
    }
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // proceed with redirect even if session already expired
    }
    window.location.href = redirectUrl;
  }

  function promptMustChangePassword() {
    if (document.getElementById("svaMustChangeModal")) return;
    const overlay = document.createElement("div");
    overlay.id = "svaMustChangeModal";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.style.cssText =
      "position:fixed;inset:0;background:rgba(10,36,99,0.72);display:flex;align-items:center;justify-content:center;z-index:10002;padding:16px;";
    overlay.innerHTML = `
      <div style="background:#fff;border-radius:14px;max-width:420px;width:100%;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,0.3);font-family:Poppins,sans-serif;">
        <h3 style="color:#0a2463;margin:0 0 8px;">Update Temporary Password</h3>
        <p style="color:#475569;font-size:0.88rem;margin:0 0 14px;">Your account is using a temporary password issued by the reception desk. Please set a personal password (at least 12 characters).</p>
        <form id="svaMustChangeForm" style="display:flex;flex-direction:column;gap:10px;">
          <input type="password" id="svaCurrPass" placeholder="Current temporary password" required style="padding:10px 12px;border:2px solid #cbd5e1;border-radius:8px;">
          <input type="password" id="svaNewPass" placeholder="New password (min 12 chars)" minlength="12" required style="padding:10px 12px;border:2px solid #cbd5e1;border-radius:8px;">
          <div id="svaChangePassErr" style="display:none;color:#dc2626;font-size:0.84rem;"></div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:4px;">
            <button type="button" id="svaLaterBtn" style="background:#e2e8f0;color:#1e293b;border:none;padding:9px 14px;border-radius:8px;cursor:pointer;font-weight:600;">Later</button>
            <button type="submit" style="background:#c23b0d;color:#fff;border:none;padding:9px 16px;border-radius:8px;cursor:pointer;font-weight:600;">Save Password</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelector("#svaLaterBtn")?.addEventListener("click", () => overlay.remove());
    overlay.querySelector("#svaMustChangeForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = overlay.querySelector("#svaChangePassErr");
      errBox.style.display = "none";
      try {
        await apiFetch("/api/auth/change-password", {
          method: "POST",
          body: JSON.stringify({
            currentPassword: overlay.querySelector("#svaCurrPass").value,
            newPassword: overlay.querySelector("#svaNewPass").value,
          }),
        });
        overlay.remove();
        showToast("Password updated successfully!", "success");
      } catch (err) {
        errBox.textContent = err.message;
        errBox.style.display = "block";
      }
    });
  }

  async function requireAuth(expectedRole) {
    try {
      const { user } = await apiFetch("/api/auth/me");
      if (!user || (expectedRole && user.role !== expectedRole && user.role !== "admin")) {
        window.location.href = "/pages/student-login.html";
        return null;
      }
      try {
        const ownerKey = "sva_ai_chat_owner";
        if (hasConsent("preferences")) {
          const prevOwner = sessionStorage.getItem(ownerKey);
          if (prevOwner && prevOwner !== String(user.id)) {
            sessionStorage.removeItem("sva_ai_chat_history");
            window.dispatchEvent(new CustomEvent("sva:chat-reset"));
          }
          sessionStorage.setItem(ownerKey, String(user.id));
        } else {
          sessionStorage.removeItem(ownerKey);
          sessionStorage.removeItem("sva_ai_chat_history");
        }
      } catch {
        // ignore storage errors
      }
      if (user.must_change_password) {
        promptMustChangePassword();
      }
      return user;
    } catch {
      window.location.href = "/pages/student-login.html";
      return null;
    }
  }

  function loadRazorpayScript() {
    if (window.Razorpay) return Promise.resolve(true);
    return new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = "https://checkout.razorpay.com/v1/checkout.js";
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
  }

  async function openRazorpayCheckout({
    orderData,
    prefill = {},
    description = "Science Vision Academy Payment",
    onVerified,
  }) {
    // Use real Razorpay Checkout when live/test Razorpay key is active
    if (orderData.mode === "razorpay") {
      const loaded = await loadRazorpayScript();
      if (loaded && window.Razorpay) {
        const rzp = new window.Razorpay({
          key: orderData.keyId,
          amount: orderData.amountPaise,
          currency: orderData.currency || "INR",
          name: "Science Vision Academy",
          description,
          order_id: orderData.orderId,
          prefill,
          theme: { color: "#ff6b35" },
          handler: async (response) => {
            try {
              const verified = await apiFetch("/api/payments/verify", {
                method: "POST",
                body: JSON.stringify({
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                }),
              });
              showToast("Payment verified! Receipt ready.", "success");
              if (onVerified) onVerified(verified);
            } catch (err) {
              showToast(err.message, "error");
            }
          },
        });
        rzp.open();
        return;
      }
    }

    // Integrated Test-Mode Razorpay Checkout Modal (uses server-side HMAC verification)
    const prevFocus = document.activeElement;
    const overlay = document.createElement("div");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "rzpDialogTitle");
    overlay.style.cssText =
      "position:fixed;inset:0;background:rgba(10,36,99,0.72);display:flex;align-items:center;justify-content:center;z-index:10001;padding:16px;";
    overlay.innerHTML = `
      <div style="background:#fff;border-radius:16px;max-width:440px;width:100%;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.3);font-family:Poppins,sans-serif;">
        <div style="background:#0a2463;color:#fff;padding:18px 22px;display:flex;justify-content:space-between;align-items:center;">
          <div>
            <div style="font-size:0.75rem;color:#fdba74;font-weight:600;letter-spacing:0.5px;">RAZORPAY TEST CHECKOUT</div>
            <div id="rzpDialogTitle" style="font-size:1.1rem;font-weight:700;">Science Vision Academy</div>
          </div>
          <button type="button" id="rzpCloseBtn" aria-label="Close test payment dialog" style="background:none;border:none;color:#fff;font-size:1.4rem;cursor:pointer;">&times;</button>
        </div>
        <div style="padding:20px 22px;">
          <p style="margin:0 0 8px;color:#4a5568;font-size:0.9rem;">${escapeHtml(description)}</p>
          <div style="font-size:1.6rem;font-weight:700;color:#0a2463;margin-bottom:16px;">${formatINR(orderData.amountInr)}</div>
          <label for="rzpMethodSelect" style="display:block;font-size:0.85rem;font-weight:600;color:#0a2463;margin-bottom:6px;">Payment Method</label>
          <select id="rzpMethodSelect" style="width:100%;padding:10px 12px;border:2px solid #cbd5e1;border-radius:8px;margin-bottom:16px;font-family:inherit;">
            <option value="upi">UPI (Google Pay / PhonePe / Paytm)</option>
            <option value="card">Credit / Debit Card</option>
            <option value="netbanking">Net Banking</option>
          </select>
          <div style="background:#f7f9fc;padding:10px 12px;border-radius:8px;font-size:0.8rem;color:#4a5568;margin-bottom:16px;">
            Order ID: <strong>${escapeHtml(orderData.orderId)}</strong><br>
            Signature verified via HMAC-SHA256 on server.
          </div>
          <button type="button" id="rzpConfirmBtn" style="width:100%;padding:12px;background:#c83e11;color:#fff;border:none;border-radius:8px;font-weight:600;font-size:1rem;cursor:pointer;">
            Complete Test Payment (${formatINR(orderData.amountInr)})
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const closeOverlay = () => {
      document.removeEventListener("keydown", onEsc);
      overlay.remove();
      prevFocus?.focus?.();
    };
    const onEsc = (e) => {
      if (e.key === "Escape") closeOverlay();
    };
    document.addEventListener("keydown", onEsc);
    overlay.querySelector("#rzpCloseBtn").onclick = closeOverlay;
    overlay.querySelector("#rzpConfirmBtn")?.focus();
    overlay.querySelector("#rzpConfirmBtn").onclick = async () => {
      const btn = overlay.querySelector("#rzpConfirmBtn");
      btn.disabled = true;
      btn.textContent = "Verifying Payment...";
      try {
        const method = overlay.querySelector("#rzpMethodSelect").value;
        const verified = await apiFetch("/api/payments/test-complete", {
          method: "POST",
          body: JSON.stringify({
            razorpay_order_id: orderData.orderId,
            method,
          }),
        });
        document.removeEventListener("keydown", onEsc);
        overlay.remove();
        showToast("Payment verified! Receipt generated.", "success");
        if (onVerified) onVerified(verified);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = `Complete Test Payment (${formatINR(orderData.amountInr)})`;
        showToast(err.message, "error");
      }
    };
  }

  function trackEvent(eventName) {
    if (!hasConsent("analytics")) return;
    try {
      const payload = JSON.stringify({ eventName, pagePath: window.location.pathname || "/" });
      if (navigator.sendBeacon) {
        navigator.sendBeacon(`${API_BASE}/api/public/track`, new Blob([payload], { type: "application/json" }));
      } else {
        fetch(`${API_BASE}/api/public/track`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {
      // ignore non-critical analytics failures
    }
  }

  // Wire lightweight outcome tracking on phone, WhatsApp, and demo CTA clicks
  document.addEventListener("click", (e) => {
    const a = e.target?.closest?.("a");
    if (!a) return;
    const href = a.getAttribute("href") || "";
    if (href.startsWith("tel:")) trackEvent("phone_click");
    else if (href.includes("wa.me")) trackEvent("whatsapp_click");
    else if (href === "#enquiry-form") trackEvent("demo_cta_click");
  });

  function getTodayIstDate(offsetDays = 0) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(Date.now() + offsetDays * 86400000));
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
  }

  async function withSubmitLock(target, task) {
    const btn = target?.matches?.("button, input[type='submit']")
      ? target
      : target?.querySelector?.('[type="submit"], button:not([type="button"])');
    if (btn?.disabled || btn?.dataset?.submitting === "1") return;
    if (btn) {
      btn.disabled = true;
      btn.dataset.submitting = "1";
    }
    try {
      return await task();
    } finally {
      if (btn) {
        delete btn.dataset.submitting;
        if (btn.isConnected && btn.dataset.keepDisabled !== "1") {
          btn.disabled = false;
        }
      }
    }
  }

  function formatChatReply(raw) {
    let safe = escapeHtml(raw);
    safe = safe
      .replace(/^\s{0,3}#{1,6}\s+(.+)$/gm, "<strong>$1</strong>")
      .replace(/^\s*[-*+]\s+/gm, "• ")
      .replace(/^\s*(?:\*{3,}|-{3,}|_{3,})\s*$/gm, "");
    safe = safe.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    safe = safe.replace(/`([^`]+)`/g, "<code>$1</code>");
    safe = safe.replace(
      /\[([^\]]+)\]\(((?:\/(?!\/)|https?:\/\/)[^\s)]+)\)/g,
      (_m, label, url) => {
        const ext = url.startsWith("http") ? ' target="_blank" rel="noopener noreferrer"' : "";
        return `<a href="${url}"${ext}>${label}</a>`;
      }
    );
    safe = safe.replace(/(^|[\s(])\*(\S(?:[^*\n]*?\S)?)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");
    safe = safe.replace(/(^|[\s(])_(\S(?:[^_\n]*?\S)?)_(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");
    return safe.replace(/\n/g, "<br>");
  }

  function openConsentModal(triggerEl) {
    if (document.getElementById("svaConsentModalBackdrop")) return;
    const state = readConsentState();
    const lastFocus = triggerEl || document.activeElement;
    const backdrop = document.createElement("dialog");
    backdrop.id = "svaConsentModalBackdrop";
    backdrop.setAttribute("aria-labelledby", "svaConsentModalTitle");
    backdrop.className = "sva-consent-modal-backdrop";
    backdrop.innerHTML = `
      <div class="sva-consent-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.75rem;">
          <h2 id="svaConsentModalTitle" style="margin:0;color:#0a2463;font-size:1.25rem;">Privacy &amp; Cookie Preferences</h2>
          <button type="button" id="svaConsentModalClose" aria-label="Close preferences dialog" style="background:none;border:none;font-size:1.6rem;cursor:pointer;color:#0f172a;line-height:1;">&times;</button>
        </div>
        <p style="font-size:0.86rem;color:#334155;margin-bottom:0.9rem;line-height:1.5;">
          Choose which optional storage, first-party analytics, and third-party embeds are enabled. See our
          <a href="/pages/privacy.html" style="color:#c23b0d;font-weight:600;">Privacy Policy</a>.
        </p>
        <div class="sva-consent-option">
          <label for="svaConsentEssential">
            <span>Essential Security &amp; Login Session (Always Active)</span>
            <input type="checkbox" id="svaConsentEssential" checked disabled>
          </label>
          <small>Includes the signed <code>sva_token</code> HttpOnly cookie for authenticated portals and saving your consent selection (<code>sva_consent_v1</code>).</small>
        </div>
        <div class="sva-consent-option">
          <label for="svaConsentPref">
            <span>AI Assistant Chat Persistence</span>
            <input type="checkbox" id="svaConsentPref" ${state.preferences ? "checked" : ""}>
          </label>
          <small>Stores your recent assistant chat messages in browser <code>sessionStorage</code> so replies stay visible across page views during your visit.</small>
        </div>
        <div class="sva-consent-option">
          <label for="svaConsentAnalytics">
            <span>First-Party Click Telemetry</span>
            <input type="checkbox" id="svaConsentAnalytics" ${state.analytics ? "checked" : ""}>
          </label>
          <small>Records anonymous first-party event counts (call, WhatsApp, enquiry CTA clicks) without advertising trackers.</small>
        </div>
        <div class="sva-consent-option">
          <label for="svaConsentMaps">
            <span>Interactive Google Maps Embed</span>
            <input type="checkbox" id="svaConsentMaps" ${state.maps ? "checked" : ""}>
          </label>
          <small>Loads interactive Google Maps frames on the Contact page (connects directly to Google servers).</small>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:0.5rem;justify-content:flex-end;margin-top:1rem;">
          <button type="button" id="svaConsentSaveBtn" class="sva-consent-btn-manage">Save Preferences</button>
          <button type="button" id="svaConsentModalRejectBtn" class="sva-consent-btn-reject">Reject Optional</button>
          <button type="button" id="svaConsentModalAcceptBtn" class="sva-consent-btn-accept">Accept All</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const close = () => backdrop.close();
    backdrop.addEventListener("close", () => {
      backdrop.remove();
      const target = lastFocus?.isConnected ? lastFocus : document.querySelector("[data-open-cookie-prefs]");
      target?.focus();
    }, { once: true });

    backdrop.addEventListener("keydown", (event) => {
      if (event.key !== "Tab") return;
      const controls = Array.from(backdrop.querySelectorAll("a[href], button:not([disabled]), input:not([disabled])"));
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close();
    });
    backdrop.querySelector("#svaConsentModalClose")?.addEventListener("click", close);
    backdrop.querySelector("#svaConsentSaveBtn")?.addEventListener("click", () => {
      saveConsentState({
        preferences: backdrop.querySelector("#svaConsentPref")?.checked,
        analytics: backdrop.querySelector("#svaConsentAnalytics")?.checked,
        maps: backdrop.querySelector("#svaConsentMaps")?.checked,
      });
      close();
    });
    backdrop.querySelector("#svaConsentModalRejectBtn")?.addEventListener("click", () => {
      saveConsentState({ preferences: false, analytics: false, maps: false });
      close();
    });
    backdrop.querySelector("#svaConsentModalAcceptBtn")?.addEventListener("click", () => {
      saveConsentState({ preferences: true, analytics: true, maps: true });
      close();
    });
    backdrop.showModal();
    backdrop.querySelector("#svaConsentModalClose")?.focus();
  }

  const onConsentDomReady = (fn) => {
    if (document.readyState !== "loading") fn();
    else document.addEventListener("DOMContentLoaded", fn);
  };

  onConsentDomReady(() => {
    renderDeferredMaps();

    document.querySelectorAll(".footer-bottom").forEach((fb) => {
      if (!fb.querySelector(".sva-footer-legal") && !fb.querySelector("[data-open-cookie-prefs]")) {
        const legalRow = document.createElement("p");
        legalRow.className = "sva-footer-legal";
        legalRow.style.marginTop = "0.35rem";
        legalRow.innerHTML = `<a href="/pages/privacy.html" style="color:#fdba74;">Privacy Policy</a> &bull; <a href="/pages/terms.html" style="color:#fdba74;">Terms &amp; Refund Policy</a> &bull; <a href="/pages/accessibility.html" style="color:#fdba74;">Accessibility</a> &bull; <button type="button" class="sva-cookie-prefs-btn" data-open-cookie-prefs>Cookie Preferences</button>`;
        fb.appendChild(legalRow);
      }
    });

    const portalLogoutItem = document.querySelector("li.logout-btn");
    if (portalLogoutItem && !document.querySelector("[data-open-cookie-prefs]")) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "sva-cookie-prefs-btn sva-portal-cookie-prefs";
      button.dataset.openCookiePrefs = "";
      button.textContent = "Cookie Preferences";
      item.appendChild(button);
      portalLogoutItem.before(item);
    }

    document.addEventListener("click", (e) => {
      const trigger = e.target?.closest?.("[data-open-cookie-prefs]");
      if (trigger) openConsentModal(trigger);
    });

    const curConsent = readConsentState();
    const isPortalSub =
      window.location.pathname.includes("/dashboard/") ||
      window.location.pathname.includes("/faculty-dashboard/") ||
      window.location.pathname.includes("/admin-dashboard/") ||
      window.location.pathname.includes("/reception-dashboard/");
    if (!curConsent.decided && !isPortalSub && !document.getElementById("svaConsentBanner")) {
      const banner = document.createElement("section");
      banner.id = "svaConsentBanner";
      banner.className = "sva-consent-banner";
      banner.setAttribute("role", "region");
      banner.setAttribute("aria-label", "Privacy and cookie preferences");
      banner.innerHTML = `
        <h2>Privacy &amp; Cookie Choices</h2>
        <p>Essential cookies keep portal login secure. Optional browser storage (AI chat memory), click metrics, and Google Maps embeds remain off unless you opt in. <a href="/pages/privacy.html">Privacy Policy</a></p>
        <div class="sva-consent-actions">
          <button type="button" id="svaConsentAcceptBtn" class="sva-consent-btn-accept">Accept All</button>
          <button type="button" id="svaConsentRejectBtn" class="sva-consent-btn-reject">Reject Optional</button>
          <button type="button" id="svaConsentManageBtn" class="sva-consent-btn-manage">Manage Preferences</button>
        </div>
      `;
      document.body.appendChild(banner);
      banner.querySelector("#svaConsentAcceptBtn")?.addEventListener("click", () => {
        saveConsentState({ preferences: true, analytics: true, maps: true });
      });
      banner.querySelector("#svaConsentRejectBtn")?.addEventListener("click", () => {
        saveConsentState({ preferences: false, analytics: false, maps: false });
      });
      banner.querySelector("#svaConsentManageBtn")?.addEventListener("click", (ev) => {
        openConsentModal(ev.currentTarget);
      });
    }
  });

  return {
    API_BASE,
    escapeHtml,
    formatINR,
    getTodayIstDate,
    withSubmitLock,
    formatChatReply,
    showToast,
    apiFetch,
    logout,
    requireAuth,
    openRazorpayCheckout,
    trackEvent,
    getConsent: readConsentState,
    hasConsent,
    setConsent: saveConsentState,
    openConsentModal,
  };
})();
