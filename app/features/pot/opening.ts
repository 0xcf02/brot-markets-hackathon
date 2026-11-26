/**
 * Purpose: the opening a pot's link names (`/p/<pot>?opening=<n>`, Sprint 51: a closed pot's page, for a question asked again
 *          at the same address): a positive whole number of at most nine digits, else nothing. Plain, so the route's server
 *          file and the page's client file both use it.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
export const openingOf = (value: string | string[] | undefined): number | undefined => {
  const text = Array.isArray(value) ? value[0] : value;
  return text !== undefined && /^[1-9]\d{0,8}$/.test(text) ? Number(text) : undefined;
};
