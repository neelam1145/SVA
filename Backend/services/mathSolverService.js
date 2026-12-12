// Safe, eval-free mathematical expression parser, calculus & equation solver

function formatNum(n) {
  if (!Number.isFinite(n)) return '0';
  const rounded = Number(n.toFixed(6));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function safeArithmetic(expr) {
  const s = String(expr || '')
    .replace(/\s+/g, '')
    .replace(/\bpi\b/gi, String(Math.PI))
    .replace(/(\d)!/g, (_, d) => {
      const n = Number(d);
      if (!Number.isInteger(n) || n < 0 || n > 20) throw new Error('Invalid factorial');
      let f = 1;
      for (let i = 2; i <= n; i += 1) f *= i;
      return String(f);
    });

  let pos = 0;

  function parseExpr() {
    let val = parseTerm();
    while (pos < s.length && (s[pos] === '+' || s[pos] === '-')) {
      const op = s[pos++];
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  }

  function parseTerm() {
    let val = parsePower();
    while (pos < s.length && ((s[pos] === '*' && s[pos + 1] !== '*') || s[pos] === '/')) {
      const op = s[pos++];
      const rhs = parsePower();
      if (op === '/' && rhs === 0) throw new Error('Division by zero');
      val = op === '*' ? val * rhs : val / rhs;
    }
    return val;
  }

  function parsePower() {
    const base = parseFactor();
    if (s[pos] === '^') {
      pos += 1;
      return Math.pow(base, parsePower());
    }
    if (s[pos] === '*' && s[pos + 1] === '*') {
      pos += 2;
      return Math.pow(base, parsePower());
    }
    return base;
  }

  function parseFuncName() {
    const start = pos;
    while (pos < s.length && /[a-z]/i.test(s[pos])) pos += 1;
    return s.slice(start, pos).toLowerCase();
  }

  function parseFactor() {
    if (s[pos] === '-') {
      pos += 1;
      return -parseFactor();
    }
    if (s[pos] === '+') {
      pos += 1;
      return parseFactor();
    }
    if (s[pos] === '(') {
      pos += 1;
      const v = parseExpr();
      if (s[pos++] !== ')') throw new Error('Mismatched parenthesis');
      return v;
    }
    if (/[a-z]/i.test(s[pos] || '')) {
      const fn = parseFuncName();
      if (fn === 'e') return Math.E;
      if (s[pos] !== '(') throw new Error('Expected function parenthesis');
      pos += 1;
      const arg = parseExpr();
      if (s[pos++] !== ')') throw new Error('Expected closing parenthesis');
      const degToRad = (d) => (d * Math.PI) / 180;
      const fns = {
        sqrt: (x) => Math.sqrt(x),
        abs: (x) => Math.abs(x),
        sin: (x) => Math.sin(degToRad(x)),
        cos: (x) => Math.cos(degToRad(x)),
        tan: (x) => Math.tan(degToRad(x)),
        log: (x) => Math.log10(x),
        ln: (x) => Math.log(x),
      };
      if (!fns[fn]) throw new Error(`Unsupported function: ${fn}`);
      return fns[fn](arg);
    }
    const start = pos;
    while (pos < s.length && /[0-9.]/.test(s[pos])) pos += 1;
    if (start === pos) throw new Error('Unexpected token');
    const num = Number(s.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Invalid number');
    return num;
  }

  const out = parseExpr();
  if (pos !== s.length) throw new Error('Trailing characters');
  return out;
}

function parsePolynomialTerms(rawExpr) {
  const cleaned = String(rawExpr || '')
    .replace(/\s+/g, '')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/(\d|\))x/gi, '$1*x')
    .replace(/^\+/, '');
  if (!cleaned || !/^[0-9x*^+\-.]+$/i.test(cleaned)) return null;

  const normalized = cleaned.replace(/-/g, '+-');
  const rawTerms = normalized.split('+').filter(Boolean);
  const terms = [];

  for (const t of rawTerms) {
    const lower = t.toLowerCase();
    if (!lower.includes('x')) {
      const c = Number(lower);
      if (!Number.isFinite(c)) return null;
      terms.push({ coeff: c, power: 0 });
      continue;
    }
    const match = lower.match(/^([+-]?(?:\d+(?:\.\d+)?)?)\*?x(?:\^([+-]?\d+))?$/);
    if (!match) return null;
    const cStr = match[1];
    const coeff = cStr === '' || cStr === '+' ? 1 : cStr === '-' ? -1 : Number(cStr);
    const power = match[2] !== undefined ? Number(match[2]) : 1;
    if (!Number.isFinite(coeff) || !Number.isInteger(power)) return null;
    terms.push({ coeff, power });
  }
  return terms;
}

function formatPolynomial(terms) {
  const combined = new Map();
  for (const { coeff, power } of terms) {
    if (Math.abs(coeff) < 1e-9) continue;
    combined.set(power, (combined.get(power) || 0) + coeff);
  }
  const sorted = [...combined.entries()]
    .filter(([, c]) => Math.abs(c) > 1e-9)
    .sort((a, b) => b[0] - a[0]);

  if (!sorted.length) return '0';

  return sorted
    .map(([power, coeff], idx) => {
      const absC = Math.abs(coeff);
      const sign = coeff < 0 ? (idx === 0 ? '-' : ' - ') : idx === 0 ? '' : ' + ';
      if (power === 0) return `${sign}${formatNum(absC)}`;
      const cPart = Math.abs(absC - 1) < 1e-9 ? '' : formatNum(absC);
      const xPart = power === 1 ? 'x' : `x^${power}`;
      return `${sign}${cPart}${xPart}`;
    })
    .join('');
}

function trySolveCalculus(text) {
  const lower = text.toLowerCase();

  // Derivative: d/dx(3x^2 + 5x - 1) or differentiate 4x^3 + 2x
  const derivMatch =
    text.match(/d\s*\/\s*dx\s*\(([^)]+)\)/i) ||
    text.match(/(?:differentiate|derivative\s+of|diff)\s+([0-9xX^+\-.*\s²³]+)/i);
  if (derivMatch) {
    const expr = derivMatch[1].trim();
    const terms = parsePolynomialTerms(expr);
    if (terms && terms.length) {
      const derived = terms
        .filter((t) => t.power !== 0)
        .map((t) => ({ coeff: t.coeff * t.power, power: t.power - 1 }));
      return (
        `**Derivative Result:**\n` +
        `- Expression: \`f(x) = ${formatPolynomial(terms)}\`\n` +
        `- Power Rule: \`d/dx(a·xⁿ) = a·n·xⁿ⁻¹\`\n` +
        `- Answer: **\`d/dx = ${formatPolynomial(derived)}\`**`
      );
    }
  }

  // Indefinite integral: integrate 3x^2 + 2x dx
  const intMatch =
    text.match(/∫\s*\(?([^)=]+?)\)?\s*d\s*x/i) ||
    text.match(/(?:integrate|integration\s+of)\s+([0-9xX^+\-.*\s²³]+?)(?:\s*d\s*x)?(?:\?|$)/i);
  if (intMatch && !lower.includes('definite') && !lower.includes('from')) {
    const expr = intMatch[1].trim();
    const terms = parsePolynomialTerms(expr);
    if (terms && terms.length && terms.every((t) => t.power !== -1)) {
      const integrated = terms.map((t) => ({ coeff: t.coeff / (t.power + 1), power: t.power + 1 }));
      return (
        `**Indefinite Integral Result:**\n` +
        `- Integrand: \`∫ (${formatPolynomial(terms)}) dx\`\n` +
        `- Power Rule: \`∫ xⁿ dx = xⁿ⁺¹ / (n + 1) + C\`\n` +
        `- Answer: **\`${formatPolynomial(integrated)} + C\`**`
      );
    }
  }

  return null;
}

