// A place's Commerce accounts (MESITA-7123): numbered from 1, at most one
// open. Every signature, credit line, purchase, ledger entry, gift and payment
// names its own (commerce_account_id, stamped by the database).
//
// A read of live money or of the live signature keeps to the open account:
// OPEN_ACCOUNT in the select, and OPEN_ACCOUNT_STATUS filtered on "open". The
// rows of an account that is not open are history.

/** The embed that joins a row to its Commerce account. */
export const OPEN_ACCOUNT = "commerce_accounts!inner(status)";
/** The column to filter on "open" beside OPEN_ACCOUNT. */
export const OPEN_ACCOUNT_STATUS = "commerce_accounts.status";
