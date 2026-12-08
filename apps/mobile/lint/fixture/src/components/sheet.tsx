// expect: nothing
const Modal = (_: { visible: boolean }) => null;

// The one file that may write a full-screen Modal.
export const Sheet = () => <Modal visible />;