function trySolveSimultaneous(text) {
  // e.g. "2x + 3y = 13, x - y = 1" or "x + y = 10 and x - y = 2"
  const eqRegex = /([+-]?\d*\.?\d*)\s*\*?\s*x\s*([+-]\s*\d*\.?\d*)\s*\*?\s*y\s*=\s*([+-]?\d+\.?\d*)/gi;
  const matches = [...text.matchAll(eqRegex)];
  if (matches.length !== 2) return null;

  const parseCoeff = (s, defaultOne = true) => {
    const c = s.replace(/\s+/g, '');
    if (c === '' || c === '+') return defaultOne ? 1 : 0;
    if (c === '-') return defaultOne ? -1 : 0;
    return Number(c);
  };

  const a1 = parseCoeff(matches[0][1]);
  const b1 = parseCoeff(matches[0][2]);
  const c1 = Number(matches[0][3]);
  const a2 = parseCoeff(matches[1][1]);
  const b2 = parseCoeff(matches[1][2]);
  const c2 = Number(matches[1][3]);

  const det = a1 * b2 - a2 * b1;
  if (!Number.isFinite(det) || det === 0) {
    return '**Simultaneous Equations:** Determinant is 0 — lines are either parallel (no solution) or coincident (infinitely many solutions).';
  }
  const x = (c1 * b2 - c2 * b1) / det;
  const y = (a1 * c2 - a2 * c1) / det;
  return (
    `**System of Linear Equations Solved (Cramer's / Elimination):**\n` +
    `- Determinant \`D = ${formatNum(det)}\`\n` +
    `- Solution: **\`x = ${formatNum(x)}\`** and **\`y = ${formatNum(y)}\`**`
  );
}

