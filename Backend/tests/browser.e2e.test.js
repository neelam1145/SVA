import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { TOTP, Secret } from 'otpauth';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { getDb, resetDbForTests } from '../config/db.js';
import { createApp } from '../server.js';

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Chrome/Chromium binary not found for browser E2E tests. Set CHROME_PATH.');
}

class SimpleCdpBrowser {
  constructor(chromePath, userDataDir) {
    this.chromePath = chromePath;
    this.userDataDir = userDataDir;
    this.proc = null;
    this.ws = null;
    this.msgId = 0;
    this.pending = new Map();
    this.consoleErrors = [];
    this.failedRequests = [];
  }

  async launch() {
    this.proc = spawn(
      this.chromePath,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--remote-debugging-port=0',
        `--user-data-dir=${this.userDataDir}`,
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );

    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => {
        try { this.proc?.kill(); } catch {}
        reject(new Error('Timed out waiting for Chrome DevTools WS URL'));
      }, 30000);
      this.proc.stderr.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      this.proc.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Chrome exited prematurely (${code})`));
      });
    });

    const baseHttp = wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '');
    const listRes = await fetch(`${baseHttp}/json/list`);
    const targets = await listRes.json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('No inspectable page target returned by Chrome');
    }

    this.ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });

    this.ws.addEventListener('message', (event) => {
      const payload = JSON.parse(event.data);
      if (payload.id && this.pending.has(payload.id)) {
        const { resolve, reject } = this.pending.get(payload.id);
        this.pending.delete(payload.id);
        if (payload.error) reject(new Error(payload.error.message || 'CDP error'));
        else resolve(payload.result);
        return;
      }
      if (payload.method === 'Runtime.exceptionThrown') {
        const desc = payload.params?.exceptionDetails?.exception?.description || payload.params?.exceptionDetails?.text;
        if (desc) this.consoleErrors.push(desc);
      } else if (payload.method === 'Log.entryAdded' && payload.params?.entry?.level === 'error') {
        this.consoleErrors.push(payload.params.entry.text);
      } else if (payload.method === 'Network.loadingFailed') {
        const url = payload.params?.errorText || '';
        if (!url.includes('ERR_ABORTED')) this.failedRequests.push(payload.params);
      }
    });

    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Network.enable');
    await this.send('Log.enable');
  }

  send(method, params = {}) {
    const id = ++this.msgId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout calling ${method}`));
      }, 15000);
      this.pending.set(id, {
        resolve: (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async setViewport(width, height) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 768,
    });
  }

  async goto(url) {
    const loadDone = new Promise((resolve) => {
      const handler = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.method === 'Page.domContentEventFired' || msg.method === 'Page.loadEventFired') {
          this.ws.removeEventListener('message', handler);
          resolve();
        }
      };
      this.ws.addEventListener('message', handler);
    });
    await this.send('Page.navigate', { url });
    await Promise.race([loadDone, new Promise((r) => setTimeout(r, 4000))]);
    await new Promise((r) => setTimeout(r, 250));
  }

  async evaluate(fnOrExpr) {
    const expr = typeof fnOrExpr === 'function' ? `(${fnOrExpr.toString()})()` : fnOrExpr;
    const res = await this.send('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'JS eval error');
    }
    return res.result?.value;
  }

  async waitFor(predicateFn, timeoutMs = 6000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const val = await this.evaluate(predicateFn);
      if (val) return val;
      await new Promise((r) => setTimeout(r, 80));
    }
    throw new Error(`Timed out waiting for condition: ${predicateFn.toString().slice(0, 80)}`);
  }

  async close() {
    try {
      this.ws?.close();
    } catch {
      // ignore close errors
    }
    if (this.proc) {
      const exitPromise = new Promise((resolve) => this.proc.once('exit', resolve));
      this.proc.kill('SIGTERM');
      await Promise.race([exitPromise, new Promise((r) => setTimeout(r, 1500))]);
      if (this.proc.exitCode === null) {
        this.proc.kill('SIGKILL');
        await new Promise((r) => setTimeout(r, 200));
      }
    }
  }
}

