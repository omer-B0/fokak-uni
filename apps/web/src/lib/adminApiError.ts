// The admin API's error type, in its own file to keep adminApiClient.ts and adminErrors.ts from
// importing each other. The client needs describeAdminError (so a refused write reports itself),
// and describeAdminError needs this class — a module-scope cycle, which the project's design notes §4 says not to
// create because correctness then depends on load order. One shared leaf file removes it.
export class AdminApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}
