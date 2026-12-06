/** An expected failure with a sentence she can act on. The error handler turns it into JSON. */
export class ApiError extends Error {
  readonly status: 403 | 404 | 409 | 413 | 422;
  readonly code: string;
  readonly issues: string[] | undefined;
  /** A page of the app where she can put it right, such as `setup/courses/{courseId}/pack`. */
  readonly link: string | undefined;
  constructor(
    status: 403 | 404 | 409 | 413 | 422,
    code: string,
    message: string,
    issues?: string[],
    link?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.issues = issues;
    this.link = link;
  }
}
