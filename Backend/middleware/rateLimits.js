import rateLimit from 'express-rate-limit';

export function perMinute(limit) {
  return rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: 'Too many requests. Please try again shortly.' },
  });
}
