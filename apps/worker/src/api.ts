/**
 * Calls the API's job routes (POST /api/v1/internal/jobs/:name) with the shared worker
 * token. The business logic lives in the API; the worker only decides *when* to run it.
 */
export interface JobClientOptions {
  /** API base without the /api/v1 part, e.g. http://api:4000 */
  apiUrl: string;
  token: string;
  timeoutMs?: number;
  retries?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export class JobClient {
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: JobClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Run one job. Retries network errors and 5xx answers (e.g. while the API restarts). */
  async run(job: string): Promise<unknown> {
    const url = `${this.opts.apiUrl.replace(/\/$/, "")}/api/v1/internal/jobs/${encodeURIComponent(job)}`;
    const retries = this.opts.retries ?? 3;
    let lastError: Error = new Error("not run");
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0) await this.sleep(2 ** attempt * 5_000); // 10 s, 20 s, 40 s
      try {
        const res = await this.fetchImpl(url, {
          method: "POST",
          headers: { "X-Worker-Token": this.opts.token, Accept: "application/json" },
          signal: AbortSignal.timeout(this.opts.timeoutMs ?? 120_000),
        });
        const text = await res.text();
        if (res.ok) return text ? JSON.parse(text) : null;
        lastError = new Error(`${job}: the API answered ${res.status} ${text.slice(0, 200)}`);
        if (res.status < 500) throw lastError; // wrong token or unknown job: retrying won't help
      } catch (e) {
        if (e === lastError) throw e;
        lastError = e instanceof Error ? e : new Error(String(e));
      }
    }
    throw lastError;
  }
}
