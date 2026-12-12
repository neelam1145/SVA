(() => {
  const api = (endpoint) => (location.port === "8080" ? "http://localhost:5000" : "") + "/api/auth/" + endpoint;
  const desk = location.pathname.startsWith("/reception/");
  const loginPage = desk ? "/reception/login.html" : "/pages/student-login.html";

  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  async function request(endpoint, body, method = "POST") {
    const response = await fetch(api(endpoint), {
      method, credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = response.status === 204 ? {} : await response.json();
    if (!response.ok) throw new Error(data.error || "Please sign in again.");
    return data;
  }

  function panel(title) {
    const dialog = document.createElement("dialog");
    dialog.className = "sva-security";
    dialog.setAttribute("aria-labelledby", "security-heading");
    const heading = element("h2", title);
    heading.id = "security-heading";
    dialog.append(heading);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    return dialog;
  }

  function promptForProof(challenge) {
    const reauth = !challenge;
    const setup = challenge?.setupKey;
    const title = reauth ? "Confirm your password" : setup ? "Set up your authenticator" : "Verify your sign-in";
    const dialog = panel(title);
    if (setup) {
      dialog.append(element("p", "Add a time-based account for Science Vision Academy in your authenticator app. Enter this setup key, then type the six-digit code from the app."),
        element("code", setup));
    }
    const form = document.createElement("form");
    const input = document.createElement("input");
    input.type = reauth ? "password" : "text";
    input.autocomplete = reauth ? "current-password" : "one-time-code";
    input.required = true;
    input.maxLength = reauth ? 128 : 32;
    input.spellcheck = false;
    input.autocapitalize = "none";
    input.autofocus = true;
    const label = element("label", reauth ? "Current password" : setup ? "Six-digit code" : "Authenticator or single-use recovery code");
    label.append(input);
    const error = element("p", "");
    error.setAttribute("role", "alert");
    const cancel = element("button", "Cancel");
    cancel.type = "button";
    cancel.onclick = () => dialog.close();
    const submit = element("button", "Verify");
    form.append(label, error, submit, cancel);
    dialog.append(form);
    return new Promise(resolve => {
      dialog.addEventListener("close", () => resolve(null), { once: true });
      form.onsubmit = async event => {
        event.preventDefault();
        submit.disabled = cancel.disabled = true;
        dialog.oncancel = e => e.preventDefault();
        try {
          const data = reauth
            ? await request("reauthenticate", { password: input.value })
            : await request("mfa", { challenge: challenge.challenge, code: input.value.trim() });
          resolve(data);
          dialog.close();
        } catch (err) {
          error.textContent = err.message;
          input.value = "";
          input.focus();
        } finally {
          submit.disabled = cancel.disabled = false;
          dialog.oncancel = null;
        }
      };
      dialog.showModal();
    });
  }

  async function completeLogin(data) {
    while (data?.challenge) data = await promptForProof(data);
    if (data?.recoveryCodes) {
      const dialog = panel("Save your recovery codes");
      const confirm = element("button", "I saved my codes");
      dialog.append(element("p", "Store these codes privately. Each can be used once with your password to pair a replacement authenticator. They are shown only now."),
        element("pre", data.recoveryCodes.join("\n")), confirm);
      dialog.oncancel = e => e.preventDefault();
      await new Promise(resolve => {
        confirm.onclick = () => { dialog.close(); resolve(); };
        dialog.showModal();
      });
    }
    return data;
  }

  async function sessions() {
    const dialog = panel("Signed-in devices");
    const status = element("p", "Loading sessions…");
    status.setAttribute("role", "status");
    const close = element("button", "Close");
    close.onclick = () => dialog.close();
    dialog.append(status, close);
    dialog.showModal();
    try {
      const data = await request("sessions", null, "GET");
      status.textContent = "Last activity is shown in your local time.";
      for (const session of data.sessions) {
        const row = document.createElement("section");
        const current = session.id === data.current;
        row.append(element("strong", current ? "This device" : session.device || "Other device"),
          element("p", new Date(session.last_seen).toLocaleString()));
        if (!current) {
          const end = element("button", "Sign out device");
          end.onclick = async () => {
            end.disabled = true;
            try {
              await request("sessions/" + session.id, null, "DELETE");
              row.remove();
              status.textContent = "Device signed out.";
            } catch (err) {
              status.textContent = err.message;
              end.disabled = false;
            }
          };
          row.append(end);
        }
        close.before(row);
      }
      const all = element("button", "Sign out everywhere");
      all.onclick = async () => {
        try {
          await request("logout");
          try {
            sessionStorage.removeItem("sva_ai_chat_history");
            sessionStorage.removeItem("sva_ai_chat_owner");
          } catch { /* Storage can be disabled. The session is already revoked. */ }
          location.replace(loginPage);
        } catch (err) {
          status.textContent = err.message;
        }
      };
      close.before(all);
    } catch (err) {
      status.textContent = err.message;
    }
  }

  const logout = document.querySelector("li.logout-btn, #logoutBtn");
  if (logout) {
    const item = document.createElement("li");
    const button = element("button", "Signed-in devices");
    button.className = desk ? "nav-btn" : "sva-device-link";
    button.type = "button";
    button.onclick = sessions;
    item.append(button);
    logout.closest("li").before(item);
    window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
  }
  window.SVASecurity = { completeLogin, reauthenticate: () => promptForProof(null) };
})();
