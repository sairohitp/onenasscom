import { cn } from "@/lib/utils"
import { Loader2Icon } from "lucide-react"

/** `over` sits on top of a button's label and hides it, so the button keeps its width while it works. */
function Spinner({ className, over, ...props }: React.ComponentProps<"svg"> & { over?: boolean }) {
  return (
    <Loader2Icon
      role="status"
      aria-label="Loading"
      data-over={over || undefined}
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  )
}

export { Spinner }