function trySolveQuadraticOrLinear(text) {
  // Look for single-variable equation "LHS = RHS" in x
  const eqMatch = text
    .replace(/²/g, '^2')
    .match(/([0-9xX^+\-.*()\s/]{1,50})\s*=\s*([0-9xX^+\-.*()\s/]{1,40})/);
  if (!eqMatch || !/[x]/i.test(eqMatch[0]) || /[y]/i.test(eqMatch[0])) return null;

  const lhsTerms = parsePolynomialTerms(eqMatch[1]);
  const rhsTerms = parsePolynomialTerms(eqMatch[2]);
  if (!lhsTerms || !rhsTerms) return null;

  const coeffs = { 2: 0, 1: 0, 0: 0 };
  for (const t of lhsTerms) {
    if (t.power < 0 || t.power > 2) return null;
    coeffs[t.power] += t.coeff;
  }
  for (const t of rhsTerms) {
    if (t.power < 0 || t.power > 2) return null;
    coeffs[t.power] -= t.coeff;
  }

  const a = coeffs[2];
  const b = coeffs[1];
  const c = coeffs[0];

  if (Math.abs(a) > 1e-9) {
    const disc = b * b - 4 * a * c;
    const header = `**Quadratic Equation Solution (\`${formatNum(a)}x² ${b >= 0 ? '+' : '-'} ${formatNum(Math.abs(b))}x ${c >= 0 ? '+' : '-'} ${formatNum(Math.abs(c))} = 0\`):**`;
    if (disc > 1e-9) {
      const r1 = (-b + Math.sqrt(disc)) / (2 * a);
      const r2 = (-b - Math.sqrt(disc)) / (2 * a);
      return `${header}\n- Discriminant: \`D = b² - 4ac = ${formatNum(disc)}\`\n- Roots: \`x = (-b ± √D) / (2a)\` → **\`x = ${formatNum(r1)}\`** and **\`x = ${formatNum(r2)}\`**`;
    }
    if (Math.abs(disc) <= 1e-9) {
      const r = -b / (2 * a);
      return `${header}\n- Discriminant: \`D = 0\` (equal real roots)\n- Root: **\`x = ${formatNum(r)}\`**`;
    }
    const real = -b / (2 * a);
    const imag = Math.sqrt(-disc) / (2 * a);
    return `${header}\n- Discriminant: \`D = ${formatNum(disc)}\` (< 0, complex conjugate roots)\n- Roots: **\`x = ${formatNum(real)} ± ${formatNum(Math.abs(imag))}i\`**`;
  }

  if (Math.abs(b) > 1e-9) {
    const x = -c / b;
    return (
      `**Linear Equation Solution:**\n` +
      `- Simplified: \`${formatNum(b)}x ${c >= 0 ? '+' : '-'} ${formatNum(Math.abs(c))} = 0\`\n` +
      `- Solution: **\`x = ${formatNum(x)}\`**`
    );
  }
  return null;
}

export function trySolveMath(message) {
  if (typeof message !== 'string' || message.length > 300) return null;
  const text = message.trim();
  if (!text) return null;

  // 1. Calculus (derivatives / integrals)
  const calc = trySolveCalculus(text);
  if (calc) return calc;

  // 2. Simultaneous equations in x, y
  const sim = trySolveSimultaneous(text);
  if (sim) return sim;

  // 3. Quadratic or Linear equation in x
  const eq = trySolveQuadraticOrLinear(text);
  if (eq) return eq;

  // 4. Percentage query like "what is 15% of 240" or "20 percent of 500"
  const pct = text.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)\s+of\s+(\d+(?:\.\d+)?)/i);
  if (pct) {
    const p = Number(pct[1]);
    const base = Number(pct[2]);
    return `**Percentage Calculation:**\n\`${p}% of ${base}\` = **${formatNum((p / 100) * base)}**`;
  }

  // 5. Trig shorthand like "sin 30", "cos 45 deg", "tan 60", "sqrt 144", "log 100"
  const funcNormalized = text.replace(/\b(sin|cos|tan|sqrt|abs|log|ln)\s+(\d+(?:\.\d+)?)\b/gi, '$1($2)');

  // 6. Pure arithmetic / scientific calculation
  const cleaned = funcNormalized
    .replace(/\b(?:what\s+is|calculate|compute|solve|evaluate|find|value\s+of|deg|degrees?)\b|\?|=/gi, '')
    .trim();

  if (
    cleaned.length >= 2 &&
    cleaned.length <= 80 &&
    /[0-9]/.test(cleaned) &&
    (/[+\-*/^!]/.test(cleaned) || /\b(sin|cos|tan|sqrt|abs|log|ln)\(/i.test(cleaned)) &&
    /^[0-9+\-*/().^!\s,a-zA-Z]+$/.test(cleaned)
  ) {
    try {
      const result = safeArithmetic(cleaned);
      if (Number.isFinite(result)) {
        return `**Calculation Result:**\n\`${cleaned}\` = **${formatNum(result)}**`;
      }
    } catch {
      return null;
    }
  }

  return null;
}
