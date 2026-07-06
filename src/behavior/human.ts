import { Page } from 'playwright';

function gaussianRandom(mean: number, std: number): number {
  const u1 = Math.random();
  const u2 = Math.random();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return mean + z * std;
}

function randomDelay(mean: number, std: number): Promise<void> {
  const ms = Math.max(50, gaussianRandom(mean, std));
  return new Promise(r => setTimeout(r, ms));
}

export async function humanScroll(page: Page, direction: 'down' | 'up' = 'down'): Promise<void> {
  const distance = await page.evaluate('document.body.scrollHeight') as number;
  const viewportHeight = await page.evaluate('window.innerHeight') as number;
  const maxScroll = Math.max(0, distance - viewportHeight);
  const targetScroll = Math.min(maxScroll, Math.floor(Math.random() * maxScroll * 0.8) + maxScroll * 0.1);

  const steps = 8 + Math.floor(Math.random() * 12);
  const stepSize = targetScroll / steps;

  for (let i = 0; i < steps; i++) {
    const currentStep = direction === 'down' ? stepSize : -stepSize;
    const jitter = (Math.random() - 0.5) * stepSize * 0.3;
    const y = Math.round(currentStep + jitter);

    await page.evaluate(`window.scrollBy(0, ${y})`);
    await randomDelay(180, 80);
  }
}

export async function humanWaitAfterNavigation(): Promise<void> {
  await randomDelay(1200, 400);
}

export async function humanWaitBeforeScroll(): Promise<void> {
  await randomDelay(800, 300);
}

export async function humanWaitBetweenActions(): Promise<void> {
  await randomDelay(400, 200);
}
