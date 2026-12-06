import { cn } from "./cn";
import { STICKY_COL_CELL, STICKY_COL_HEAD } from "./classes";
import { Table as UiTable, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

// The one table: scrolls inside its card on a phone; numbers right-aligned
// and tabular; `sticky` pins the identity column.

export function Table({ className, ...rest }: React.ComponentProps<"table">) {
  return <UiTable className={className} {...rest} />;
}

export function THead({ children }: { children: React.ReactNode }) {
  return <TableHeader>{children}</TableHeader>;
}

export const TBody = TableBody;

export const Tr = TableRow;

export function Th({
  numeric,
  sticky,
  className,
  ...rest
}: { numeric?: boolean; sticky?: boolean } & React.ComponentProps<"th">) {
  return <TableHead className={cn(numeric ? "text-right" : "text-left", sticky && STICKY_COL_HEAD, className)} {...rest} />;
}

export function Td({
  numeric,
  sticky,
  className,
  ...rest
}: { numeric?: boolean; sticky?: boolean } & React.ComponentProps<"td">) {
  return (
    <TableCell
      className={cn(numeric && "text-right tabular-nums", sticky && STICKY_COL_CELL, className)}
      {...rest}
    />
  );
}
