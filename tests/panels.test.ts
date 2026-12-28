import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { tabForKey } from '../src/panels';

test('web tab navigation wraps, supports Home and End, and leaves Tab and Escape to the browser', () => {
  assert.equal(tabForKey('Today', 'ArrowRight'), 'Inventory');
  assert.equal(tabForKey('Today', 'ArrowLeft'), 'Cook');
  assert.equal(tabForKey('Cook', 'ArrowRight'), 'Today');
  assert.equal(tabForKey('Inventory', 'Home'), 'Today');
  assert.equal(tabForKey('Inventory', 'End'), 'Cook');
  assert.equal(tabForKey('Inventory', ' '), 'Inventory');
  assert.equal(tabForKey('Inventory', 'Tab'), undefined);
  assert.equal(tabForKey('Inventory', 'Escape'), undefined);
});
