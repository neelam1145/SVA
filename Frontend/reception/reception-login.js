const form = document.getElementById('receptionLoginForm');
const identifierInput = document.getElementById('loginIdentifier');
const passwordInput = document.getElementById('loginPassword');
const rememberInput = document.getElementById('loginRemember');
const errorBox = document.getElementById('loginErrorBox');
const submitBtn = document.getElementById('loginSubmitBtn');

function showError(msg) {
  errorBox.textContent = msg;
  errorBox.classList.remove('hidden');
}

function clearError() {
  errorBox.textContent = '';
  errorBox.classList.add('hidden');
}

async function checkExistingSession() {
  try {
    const res = await fetch('/api/auth/session', { credentials: 'include' });
    if (!res.ok) return;
    const data = await res.json();
    if (data?.authenticated && data?.user && ['admin', 'reception'].includes(data.user.role)) {
      window.location.replace('/reception/index.html');
    }
  } catch {
    // stay on login page
  }
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError();

  const identifier = identifierInput.value.trim();
  const password = passwordInput.value;
  const rememberMe = Boolean(rememberInput.checked);

  if (!identifier || !password) {
    showError('Please enter your staff ID/email and password.');
    return;
  }

  submitBtn.disabled = true;
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier,
        password,
        role: 'reception',
        rememberMe,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showError(data.error || 'Unable to sign in with these credentials.');
      return;
    }
    if (await window.SVASecurity.completeLogin(data)) window.location.href = '/reception/index.html';
  } catch {
    showError('Network error while connecting to the server.');
  } finally {
    submitBtn.disabled = false;
  }
});

checkExistingSession();
