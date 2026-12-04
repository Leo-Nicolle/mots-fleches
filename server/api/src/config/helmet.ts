import helmet from 'helmet';
import { type Express, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import config from '../services/env';

// A signed-in user's traffic (grid autosave, word edits, login sync) easily
// exceeds the public budget, and it's already identified - only anonymous
// requests (login, join, public routes) need to be throttled per IP.
// jwt.verify is synchronous and doesn't hit the DB, so it's cheap enough to
// run on every request.
function hasValidAccessToken(req: Request): boolean {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return false;
  try {
    jwt.verify(token, config.auth.jwtSecret);
    return true;
  } catch {
    return false;
  }
}

export default function protect(app: Express) {
  // Security: HTTP headers
  app.use(helmet());

  // Security: Rate limiting
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // Limit each IP to 100 requests per windowMs
    // Admin routes are already auth-gated and are called in bursts by the
    // dashboard (several endpoints per page load), so they shouldn't share
    // the public traffic budget.
    skip: (req) => req.path.startsWith('/api/admin') || hasValidAccessToken(req),
  });
  app.use(limiter);
}
