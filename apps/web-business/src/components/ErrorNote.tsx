import { LoadFailed } from "@/components/shell/Page";

// An inline failure notice: the shell's LoadFailed, inline, with the server's
// sentence as its line (MESITA-5943), so a failed write wears the same
// destructive card, glyph and alert role as a failed read. Single source so
// the former per-route copies can't drift apart.
export function ErrorNote({ message }: { message: string }) {
  return (
    <div className="mt-4">
      <LoadFailed inline title={message} />
    </div>
  );
}
