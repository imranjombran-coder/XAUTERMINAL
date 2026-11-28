export interface SafeFetchOptions {
  retries?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
  onRetry?: (attempt: number, maxRetries: number, reason: string) => void;
}

const TRANSIENT_STATUSES = new Set([502, 503, 504]);

function isHtmlStartupPayload(contentType: string, bodyText: string): boolean {
  const trimmed = bodyText.trimStart().toLowerCase();
  return (
    contentType.toLowerCase().includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<')
  );
}

/**
 * Safely fetches and parses JSON API responses with hard request timeout and transient retries.
 * Prevents raw browser `JSON.parse` crashes and indefinite socket hangs during 24/5 operation.
 */
export async function safeFetchJson<T = any>(
  url: string,
  init?: RequestInit,
  options: SafeFetchOptions = {}
): Promise<T> {
  const maxRetries = options.retries ?? 3;
  const baseDelayMs = options.retryDelayMs ?? 1500;
  const timeoutMs = options.timeoutMs ?? 18000;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        ...init,
        signal: init?.signal ?? controller.signal,
      });
      const contentType = response.headers.get('content-type') || '';
      const rawText = await response.text();

      const looksLikeHtml = isHtmlStartupPayload(contentType, rawText);
      const isTransientHttp = TRANSIENT_STATUSES.has(response.status);

      if (looksLikeHtml || isTransientHttp) {
        const isBootPage = /starting server|loading/i.test(rawText);
        const reason = isBootPage
          ? 'Server backend sedang memulai ulang (Starting Server)'
          : `Server belum merespons JSON (HTTP ${response.status})`;

        if (attempt < maxRetries) {
          options.onRetry?.(attempt + 1, maxRetries, reason);
          await new Promise((r) => setTimeout(r, baseDelayMs * (attempt + 1)));
          continue;
        }

        throw new Error(
          `${reason}. Tunggu beberapa detik hingga server siap lalu coba kembali.`
        );
      }

      if (!rawText.trim()) {
        if (!response.ok) {
          throw new Error(`Server merespons kosong dengan status HTTP ${response.status}.`);
        }
        throw new Error('Server mengembalikan respons kosong (non-JSON).');
      }

      let parsed: any;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        const snippet = rawText.trim().slice(0, 80).replace(/\s+/g, ' ');
        if (attempt < maxRetries) {
          options.onRetry?.(attempt + 1, maxRetries, 'Format respons server belum valid JSON');
          await new Promise((r) => setTimeout(r, baseDelayMs * (attempt + 1)));
          continue;
        }
        throw new Error(
          `Respons server bukan JSON yang valid (HTTP ${response.status}): "${snippet}..."`
        );
      }

      if (!response.ok) {
        throw new Error(parsed?.message || `Server response status: ${response.status}`);
      }

      return parsed as T;
    } catch (err: any) {
      const isAbortTimeout = err?.name === 'AbortError' || err?.name === 'TimeoutError';
      lastError = isAbortTimeout
        ? new Error(`Permintaan ke ${url} melebihi batas waktu (${Math.round(timeoutMs / 1000)}s).`)
        : err instanceof Error
          ? err
          : new Error(String(err || 'Network error'));

      // Retry on transient network errors or request timeout
      const isNetworkFailure =
        isAbortTimeout ||
        err instanceof TypeError ||
        /network|failed to fetch|load failed|connection|timeout/i.test(lastError.message);

      if (isNetworkFailure && attempt < maxRetries) {
        options.onRetry?.(
          attempt + 1,
          maxRetries,
          isAbortTimeout ? 'Timeout koneksi server, mencoba ulang' : 'Koneksi ke server terputus sementara'
        );
        await new Promise((r) => setTimeout(r, baseDelayMs * (attempt + 1)));
        continue;
      }

      throw lastError;
    } finally {
      window.clearTimeout(timer);
    }
  }

  throw lastError || new Error('Gagal menghubungi server backend.');
}
