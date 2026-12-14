/** Fetch API cùng origin với cookie phiên (httpOnly). */

export async function apiFetch(input: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers || {});
  // Không ép Content-Type khi body là FormData (browser tự set boundary)
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, {
    ...options,
    credentials: 'include',
    headers,
  });
}
