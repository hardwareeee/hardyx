import { generateToken } from '../src/utils/token';

test('generateToken', () => {
  expect(generateToken()).toHaveLength(36);
});
