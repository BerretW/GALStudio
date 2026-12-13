const TYPES = ['lowercase', 'uppercase', 'digit', 'symbol'];
const PATTERNS = {
  lowercase: /\p{Ll}/u,
  uppercase: /\p{Lu}/u,
  digit: /\p{Nd}/u,
  symbol: /[^\p{L}\p{N}\s]/u,
};

function integerSetting(value, name, fallback, min, max) {
  if (value === undefined || value === '') return fallback;
  if (!/^\d+$/.test(value)) throw new Error(`${name} must be an integer.`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be between ${min} and ${max}.`);
  }
  return parsed;
}

export function readPasswordPolicy(env) {
  const minLength = integerSetting(env.PASSWORD_MIN_LENGTH, 'PASSWORD_MIN_LENGTH', 12, 1, 1024);
  const minTypes = integerSetting(env.PASSWORD_MIN_TYPES, 'PASSWORD_MIN_TYPES', 0, 0, TYPES.length);
  const requiredTypes = env.PASSWORD_REQUIRED_TYPES
    ? env.PASSWORD_REQUIRED_TYPES.split(',').map((type) => type.trim())
    : [];
  if (requiredTypes.some((type) => !TYPES.includes(type)) || new Set(requiredTypes).size !== requiredTypes.length) {
    throw new Error(`PASSWORD_REQUIRED_TYPES must contain unique values from: ${TYPES.join(', ')}.`);
  }
  return { minLength, minTypes, requiredTypes };
}

export function passwordMeetsPolicy(password, policy) {
  if (typeof password !== 'string' || password.length > 1024 || Array.from(password).length < policy.minLength) {
    return false;
  }
  const present = TYPES.filter((type) => PATTERNS[type].test(password));
  return present.length >= policy.minTypes && policy.requiredTypes.every((type) => present.includes(type));
}
