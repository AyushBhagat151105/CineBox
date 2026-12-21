import { expect, test } from 'bun:test';
import { byteRange } from '../src/media';

test('supports open, bounded and suffix requests for seeking', () => {
  expect(byteRange(null, 100)).toEqual([0, 99]);
  expect(byteRange('bytes=20-', 100)).toEqual([20, 99]);
  expect(byteRange('bytes=5-12', 100)).toEqual([5, 12]);
  expect(byteRange('bytes=-5', 100)).toEqual([95, 99]);
  for (const invalid of ['bytes=100-', 'bytes=4-2', 'bytes=-', 'bytes=2-3,5-7']) {
    expect(byteRange(invalid, 100)).toBeNull();
  }
});
