// expect: nothing
// Read by lint/check-top-band.mjs, which must refuse each screen below.
const Stack = Object.assign((_: { children?: unknown }) => null, {
  Screen: (_: { name: string; options?: unknown }) => null,
});

export default function Layout() {
  return (
    <Stack>
      {/* Hidden, and not in the list. */}
      <Stack.Screen name="skipped" options={{ headerShown: false }} />
      {/* Hidden and listed, but the file it names never reads the inset. */}
      <Stack.Screen name="unpadded" options={{ headerShown: false }} />
      {/* Hidden where the check cannot tell for whom. */}
      <Stack.Screen name="skipped" options={() => ({ headerShown: false })} />
    </Stack>
  );
}

const RouteError = () => null;
export { RouteError as ErrorBoundary };
