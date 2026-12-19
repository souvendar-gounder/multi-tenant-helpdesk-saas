import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium tracking-[0.01em]",
  {
    variants: {
      tone: {
        neutral: "border-border bg-surface-muted text-muted",
        blue: "border-[#b9d3ea] bg-[#eef5fb] text-[#2f6288] dark:border-[#34516a] dark:bg-[#182734] dark:text-[#9bc3e5]",
        green: "border-[#bfd7c9] bg-[#f0f7f3] text-[#3f765a] dark:border-[#365244] dark:bg-[#17261f] dark:text-[#9fd0b3]",
        amber: "border-[#ead7b8] bg-[#fbf6ee] text-[#8a5a24] dark:border-[#5a4628] dark:bg-[#2a2115] dark:text-[#e6c58f]",
        red: "border-[#e6caca] bg-[#fbf3f3] text-[#9a4747] dark:border-[#5a3535] dark:bg-[#2a1919] dark:text-[#e7a8a8]",
        violet: "border-[#d6cde8] bg-[#f7f5fb] text-[#655585] dark:border-[#4a4060] dark:bg-[#211d2b] dark:text-[#c9bce8]",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
)

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />
}
