import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BLOCK, MemoryFiles } from '../src/embed/memfiles.ts';

test('sparse writes handle short unaligned views and page boundaries', () => {
  const bytes = new Uint8Array(24);
  for (let offset = 0; offset < 8; offset++) {
    for (let length = 0; length <= 16; length++) {
      const files = new MemoryFiles();
      const fd = files.open('/data', 0o102, 0o600);
      const view = bytes.subarray(offset, offset + length).fill(0);
      files.track();
      assert.equal(files.write(fd, view, BLOCK - 3), length);
      assert.equal(files.size(fd), length ? BLOCK - 3 + length : 0);
      assert.ok(files.at('/data').blocks.every(block => block === null));
      if (!length) {
        assert.equal(files.changes.tree, false);
        continue;
      }
      view[length >> 1] = 128;
      assert.equal(files.write(fd, view, BLOCK - 3), length);
      const result = new Uint8Array(length);
      assert.equal(files.read(fd, result, BLOCK - 3), length);
      assert.deepEqual(result, view);
    }
  }
});
