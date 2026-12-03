# Code style for the payments service

These are the conventions that we would like every contributor to follow when they write code for this repository. Please read them carefully before you open your first pull request.

## TypeScript
- Use strict mode. The `any` type is not allowed, except in test files.
- Prefer `type` aliases over `interface`, unless you are extending a third-party type.
- Every exported function must have an explicit return type.
- Money is always stored as an integer number of cents, never as a floating point number.

## Errors
- Throw `PaymentError` with one of the codes in `src/errors.ts`; do not throw plain strings.
- Log errors with `logger.error()` and include the `requestId`, but never log card numbers, CVV codes, or full email addresses.

## Tests
- Every bug fix should come with a regression test that fails without the fix.
- Integration tests must run against the sandbox API at https://sandbox.payments.example and must not hit production.

## Pull requests
- Keep pull requests under roughly 400 changed lines where possible, as smaller changes are much easier to review.
- At least one approval from the `@payments-core` team is required before merging.
