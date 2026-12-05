// expect: no-restricted-syntax
const Modal = (_: { visible: boolean; transparent?: boolean }) => null;

// Full-screen: behind the status bar. Only components/sheet.tsx writes it.
export const Full = () => <Modal visible />;
// A card over the dimmed screen: allowed anywhere.
export const Card = () => <Modal visible transparent />;
