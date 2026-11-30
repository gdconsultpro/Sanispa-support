import Link from "next/link";
import { ArrowRight } from "lucide-react";

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
};

const variants = {
  primary: "bg-sanispa-blue text-white hover:bg-sanispa-navy",
  secondary: "border border-sanispa-line bg-white text-sanispa-navy hover:border-sanispa-blue",
  ghost: "bg-transparent text-sanispa-navy hover:bg-white"
};

export function Button({ className = "", variant = "primary", ...props }: ButtonProps) {
  return (
    <button
      data-variant={variant}
      className={`inline-flex min-h-12 max-w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold transition focus-ring disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
      {...props}
    />
  );
}

export function ButtonLink({
  href,
  children,
  variant = "primary"
}: {
  href: string;
  children: React.ReactNode;
  variant?: "primary" | "secondary" | "ghost";
}) {
  return (
    <Link
      href={href}
      data-variant={variant}
      className={`inline-flex min-h-12 max-w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold transition focus-ring ${variants[variant]}`}
    >
      {children}
      <ArrowRight size={18} aria-hidden="true" />
    </Link>
  );
}
