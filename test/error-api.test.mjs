import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseError, isDatabaseError } from 'postgres-database';

test('DatabaseError matches by class and code', () => {
  const error = new DatabaseError({ C: '23505', M: 'Duplicate key', S: 'ERROR' });
  assert.equal(isDatabaseError(error, 'other'), false);
  assert.equal(isDatabaseError(error, 'other', '23505'), true);
  assert.ok(isDatabaseError(error, '23505'));
  assert.ok(isDatabaseError(error));
  assert.equal(isDatabaseError({ code: '23505' }), false);
  assert.equal(isDatabaseError(null), false);
});
