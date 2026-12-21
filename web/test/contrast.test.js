import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_CONTRAST, contrastRatio, readableText } from '../src/contrast.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.005, `${actual} is not close to ${expected}`);

test('contrast ratio matches known WCAG values', () => {
  near(contrastRatio('#000000', '#FFFFFF'), 21);
  near(contrastRatio('#FFFFFF', '#FFFFFF'), 1);
  near(contrastRatio('#767676', '#FFFFFF'), 4.54);
  near(contrastRatio('#FF0000', '#FFFFFF'), 4.0);
  near(contrastRatio('#0000FF', '#FFFFFF'), 8.59);
});

test('contrast ratio ignores argument order and hex case', () => {
  assert.equal(contrastRatio('#f4a7b9', '#000000'), contrastRatio('#000000', '#F4A7B9'));
});

test('picks black on light colors and white on dark colors', () => {
  assert.equal(readableText('#FFFFFF').name, 'Black');
  assert.equal(readableText('#FDFD96').name, 'Black');
  assert.equal(readableText('#000000').name, 'White');
  assert.equal(readableText('#33483B').name, 'White');
});

test('picks black on pure red, where white falls short of the minimum', () => {
  const text = readableText('#FF0000');
  assert.equal(text.name, 'Black');
  assert.equal(text.color, '#000000');
  near(text.ratio, 5.25);
});

test('the chosen text meets the minimum and beats the alternative on every gray and a color grid', () => {
  const hex = (...rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  const colors = Array.from({ length: 256 }, (_, v) => hex(v, v, v));
  for (let r = 0; r < 256; r += 17) {
    for (let g = 0; g < 256; g += 17) {
      for (let b = 0; b < 256; b += 17) colors.push(hex(r, g, b));
    }
  }
  for (const color of colors) {
    const { ratio } = readableText(color);
    assert.ok(ratio >= MIN_CONTRAST, `${color}: ${ratio}`);
    assert.equal(ratio, Math.max(contrastRatio(color, '#FFFFFF'), contrastRatio(color, '#000000')));
  }
});
