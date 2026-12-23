const RETRY_DELAYS = [500, 1000, 2000, 4000, 6000];

function shouldRetryStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchWithRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  attempts = 0,
): Promise<Response> {
  let attempt = 0;
  let lastError: unknown;

  while (attempts === 0 || attempt < attempts) {
    try {
      const response = await fetch(input, init);

      if (!shouldRetryStatus(response.status)) {
        return response;
      }

      if (attempts > 0 && attempt + 1 >= attempts) {
        return response;
      }
    } catch (error) {
      lastError = error;

      if (attempts > 0 && attempt + 1 >= attempts) {
        throw error;
      }
    }

    await wait(RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)]);
    attempt++;
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("تعذر الاتصال بالخادم.");
}
