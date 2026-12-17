// Shared SSR prefetch timeout budgets so a slow upstream RPC never stalls
// initial HTML delivery indefinitely. Anything that misses the budget falls
// back to client-side loading cleanly.

export const SSR_AUTH_BUDGET_MS = 1200;
export const SSR_INITIAL_BUDGET_MS = 2500;
export const SSR_SECONDARY_BUDGET_MS = 1200;

export async function raceWithBudget<T>(
  work: Promise<T>,
  budgetMs: number
): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), budgetMs);
      })
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
