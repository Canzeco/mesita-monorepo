import { RotateCw } from "lucide-react";
import { Button } from "./button";
import { Card } from "./ui/card";

// A whole page that failed, inside the pane, under the page's own margins.
// The design system's EmptyState in its error form (MESITA-7627): a grey icon
// chip, a 20px semibold title, one muted line, and a tinted Try again.
export function PageErrorState({
  heading,
  message,
  onRetry,
}: {
  heading: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="px-4 pt-6 pb-10 sm:px-6 sm:pt-8 lg:px-8">
      <Card className="flex flex-col items-center px-ds-2xl py-10 text-center">
        <span aria-hidden className="bg-ds-fill text-ds-ink rounded-ds-lg inline-flex size-14 items-center justify-center">
          <RotateCw className="h-7 w-7" />
        </span>
        <h2 className="text-ds-title-3 mt-ds-lg font-sans font-semibold">{heading}</h2>
        <p className="text-ds-muted text-ds-subhead mx-auto mt-1.5 max-w-md">{message}</p>
        <Button tone="tinted" className="mt-ds-xl" onClick={onRetry}>
          Try again
        </Button>
      </Card>
    </div>
  );
}
