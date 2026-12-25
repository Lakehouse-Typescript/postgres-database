import assert from 'node:assert/strict';
import { Reader, Writer } from '../src/client/messages.ts';

const bytes = new Writer().query('SELECT 1').sync().take();
assert.deepEqual([...bytes.slice(0, 5)], [81, 0, 0, 0, 13]);
const reader = new Reader(bytes);
assert.equal(reader.next(), true);
assert.equal(reader.kind, 'Q');
assert.equal(reader.string(), 'SELECT 1');
assert.equal(reader.next(), true);
assert.equal(reader.kind, 'S');
assert.equal(reader.next(), false);
