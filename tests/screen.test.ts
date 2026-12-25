/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { getScreenFill } from '../src/frontends/screen.ts';

await test('a page between the bars of a phone is made to cover the screen', () => {
  // An iPhone 15 Pro in Safari: 57 pixels of status bar above the page and 100 of toolbar below
  const fill = getScreenFill(393, 695, 852)!;
  for (const above of [44, 57, 59, 66]) {
    const top = above - fill.scroll;
    assert.ok(top <= 0, `the top of the page is under a status bar of ${above}`);
    assert.ok(top + fill.height >= 852, `and its foot is at the bottom of the screen`);
  }
  // No more is drawn out of sight than the status bars differ by
  assert.ok(fill.height - 852 <= 24);
  // The page can scroll as far as it is asked to
  assert.ok(fill.scroll <= fill.height - 695);
  // With the toolbar drawn in, there is less to cover and the answer holds
  assert.deepEqual(getScreenFill(393, 735, 852), fill);
});

await test('a page that has the screen is left as it is', () => {
  assert.equal(getScreenFill(393, 852, 852), undefined, 'kept on the home screen');
  assert.equal(getScreenFill(393, 830, 852), undefined, 'less hidden than any status bar');
  assert.equal(getScreenFill(852, 330, 393), undefined, 'on its side');
  assert.equal(getScreenFill(393, 400, 852), undefined, 'under a keyboard');
});
