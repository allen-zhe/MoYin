// 本地价格修改密码：PBKDF2 派生 + 安全问题找回。
// 只做本机防误改，不是账号体系；忘记密码可用安全问题重置。

const ITERATIONS = 120000;

function toBytes(text) {
  return new TextEncoder().encode(String(text));
}

function randomSalt() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function derive(password, salt) {
  const keyMaterial = await crypto.subtle.importKey('raw', toBytes(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: toBytes(salt), iterations: ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    256,
  );
  return Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function normalizeAnswer(answer) {
  return String(answer || '').trim().toLowerCase().replace(/\s+/g, '');
}

export async function makeCredential(password) {
  const salt = randomSalt();
  return { salt, hash: await derive(password, salt) };
}

export async function makeAnswer(answer) {
  const salt = randomSalt();
  return { salt, hash: await derive(normalizeAnswer(answer), salt) };
}

export async function verifyPassword(password, credential) {
  if (!credential?.salt || !credential?.hash) return false;
  return (await derive(password, credential.salt)) === credential.hash;
}

export async function verifyAnswer(answer, stored) {
  if (!stored?.salt || !stored?.hash) return false;
  return (await derive(normalizeAnswer(answer), stored.salt)) === stored.hash;
}

export const SECURITY_QUESTIONS = [
  '第一台打印机的型号是什么？',
  '店铺开业年份是哪一年？',
  '最常联系的供货商是谁？',
  '老板的生日是几月几日？',
  '店里 Wi-Fi 的名称是什么？',
];

export function securityState(settings) {
  const sec = settings?.security || {};
  return {
    enabled: !!sec.enabled,
    hasPassword: !!(sec.credential?.hash),
    questions: sec.questions || [],
    onboardingDone: !!sec.onboardingDone,
  };
}
