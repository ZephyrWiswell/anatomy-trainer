import { describe, expect, it } from 'vitest';
import { challengeFromHash, challengeHash, cleanName, parseChallenge, ranked, type Challenge, type Score } from './challenges.ts';
import { demoChallenges } from './demo.ts';

const good = { owner: 'u', kind: 'daily', itemIds: ['a', 'b'], mode: 'lenient', seconds: 0 };
const score = (uid: string, right: number, at: number): Score => ({ uid, name: uid, right, total: 10, at });

describe('parseChallenge', () => {
  it('accepts a real one and drops anything extra', () => {
    expect(parseChallenge({ ...good, extra: 1 })).toEqual(good);
  });
  it('refuses anything malformed', () => {
    for (const bad of [{ kind: 'other' }, { itemIds: [] }, { itemIds: 'a' }, { itemIds: [1] }, { itemIds: ['a', 'a'] }, { itemIds: Array.from({ length: 51 }, (_, i) => `${i}`) }, { mode: 'x' }, { seconds: -1 }, { seconds: '5' }, { owner: null }]) {
      expect(parseChallenge({ ...good, ...bad })).toBeNull();
    }
  });
});

it('ranks by score, then by who posted first, with shared places', () => {
  const places = ranked([score('late', 8, 3), score('low', 5, 1), score('early', 8, 2), score('top', 9, 4)]).map((s) => [s.uid, s.place]);
  expect(places).toEqual([['top', 1], ['early', 2], ['late', 2], ['low', 4]]);
});

it('tidies nicknames', () => {
  expect(cleanName('  Bone   wizard ')).toBe('Bone wizard');
  expect(cleanName('x'.repeat(30))).toHaveLength(20);
  expect(cleanName('   ')).toBe('');
});

it('reads only well-formed links', () => {
  const id = 'aB3'.repeat(6) + 'zz';
  expect(challengeFromHash(challengeHash(id))).toBe(id);
  for (const bad of ['', '#privacy', '#challenge-short', `#challenge-${id}x`, `#challenge-${id.slice(1)}/`]) expect(challengeFromHash(bad)).toBeNull();
});

describe('challenge store', () => {
  const challenge: Challenge = { kind: 'daily', itemIds: ['a', 'b'], mode: 'lenient', seconds: 0 };
  it('keeps one score per person and lists it for each of them', async () => {
    const store = demoChallenges();
    const id = await store.create('maker', challenge, 'M', 1);
    await store.post('friend', id, 'F', 2, 2);
    await expect(store.post('friend', id, 'F', 2, 2)).rejects.toThrow();
    expect((await store.read(id))!.scores.map((s) => s.uid)).toEqual(['maker', 'friend']);
    expect((await store.mine('maker'))[0]).toMatchObject({ id, made: true });
    expect((await store.mine('friend'))[0]).toMatchObject({ id, made: false });
    await expect(store.removeScore('friend', id, 'maker')).rejects.toThrow();
    await expect(store.remove('friend', id)).rejects.toThrow();
    await store.remove('maker', id);
    expect(await store.read(id)).toBeNull();
  });
});
