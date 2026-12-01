export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const COMMON_COMPROMISED_PASSWORDS = new Set([
  'password',
  'password1',
  'password12',
  'password123',
  'password1234',
  'passw0rd',
  'p@ssword',
  'p@ssw0rd',
  '12345678',
  '123456789',
  '1234567890',
  '01234567',
  '012345678',
  '87654321',
  '987654321',
  '00000000',
  '11111111',
  '22222222',
  '33333333',
  '44444444',
  '55555555',
  '66666666',
  '77777777',
  '88888888',
  '99999999',
  'aaaaaaaa',
  'qwertyui',
  'qwertyuiop',
  'qwerty12',
  'qwerty123',
  'qwerty1234',
  'qwerty12345',
  '1q2w3e4r',
  '1q2w3e4r5t',
  '1qaz2wsx',
  '1qazxsw2',
  'zaq12wsx',
  'qazwsxedc',
  'asdfghjk',
  'asdfghjkl',
  'zxcvbnmk',
  '1234qwer',
  'abcd1234',
  'abc12345',
  'admin123',
  'admin1234',
  'administrator',
  'letmein1',
  'letmein123',
  'welcome1',
  'welcome123',
  'iloveyou',
  'iloveyou1',
  'sunshine',
  'princess',
  'football',
  'baseball',
  'basketball',
  'monkey12',
  'monkey123',
  'dragon12',
  'dragon123',
  'master12',
  'trustno1',
  'superman',
  'batman12',
  'starwars',
  'shadow12',
  'michael1',
  'jennifer',
  'charlie1',
  'ashley12',
  'bailey12',
  'computer',
  'internet',
  'whatever',
  'freedom1',
  'secret12',
  'changeme',
  'default1',
  'anonymous',
  'parol123',
  'parol1234',
  'qwerty789',
  '123123123',
  '11223344',
  '12121212',
  'musey123',
  'musey2026',
  'test1234',
  'testing1',
]);

const SEQUENTIAL_RUNS = [
  '01234567890',
  '09876543210',
  'abcdefghijklmnopqrstuvwxyz',
  'zyxwvutsrqponmlkjihgfedcba',
  'qwertyuiopasdfghjklzxcvbnm',
  'mnbvcxzlkjhgfdsapoiuytrewq',
];

export interface PasswordContext {
  email?: string;
  username?: string;
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Not set' | 'Too weak' | 'Fair' | 'Good' | 'Strong';
  valid: boolean;
  error: string | null;
  tip: string;
}

function getCompromisedReason(
  password: string,
  context?: PasswordContext,
): string | null {
  const trimmed = password.trim();
  if (!trimmed) {
    return 'Password cannot be only spaces.';
  }

  const lower = trimmed.toLowerCase();
  const strippedTrailingPunct = lower.replace(/[!?.]+$/, '');

  if (
    COMMON_COMPROMISED_PASSWORDS.has(lower) ||
    COMMON_COMPROMISED_PASSWORDS.has(strippedTrailingPunct)
  ) {
    return 'This password is too common and appears in known breaches. Try a memorable multi-word phrase.';
  }

  if (/^(.)\1+$/u.test(trimmed)) {
    return 'Avoid repeating a single character.';
  }

  if (lower.length >= PASSWORD_MIN_LENGTH) {
    for (const run of SEQUENTIAL_RUNS) {
      if (run.includes(lower)) {
        return 'Avoid predictable keyboard or sequential patterns.';
      }
    }
  }

  const usernameLower = context?.username?.trim().toLowerCase();
  if (usernameLower && usernameLower.length >= 3 && lower === usernameLower) {
    return 'Password cannot be the same as your username.';
  }

  const emailLocal = context?.email?.trim().toLowerCase().split('@')[0];
  if (emailLocal && emailLocal.length >= 3 && lower === emailLocal) {
    return 'Password cannot match your email address.';
  }

  return null;
}

export function validatePasswordPolicy(
  password: string,
  context?: PasswordContext,
): { valid: true; error: null } | { valid: false; error: string } {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return {
      valid: false,
      error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
    };
  }

  if (password.length > PASSWORD_MAX_LENGTH) {
    return {
      valid: false,
      error: `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`,
    };
  }

  const compromisedReason = getCompromisedReason(password, context);
  if (compromisedReason) {
    return {
      valid: false,
      error: compromisedReason,
    };
  }

  return { valid: true, error: null };
}

export function evaluatePasswordStrength(
  password: string,
  context?: PasswordContext,
): PasswordStrengthResult {
  if (!password) {
    return {
      score: 0,
      label: 'Not set',
      valid: false,
      error: null,
      tip: 'Use at least 8 characters. Multi-word passphrases are both memorable and strong.',
    };
  }

  const policy = validatePasswordPolicy(password, context);
  if (!policy.valid) {
    return {
      score: 1,
      label: 'Too weak',
      valid: false,
      error: policy.error,
      tip: policy.error,
    };
  }

  const length = password.length;
  const wordCount = password.trim().split(/\s+/).filter(Boolean).length;
  const uniqueChars = new Set(password).size;

  let classes = 0;
  if (/\p{Ll}/u.test(password)) classes += 1;
  if (/\p{Lu}/u.test(password)) classes += 1;
  if (/\p{N}/u.test(password)) classes += 1;
  if (/[^\p{L}\p{N}\s]/u.test(password)) classes += 1;
  if (/\s/.test(password)) classes += 1;

  if (
    length >= 15 ||
    (length >= 12 && wordCount >= 3 && uniqueChars >= 8) ||
    (length >= 12 && classes >= 3 && uniqueChars >= 9)
  ) {
    return {
      score: 4,
      label: 'Strong',
      valid: true,
      error: null,
      tip: 'Great length and unpredictability.',
    };
  }

  if (
    length >= 11 ||
    (length >= 9 && wordCount >= 2 && uniqueChars >= 6) ||
    (classes >= 2 && uniqueChars >= 6)
  ) {
    return {
      score: 3,
      label: 'Good',
      valid: true,
      error: null,
      tip: 'Solid password. Adding another word or a few more characters makes it even stronger.',
    };
  }

  return {
    score: 2,
    label: 'Fair',
    valid: true,
    error: null,
    tip: 'Meets requirements. Longer passphrases (12+ chars) provide stronger protection.',
  };
}
