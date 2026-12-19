import { cn, initials } from "@/lib/utils"

interface AvatarProps {
  name: string
  src?: string | null
  className?: string
  size?: "sm" | "md"
}

export function Avatar({ name, src, className, size = "md" }: AvatarProps) {
  const sizeClass = size === "sm" ? "h-7 w-7 text-[10px]" : "h-8 w-8 text-[11px]"
  if (src) {
    return <img src={src} alt={name} className={cn("rounded-full border border-border object-cover", sizeClass, className)} />
  }
  return (
    <div
      aria-label={name}
      className={cn(
        "inline-flex items-center justify-center rounded-full border border-border bg-[#edf2f6] font-semibold text-[#506274] dark:bg-[#1d2935] dark:text-[#b8c8d8]",
        sizeClass,
        className,
      )}
    >
      {initials(name)}
    </div>
  )
}
