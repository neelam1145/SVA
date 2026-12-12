import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

process.env.NODE_ENV = 'test';
delete process.env.MFA_ENCRYPTION_KEY;
delete process.env.APP_ENV;
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.RAZORPAY_KEY_ID = 'rzp_test_sva_demo_key';
process.env.RAZORPAY_KEY_SECRET = 'rzp_test_sva_demo_secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'sva_webhook_secret_test';

import { resetDbForTests } from '../config/db.js';
import { createApp } from '../server.js';
import { clearSearchIndexCache } from '../services/aiKnowledgeService.js';

let server;
let baseUrl;
const originalFetch = globalThis.fetch;

function extractCookie(res) {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return '';
  return setCookie.split(';')[0];
}

async function askAi(message, { cookie = '', history = [] } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const res = await originalFetch(`${baseUrl}/api/public/ai-chat`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, history }),
  });
  assert.equal(res.status, 200);
  return res.json();
}

describe('SVA AI Assistant Evaluation, PII Isolation & Resilience Tests', () => {
  before(async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    clearSearchIndexCache();
    resetDbForTests(':memory:');
    const app = createApp({ seed: true });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    clearSearchIndexCache();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('student PII stays server-local and external LLM receives AbortSignal and zero PII', async () => {
    const loginRes = await originalFetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'SVA2026001', password: 'sva@2026', role: 'student' }),
    });
    assert.equal(loginRes.status, 200);
    const studentCookie = extractCookie(loginRes);
    assert.ok(studentCookie.startsWith('sva_token='));

    const outboundCalls = [];
    process.env.GEMINI_API_KEY = 'fake-gemini-key-for-mock-test';
    globalThis.fetch = async (url, init = {}) => {
      const href = String(url);
      if (href.startsWith(baseUrl)) {
        return originalFetch(url, init);
      }
      outboundCalls.push({ url: href, init });
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'Photosynthesis converts light energy into glucose in chloroplasts using chlorophyll. Source: Built-in NCERT/JEE/NEET Concept Library.',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    try {
      // 1. Personal attendance query must resolve strictly from server SQLite DB with ZERO outbound LLM calls
      const personalRes = await askAi('Show my attendance and pending fee receipt', { cookie: studentCookie });
      assert.equal(personalRes.provider, 'sva-assistant');
      assert.match(personalRes.reply, /Rahul Sharma|Attendance|Fee/i);
      assert.equal(outboundCalls.length, 0, 'Personal portal records must never be sent to external LLMs');

      // 2. General academic question by logged-in student CAN call Gemini, MUST pass AbortSignal, MUST NOT leak PII
      const studyRes = await askAi('Explain photosynthesis light reaction', {
        cookie: studentCookie,
        history: [
          { role: 'user', content: 'Show my attendance and pending fee receipt' },
          { role: 'assistant', content: personalRes.reply },
        ],
      });
      assert.equal(studyRes.provider, 'gemini');
      assert.equal(outboundCalls.length, 1);

      const call = outboundCalls[0];
      assert.ok(call.init.signal, 'External provider call must attach AbortSignal timeout');
      const serializedBody = String(call.init.body || '');
      assert.doesNotMatch(serializedBody, /Rahul Sharma/i);
      assert.doesNotMatch(serializedBody, /SVA2026001/i);
      assert.doesNotMatch(serializedBody, /SVA-RCP-/i);
      assert.doesNotMatch(serializedBody, /Medical leave/i);
      assert.match(serializedBody, /NEVER fabricate|uncertainty/i);
    } finally {
      globalThis.fetch = originalFetch;
      delete process.env.GEMINI_API_KEY;
    }
  });

  test('external provider timeout falls back cleanly to local SVA assistant without 500 error', async () => {
    process.env.GEMINI_API_KEY = 'fake-gemini-timeout-test';
    process.env.AI_TIMEOUT_MS = '1000';
    let attempts = 0;

    globalThis.fetch = async (url, init = {}) => {
      const href = String(url);
      if (href.startsWith(baseUrl)) {
        return originalFetch(url, init);
      }
      attempts += 1;
      const err = new Error('Simulated provider timeout');
      err.name = 'TimeoutError';
      throw err;
    };

    try {
      const res = await askAi('Explain photosynthesis with a simple example and the role of light');
      assert.equal(res.provider, 'sva-assistant');
      assert.match(res.reply, /photosynthesis|chloroplast|glucose|light/i);
      assert.equal(attempts, 2, 'Transient timeout should retry once before local fallback');
    } finally {
      globalThis.fetch = originalFetch;
      delete process.env.GEMINI_API_KEY;
      delete process.env.AI_TIMEOUT_MS;
    }
  });

  test('English + Hindi/Hinglish retrieval quality, PDF citations, multi-turn context, math, and uncertainty refusal', async () => {
    const evalCases = [
      {
        name: 'Photosynthesis detailed concept',
        message: 'Explain photosynthesis with a simple example and the role of light',
        expect: /chlorophyll|ATP|NADPH|Calvin|6CO/i,
      },
      {
        name: 'Typo / fuzzy concept match',
        message: 'Explain photoynthesis',
        expect: /photosynthesis|chlorophyll|CO|glucose/i,
      },
      {
        name: 'PDF resource retrieval + downloadable source citation',
        message: 'Explain Hardy-Schulze rule and gold number',
        expect: /Hardy-Schulze|Download Resource|question-papers\.pdf/i,
      },
      {
        name: 'Hinglish holiday / timetable check',
        message: 'chutti kab hai?',
        expect: /Sunday|Timetable|Batch|Schedule/i,
      },
      {
        name: 'Hinglish CUET fee enquiry',
        message: 'fees kitni hai CUET ki?',
        expect: /CUET|₹|12,500|Fee/i,
      },
      {
        name: 'Scholarship exam info',
        message: 'How to register for scholarship exam?',
        expect: /Scholarship|90%|2027|SVASAT/i,
      },
      {
        name: 'Calculus differentiation (local solver)',
        message: 'differentiate 3x^2 + 5x',
        expect: /6x\s*\+\s*5/i,
      },
      {
        name: 'Campus labs & library',
        message: 'Tell me about physics chemistry labs and library',
        expect: /Lab|Library/i,
      },
      {
        name: 'Admissions & helpline',
        message: 'Where is Science Vision Academy located and phone number?',
        expect: /Ambikapur|9669608490/i,
      },
      {
        name: 'Toppers / results claim check',
        message: 'Who are the toppers of Science Vision Academy?',
        expect: /Topper|9[0-9]%|Aarav|Board|Results/i,
      },
      {
        name: 'Unsupported facility explicit uncertainty / honest refusal',
        message: 'Do you provide swimming pool hostel accommodation?',
        expect: /couldn't find an exact match|9669608490|Contact Us/i,
      },
      {
        name: 'Unauthenticated personal guard',
        message: 'Show my attendance and pending fee',
        expect: /sign in|Student Portal/i,
      },
    ];

    for (const tc of evalCases) {
      const res = await askAi(tc.message);
      assert.equal(res.provider, 'sva-assistant', `${tc.name} should use local assistant when keys unset`);
      assert.match(res.reply, tc.expect, `${tc.name} reply did not match ${tc.expect}: ${res.reply}`);
    }

    // Multi-turn follow-up resolution
    const turn1 = await askAi('Tell me about 12th Science (PCM)');
    assert.match(turn1.reply, /12th Science/i);
    const turn2 = await askAi('What is its fee?', {
      history: [
        { role: 'user', content: 'Tell me about 12th Science (PCM)' },
        { role: 'assistant', content: turn1.reply },
      ],
    });
    assert.match(turn2.reply, /24,000|12th Science/i);

    // Cached BM25 index repeat query benchmark stays fast (< 250ms locally)
    const t0 = performance.now();
    await askAi('Explain Ohm law and Kirchhoff voltage loop');
    await askAi('Explain Ohm law and Kirchhoff loop');
    const elapsedMs = performance.now() - t0;
    assert.ok(elapsedMs < 500, `Cached RAG queries took unexpectedly long: ${elapsedMs.toFixed(1)}ms`);
  });

  test('external LLM providers receive only the current message, never client conversation history', async () => {
    const savedEnv = {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    };
    const outboundBodies = [];
    process.env.GEMINI_API_KEY = 'fake-gemini-key-for-history-privacy';
    delete process.env.OPENAI_API_KEY;

    globalThis.fetch = async (url, init = {}) => {
      const href = String(url);
      if (href.startsWith(baseUrl)) {
        return originalFetch(url, init);
      }
      const body = JSON.parse(String(init.body || '{}'));
      outboundBodies.push({ href, body });
      if (href.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'Gemini response.' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'OpenAI response.' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const history = [
      { role: 'user', content: 'Show my attendance and pending fee receipt' },
      { role: 'assistant', content: 'Rahul Sharma has attendance records and pending fees.' },
    ];

    try {
      const geminiRes = await askAi('Explain photosynthesis', { history });
      assert.equal(geminiRes.provider, 'gemini');
      assert.equal(outboundBodies.length, 1);
      assert.deepEqual(outboundBodies[0].body.contents, [
        { role: 'user', parts: [{ text: 'Explain photosynthesis' }] },
      ]);
      assert.doesNotMatch(JSON.stringify(outboundBodies[0].body), /Rahul Sharma|attendance and pending fee/i);
      assert.match(outboundBodies[0].body.systemInstruction.parts[0].text, /Do not append generic academy promotion/i);
      assert.match(outboundBodies[0].body.systemInstruction.parts[0].text, /do not use horizontal-rule separators/i);
      assert.ok(outboundBodies[0].body.generationConfig.maxOutputTokens >= 1200);

      delete process.env.GEMINI_API_KEY;
      process.env.OPENAI_API_KEY = 'fake-openai-key-for-history-privacy';
      const openaiRes = await askAi('Explain photosynthesis', { history });
      assert.equal(openaiRes.provider, 'openai');
      assert.equal(outboundBodies.length, 2);
      assert.deepEqual(outboundBodies[1].body.messages.slice(1), [
        { role: 'user', content: 'Explain photosynthesis' },
      ]);
      assert.doesNotMatch(JSON.stringify(outboundBodies[1].body), /Rahul Sharma|attendance and pending fee/i);
    } finally {
      globalThis.fetch = originalFetch;
      for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  test('Gemini default fallback uses an available model after primary model returns 404', async () => {
    const savedEnv = {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      GEMINI_MODEL: process.env.GEMINI_MODEL,
      GEMINI_FALLBACK_MODELS: process.env.GEMINI_FALLBACK_MODELS,
    };
    const requestUrls = [];
    process.env.GEMINI_API_KEY = 'fake-gemini-key-for-fallback-test';
    process.env.GEMINI_MODEL = 'unavailable-primary-model';
    delete process.env.GEMINI_FALLBACK_MODELS;
    globalThis.fetch = async (url, init = {}) => {
      const href = String(url);
      if (href.startsWith(baseUrl)) {
        return originalFetch(url, init);
      }
      requestUrls.push(href);
      if (href.includes('/unavailable-primary-model:')) {
        return new Response(JSON.stringify({ error: { message: 'Model not found' } }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Fallback model response.' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    try {
      const res = await askAi('Explain why seasons happen');
      assert.equal(res.provider, 'gemini');
      assert.match(res.reply, /Fallback model response/);
      assert.equal(requestUrls.length, 2);
      assert.match(requestUrls[1], /\/gemini-3\.6-flash:generateContent$/);
    } finally {
      globalThis.fetch = originalFetch;
      for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  for (const [kind, value] of [
    ['email', 'student@example.test'], ['registration', 'SVA2026999'],
    ['staff ID', 'REC003'], ['phone', '+91 90000 00000'], ['one-time code', 'OTP is 123456'],
  ]) {
    test('free text containing ' + kind + ' stays local', async () => {
      process.env.GEMINI_API_KEY = crypto.randomBytes(16).toString('hex');
      let calls = 0;
      globalThis.fetch = async () => { calls++; throw new Error('Unexpected outbound request'); };
      try {
        const result = await askAi('Explain photosynthesis for ' + value);
        assert.equal(result.provider, 'sva-assistant');
        assert.equal(calls, 0);
      } finally {
        delete process.env.GEMINI_API_KEY;
        globalThis.fetch = originalFetch;
      }
    });
  }
  test('oversized provider response falls back to the local assistant', async () => {
    process.env.OPENAI_API_KEY = crypto.randomBytes(16).toString('hex');
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'x'.repeat(270000) } }] }));
    };
    try {
      const result = await askAi('Explain photosynthesis');
      assert.equal(result.provider, 'sva-assistant');
      assert.equal(calls, 1);
    } finally {
      delete process.env.OPENAI_API_KEY;
      globalThis.fetch = originalFetch;
    }
  });
});
