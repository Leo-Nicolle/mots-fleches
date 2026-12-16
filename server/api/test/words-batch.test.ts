import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { buildApp, createUser, login } from './helpers';

const app = buildApp();

let token = '';
let otherToken = '';

for (const [route, singleRoute] of [
  ['/api/words', '/api/word'],
  ['/api/banned-words', '/api/banned-word'],
] as const) {
  describe(`POST ${route} (batch)`, () => {
    const slug = route.replace('/api/', '');
    beforeAll(async () => {
      await createUser(`${slug}@batch.test`);
      await createUser(`${slug}-other@batch.test`);
      token = await login(app, `${slug}@batch.test`);
      otherToken = await login(app, `${slug}-other@batch.test`);
    });

    it('inserts words, trimming and skipping blanks, duplicates and already-stored words', async () => {
      await request(app)
        .post(singleRoute)
        .set('Authorization', `Bearer ${token}`)
        .send({ word: 'ALPHA' });

      const res = await request(app)
        .post(route)
        .set('Authorization', `Bearer ${token}`)
        .send({ words: ['ALPHA', ' BETA ', 'BETA', '', 'GAMMA'] });
      expect(res.status).toBe(200);
      expect(res.body).toEqual(['ALPHA', 'BETA', 'GAMMA']);

      const list = await request(app).get(route).set('Authorization', `Bearer ${token}`);
      expect([...list.body].sort()).toEqual(['ALPHA', 'BETA', 'GAMMA']);
    });

    it("doesn't leak words to other users", async () => {
      const list = await request(app).get(route).set('Authorization', `Bearer ${otherToken}`);
      expect(list.body).toEqual([]);
    });

    it('rejects a non-array body, non-string words and batches over 1000 words', async () => {
      for (const body of [{ words: 'ALPHA' }, { words: ['A', 3] }, {}]) {
        const res = await request(app).post(route).set('Authorization', `Bearer ${token}`).send(body);
        expect(res.status).toBe(400);
      }
      const tooMany = Array.from({ length: 1001 }, (_, i) => `W${i}`);
      const res = await request(app)
        .post(route)
        .set('Authorization', `Bearer ${token}`)
        .send({ words: tooMany });
      expect(res.status).toBe(400);
    });

    it('requires authentication', async () => {
      const res = await request(app).post(route).send({ words: ['ALPHA'] });
      expect(res.status).toBe(401);
    });
  });
}
