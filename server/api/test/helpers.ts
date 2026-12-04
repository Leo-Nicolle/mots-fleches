import express from 'express';
import cors from 'cors';
import request from 'supertest';
import authRouter from '../src/routes/auth';
import secureRouter from '../src/routes/secure';
import gridRouter from '../src/routes/grid';
import groupsRouter from '../src/routes/groups';
import groupResourcesRouter from '../src/routes/group-resources';
import collabRouter from '../src/routes/collab';
import helmet from '../src/config/helmet';
import passport from '../src/config/passport';
import { hashPassword } from '../src/services/auth';
import prisma from '../src/prisma';

export function buildApp() {
  const app = express();
  app.use(express.json());
  passport(app);
  app.use('/api/auth', authRouter);
  app.use('/api', secureRouter);
  app.use('/api/', gridRouter);
  app.use('/api/', groupsRouter);
  app.use('/api/', groupResourcesRouter);
  app.use('/api/', collabRouter);
  return app;
}

// Mirrors src/index.ts's root route, used by rate-limit tests as a cheap
// endpoint (no DB hit) to probe the limiter without depending on auth state.
function mountRootRoute(app: express.Express) {
  app.get('/', (req, res) => {
    res.send('Welcome to the Crosswords API!');
  });
}

// Mirrors src/index.ts's middleware wiring (trust proxy, cors, helmet +
// rate-limit, passport) rather than the bare buildApp() above, so tests
// against it exercise the real production security stack. Keep this in the
// same order as index.ts - if that file's wiring changes, update here too.
export function buildFullApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cors());
  helmet(app);
  passport(app);
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api', secureRouter);
  app.use('/api/', gridRouter);
  app.use('/api/', groupsRouter);
  app.use('/api/', groupResourcesRouter);
  app.use('/api/', collabRouter);
  mountRootRoute(app);
  return app;
}

export async function createUser(email: string, password = 'password123') {
  await prisma.users.create({
    data: { email, password: await hashPassword(password), tier_id: 1 },
  });
}

export async function login(
  app: express.Express,
  email: string,
  password = 'password123'
): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return res.body.accessToken;
}
