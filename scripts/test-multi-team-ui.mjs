import { config } from 'dotenv';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { PrismaPg } from '@prisma/adapter-pg';
import { chromium } from 'playwright-core';

config({ path: '.env.local', quiet: true });
const url = new URL(process.env.PREVIEW_DATABASE_URL ?? '');
const ref = 'qepccducwytxchzstgsh';
if (!url.hostname.endsWith('.pooler.supabase.com') ||
  url.username !== `manzoor_preview_app.${ref}` ||
  url.pathname !== '/postgres' || url.searchParams.get('schema') !== 'manzoor_test') {
  throw new Error('اختبار الفرق يتطلب الدور المحدود ومخطط manzoor_test');
}

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString(), max: 1 }, { schema: 'manzoor_test' }) });
const tag = `ui-team-${randomUUID().slice(0, 8)}`;
const requestIds = [randomUUID(), randomUUID()];
const token = randomBytes(32).toString('hex');
const tokenHash = createHash('sha256').update(token).digest('hex');
let browser;
try {
  const owner = await db.user.findFirst({ where: { role: 'OWNER', active: true, mustChangePassword: false }, select: { id: true } });
  if (!owner) throw new Error('حساب مالك الاختبار غير متاح');
  await db.session.create({ data: { tokenHash, userId: owner.id, expiresAt: new Date(Date.now() + 10 * 60_000) } });
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true });
  const context = await browser.newContext({ locale: 'ar-EG', viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: 'manzoor-session', value: token, url: 'http://localhost:3000', httpOnly: true, sameSite: 'Lax' }]);
  const page = await context.newPage();
  for (const [index, requestId] of requestIds.entries()) {
    const name = `${tag}-${index + 1}`;
    const response = await page.goto('http://localhost:3000/teams', { waitUntil: 'domcontentloaded' });
    if (response?.status() !== 200) throw new Error(`صفحة الفرق أعادت ${response?.status()}`);
    const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'إنشاء الفريق' }) });
    await form.locator('input[name="name"]').fill(name);
    await form.locator('select[name="communicatorId"]').selectOption(owner.id);
    await form.locator('select[name="executorId"]').selectOption(owner.id);
    await form.locator('input[name="requestId"]').evaluate((field, id) => { field.value = id; }, requestId);
    await form.getByRole('button', { name: 'إنشاء الفريق' }).click();
    await form.getByRole('status').getByText('تم إنشاء الفريق').waitFor({ timeout: 20_000 });
    console.log(JSON.stringify({ created: index + 1, ownerInBothPositions: true }));
  }
  const created = await db.team.findMany({ where: { name: { startsWith: tag } }, select: { id: true, communicatorId: true, executorId: true } });
  if (created.length !== 2 || created.some(team => team.communicatorId !== owner.id || team.executorId !== owner.id))
    throw new Error('النتيجة المحفوظة لا تطابق فريقين للمالك في الوظيفتين');
  console.log(JSON.stringify({ multiTeamUi: true, teams: created.length }));
} finally {
  await browser?.close();
  try {
    const created = await db.team.findMany({ where: { name: { startsWith: tag } }, select: { id: true } });
    const ids = created.map(team => team.id);
    if (ids.length) await db.team.deleteMany({ where: { id: { in: ids } } });
  } finally {
    await db.mutationRequest.deleteMany({ where: { id: { in: requestIds } } });
    await db.session.deleteMany({ where: { tokenHash } });
    await db.$disconnect();
  }
}
