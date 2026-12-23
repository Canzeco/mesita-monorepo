import { ScanAgain } from "./CardScreen";

// /card with no code: a scan that was already read and then reloaded or
// reopened. It counts nothing.
export default function Page() {
  return <ScanAgain />;
}