describe('Phase 3 Browser-Level E2E & Accessibility Regression Tests', () => {
  let server;
  let baseUrl;
  let browser;
  let tmpChromeDir;
  let tmpUploadsDir;

  before(async () => {
    tmpUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sva-e2e-uploads-'));
    process.env.NODE_ENV = 'test';
    delete process.env.MFA_ENCRYPTION_KEY;
    delete process.env.APP_ENV;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.SMTP_HOST;
    process.env.UPLOADS_DIR = tmpUploadsDir;
    process.env.RAZORPAY_KEY_ID = 'rzp_test_sva_demo_key';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_sva_demo_secret';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'sva_webhook_secret_dev';
    resetDbForTests(':memory:');
    const app = createApp({ seed: true });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
    process.env.CORS_ORIGIN = baseUrl;

    tmpChromeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sva-chrome-e2e-'));
    browser = new SimpleCdpBrowser(findChromeBinary(), tmpChromeDir);
    await browser.launch();
  });

  after(async () => {
    await browser?.close();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    for (const dir of [tmpChromeDir, tmpUploadsDir]) {
      if (!dir) continue;
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        // ignore delayed OS temp dir lock release
      }
    }
  });

  test('homepage accessibility: labels, semantic buttons, keyboard tablist, auto-rotating carousels, skip link', async () => {
    await browser.setViewport(1280, 800);
    await browser.goto(`${baseUrl}/index.html`);
    await browser.waitFor(() => document.querySelectorAll('button.dot').length === 3);

    const audit = await browser.evaluate(() => {
      const skip = document.querySelector('a.skip-link[href="#main-content"]');
      const mainEl = document.getElementById('main-content');
      const hamburgerTag = document.querySelector('.hamburger')?.tagName;
      const dotDivs = document.querySelectorAll('div.dot').length;
      const dotButtons = document.querySelectorAll('button.dot').length;
      const pauseButtons = document.querySelectorAll('#heroSlidePauseBtn, #reviewPauseBtn').length;
      const unlabeledInputs = [];
      document.querySelectorAll('#main-content input, #main-content select, #main-content textarea').forEach((el) => {
        if (el.type === 'hidden') return;
        const id = el.id;
        const hasLabel = (id && document.querySelector(`label[for="${id}"]`)) || el.getAttribute('aria-label');
        if (!hasLabel) unlabeledInputs.push(el.id || el.name || el.tagName);
      });
      return {
        hasSkip: Boolean(skip && mainEl),
        hamburgerTag,
        dotDivs,
        dotButtons,
        pauseButtons,
        unlabeledInputs,
        overflowDesktop: document.documentElement.scrollWidth > window.innerWidth,
      };
    });

    assert.equal(audit.hasSkip, true);
    assert.equal(audit.hamburgerTag, 'BUTTON');
    assert.equal(audit.dotDivs, 0);
    assert.equal(audit.dotButtons, 3);
    assert.equal(audit.pauseButtons, 0);
    assert.deepEqual(audit.unlabeledInputs, []);
    assert.equal(audit.overflowDesktop, false);

    // Keyboard ArrowRight on hero tablist
    const heroResult = await browser.evaluate(() => {
      const tab0 = document.getElementById('hero-tab-0');
      tab0.focus();
      tab0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      return {
        tab1Selected: document.getElementById('hero-tab-1').getAttribute('aria-selected'),
        slideTitle: document.querySelector('#heroSlideBody h3')?.textContent,
      };
    });
    assert.equal(heroResult.tab1Selected, 'true');
    assert.match(heroResult.slideTitle, /Fee Waiver/i);

    // Review Next button updates active review dot
    const reviewResult = await browser.evaluate(() => {
      const nextBtn = document.getElementById('reviewNextBtn');
      nextBtn.click();
      return {
        dot1Pressed: document.querySelectorAll('button.dot')[1]?.getAttribute('aria-pressed'),
      };
    });
    assert.equal(reviewResult.dot1Pressed, 'true');

    // Course Finder stays unselected and hidden until user chooses both & clicks Recommend Batch
    const finderTest = await browser.evaluate(() => {
      const cls = document.getElementById('finderClass');
      const goal = document.getElementById('finderGoal');
      const box = document.getElementById('finderResult');
      const btn = document.getElementById('finderBtn');
      const initialState = {
        clsVal: cls.value,
        goalVal: goal.value,
        boxDisplay: getComputedStyle(box).display,
      };
      cls.value = '11-12';
      goal.value = 'cuet';
      btn.click();
      return {
        ...initialState,
        afterDisplay: getComputedStyle(box).display,
        afterText: box.textContent,
      };
    });
    assert.equal(finderTest.clsVal, '');
    assert.equal(finderTest.goalVal, '');
    assert.equal(finderTest.boxDisplay, 'none');
    assert.equal(finderTest.afterDisplay, 'flex');
    assert.match(finderTest.afterText, /CUET \(UG\) Domain & General Test Batch/);
  });

  test('homepage enquiry submission persists in DB & sandbox product checkout generates receipt and study pack', async () => {
    await browser.setViewport(1280, 800);
    await browser.goto(`${baseUrl}/index.html`);

    await browser.evaluate(() => {
      document.getElementById('cbName').value = 'E2E Browser Parent';
      document.getElementById('cbPhone').value = '9876543211';
      document.getElementById('cbEmail').value = 'e2eparent@example.com';
      document.getElementById('cbCourse').value = 'class12';
      document.getElementById('cbMessage').value = 'Looking for morning 12th PCM batch';
      document.getElementById('homeCallbackForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const statusText = await browser.waitFor(() => {
      const el = document.getElementById('homeCallbackStatus');
      return el && el.style.display !== 'none' && el.textContent.trim();
    });
    assert.match(statusText, /Enquiry submitted|call back|thank/i);

    const row = getDb().prepare("SELECT * FROM enquiries WHERE email = 'e2eparent@example.com'").get();
    assert.ok(row);
    assert.equal(row.first_name, 'E2E Browser Parent');

    // Sandbox product checkout flow using test-complete (not live payment)
    await browser.evaluate(() => {
      const buyBtn = document.querySelector('button.btn-buy[data-product="formula-booklet"]');
      buyBtn.click();
    });
    await browser.waitFor(() => Boolean(document.getElementById('productOrderForm')));
    await browser.evaluate(() => {
      document.getElementById('buyerName').value = 'E2E Buyer';
      document.getElementById('buyerEmail').value = 'buyer@example.com';
      document.getElementById('buyerPhone').value = '9898989898';
      document.getElementById('productOrderForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    // Click Complete Test Payment in the sandbox checkout simulator modal
    await browser.waitFor(() => Boolean(document.getElementById('rzpConfirmBtn')), 6000);
    await browser.evaluate(() => document.getElementById('rzpConfirmBtn').click());

    // Wait for sandbox test-complete confirmation inside modal box
    const receiptHtml = await browser.waitFor(() => {
      const box = document.getElementById('prodReceiptBox');
      return box && box.style.display !== 'none' && box.innerHTML.includes('token=') ? box.innerHTML : false;
    }, 8000);
    assert.match(receiptHtml, /Download PDF Receipt/i);
    assert.match(receiptHtml, /Download Study Pack/i);
  });

  test('AI chat formats block Markdown and escapes HTML in provider replies', async () => {
    await browser.setViewport(1280, 800);
    await browser.goto(`${baseUrl}/index.html`);
    await browser.evaluate(() => {
      window.SVA.apiFetch = async () => ({
        reply: '## Why seasons happen\n* Earth is tilted.\n\n---\n\n<img src=x onerror=alert(1)>',
        provider: 'gemini',
      });
      document.getElementById('svaTopAiBtn').click();
      const input = document.getElementById('svaAiInput');
      input.value = 'Why do seasons happen?';
      document.getElementById('svaAiForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    await browser.waitFor(() => {
      const messages = document.querySelectorAll('#svaAiMessages .sva-ai-msg.assistant');
      return [...messages].some((message) => message.textContent.includes('Why seasons happen'));
    });

    const reply = await browser.evaluate(() => {
      const messages = [...document.querySelectorAll('#svaAiMessages .sva-ai-msg.assistant')];
      const message = messages.find((item) => item.textContent.includes('Why seasons happen'));
      return {
        text: message.textContent,
        heading: Boolean(message.querySelector('strong')),
        injectedImages: message.querySelectorAll('img').length,
      };
    });
    assert.equal(reply.heading, true);
    assert.match(reply.text, /Earth is tilted/);
    assert.doesNotMatch(reply.text, /(^|\n)##?\s|\n\*\s|\n---/);
    assert.equal(reply.injectedImages, 0);
    assert.match(reply.text, /<img src=x onerror=alert\(1\)>/);
  });

  test('mobile navigation button, Escape handling, and zero horizontal overflow across public pages at 360px', async () => {
    const pages = [
      '/index.html',
      '/pages/about.html',
      '/pages/courses.html',
      '/pages/faculty.html',
      '/pages/results.html',
      '/pages/gallery.html',
      '/pages/contact.html',
      '/pages/student-login.html',
      '/pages/privacy.html',
      '/pages/terms.html',
    ];

    for (const width of [320, 360]) {
      for (const p of pages) {
        await browser.setViewport(width, 780);
        await browser.goto(`${baseUrl}${p}`);
        const metrics = await browser.evaluate(() => ({
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          hamburgerTag: document.querySelector('.hamburger')?.tagName,
        }));
        assert.equal(metrics.hamburgerTag, 'BUTTON', `Hamburger on ${p} must be a <button>`);
        assert.ok(
          metrics.scrollW <= metrics.innerW,
          `Horizontal overflow detected on ${p} at ${width}px: scrollWidth=${metrics.scrollW} > innerWidth=${metrics.innerW}`
        );
      }
    }

    // Verify mobile hamburger open + Escape close on homepage at 375x812
    await browser.setViewport(375, 812);
    await browser.goto(`${baseUrl}/index.html`);
    const mobileState = await browser.evaluate(() => {
      const ham = document.querySelector('.hamburger');
      const menu = document.getElementById('primary-nav');
      ham.click();
      const openState = {
        expandedAfterClick: ham.getAttribute('aria-expanded'),
        menuActiveAfterClick: menu.classList.contains('active'),
      };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return {
        ...openState,
        expandedAfterEsc: ham.getAttribute('aria-expanded'),
        menuActiveAfterEsc: menu.classList.contains('active'),
      };
    });
    assert.equal(mobileState.expandedAfterClick, 'true');
    assert.equal(mobileState.menuActiveAfterClick, true);
    assert.equal(mobileState.expandedAfterEsc, 'false');
    assert.equal(mobileState.menuActiveAfterEsc, false);
  });

  test('Phase 2 & 5 layout geometry: compact mobile header & zero floating overlay collision across 320..1440px', async () => {
    const viewports = [
      [320, 568],
      [360, 780],
      [390, 844],
      [430, 932],
      [614, 800],
      [768, 900],
      [1440, 900],
    ];

    for (const [w, h] of viewports) {
      await browser.setViewport(w, h);
      await browser.goto(`${baseUrl}/index.html`);
      const layout = await browser.evaluate(() => {
        const headerEl = document.querySelector('header');
        const notifEl = document.querySelector('.notification-bar');
        const utilEl = document.querySelector('.sva-utility-bar');
        const primaryCta = document.querySelector('.sva-hero-actions a[href="#enquiry-form"]');
        const floatWrap = document.querySelector('.sva-float-actions');
        const topHeaderBottom = Math.round(headerEl.getBoundingClientRect().bottom);

        const overlap = (a, b) =>
          a.width > 0 &&
          a.height > 0 &&
          b.width > 0 &&
          b.height > 0 &&
          a.left < b.right &&
          a.right > b.left &&
          a.top < b.bottom &&
          a.bottom > b.top;

        const floatVisible = floatWrap && getComputedStyle(floatWrap).display !== 'none';
        const floatRect = floatWrap?.getBoundingClientRect();
        const protectedSelectors = [
          '.sva-hero-modern h1',
          '.sva-hero-sub',
          '.sva-hero-actions',
          '.sva-hero-actions a',
          '.sva-hero-slide-card',
        ];
        const collisions = [];
        if (floatVisible && floatRect) {
          for (const sel of protectedSelectors) {
            document.querySelectorAll(sel).forEach((el) => {
              const r = el.getBoundingClientRect();
              if (overlap(floatRect, r)) {
                collisions.push({ sel, floatRect, elRect: r });
              }
            });
          }
        }

        const ctaRect = primaryCta?.getBoundingClientRect();
        return {
          w: innerWidth,
          docW: document.documentElement.scrollWidth,
          notifH: Math.round(notifEl?.getBoundingClientRect().height || 0),
          utilH: Math.round(utilEl?.getBoundingClientRect().height || 0),
          headerBottom: topHeaderBottom,
          ctaTop: Math.round(ctaRect?.top || 0),
          ctaBottom: Math.round(ctaRect?.bottom || 0),
          collisions,
          hasTopAiBtn: Boolean(document.getElementById('svaTopAiBtn')),
        };
      });

      assert.ok(layout.docW <= layout.w, `Horizontal overflow at ${w}px (${layout.docW} > ${w})`);
      assert.deepEqual(layout.collisions, [], `Floating buttons overlap hero at ${w}x${h}`);
      assert.ok(layout.hasTopAiBtn, `Top utility Ask AI trigger missing at ${w}px`);
      assert.ok(layout.ctaBottom <= h, `Primary CTA pushed below fold at ${w}x${h}: bottom=${layout.ctaBottom} > ${h}`);
      if (w <= 430) {
        assert.ok(layout.headerBottom <= 165, `Mobile header too tall at ${w}px: ${layout.headerBottom}px`);
      }
    }
  });

  test('student, faculty, and admin portal login, logout, and unauthenticated guard in browser', async () => {
    await browser.setViewport(1280, 800);

    const waitForLoginPageReady = async () =>
      browser.waitFor(
        () =>
          window.location.pathname.includes('/pages/student-login.html') &&
          document.readyState === 'complete' &&
          typeof window.switchTab === 'function' &&
          Boolean(window.SVA) &&
          Boolean(document.getElementById('studentForm')) &&
          Boolean(document.querySelector('.login-tabs .tab-btn[data-role="faculty"]')) &&
          Boolean(document.getElementById('facultyForm'))
      );

    // 1. Student Login -> Dashboard -> Logout -> Protected redirect
    await browser.goto(`${baseUrl}/pages/student-login.html`);
    await waitForLoginPageReady();
    await browser.evaluate(() => {
      document.getElementById('studentId').value = 'SVA2026001';
      document.getElementById('studentPassword').value = 'sva@2026';
      document.getElementById('studentForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await browser.waitFor(
      () =>
        window.location.pathname.includes('/pages/dashboard/index.html') &&
        document.readyState === 'complete' &&
        Boolean(window.SVA)
    );
    const studentName = await browser.waitFor(() => {
      const h4 = document.querySelector('.student-info h4')?.textContent?.trim();
      return h4 && h4.includes('Rahul') ? h4 : false;
    });
    assert.match(studentName, /Rahul Sharma/i);
    await browser.evaluate(() => document.querySelector('[data-open-cookie-prefs]').click());
    await browser.waitFor(() => Boolean(document.getElementById('svaConsentModalBackdrop')?.open));
    assert.equal(await browser.evaluate(() =>
      document.querySelector('#svaConsentModalBackdrop a[href="/pages/privacy.html"]')?.pathname
    ), '/pages/privacy.html');
    await browser.evaluate(() => document.getElementById('svaConsentModalClose').click());
    await browser.waitFor(() => document.activeElement?.matches('[data-open-cookie-prefs]'));

    // Logout via portal link
    await browser.waitFor(() => Boolean(document.querySelector('.logout-btn a')));
    await browser.evaluate(() => {
      document.querySelector('.logout-btn a')?.click();
    });
    await waitForLoginPageReady();

    // Direct visit while logged out redirects to login
    await browser.goto(`${baseUrl}/pages/dashboard/index.html`);
    await waitForLoginPageReady();

    // 2. Faculty Login -> Faculty Dashboard -> Logout (click visible role tab)
    await browser.evaluate(() => {
      document.querySelector('.login-tabs .tab-btn[data-role="faculty"]')?.click();
    });
    await browser.waitFor(() => getComputedStyle(document.getElementById('faculty-login')).display !== 'none');
    await browser.evaluate(() => {
      document.getElementById('facultyId').value = 'FAC001';
      document.getElementById('facultyPassword').value = 'faculty@2026';
      document.getElementById('facultyForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await browser.waitFor(
      () =>
        window.location.pathname.includes('/pages/faculty-dashboard/index.html') &&
        document.readyState === 'complete' &&
        Boolean(window.SVA)
    );
    const facName = await browser.waitFor(() => {
      const h4 = document.querySelector('.faculty-info h4')?.textContent?.trim();
      return h4 && h4.includes('Bhupesh') ? h4 : false;
    });
    assert.match(facName, /Bhupesh Kumar Sahu/i);
    await browser.waitFor(() => Boolean(document.querySelector('.logout-btn a')));
    await browser.evaluate(() => document.querySelector('.logout-btn a')?.click());
    await waitForLoginPageReady();

    // 3. Admin Login -> Admin Dashboard (click visible role tab)
    await browser.evaluate(() => {
      document.querySelector('.login-tabs .tab-btn[data-role="faculty"]')?.click();
    });
    await browser.waitFor(() => getComputedStyle(document.getElementById('faculty-login')).display !== 'none');
    await browser.evaluate(() => {
      document.getElementById('facultyId').value = 'ADM001';
      document.getElementById('facultyPassword').value = 'admin@2026';
      document.getElementById('facultyForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await browser.waitFor(() => window.location.pathname.includes('/pages/admin-dashboard/index.html'));
    const admHeading = await browser.evaluate(() => document.body.textContent);
    assert.match(admHeading, /Admin|Control Center|Science Vision Academy/i);
  });

  test('reception desk E2E: login, gate check-in, block & force-logout, enquiry conversion, offline cash receipt & responsive UI', async () => {
    await browser.setViewport(1280, 800);
    await browser.goto(`${baseUrl}/pages/student-login.html`);
    await browser.waitFor(() => window.location.pathname === '/pages/student-login.html' && document.readyState === 'complete');
    await browser.evaluate(() => window.SVA.apiFetch('/api/auth/logout', { method: 'POST' }));
    browser.consoleErrors.length = 0;

    // 1. Unauthenticated /reception/index.html redirects to /reception/login.html
    await browser.goto(`${baseUrl}/reception/index.html`);
    await browser.waitFor(() => window.location.pathname.includes('/reception/login.html'));

    // 2. Log in as REC001
    await browser.evaluate(() => {
      document.getElementById('loginIdentifier').value = 'REC001';
      document.getElementById('loginPassword').value = 'reception@2026';
      document.getElementById('receptionLoginForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await browser.waitFor(() => window.location.pathname.includes('/reception/index.html'));
    await browser.waitFor(() => {
      const name = document.getElementById('staffName')?.textContent?.trim();
      return name && name.includes('Neha') ? name : false;
    });

    // 3. Quick Check-In SVA2026001
    await browser.evaluate(() => {
      document.getElementById('quickRegNo').value = 'SVA2026001';
      document.getElementById('quickPurpose').value = 'Morning PCM Batch';
      document.getElementById('quickCheckInForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await browser.waitFor(() => document.getElementById('deskInsideBody')?.textContent?.includes('Rahul Sharma'));

    // 4. Switch to Login & Account Control tab -> Force Logout & Block SVA2026003
    await browser.evaluate(() => {
      document.querySelector('.nav-btn[data-tab="accounts"]')?.click();
    });
    await browser.waitFor(() => document.getElementById('accountsTableBody')?.textContent?.includes('SVA2026003'));

    await browser.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#accountsTableBody tr'));
      const targetRow = rows.find((r) => r.textContent.includes('SVA2026003'));
      targetRow?.querySelector('[data-action="force-logout"]')?.click();
    });
    await new Promise((r) => setTimeout(r, 300));
    await browser.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#accountsTableBody tr'));
      const targetRow = rows.find((r) => r.textContent.includes('SVA2026003'));
      targetRow?.querySelector('[data-action="toggle-user"]')?.click();
    });
    await browser.waitFor(() => {
      const rows = Array.from(document.querySelectorAll('#accountsTableBody tr'));
      const targetRow = rows.find((r) => r.textContent.includes('SVA2026003'));
      return targetRow?.textContent?.includes('Blocked');
    });

    // 5. Switch to Admissions tab -> Log walk-in enquiry & convert to student
    await browser.evaluate(() => {
      document.querySelector('.nav-btn[data-tab="admissions"]')?.click();
    });
    await browser.evaluate(() => {
      document.getElementById('enqFirstName').value = 'Mehek';
      document.getElementById('enqLastName').value = 'Joshi';
      document.getElementById('enqEmail').value = 'mehek.e2e@student.sva.in';
      document.getElementById('enqPhone').value = '9876511122';
      document.getElementById('enqCourse').value = '12th Science (PCB)';
      document.getElementById('enqMessage').value = 'Walk-in E2E admission';
      document.getElementById('walkInEnquiryForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await browser.waitFor(() => document.getElementById('enquiriesTableBody')?.textContent?.includes('Mehek Joshi'));

    await browser.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#enquiriesTableBody tr'));
      const row = rows.find((r) => r.textContent.includes('Mehek Joshi'));
      row?.querySelector('[data-action="convert-enquiry"]')?.click();
    });
    await browser.waitFor(() => document.getElementById('convertEnquiryForm') !== null);
    await browser.evaluate(() => {
      document.getElementById('convAddFeeCheck').checked = true;
      document.getElementById('convAddFeeCheck').dispatchEvent(new Event('change'));
      document.getElementById('convFeeAmount').value = '14000';
      document.getElementById('convertEnquiryForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await browser.waitFor(() => document.getElementById('slipTempPass')?.textContent?.includes('SVA-'));
    await browser.evaluate(() => document.getElementById('doneSlipBtn')?.click());

    // 6. Switch to Fee Counter -> Collect cash payment & verify PDF receipt HTTP 200
    // First filter Accounts to Faculty to ensure #feeStudentSelect stays populated with active students
    await browser.evaluate(() => {
      document.querySelector('.nav-btn[data-tab="accounts"]')?.click();
      document.getElementById('userRoleFilter').value = 'faculty';
      document.getElementById('applyUserFilterBtn')?.click();
    });
    await browser.waitFor(() => !document.getElementById('accountsTableBody')?.textContent?.includes('SVA2026001'));

    await browser.evaluate(() => {
      document.querySelector('.nav-btn[data-tab="fees"]')?.click();
    });
    await browser.waitFor(() => document.getElementById('feesTableBody')?.textContent?.includes('Mehek Joshi'));
    const feeStudentCount = await browser.evaluate(() => document.querySelectorAll('#feeStudentSelect option').length);
    assert.ok(feeStudentCount >= 2, 'Expected active students to remain in feeStudentSelect even when accounts tab filters to faculty');

    await browser.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#feesTableBody tr'));
      const row = rows.find((r) => r.textContent.includes('Mehek Joshi'));
      row?.querySelector('[data-action="collect-fee"]')?.click();
    });
    await browser.waitFor(() => document.getElementById('collectOfflineFeeForm') !== null);
    await browser.evaluate(() => {
      document.getElementById('offlineMethod').value = 'cash';
      document.getElementById('offlineRef').value = 'E2E-CASH-1';
      document.getElementById('collectOfflineFeeForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    const receiptHref = await browser.waitFor(() => {
      const link = document.querySelector('#modalBody a[href*="/api/payments/receipt/"]');
      return link ? link.getAttribute('href') : false;
    });
    const pdfCheck = await browser.evaluate(`(async () => {
      const r = await fetch(${JSON.stringify(receiptHref)}, { credentials: 'include' });
      const buf = await r.arrayBuffer();
      return { status: r.status, size: buf.byteLength };
    })()`);
    assert.equal(pdfCheck.status, 200);
    assert.ok(pdfCheck.size > 500);
    await browser.evaluate(() => document.getElementById('closeReceiptModalBtn')?.click());

    // Verify Published Notices render on Academics tab
    await browser.evaluate(() => {
      document.querySelector('.nav-btn[data-tab="academics"]')?.click();
    });
    await browser.waitFor(() => (document.querySelectorAll('#noticesBody tr').length || 0) >= 1);

    // 7. Mobile viewport layout & zero console errors
    await browser.setViewport(390, 844);
    await new Promise((r) => setTimeout(r, 150));
    const overflow = await browser.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(overflow, false, 'Reception UI has horizontal overflow on mobile 390px');
    assert.deepEqual(browser.consoleErrors, [], `Unexpected console/CSP errors: ${browser.consoleErrors.join('; ')}`);

    // 8. Verify blocked student SVA2026003 cannot log into student portal
    await browser.evaluate(() => document.getElementById('logoutBtn')?.click());
    await browser.waitFor(() => window.location.pathname.includes('/reception/login.html'));
    await browser.goto(`${baseUrl}/pages/student-login.html`);
    await browser.evaluate(() => {
      document.getElementById('studentId').value = 'SVA2026003';
      document.getElementById('studentPassword').value = 'sva@2026';
      document.getElementById('studentForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    const blockedMsg = await browser.waitFor(() => {
      const box = document.getElementById('studentLoginError');
      return box && box.style.display !== 'none' ? box.textContent : false;
    });
    assert.match(blockedMsg, /disabled|reception/i);
  });

  test('Frontend shared SVA helpers prevent math-asterisk italics, double-submit, and UTC date drift', async () => {
    await browser.goto(`${baseUrl}/index.html`);
    await browser.waitFor(() => Boolean(window.SVA && window.SVA.formatChatReply && window.SVA.withSubmitLock));

    const result = await browser.evaluate(`(async () => {
      const mathHtml = window.SVA.formatChatReply('2 * x + 3 * y = 10');
      const italicHtml = window.SVA.formatChatReply('*important* note and _underline_');
      const istDate = window.SVA.getTodayIstDate();

      const btn = document.createElement('button');
      btn.type = 'submit';
      document.body.appendChild(btn);
      let runs = 0;
      const first = window.SVA.withSubmitLock(btn, async () => {
        runs += 1;
        await new Promise((r) => setTimeout(r, 30));
      });
      const second = window.SVA.withSubmitLock(btn, async () => {
        runs += 1;
      });
      await Promise.all([first, second]);
      const reenabled = btn.disabled === false;

      btn.dataset.keepDisabled = '1';
      await window.SVA.withSubmitLock(btn, async () => {
        btn.disabled = true;
      });
      const stayedDisabled = btn.disabled === true;
      btn.remove();

      return { mathHtml, italicHtml, istDate, runs, reenabled, stayedDisabled };
    })()`);

    assert.ok(!result.mathHtml.includes('<em>'), `Expected math expression not to italicize: ${result.mathHtml}`);
    assert.ok(result.mathHtml.includes('2 * x + 3 * y = 10'));
    assert.ok(result.italicHtml.includes('<em>important</em>'));
    assert.ok(result.italicHtml.includes('<em>underline</em>'));
    assert.match(result.istDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(result.runs, 1);
    assert.equal(result.reenabled, true);
    assert.equal(result.stayedDisabled, true);
  });

  test('Reset query auto-opens modal and clears URL, toast uses aria-live, chat clears on logout and traps focus', async () => {
    const sampleToken = 'a'.repeat(48);
    await browser.goto(`${baseUrl}/pages/student-login.html?resetToken=${sampleToken}`);
    await browser.waitFor(() => document.getElementById('resetConfirmForm') !== null);

    const resetCheck = await browser.evaluate(() => ({
      search: window.location.search,
      tokenVal: document.getElementById('resetTokenInput')?.value,
      confirmVisible: document.getElementById('resetConfirmForm')?.style.display,
      activeId: document.activeElement?.id,
    }));
    assert.equal(resetCheck.search, '');
    assert.equal(resetCheck.tokenVal, sampleToken);
    assert.equal(resetCheck.confirmVisible, 'flex');
    assert.equal(resetCheck.activeId, 'newPasswordInput');

    const a11yCheck = await browser.evaluate(`(async () => {
      window.SVA.showToast('Aria toast test', 'info');
      const toastRegion = document.getElementById('sva-toast-container');

      const toggleBtn = document.getElementById('svaAiToggleBtn');
      const popup = document.getElementById('svaAiPopup');
      toggleBtn.click();
      await new Promise((r) => setTimeout(r, 30));

      const clearBtn = document.getElementById('svaAiClearBtn');
      clearBtn.focus();
      const shiftTabEvt = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
      popup.dispatchEvent(shiftTabEvt);
      const wrappedFocusId = document.activeElement?.id;

      sessionStorage.setItem('sva_ai_chat_history', JSON.stringify([{ role: 'user', content: 'private' }]));
      sessionStorage.setItem('sva_ai_chat_owner', '999');
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      sessionStorage.removeItem('sva_ai_chat_history');
      sessionStorage.removeItem('sva_ai_chat_owner');

      return {
        toastRole: toastRegion?.getAttribute('role'),
        toastLive: toastRegion?.getAttribute('aria-live'),
        popupOpen: popup?.classList.contains('open'),
        wrappedFocusId,
      };
    })()`);

    assert.equal(a11yCheck.toastRole, 'status');
    assert.equal(a11yCheck.toastLive, 'polite');
    assert.equal(a11yCheck.popupOpen, true);
    assert.equal(a11yCheck.wrappedFocusId, 'svaAiSendBtn');

    // Verify window.SVA.logout() clears sva_ai_chat_history directly
    await browser.evaluate(() => {
      sessionStorage.setItem('sva_ai_chat_history', '[{"role":"user","content":"secret"}]');
      sessionStorage.setItem('sva_ai_chat_owner', '42');
    });
    await browser.evaluate('window.SVA.logout("/pages/student-login.html")');
    await browser.waitFor(() => sessionStorage.getItem('sva_ai_chat_history') === null);
    const remainingOwner = await browser.evaluate(() => sessionStorage.getItem('sva_ai_chat_owner'));
    assert.equal(remainingOwner, null);
  });

  test('Strict script-src CSP works with zero inline scripts/handlers across gallery, results, contact, and login', async () => {
    browser.consoleErrors.length = 0;

    // 1. Contact page hydrates scholarship date dynamically without CSP error
    await browser.goto(`${baseUrl}/pages/contact.html`);
    await browser.waitFor(() => Boolean(document.querySelector('[data-scholarship-date]')));
    const contactDate = await browser.evaluate(() => document.querySelector('[data-scholarship-date]')?.textContent?.trim());
    assert.ok(contactDate && contactDate.includes('2027'), `Unexpected contact scholarship date: ${contactDate}`);

    // 2. Gallery tabs + lightbox modal work via gallery.js without inline onclick
    await browser.goto(`${baseUrl}/pages/gallery.html`);
    await browser.waitFor(() => document.querySelectorAll('.gallery-item').length >= 9);
    await browser.evaluate(() => {
      document.querySelector('.gallery-tabs .tab-btn[data-filter="lab"]')?.click();
    });
    const visibleLabs = await browser.evaluate(
      () => Array.from(document.querySelectorAll('.gallery-item')).filter((el) => el.style.display !== 'none').length
    );
    assert.equal(visibleLabs, 3);
    await browser.evaluate(() => {
      document.querySelector('.gallery-item[data-index="2"]')?.click();
    });
    await browser.waitFor(() => document.getElementById('imageModal')?.classList.contains('active'));
    await browser.evaluate(() => document.querySelector('.modal-close')?.click());
    await browser.waitFor(() => !document.getElementById('imageModal')?.classList.contains('active'));

    // 3. Results year switcher works via results.js
    await browser.goto(`${baseUrl}/pages/results.html`);
    await browser.waitFor(() => Boolean(document.querySelector('.year-btn[data-year="2024"]')));
    await browser.evaluate(() => document.querySelector('.year-btn[data-year="2024"]')?.click());
    const yearDisplay = await browser.evaluate(() => ({
      y2024: document.getElementById('year2024')?.style.display,
      y2025: document.getElementById('year2025')?.style.display,
    }));
    assert.equal(yearDisplay.y2024, 'grid');
    assert.equal(yearDisplay.y2025, 'none');

    // 4. Student login password toggle & reset modal work via student-login.js without inline handlers
    await browser.goto(`${baseUrl}/pages/student-login.html`);
    await browser.waitFor(() => Boolean(document.querySelector('.password-toggle[data-target="studentPassword"]')));
    await browser.evaluate(() => {
      document.querySelector('.password-toggle[data-target="studentPassword"]')?.click();
      document.querySelector('.forgot-link[data-role="student"]')?.click();
    });
    await browser.waitFor(() => document.getElementById('resetModalTitle') !== null);
    const pwType = await browser.evaluate(() => document.getElementById('studentPassword')?.type);
    assert.equal(pwType, 'text');
    await browser.evaluate(() => document.getElementById('closeResetModal')?.click());

    assert.deepEqual(browser.consoleErrors, [], `Strict CSP errors found: ${browser.consoleErrors.join('; ')}`);
  });

  test('Priorities 1-4: storefront disables unavailable PDF, contrast >= 4.5:1, review labels match, hero CTA deduplicated, and courses schedule responsive at 320/360/390px', async () => {
    browser.consoleErrors.length = 0;

    // 1. Homepage: storefront availability, single hero demo button, softened claims, review labels & contrast
    await browser.setViewport(1280, 800);
    await browser.goto(`${baseUrl}/index.html`);
    await browser.waitFor(() => {
      const btn = document.querySelector('button.btn-buy[data-product="soft-copy-bundle"]');
      return Boolean(btn && btn.disabled === true);
    });

    const homeCheck = await browser.evaluate(() => {
      const lum = (rgb) => {
        const m = rgb.match(/\d+(\.\d+)?/g);
        if (!m || m.length < 3) return 0;
        const [r, g, b] = m.slice(0, 3).map((v) => {
          const c = Number(v) / 255;
          return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const effectiveBg = (el) => {
        let cur = el;
        while (cur && cur !== document.documentElement) {
          const bg = getComputedStyle(cur).backgroundColor;
          const parts = bg.match(/[\d.]+/g) || [];
          const alpha = parts.length === 4 ? Number(parts[3]) : 1;
          if (alpha > 0.2 && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
          cur = cur.parentElement;
        }
        return 'rgb(255, 255, 255)';
      };
      const contrastRatio = (el) => {
        const fg = getComputedStyle(el).color;
        const bg = effectiveBg(el);
        const la = lum(fg);
        const lb = lum(bg);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
      };

      const prevBtn = document.getElementById('reviewPrevBtn');
      const nextBtn = document.getElementById('reviewNextBtn');
      const softBtn = document.querySelector('button.btn-buy[data-product="soft-copy-bundle"]');
      const physBtn = document.querySelector('button.btn-buy[data-product="printed-notes-physics"]');
      const heroEnqCount = document.querySelectorAll('.sva-hero-modern a[href="#enquiry-form"]').length;
      const bodyText = document.body.textContent || '';

      return {
        softDisabled: Boolean(softBtn?.disabled),
        physDisabled: Boolean(physBtn?.disabled),
        heroEnqCount,
        hasVerifiedResultsClaim: bodyText.includes('Verified Results'),
        prevText: prevBtn?.textContent?.trim(),
        prevLabel: prevBtn?.getAttribute('aria-label'),
        nextText: nextBtn?.textContent?.trim(),
        nextLabel: nextBtn?.getAttribute('aria-label'),
        loginContrast: contrastRatio(document.querySelector('.nav-menu a.login-btn')),
        finderContrast: contrastRatio(document.getElementById('finderBtn')),
        buyContrast: contrastRatio(physBtn),
      };
    });

    assert.equal(homeCheck.softDisabled, true);
    assert.equal(homeCheck.physDisabled, false);
    assert.equal(homeCheck.heroEnqCount, 1);
    assert.equal(homeCheck.hasVerifiedResultsClaim, false);
    assert.ok(homeCheck.prevLabel.toLowerCase().startsWith(homeCheck.prevText.toLowerCase()));
    assert.ok(homeCheck.nextLabel.toLowerCase().startsWith(homeCheck.nextText.toLowerCase()));
    assert.ok(homeCheck.loginContrast >= 4.5, `Navbar login contrast too low: ${homeCheck.loginContrast}`);
    assert.ok(homeCheck.finderContrast >= 4.5, `Finder button contrast too low: ${homeCheck.finderContrast}`);
    assert.ok(homeCheck.buyContrast >= 4.5, `Buy button contrast too low: ${homeCheck.buyContrast}`);

    // 2. Login, Contact, Courses, Results WCAG contrast audit (>= 4.5:1)
    for (const checkSpec of [
      { path: '/pages/student-login.html', selectors: ['#studentSubmitBtn', '.tab-btn.active', '.forgot-link'] },
      { path: '/pages/contact.html', selectors: ['#enquirySubmitBtn', '.nav-menu a.login-btn'] },
      { path: '/pages/courses.html', selectors: ['.course-badge', '.btn-enroll', '.nav-menu a.login-btn'] },
      { path: '/pages/results.html', selectors: ['.nav-menu a.login-btn'] },
    ]) {
      await browser.goto(`${baseUrl}${checkSpec.path}`);
      const ratios = await browser.evaluate(`(() => {
        const lum = (rgb) => {
          const m = rgb.match(/\\d+(\\.\\d+)?/g);
          const [r, g, b] = m.slice(0, 3).map((v) => {
            const c = Number(v) / 255;
            return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const effectiveBg = (el) => {
          let cur = el;
          while (cur && cur !== document.documentElement) {
            const bg = getComputedStyle(cur).backgroundColor;
            const parts = bg.match(/[\\d.]+/g) || [];
            const alpha = parts.length === 4 ? Number(parts[3]) : 1;
            if (alpha > 0.2 && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
            cur = cur.parentElement;
          }
          return 'rgb(255, 255, 255)';
        };
        return ${JSON.stringify(checkSpec.selectors)}.map((sel) => {
          const el = document.querySelector(sel);
          const la = lum(getComputedStyle(el).color);
          const lb = lum(effectiveBg(el));
          return { sel, cr: (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05) };
        });
      })()`);
      for (const item of ratios) {
        assert.ok(item.cr >= 4.5, `${checkSpec.path} ${item.sel} contrast ${item.cr.toFixed(2)} < 4.5`);
      }
    }

    // 3. Courses page: schedule near top above #school-courses, contrast >= 4.5:1, zero overflow at 320/360/390px, plus empty state
    for (const vw of [320, 360, 390]) {
      await browser.setViewport(vw, 800);
      await browser.goto(`${baseUrl}/pages/courses.html`);
      await browser.waitFor(() => (document.getElementById('live-batch-schedule-body')?.textContent || '').includes('Timing:'));
      const coursesLayout = await browser.evaluate(() => {
        const liveTop = document.getElementById('live-batch-schedule').getBoundingClientRect().top;
        const schoolTop = document.getElementById('school-courses').getBoundingClientRect().top;
        const badge = document.querySelector('.course-badge');
        const enroll = document.querySelector('.btn-enroll');
        return {
          liveBeforeSchool: liveTop < schoolTop,
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          hasBadgeAndEnroll: Boolean(badge && enroll),
        };
      });
      assert.equal(coursesLayout.liveBeforeSchool, true);
      assert.equal(coursesLayout.overflow, false, `courses.html overflowed horizontally at ${vw}px`);
      assert.equal(coursesLayout.hasBadgeAndEnroll, true);
    }

    assert.deepEqual(browser.consoleErrors, [], `Console/CSP errors: ${browser.consoleErrors.join('; ')}`);
  });

  test('Full-DOM WCAG contrast check across public and legal pages, storefront retry, and closed scholarship UI', async () => {
    await browser.setViewport(1280, 900);

    const auditedPages = [
      '/index.html',
      '/pages/courses.html',
      '/pages/contact.html',
      '/pages/student-login.html',
      '/pages/results.html',
      '/pages/privacy.html',
      '/pages/terms.html',
      '/pages/accessibility.html',
    ];

    for (const pagePath of auditedPages) {
      await browser.goto(`${baseUrl}${pagePath}`);
      await browser.evaluate(() => new Promise((resolve) => setTimeout(resolve, 450)));

      if (pagePath === '/pages/results.html') {
        const headerText = await browser.evaluate(() => document.querySelector('.page-header')?.textContent || '');
        assert.doesNotMatch(headerText, /Verified Board/i);
      }

      const contrastViolations = await browser.evaluate(`(() => {
        const parseRgba = (s) => {
          const m = s && s.match(/rgba?\\(([^)]+)\\)/);
          if (!m) return null;
          const p = m[1].split(',').map((x) => parseFloat(x.trim()));
          return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
        };
        const blend = (fg, bg) => {
          const a = fg.a ?? 1;
          return {
            r: fg.r * a + bg.r * (1 - a),
            g: fg.g * a + bg.g * (1 - a),
            b: fg.b * a + bg.b * (1 - a),
            a: 1,
          };
        };
        const lum = ({ r, g, b }) => {
          const t = (v) => {
            const c = v / 255;
            return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * t(r) + 0.7152 * t(g) + 0.0722 * t(b);
        };
        const ratio = (c1, c2) => {
          const l1 = lum(c1);
          const l2 = lum(c2);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };
        const effectiveBg = (el) => {
          const chain = [];
          for (let cur = el; cur; cur = cur.parentElement) chain.unshift(cur);
          let bg = { r: 255, g: 255, b: 255, a: 1 };
          for (const node of chain) {
            const st = getComputedStyle(node);
            if (st.backgroundImage && st.backgroundImage.includes('gradient')) {
              const ms = [...st.backgroundImage.matchAll(/rgba?\\([^)]+\\)/g)].map((x) => parseRgba(x[0])).filter(Boolean);
              if (ms.length) {
                bg = blend(ms[0], bg);
                continue;
              }
            }
            const c = parseRgba(st.backgroundColor);
            if (c && c.a > 0) bg = blend(c, bg);
          }
          return bg;
        };

        const fails = [];
        for (const el of document.querySelectorAll('*')) {
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) continue;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          const directText = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ');
          if (!directText) continue;
          const fg = parseRgba(st.color);
          const bg = effectiveBg(el);
          if (!fg || !bg) continue;
          const cr = ratio(blend(fg, bg), bg);
          const fs = parseFloat(st.fontSize);
          const fw = parseInt(st.fontWeight, 10) || 400;
          const isLarge = fs >= 24 || (fs >= 18.66 && fw >= 700);
          const req = isLarge ? 3.0 : 4.5;
          if (cr < req) {
            fails.push({ tag: el.tagName.toLowerCase(), cls: el.className, text: directText.slice(0, 32), cr: Number(cr.toFixed(2)), req });
          }
        }
        return fails;
      })()`);

      assert.deepEqual(
        contrastViolations,
        [],
        `${pagePath} contrast violations: ${JSON.stringify(contrastViolations)}`
      );
    }

    // Storefront checking state, failed-catalog retry banner, and live printed vs digital states
    const scriptRes = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const origFetch = window.fetch.bind(window);
        let failedCatalogOnce = false;
        window.__releaseCatalogCheck = null;
        window.fetch = async (input, init) => {
          const url = typeof input === 'string' ? input : (input && input.url) || '';
          if (url.includes('/api/payments/catalog') && !failedCatalogOnce) {
            failedCatalogOnce = true;
            await new Promise((r) => {
              window.__releaseCatalogCheck = r;
            });
            throw new Error('Simulated catalog timeout');
          }
          return origFetch(input, init);
        };
      })()`,
    });

    try {
      await browser.goto(`${baseUrl}/index.html`);
      await browser.waitFor(() => typeof window.__releaseCatalogCheck === 'function');
      const initialChecking = await browser.evaluate(() => {
        const btns = [...document.querySelectorAll('.btn-buy')];
        return btns.length > 0 && btns.every((b) => b.disabled && /Checking availability/i.test(b.textContent));
      });
      assert.equal(initialChecking, true);

      await browser.evaluate(() => window.__releaseCatalogCheck());
      await browser.waitFor(() => Boolean(document.querySelector('#retryCatalogBtn')));
      await browser.evaluate(() => document.querySelector('#retryCatalogBtn').click());
      await browser.waitFor(() => {
        const printed = document.querySelector('.btn-buy[data-product="printed-notes-physics"]');
        const digital = document.querySelector('.btn-buy[data-product="soft-copy-bundle"]');
        return Boolean(printed && !printed.disabled && digital && digital.disabled);
      });

      const storeState = await browser.evaluate(() => ({
        printedDisabled: document.querySelector('.btn-buy[data-product="printed-notes-physics"]')?.disabled,
        printedText: document.querySelector('.btn-buy[data-product="printed-notes-physics"]')?.textContent?.trim(),
        digitalDisabled: document.querySelector('.btn-buy[data-product="soft-copy-bundle"]')?.disabled,
        digitalText: document.querySelector('.btn-buy[data-product="soft-copy-bundle"]')?.textContent?.trim(),
        bannerHidden: getComputedStyle(document.getElementById('storeCatalogBanner')).display === 'none',
      }));
      assert.equal(storeState.printedDisabled, false);
      assert.match(storeState.printedText || '', /Buy Now/i);
      assert.equal(storeState.digitalDisabled, true);
      assert.match(storeState.digitalText || '', /Currently Unavailable/i);
      assert.equal(storeState.bannerHidden, true);
    } finally {
      if (scriptRes?.identifier) {
        await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptRes.identifier });
      }
    }

    // Closed scholarship status disables scholarship submission cleanly
    const prevScholarshipEnv = process.env.SCHOLARSHIP_EXAM_DATE;
    process.env.SCHOLARSHIP_EXAM_DATE = '2020-01-01';
    try {
      await browser.goto(`${baseUrl}/pages/contact.html`);
      await browser.waitFor(() => {
        const btn = document.querySelector('#scholarshipForm button[type="submit"]');
        return Boolean(btn && btn.disabled && /Registration Closed/i.test(btn.textContent || ''));
      });
      const schUi = await browser.evaluate(() => ({
        dateLabel: document.querySelector('[data-scholarship-date]')?.textContent || '',
        statusText: document.getElementById('scholarshipStatus')?.textContent || '',
      }));
      assert.match(schUi.dateLabel, /Registration closed/i);
      assert.match(schUi.statusText, /closed/i);
    } finally {
      if (prevScholarshipEnv === undefined) delete process.env.SCHOLARSHIP_EXAM_DATE;
      else process.env.SCHOLARSHIP_EXAM_DATE = prevScholarshipEnv;
    }

    assert.deepEqual(browser.consoleErrors, [], `Console/CSP errors: ${browser.consoleErrors.join('; ')}`);
  });

  test('Consent manager gates Google Maps embed, AI chat storage, and analytics until opt-in; checkout links terms', async () => {
    await browser.setViewport(1280, 900);

    try {
      await browser.goto(`${baseUrl}/pages/contact.html`);
      await browser.evaluate(() => {
        localStorage.removeItem('sva_consent_v1');
        sessionStorage.removeItem('sva_ai_chat_history');
        sessionStorage.removeItem('sva_ai_chat_owner');
      });
      await browser.goto(`${baseUrl}/pages/contact.html`);

      // Fresh browser: banner visible with Accept / Reject / Manage, no Google Maps iframe before consent
      await browser.waitFor(() => Boolean(document.getElementById('svaConsentBanner')));
      const beforeConsent = await browser.evaluate(() => ({
        hasBanner: Boolean(document.getElementById('svaConsentBanner')),
        hasAccept: Boolean(document.getElementById('svaConsentAcceptBtn')),
        hasReject: Boolean(document.getElementById('svaConsentRejectBtn')),
        hasManage: Boolean(document.getElementById('svaConsentManageBtn')),
        mapIframeCount: document.querySelectorAll('iframe[src*="maps.google.com"]').length,
        hasPlainMapLink: Boolean(document.querySelector('a[href*="maps.google.com"]')),
        hasLoadMapBtn: Boolean(document.getElementById('svaLoadMapOnceBtn')),
        hasFooterAccessibility: Boolean(document.querySelector('footer a[href*="accessibility.html"]')),
        hasFooterCookieBtn: Boolean(document.querySelector('footer [data-open-cookie-prefs]')),
      }));
      assert.equal(beforeConsent.hasBanner, true);
      assert.equal(beforeConsent.hasAccept, true);
      assert.equal(beforeConsent.hasReject, true);
      assert.equal(beforeConsent.hasManage, true);
      assert.equal(beforeConsent.mapIframeCount, 0);
      assert.equal(beforeConsent.hasPlainMapLink, true);
      assert.equal(beforeConsent.hasLoadMapBtn, true);
      assert.equal(beforeConsent.hasFooterAccessibility, true);
      assert.equal(beforeConsent.hasFooterCookieBtn, true);

      // AI chat works in memory without writing sessionStorage before preference consent
      await browser.evaluate(() => {
        document.getElementById('svaAiToggleBtn')?.click();
        document.getElementById('svaAiInput').value = 'What are your office hours?';
        document.getElementById('svaAiForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await browser.waitFor(() => document.querySelectorAll('#svaAiMessages .sva-ai-msg').length >= 3);
      const chatBeforeConsent = await browser.evaluate(() => sessionStorage.getItem('sva_ai_chat_history'));
      assert.equal(chatBeforeConsent, null);

      // Reject Optional dismisses banner and persists refusal without loading map
      await browser.evaluate(() => document.getElementById('svaConsentRejectBtn')?.click());
      await browser.waitFor(() => !document.getElementById('svaConsentBanner'));
      const rejectedState = await browser.evaluate(() => ({
        consent: window.SVA.getConsent(),
        mapIframeCount: document.querySelectorAll('iframe[src*="maps.google.com"]').length,
      }));
      assert.equal(rejectedState.consent.decided, true);
      assert.equal(rejectedState.consent.maps, false);
      assert.equal(rejectedState.consent.preferences, false);
      assert.equal(rejectedState.mapIframeCount, 0);

      // Reopen via footer Cookie Preferences button -> enable Maps & Preferences -> Save
      await browser.evaluate(() => document.querySelector('footer [data-open-cookie-prefs]')?.click());
      await browser.waitFor(() => Boolean(document.getElementById('svaConsentModalBackdrop')?.open));
      await browser.evaluate(() => document.getElementById('svaConsentModalAcceptBtn').focus());
      await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      assert.equal(await browser.evaluate(() => document.activeElement.id), 'svaConsentModalClose');
      await browser.evaluate(() => {
        document.getElementById('svaConsentPref').checked = true;
        document.getElementById('svaConsentMaps').checked = true;
        document.getElementById('svaConsentSaveBtn').click();
      });
      await browser.waitFor(() => document.querySelectorAll('#svaMapEmbedHost iframe[src*="maps.google.com"]').length === 1);

      // Sending AI message after opting into preferences now persists to sessionStorage
      await browser.evaluate(() => {
        document.getElementById('svaAiInput').value = 'Where is the campus located?';
        document.getElementById('svaAiForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await browser.waitFor(() => sessionStorage.getItem('sva_ai_chat_history') !== null);

      // Revoking via Reject removes both iframe and stored chat history
      await browser.evaluate(() => document.querySelector('footer [data-open-cookie-prefs]')?.click());
      await browser.waitFor(() => Boolean(document.getElementById('svaConsentModalRejectBtn')));
      await browser.evaluate(() => document.getElementById('svaConsentModalRejectBtn')?.click());
      await browser.waitFor(() => document.querySelectorAll('#svaMapEmbedHost iframe').length === 0);
      const clearedChat = await browser.evaluate(() => sessionStorage.getItem('sva_ai_chat_history'));
      assert.equal(clearedChat, null);

      // Checkout modal links Terms & Refund Policy and Privacy Policy
      await browser.goto(`${baseUrl}/index.html`);
      await browser.waitFor(() => {
        const printed = document.querySelector('.btn-buy[data-product="printed-notes-physics"]');
        return Boolean(printed && !printed.disabled);
      });
      await browser.evaluate(() => document.querySelector('.btn-buy[data-product="printed-notes-physics"]')?.click());
      await browser.waitFor(() => Boolean(document.getElementById('productOrderForm')));
      const checkoutLinks = await browser.evaluate(() => ({
        hasTerms: Boolean(document.querySelector('#productOrderForm a[href*="terms.html"]')),
        hasPrivacy: Boolean(document.querySelector('#productOrderForm a[href*="privacy.html"]')),
      }));
      assert.equal(checkoutLinks.hasTerms, true);
      assert.equal(checkoutLinks.hasPrivacy, true);
    } finally {
      await browser.evaluate(() => {
        localStorage.removeItem('sva_consent_v1');
        sessionStorage.removeItem('sva_ai_chat_history');
        sessionStorage.removeItem('sva_ai_chat_owner');
      }).catch(() => {});
    }
  });

  const mfaKey = randomBytes(32).toString('hex');
  for (const desk of [false, true]) {
    test(`staff MFA in Chrome: ${desk ? 'reception' : 'admin'} enrollment and device controls`, async () => {
      process.env.MFA_ENCRYPTION_KEY = mfaKey;
      await browser.setViewport(desk ? 390 : 1280, 820);
      await browser.send('Network.clearBrowserCookies');
      const login = desk ? '/reception/login.html' : '/pages/student-login.html';
      await browser.goto(baseUrl + login);
      if (desk) {
        await browser.evaluate(() => {
          document.getElementById('loginIdentifier').value = 'REC001';
          document.getElementById('loginPassword').value = 'reception@2026';
          document.getElementById('receptionLoginForm').requestSubmit();
        });
      } else {
        await browser.evaluate(() => {
          document.querySelector('.login-tabs .tab-btn[data-role="faculty"]').click();
          document.getElementById('facultyId').value = 'ADM001';
          document.getElementById('facultyPassword').value = 'admin@2026';
          document.getElementById('facultyForm').requestSubmit();
        });
      }
      const key = await browser.waitFor(() => document.querySelector('dialog.sva-security code')?.textContent);
      const code = new TOTP({ secret: Secret.fromBase32(key) }).generate();
      await browser.evaluate(`document.querySelector('dialog.sva-security input').value = '${code}';
        document.querySelector('dialog.sva-security form').requestSubmit()`);
      const count = await browser.waitFor(() => document.querySelector('dialog.sva-security pre')?.textContent.split('\n').length);
      assert.equal(count, 8);
      await browser.evaluate(() => document.querySelector('dialog.sva-security pre + button').click());
      await browser.waitFor(() => Array.from(document.querySelectorAll('button')).some(el => el.textContent === 'Signed-in devices'));
      await browser.evaluate(() => Array.from(document.querySelectorAll('button')).find(el => el.textContent === 'Signed-in devices').click());
      await browser.waitFor(() => document.querySelector('dialog.sva-security')?.textContent.includes('This device'));
      await browser.evaluate(() => Array.from(document.querySelectorAll('dialog.sva-security button')).find(el => el.textContent === 'Sign out everywhere').click());
      await browser.waitFor(() => location.pathname.endsWith('login.html'));
      assert.equal(await browser.evaluate(() => location.pathname), login);
    });
  }
});
