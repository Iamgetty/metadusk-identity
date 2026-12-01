export class IdentityCliError extends Error {
  constructor(message, code = 'IDENTITY_CLI_ERROR', status = 0) {
    super(message);
    this.name = 'IdentityCliError';
    this.code = code;
    this.status = status;
  }
}
