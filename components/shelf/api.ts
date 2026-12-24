export class ShelfApiError extends Error {
  constructor(
    public code: string,
    public status: number,
    public items?: unknown,
    message?: string,
  ) {
    super(message || code);
  }
}
export async function shelfApi<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new ShelfApiError(
      body.code || 'requestFailed',
      response.status,
      body.items,
      body.message,
    );
  return body as T;
}

/**
 * A request that carries the account's current password. A wrong one is reported on its field:
 * the general wording for this answer is about signing in.
 */
export async function currentPasswordApi<T>(url: string, method: string, body: object): Promise<T> {
  try {
    return await shelfApi<T>(url, { method, body: JSON.stringify(body) });
  } catch (cause) {
    if (cause instanceof ShelfApiError && cause.message === 'Invalid credentials.')
      cause.items = { current_password: ['is invalid'] };
    throw cause;
  }
}
