import { telHref, whatsappHref } from '../src/phone';

test('call links keep digits and a leading plus', () => {
  expect(telHref(' 010-1234 5678 ')).toBe('tel:01012345678');
  expect(telHref('+20 10 1234 5678')).toBe('tel:+201012345678');
  expect(telHref('—')).toBe('');
});

test('whatsapp links use international numbers', () => {
  expect(whatsappHref('01012345678')).toBe('https://wa.me/201012345678');
  expect(whatsappHref('+966 50 123 4567')).toBe('https://wa.me/966501234567');
  expect(whatsappHref('00966501234567')).toBe('https://wa.me/966501234567');
  expect(whatsappHref('0223456789')).toBe('');
  expect(whatsappHref('')).toBe('');
});
