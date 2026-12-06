// expect: no-restricted-syntax
// A route with no ErrorBoundary: its crash would reach the layout above it.
export default function Route() {
  return null;
}
