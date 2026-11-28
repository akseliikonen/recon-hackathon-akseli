// Errors the engine facade can throw to pick the HTTP status of the response.

/** `{ error, details }` with an explicit status. */
export class ApiHttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiHttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** The endpoint's engine function is not wired yet (the controller wires it at merge). */
export class NotImplementedError extends ApiHttpError {
  constructor(endpoint: string) {
    super(501, "not_implemented", `${endpoint} is not wired to the engine yet`);
    this.name = "NotImplementedError";
  }
}
