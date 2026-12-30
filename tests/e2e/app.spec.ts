import { expect, test } from '@playwright/test';

const EMAIL = process.env.ALLOWED_EMAIL || 'athlete@local.dev';
const PASSWORD = process.env.LOCAL_AUTH_PASSWORD || 'triathlon-local-dev';

test.describe('Triathlon Training Log E2E', () => {
  test('enforces authentication when logged out', async ({ request, page }) => {
    const res = await request.get('/api/plan/overview');
    expect(res.status()).toBe(401);

    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('heading', { name: '個人三鐵訓練管理系統' })).toBeVisible();
  });

  test('full mobile/desktop user flow: login, load demo, check bike only, reload, dashboard, coach, logout', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.fill('#email', EMAIL);
    await page.fill('#password', PASSWORD);
    await page.getByRole('button', { name: '安全登入' }).click();
    await expect(page).toHaveURL(/\/$/);

    // Load synthetic demo plan if not loaded yet
    const loadDemoBtn = page.getByRole('button', { name: /載入公開示範課表/ });
    if (await loadDemoBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await loadDemoBtn.click();
      await expect(page.getByText('今日課表 Checklist')).toBeVisible({ timeout: 10000 });
    }

    // Check no horizontal overflow at current viewport (390px mobile or 1280px desktop)
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(hasOverflow).toBe(false);

    // Jump to brick day 2027-01-09 (bike + brick_run) with testDate
    await page.goto('/?date=2027-01-09&testDate=2027-01-09');
    await expect(page.getByText('測試日期模式')).toBeVisible();

    const bikeCard = page.getByTestId('session-card-2027-01-09-1');
    const brickCard = page.getByTestId('session-card-2027-01-09-2');
    await expect(bikeCard).toBeVisible();
    await expect(brickCard).toBeVisible();

    const bikeCheckbox = bikeCard.getByRole('checkbox');
    if ((await bikeCheckbox.getAttribute('aria-checked')) !== 'true') {
      await bikeCheckbox.click();
      await expect(bikeCheckbox).toHaveAttribute('aria-checked', 'true');
    }
    await expect(brickCard.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');

    // Reload and confirm state persists!
    await page.reload();
    await expect(page.getByTestId('session-card-2027-01-09-1').getByRole('checkbox')).toHaveAttribute(
      'aria-checked',
      'true'
    );
    await expect(page.getByTestId('session-card-2027-01-09-2').getByRole('checkbox')).toHaveAttribute(
      'aria-checked',
      'false'
    );

    // Visit Weekly Dashboard
    await page.goto('/week?testDate=2027-01-09');
    await expect(page.getByRole('heading', { name: '每週訓練量與完成度 Dashboard' })).toBeVisible();
    await expect(page.getByText('必修完成率')).toBeVisible();

    // Visit Coach page and run deterministic rule analysis
    await page.goto('/coach?date=2027-01-09');
    await page.getByRole('button', { name: /立即檢查/ }).click();
    await expect(page.getByText('規則回饋').first()).toBeVisible({ timeout: 10000 });

    // Visit Sync page & Settings page
    await page.goto('/sync');
    await expect(page.getByText('官方 COROS MCP OAuth 2.0')).toBeVisible();

    await page.goto('/settings');
    await expect(page.getByText('AI 分析同意與去識別化保護')).toBeVisible();

    // Logout
    await page.getByRole('button', { name: /登出/ }).first().click();
    await expect(page).toHaveURL(/\/login/);
  });
});
