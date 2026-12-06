// expect: no-restricted-syntax
// An ErrorBoundary that is not RouteError: neither reported nor the error state.
const Own = () => null;
export { Own as ErrorBoundary };
