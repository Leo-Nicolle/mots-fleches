import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { buildFullApp, createUser, login } from './helpers';

// Regression test for the "429 after restart" bug: without `app.set('trust
// proxy', 1)`, Express's req.ip (what express-rate-limit keys requests by)
// resolved to the same address for every request behind nginx, so every
// visitor shared one 100-req/15min bucket - trivially exhausted, especially
// right after a restart when many clients reconnect/re-auth at once.
//
// buildFullApp() (test/helpers.ts) wires the app exactly like src/index.ts
// (trust proxy -> cors -> helmet+rate-limit -> passport), so this exercises
// the real, deployed middleware stack rather than a re-implementation of it.
// Against the pre-fix wiring (no `trust proxy`), the per-IP isolation test
// below would fail: all the distinct X-Forwarded-For requests would land in
// one shared bucket and start 429ing well before N=150.
const PASSWORD = 'password123';

function withIp(req: request.Test, ip: string) {
  return req.set('X-Forwarded-For', ip);
}

describe('rate limiting (full app stack)', () => {
  it('register, login and change-password succeed through the full middleware stack', async () => {
    const app = buildFullApp();
    const email = 'ratelimit-flow@auth.test';

    const join = await withIp(request(app).post('/api/auth/join'), '10.0.0.1').send({
      email,
      password: PASSWORD,
    });
    expect(join.status).toBe(201);
    // helmet() is mounted - its default headers should be present.
    expect(join.headers['x-content-type-options']).toBe('nosniff');
    // cors() runs before the limiter/helmet, so even a normal response
    // carries the CORS header.
    expect(join.headers['access-control-allow-origin']).toBe('*');

    const login = await withIp(request(app).post('/api/auth/login'), '10.0.0.1').send({
      email,
      password: PASSWORD,
    });
    expect(login.status).toBe(200);
    const token = login.body.accessToken;

    const change = await withIp(
      request(app).post('/api/auth/change-password'),
      '10.0.0.1'
    )
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: PASSWORD, newPassword: 'newpass456' });
    expect(change.status).toBe(200);

    const reLogin = await withIp(request(app).post('/api/auth/login'), '10.0.0.1').send({
      email,
      password: 'newpass456',
    });
    expect(reLogin.status).toBe(200);
  });

  it('keeps each simulated client IP on its own rate-limit budget', async () => {
    const app = buildFullApp();

    // Positive control: a single IP pushed past the 100/15min cap must 429 -
    // proves the limiter is actually active, not just never exercised.
    let sawLimited = false;
    for (let i = 0; i < 101; i++) {
      const res = await withIp(request(app).get('/'), '10.0.1.1');
      if (res.status === 429) {
        sawLimited = true;
        break;
      }
    }
    expect(sawLimited).toBe(true);

    // Distinct IPs must NOT share that budget: three different simulated
    // clients each sending 50 requests (150 total, well over the 100 cap
    // shared across the whole run) should each stay comfortably under their
    // own limit and never see a 429.
    const ips = ['10.0.2.1', '10.0.2.2', '10.0.2.3'];
    for (const ip of ips) {
      for (let i = 0; i < 50; i++) {
        const res = await withIp(request(app).get('/'), ip);
        expect(res.status).not.toBe(429);
      }
    }
  });

  it('simulates a restart: a fresh app instance resets the limiter while concurrent clients keep working', async () => {
    await createUser('restart@auth.test');

    // Exhaust one IP's budget on the "old" (pre-restart) process.
    const beforeRestart = buildFullApp();
    for (let i = 0; i < 100; i++) {
      await withIp(request(beforeRestart).get('/'), '10.0.3.1');
    }
    const exhausted = await withIp(request(beforeRestart).get('/'), '10.0.3.1');
    expect(exhausted.status).toBe(429);

    // A restart replaces the process (and its in-memory rate-limit store) -
    // model that as a brand new app instance. The same client IP, and a
    // burst of other distinct client IPs reconnecting at the same time (the
    // exact "many clients reconnect after a restart" shape of the reported
    // bug), must all be able to log in without 429ing each other.
    const afterRestart = buildFullApp();

    const reconnectIps = Array.from({ length: 20 }, (_, i) => `10.0.4.${i + 1}`);
    for (const ip of reconnectIps) {
      const login = await withIp(request(afterRestart).post('/api/auth/login'), ip).send({
        email: 'restart@auth.test',
        password: PASSWORD,
      });
      expect(login.status).toBe(200);
    }

    const previouslyExhausted = await withIp(
      request(afterRestart).get('/'),
      '10.0.3.1'
    );
    expect(previouslyExhausted.status).not.toBe(429);
  });

  it('does not rate-limit requests carrying a valid access token', async () => {
    // Regression for a user locked out after adding words: every word was a
    // request, and authenticated traffic shared the anonymous 100/15min budget.
    await createUser('authed@ratelimit.test');
    const app = buildFullApp();
    const token = await login(app, 'authed@ratelimit.test');

    for (let i = 0; i < 150; i++) {
      const res = await withIp(request(app).get('/api/words'), '10.0.5.1').set(
        'Authorization',
        `Bearer ${token}`
      );
      expect(res.status).toBe(200);
    }

    // An invalid token doesn't buy an exemption: the same IP is still
    // limited once it runs out of anonymous budget.
    let sawLimited = false;
    for (let i = 0; i < 101; i++) {
      const res = await withIp(request(app).get('/api/words'), '10.0.5.1').set(
        'Authorization',
        'Bearer not-a-real-token'
      );
      if (res.status === 429) {
        sawLimited = true;
        break;
      }
    }
    expect(sawLimited).toBe(true);
  });
});
